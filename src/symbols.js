'use strict';
// Symbol index for agent code navigation; used only by the MCP server process, so the board never pays for it.
const fs = require('node:fs/promises');
const path = require('node:path');
const { readOnlyGit } = require('./git');
const { containedFile, excluded, scanSource, source } = require('./engineering-graph');

const scriptSource = /\.[cm]?[jt]sx?$/i;
const noise = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|[^/]+\.min\.\w+|[^/]+\.map)$/i;
const maxText = 2 * 1024 * 1024;

// The root is a real path, so a file named through a symlink or junction is resolved before it is compared.
async function repoRelative(root, file) {
  const outside = rel => rel.startsWith('..') || path.isAbsolute(rel);
  if (path.isAbsolute(file)) file = path.relative(root, outside(path.relative(root, file)) ? await fs.realpath(file).catch(() => file) : file);
  return file.split(path.sep).join('/').replace(/^\.\//, '');
}

function createSymbols(ts) {
  const files = new Map(); // absolute path -> { key, text, symbols }
  const roots = new Map();
  let warming;

  async function rootOf(folder) {
    const real = await fs.realpath(folder);
    if (!roots.has(real)) roots.set(real, readOnlyGit(real, ['rev-parse', '--show-toplevel']).then(out => fs.realpath(out.trimEnd()), () => null));
    const root = await roots.get(real);
    if (!root) throw new Error(`${folder} is not inside a Git worktree.`);
    return root;
  }

  // Re-reads only files whose size or modification time changed, so results always match the disk.
  async function load(root, rel) {
    const target = await containedFile(root, rel);
    if (!target) return;
    const stat = await fs.stat(target).catch(() => null);
    if (!stat || stat.size > maxText) return;
    const key = `${stat.mtimeMs}:${stat.size}`, cached = files.get(target);
    if (cached?.key === key) return cached;
    const buffer = await fs.readFile(target).catch(() => null);
    const entry = { key, text: buffer && !buffer.includes(0) ? buffer.toString('utf8') : null, symbols: null };
    files.set(target, entry);
    return entry;
  }

  function symbolsOf(rel, entry) {
    if (!entry?.text) return [];
    if (!entry.symbols) {
      try {
        entry.symbols = scriptSource.test(rel) ? (ts ? tsSymbols(ts, rel, entry.text) : [])
          : source.test(rel) ? scanSource(rel, entry.text, true).functions.map(f => ({ name: f.name, kind: 'function', line: f.line, end: f.line + f.lines - 1, depth: 0, signature: firstLine(entry.text.split('\n'), f.line) })) : [];
      } catch { entry.symbols = []; }
    }
    return entry.symbols;
  }

  async function listing(root) {
    const out = await readOnlyGit(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']);
    return [...new Set(out.split('\0'))].filter(file => file && !excluded.test(file) && !noise.test(file));
  }

  async function each(root, list, fn) {
    for (let start = 0; start < list.length; start += 32) {
      const batch = list.slice(start, start + 32);
      const entries = await Promise.all(batch.map(rel => load(root, rel).catch(() => null)));
      entries.forEach((entry, index) => entry?.text && fn(batch[index], entry));
    }
  }

  const range = s => s.line === s.end ? `${s.line}` : `${s.line}-${s.end}`;

  return {
    // Started at MCP initialize; the first find_symbol waits for it instead of parsing the same files twice.
    warm(folder) {
      warming = (async () => { const root = await rootOf(folder); await each(root, (await listing(root)).filter(rel => source.test(rel)), (rel, entry) => symbolsOf(rel, entry)); })();
      return warming;
    },

    async findSymbol({ name, folder, kind, limit = 30 }) {
      if (typeof name !== 'string' || !name.trim()) throw new Error('name is required.');
      await warming?.catch(() => {});
      const root = await rootOf(folder), wanted = name.trim(), lower = wanted.toLowerCase();
      const hits = [];
      await each(root, (await listing(root)).filter(rel => source.test(rel)), (rel, entry) => {
        for (const s of symbolsOf(rel, entry)) {
          if (kind && s.kind !== kind) continue;
          const score = s.name === wanted ? 0 : s.name.toLowerCase() === lower ? 1 : s.name.toLowerCase().includes(lower) ? 2 : -1;
          if (score >= 0) hits.push({ rel, s, score });
        }
      });
      hits.sort((a, b) => a.score - b.score || a.s.depth - b.s.depth || a.rel.localeCompare(b.rel) || a.s.line - b.s.line);
      if (!hits.length) return `No symbol matches "${wanted}". Try locate for text search.`;
      const shown = hits.slice(0, Math.min(Math.max(limit, 1), 100));
      return shown.map(({ rel, s }) => `${rel}:${range(s)} ${label(s)}${s.parent ? `  [in ${s.parent}]` : ''}`).join('\n')
        + (hits.length > shown.length ? `\n… ${hits.length - shown.length} more; narrow the name or pass kind.` : '');
    },

    async outline({ file, folder, depth = 1, filter, limit = 150 }) {
      if (typeof file !== 'string' || !file) throw new Error('file is required.');
      const root = await rootOf(folder), rel = await repoRelative(root, file), entry = await load(root, rel);
      if (!entry) throw new Error(`${rel} is not a readable text file in ${root}.`);
      const lower = typeof filter === 'string' && filter.toLowerCase();
      const all = symbolsOf(rel, entry);
      const picked = all.filter(s => lower ? s.name.toLowerCase().includes(lower) || s.signature.toLowerCase().includes(lower) : s.depth <= depth);
      const lineCount = entry.text.split('\n').length;
      if (!all.length) return `${rel}: ${lineCount} lines, no symbols indexed for this file type. Use locate to search it.`;
      const shown = picked.slice(0, Math.min(Math.max(limit, 1), 400));
      const hidden = all.length - shown.length;
      return `${rel}: ${lineCount} lines, ${all.length} symbols\n` + shown.map(s => `${'  '.repeat(lower ? 0 : s.depth)}${range(s)} ${label(s)}${lower && s.parent ? `  [in ${s.parent}]` : ''}`).join('\n')
        + (hidden > 0 ? `\n… ${hidden} more symbols${lower ? '' : ' deeper or past the limit'}; pass filter or a higher depth.` : '');
    },

    async locate({ pattern, folder, regex = false, glob, limit = 40 }) {
      if (typeof pattern !== 'string' || !pattern) throw new Error('pattern is required.');
      let matcher;
      try { matcher = new RegExp(regex ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); } catch (error) { throw new Error(`Invalid regex: ${error.message}`); }
      const scope = typeof glob === 'string' && glob ? globTest(glob) : () => true;
      const root = await rootOf(folder), max = Math.min(Math.max(limit, 1), 200);
      const groups = [];
      let total = 0;
      await each(root, (await listing(root)).filter(scope), (rel, entry) => {
        const rows = entry.text.split('\n'), lines = [];
        rows.forEach((row, index) => matcher.test(row) && lines.push(index + 1));
        if (!lines.length) return;
        total += lines.length;
        const symbols = symbolsOf(rel, entry), byOwner = new Map();
        for (const line of lines) {
          let owner = null;
          for (const s of symbols) if (s.line <= line && line <= s.end && (!owner || s.end - s.line < owner.end - owner.line)) owner = s;
          const key = owner ? owner : 'top';
          if (!byOwner.has(key)) byOwner.set(key, []);
          byOwner.get(key).push(line);
        }
        groups.push({ rel, count: lines.length, owners: [...byOwner].map(([owner, hits]) => ({ owner, hits, sample: rows[hits[0] - 1].trim().slice(0, 110) })) });
      });
      if (!groups.length) return `No matches for ${regex ? '/' + pattern + '/' : `"${pattern}"`}.`;
      groups.sort((a, b) => b.count - a.count || a.rel.localeCompare(b.rel));
      const out = [];
      let used = 0;
      for (const group of groups) {
        if (used >= max) break;
        out.push(`${group.rel} (${group.count})`);
        for (const { owner, hits, sample } of group.owners) {
          if (used >= max) break;
          used++;
          const where = owner === 'top' ? 'top level' : `${range(owner)} ${owner.kind} ${owner.name}`;
          out.push(`  ${where}: lines ${hits.slice(0, 8).join(',')}${hits.length > 8 ? ` +${hits.length - 8}` : ''} | ${sample}`);
        }
      }
      const files = groups.length;
      return out.join('\n') + (used >= max && (files > 1 || total > used) ? `\n… ${total} hits in ${files} files; narrow with glob or a longer pattern.` : '');
    }
  };
}

// The declaration line already names the kind for most symbols; show the kind only when it does not.
const label = s => /\b(?:function|class|interface|type|enum|const|let|var|def|func|fn|fun|sub)\b/.test(s.signature) && s.signature.includes(s.name) ? s.signature : s.signature.includes(s.name) ? `${s.kind} ${s.signature}` : `${s.kind} ${s.name}: ${s.signature}`;
const firstLine = (rows, line) => (rows[line - 1] || '').trim().slice(0, 140);

// Minimal glob: * within a segment, ** across segments, {a,b} alternatives.
function globTest(glob) {
  let body = '', alternatives = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { body += glob[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += glob[i + 2] === '/' ? 2 : 1; }
    else if (c === '*') body += '[^/]*';
    else if (c === '?') body += '[^/]';
    else if (c === '{') { body += '(?:'; alternatives++; }
    else if (c === '}' && alternatives) { body += ')'; alternatives--; }
    else if (c === ',' && alternatives) body += '|';
    else body += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  const pattern = new RegExp(`^${glob.includes('/') ? '' : '(?:.*/)?'}${body}$`, 'i');
  return file => pattern.test(file);
}

function tsSymbols(ts, file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true), rows = text.split('\n');
  const lineOf = pos => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const isFn = node => node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
  const out = [];
  const visit = (node, depth, parent) => {
    let kind, name;
    if (ts.isFunctionDeclaration(node)) { kind = 'function'; name = node.name?.text || 'default'; }
    else if (ts.isClassDeclaration(node)) { kind = 'class'; name = node.name?.text || 'default'; }
    else if (ts.isInterfaceDeclaration(node)) { kind = 'interface'; name = node.name.text; }
    else if (ts.isTypeAliasDeclaration(node)) { kind = 'type'; name = node.name.text; }
    else if (ts.isEnumDeclaration(node)) { kind = 'enum'; name = node.name.text; }
    else if ((ts.isMethodDeclaration(node) || ts.isGetAccessor(node) || ts.isSetAccessor(node)) && node.body) { kind = 'method'; name = node.name.getText(sf); }
    else if (ts.isPropertyDeclaration(node) && isFn(node.initializer)) { kind = 'method'; name = node.name.getText(sf); }
    else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const init = node.initializer;
      const fnLike = isFn(init) || (init && ts.isCallExpression(init) && init.arguments.some(isFn));
      // Top-level declarations and function-valued locals (handlers, useCallback/useMemo) are navigable; other locals are noise.
      if (depth === 0 || fnLike) { kind = node.parent.flags & ts.NodeFlags.Const ? 'const' : 'let'; name = node.name.text; }
    } else if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && node.expression.arguments.some(isFn) && depth > 0) {
      kind = 'callback'; name = node.expression.expression.getText(sf).slice(0, 48) + ' callback';
    }
    if (kind) {
      const at = ts.isVariableDeclaration(node) ? node.parent.parent : node;
      const line = lineOf(at.getStart(sf));
      out.push({ name: name.slice(0, 80), kind, line, end: lineOf(at.end), depth, parent, signature: firstLine(rows, line) });
      ts.forEachChild(node, child => visit(child, depth + 1, name));
    } else ts.forEachChild(node, child => visit(child, depth, parent));
  };
  visit(sf, 0, undefined);
  return out;
}

module.exports = { repoRelative, createSymbols, globTest, tsSymbols };
