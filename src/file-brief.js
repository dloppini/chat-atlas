'use strict';
// Plain-language context for one file on the Architecture view: what it is for, what it offers other files, and where to start reading.
const fs = require('node:fs/promises');
const { readOnlyGit } = require('./git');
const { containedFile, folderOf, measure, scanSource, scriptSource, source, testFile, tooling } = require('./engineering-graph');

const maxBytes = 4 * 1024 * 1024;
// Comment rows in the supported languages; C preprocessor lines are code, not '#' comments.
const commentRow = /^\s*(?:\/\/|\/\*|\*|#(?!!|\s*(?:include|import|define|undef|if|ifdef|ifndef|elif|else|endif|pragma|region|endregion)\b)|%|--)/;
const directive = /^\s*(?:$|#!|['"]use (?:strict|client|server)['"];?\s*$|\/[/*]\s*(?:@ts-|eslint|prettier|jshint|global\b)|#\s*-\*-)/;
const clean = row => row.replace(/^\s*(?:\/\/+|\/\*+|\*+(?!\/)|#+|%+|--+)\s?/, '').replace(/\s*\*+\/\s*$/, '').trim();
const clip = (text, size) => text.length > size ? text.slice(0, text.lastIndexOf(' ', size - 1) > size / 2 ? text.lastIndexOf(' ', size - 1) : size - 1) + '…' : text;
const prose = rows => rows.map(clean).filter(row => row && !/^@(?!file\b|fileoverview\b|module\b)/.test(row)).join(' ').replace(/^@(?:file|fileoverview|module)\s*/, '').replace(/\s+/g, ' ').trim();

function docstring(rows, index) {
  const open = /^\s*[rRuUbB]?("""|''')/.exec(rows[index] || '');
  if (!open) return '';
  let text = rows[index].slice(rows[index].indexOf(open[1]) + 3);
  for (let next = index + 1; !text.includes(open[1]) && next < rows.length && next < index + 20; next++) text += ' ' + rows[next];
  return text.split(open[1])[0].replace(/\s+/g, ' ').trim();
}

// The comment block (or Python docstring) at the top of the file, skipping directives and licence headers.
function purposeOf(rows) {
  let index = 0;
  for (let block = 0; block < 3; block++) {
    while (index < 40 && index < rows.length && directive.test(rows[index])) index++;
    const doc = docstring(rows, index);
    if (doc) return clip(doc, 280);
    const start = index;
    while (index < rows.length && (commentRow.test(rows[index]) || /\*\/\s*$/.test(rows[index]))) index++;
    const text = prose(rows.slice(start, index));
    if (!text) return '';
    if (!/copyright|licen[sc]e|spdx/i.test(text)) return clip(text, 280);
  }
  return '';
}

// The comment directly above a declaration (decorators skipped), or a Python docstring directly below it.
function docOf(rows, line) {
  let index = line - 2;
  while (index >= 0 && /^\s*@\w/.test(rows[index])) index--;
  const end = index + 1;
  while (index >= 0 && (commentRow.test(rows[index]) || /\*\/\s*$/.test(rows[index]))) index--;
  return clip(prose(rows.slice(index + 1, end)) || docstring(rows, line), 200);
}

function scriptOutline(ts, rel, text) {
  const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true), K = ts.SyntaxKind;
  const lineOf = node => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const fnLike = node => node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isClassExpression(node));
  const units = [], declared = new Map();
  const declare = (statement, top) => {
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      units.push({ name: statement.name.text, line: lineOf(statement), end: sf.getLineAndCharacterOfPosition(statement.end).line + 1, body: statement.body });
      if (top) declared.set(statement.name.text, lineOf(statement));
    } else if (ts.isVariableStatement(statement)) for (const item of statement.declarationList.declarations) {
      if (!ts.isIdentifier(item.name)) continue;
      if (top) declared.set(item.name.text, lineOf(statement));
      if (fnLike(item.initializer)) units.push({ name: item.name.text, line: lineOf(statement), end: sf.getLineAndCharacterOfPosition(statement.end).line + 1, body: item.initializer.body });
    }
  };
  for (const statement of sf.statements) {
    const before = units.length;
    declare(statement, true);
    // Factory modules (function createX() { function a() {} … }) keep their working parts one level down.
    for (const unit of units.slice(before)) if (unit.body && ts.isBlock(unit.body)) unit.body.statements.forEach(inner => declare(inner, false));
  }
  const exported = new Map();
  const mark = (name, local, node) => { if (name && !exported.has(name)) exported.set(name, { name, local, line: lineOf(node) }); };
  for (const statement of sf.statements) {
    const modifiers = ts.canHaveModifiers?.(statement) ? ts.getModifiers(statement) : statement.modifiers;
    if (modifiers?.some(item => item.kind === K.ExportKeyword)) {
      const fallback = modifiers.some(item => item.kind === K.DefaultKeyword);
      if (ts.isVariableStatement(statement)) statement.declarationList.declarations.forEach(item => ts.isIdentifier(item.name) && mark(item.name.text, item.name.text, statement));
      else mark(fallback ? 'default' : statement.name?.text, statement.name?.text || '', statement);
    } else if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const item of statement.exportClause.elements) mark(item.name.text, statement.moduleSpecifier ? '' : (item.propertyName || item.name).text, statement);
    } else if (ts.isExportAssignment(statement)) mark('default', ts.isIdentifier(statement.expression) ? statement.expression.text : '', statement);
    else if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression) && statement.expression.operatorToken.kind === K.EqualsToken) {
      const { left, right } = statement.expression, target = left.getText(sf);
      if (target === 'module.exports' && ts.isObjectLiteralExpression(right)) {
        for (const item of right.properties) if (item.name) mark(item.name.getText(sf), ts.isShorthandPropertyAssignment(item) ? item.name.text : ts.isPropertyAssignment(item) && ts.isIdentifier(item.initializer) ? item.initializer.text : '', item);
      } else if (target === 'module.exports') mark('default', ts.isIdentifier(right) ? right.text : '', statement);
      else { const name = /^(?:module\.)?exports\.([\w$]+)$/.exec(target)?.[1]; if (name) mark(name, ts.isIdentifier(right) ? right.text : '', statement); }
    }
  }
  const measured = measure(ts, sf, rel, true).functions;
  const complexity = new Map(measured.map(item => [item.line, item.complexity]));
  return {
    units: units.map(({ body, ...unit }) => ({ ...unit, complexity: complexity.get(unit.line) })),
    exports: [...exported.values()].map(item => ({ name: item.name, local: item.local, line: declared.get(item.local) || item.line })),
    watch: measured.filter(item => item.complexity >= 10 || item.lines >= 60)
  };
}

// Reading order: the functions other files use first, each followed depth-first by the helpers it mentions; the rest by position.
const inside = (inner, outer) => inner !== outer && inner.line >= outer.line && inner.end <= outer.end && (inner.line > outer.line || inner.end < outer.end);
function nest(units) {
  for (const unit of units) unit.parent = units.filter(other => inside(unit, other)).sort((a, b) => b.line - a.line)[0];
  return units;
}

function readingOrder(units, rows, roots) {
  const byName = new Map();
  for (const unit of units) byName.set(unit.name, [...(byName.get(unit.name) || []), unit]);
  // A nested helper is visible only to its enclosing function and that function's other helpers; property names (x.add) are not mentions.
  const mentionsIn = (unit, first, last) => {
    const inner = units.filter(other => other.parent === unit);
    const body = rows.slice(first - 1, last).filter((row, offset) => !inner.some(other => first + offset >= other.line && first + offset <= other.end)).join('\n');
    const visible = other => other !== unit && (!other.parent || other.parent === unit || (unit && other.parent === unit.parent));
    return [...new Set(body.match(/(?<![\w$.])[A-Za-z_$][\w$]*/g) || [])].map(name => (byName.get(name) || []).find(visible)).filter(Boolean);
  };
  const mentions = new Map(units.map(unit => [unit, mentionsIn(unit, unit.line, unit.end)]));
  const mentioned = new Set([...mentions.values()].flat());
  const order = [], seen = new Set();
  const take = unit => { if (!seen.has(unit)) { seen.add(unit); order.push(unit); } };
  // Without exports, start where the file's own top-level code starts: the functions it calls, then any function nothing calls.
  const topLevel = roots.length ? [] : mentionsIn(undefined, 1, rows.length).sort((a, b) => (b.end - b.line) - (a.end - a.line));
  (roots.length ? roots : topLevel.length ? topLevel : units.filter(unit => !mentioned.has(unit))).forEach(take);
  // Breadth-first, so the main functions come before the helpers of any one of them; unreached functions follow by position.
  for (let index = 0; index < order.length; index++) mentions.get(order[index]).forEach(take);
  units.forEach(take);
  return order.map(unit => ({ unit, uses: mentions.get(unit) }));
}

async function fileBrief({ root, rel, graph, ts, signal }) {
  const target = await containedFile(root, rel);
  if (!target || !source.test(rel)) return null;
  const buffer = (await fs.stat(target)).size <= maxBytes ? await fs.readFile(target) : null;
  if (!buffer || buffer.includes(0)) return null;
  const text = buffer.toString('utf8'), rows = text.split(/\r?\n/);
  const script = scriptSource.test(rel);
  let outline;
  if (script && ts) outline = scriptOutline(ts, rel, text);
  else if (!script) {
    const all = scanSource(rel, text, true).functions;
    outline = { units: all.map(item => ({ name: item.name, line: item.line, end: item.line + item.lines - 1, complexity: item.complexity })), exports: null, watch: all.filter(item => item.complexity >= 10 || item.lines >= 60) };
  } else outline = { units: [], exports: null, watch: [] };
  nest(outline.units);

  const incoming = graph.edges.filter(edge => edge.to === rel && edge.from !== rel);
  const importers = new Map();
  for (const edge of incoming) importers.set(edge.from, [...new Set([...(importers.get(edge.from) || []), ...(edge.names || ['?'])])]);
  // '?' marks an edge from a snapshot taken before import names were recorded.
  const namesKnown = ![...importers.values()].some(names => names.includes('?'));
  const exports = outline.exports && outline.exports.map(item => ({
    name: item.name, local: item.local, line: item.line, doc: docOf(rows, item.line),
    users: [...importers].filter(([, names]) => names.includes(item.name)).map(([file]) => file)
  })).sort((a, b) => b.users.length - a.users.length || a.line - b.line);
  // Start from the exports other files actually use; with no known users, from every export.
  const starts = exports?.some(item => item.users.length) ? exports.filter(item => item.users.length) : exports || [];
  // The most used, then the largest, export comes first: helpers such as path checks are rarely the place to start.
  const roots = starts.map(item => ({ item, unit: outline.units.find(unit => unit.name === (item.local || item.name) && !unit.parent) })).filter(pair => pair.unit)
    .sort((a, b) => b.item.users.length - a.item.users.length || (b.unit.end - b.unit.line) - (a.unit.end - a.unit.line)).map(pair => pair.unit);
  const ordered = readingOrder(outline.units, rows, roots);
  const exportedNames = new Set((outline.exports || []).map(item => item.local || item.name));
  const log = await readOnlyGit(root, ['log', '-n', '3', '--format=%h%x1f%s%x1f%cr', '--', rel], signal).catch(() => '');
  return {
    purpose: purposeOf(rows),
    role: testFile.test(rel) ? 'Test' : tooling.test(rel) ? 'Script or tool' : importers.size ? 'Shared code' : 'Not imported by other files',
    usedBy: { files: importers.size, folders: [...new Set([...importers.keys()].map(folderOf))].sort().slice(0, 6) },
    exports: exports && exports.slice(0, 40).map(({ local, ...item }) => item),
    exportTotal: exports?.length || 0,
    wholeModule: namesKnown ? [...importers].filter(([, names]) => names.includes('*')).map(([file]) => file) : [],
    namesKnown,
    reading: ordered.slice(0, 8).map(({ unit, uses }) => ({ name: unit.name, line: unit.line, doc: docOf(rows, unit.line), complexity: unit.complexity ?? null,
      exported: exportedNames.has(unit.name), uses: uses.slice(0, 6).map(other => ({ name: other.name, line: other.line })) })),
    functions: ordered.length,
    watch: outline.watch.sort((a, b) => b.complexity - a.complexity || b.lines - a.lines).slice(0, 3).map(item => ({ name: item.name, line: item.line, lines: item.lines, complexity: item.complexity })),
    shortcuts: rows.filter(row => commentRow.test(row) && /\bshortcut:/i.test(row)).length,
    commits: log.split('\n').filter(Boolean).map(row => { const [hash, subject, when] = row.split('\x1f'); return { hash, subject, when }; })
  };
}

module.exports = { docOf, fileBrief, purposeOf, readingOrder };
