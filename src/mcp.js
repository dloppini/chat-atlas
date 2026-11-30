'use strict';
// Model Context Protocol server (stdio, newline-delimited JSON-RPC) exposing Chat Atlas engineering evidence to LLM agents.
const fs = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { readEngineeringGit } = require('./git');
const { createSymbols } = require('./symbols');
const { architectureMap, indexFiles, queryGraph } = require('./engineering-graph');

const { version } = require('../package.json');
const protocols = ['2024-11-05', '2025-03-26', '2025-06-18'];
// Written into the agents' global instructions at registration and sent as server instructions; the benchmark uses the same text.
const agentGuidance = [
  '## Chat Atlas code navigation',
  'When the chat-atlas MCP tools are available, use them to find code before Grep, Glob or reading whole files:',
  '- `locate` for any text or identifier. Hits come grouped by their enclosing function, component or handler, with its line range.',
  '- `find_symbol` when you know or can guess the name of a function, component, type or constant.',
  '- `outline` before opening a file longer than about 300 lines.',
  'Then Read only the reported line range with offset and limit. Use Grep only when these tools return nothing useful, and call locate again with a new pattern rather than switching to Grep.'
].join('\n');
const coverage = 'Static evidence only. Complexity counts decision points (if, loops, case, catch, &&, ||, ??); hotspot score = complexity × (1 + commits in 180 days); ' +
  'test reach follows imports from test files (and, outside JS/TS, Python and C, same-named sources such as FooTest.java → Foo.java); instability = efferent ÷ (afferent + efferent). Runtime loading (HTML, config, dynamic import) is not seen, so orphans and untested files can be false positives.';
const folderArg = { path: { type: 'string', description: 'Absolute path to a folder inside the Git worktree. Defaults to the server working directory.' },
  refresh: { type: 'boolean', description: 'Re-scan even when Git state is unchanged. Pass true after editing files.' } };
const definitions = [
  { name: 'quality_report', description: 'Chat Atlas quality insights for a Git repository: hotspots, complex functions, import cycles, folder coupling, files without importers and source not reached from tests. Start here to find risky code.',
    inputSchema: { type: 'object', properties: folderArg, additionalProperties: false } },
  { name: 'file_impact', description: 'Static impact of changing one file: its imports, direct and transitive importers, candidate tests, affected top-level folders and whether it is in an import cycle.',
    inputSchema: { type: 'object', properties: { ...folderArg, file: { type: 'string', description: 'File path relative to the repository root (absolute paths inside it are accepted).' },
      depth: { type: 'integer', minimum: 1, maximum: 6, description: 'Importer levels to trace (default 3).' } }, required: ['file'], additionalProperties: false } },
  { name: 'architecture', description: 'Dependency map of one folder’s direct children: lines, complexity, churn, hotspot and cycle counts per child, links between them and a layer (0 = foundation, imports nothing else in scope).',
    inputSchema: { type: 'object', properties: { ...folderArg, folder: { type: 'string', description: 'Folder relative to the repository root. Omit for the root.' } }, additionalProperties: false } },
  { name: 'locate', description: 'Use instead of Grep to find code. Searches repository text (case-insensitive) and groups hits by the enclosing function, component, class or handler with its line range, so you Read only that range instead of whole files. Reads current disk contents, so results stay right after edits.',
    inputSchema: { type: 'object', properties: { path: folderArg.path, pattern: { type: 'string', description: 'Literal text to find, or a regular expression when regex is true.' },
      regex: { type: 'boolean' }, glob: { type: 'string', description: 'Limit to matching paths, e.g. "app/**/*.tsx" or "*.css".' },
      limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Maximum symbol groups listed (default 40).' } }, required: ['pattern'], additionalProperties: false } },
  { name: 'find_symbol', description: 'Use instead of Grep when you know or can guess a name. Returns where a function, component, class, method, type, constant or handler is defined: file, line range and its declaration line. Exact matches first, then substring.',
    inputSchema: { type: 'object', properties: { path: folderArg.path, name: { type: 'string' },
      kind: { type: 'string', enum: ['function', 'class', 'interface', 'type', 'enum', 'method', 'const', 'let', 'callback'] },
      limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Default 30.' } }, required: ['name'], additionalProperties: false } },
  { name: 'outline', description: 'Use before reading any file over about 300 lines. Lists its functions, components, classes, types, handlers and hooks with line ranges, nested by depth; then Read only the range you need.',
    inputSchema: { type: 'object', properties: { path: folderArg.path, file: { type: 'string', description: 'File path relative to the repository root.' },
      depth: { type: 'integer', minimum: 0, maximum: 8, description: 'Nesting levels to list (default 1).' },
      filter: { type: 'string', description: 'Only symbols whose name or declaration contains this text, at any depth.' },
      limit: { type: 'integer', minimum: 1, maximum: 400, description: 'Default 150.' } }, required: ['file'], additionalProperties: false } }
];

function loadCompiler(file = process.env.ATLAS_TYPESCRIPT) {
  if (!file) return;
  try {
    const ts = require(file);
    if (ts.preProcessFile && ts.resolveModuleName) return ts;
  } catch { /* Every other language stays analyzable without the compiler. */ }
}

function createTools(ts, cwd = process.cwd()) {
  const cache = new Map(), symbols = createSymbols(ts);
  const checked = folder => {
    if (folder !== undefined && (typeof folder !== 'string' || !path.isAbsolute(folder))) throw new Error('path must be an absolute folder path.');
    return folder || cwd;
  };
  async function snapshot({ path: folder, refresh }) {
    if (folder !== undefined && (typeof folder !== 'string' || !path.isAbsolute(folder))) throw new Error('path must be an absolute folder path.');
    const signal = AbortSignal.timeout(120000);
    const repo = await readEngineeringGit(await fs.realpath(folder || cwd), signal);
    if (!repo) throw new Error(`${folder || cwd} is not inside a Git worktree; Chat Atlas analyzes Git repositories.`);
    const previous = cache.get(repo.root);
    // Concurrent calls for the same Git state share one scan.
    if (!refresh && previous && JSON.stringify(previous.repo) === JSON.stringify(repo)) return { ...(await previous.result), cached: true };
    const entry = { repo, result: indexFiles(repo, ts, signal).then(graph => ({ repo, graph, time: new Date().toISOString(), cached: false })) };
    cache.delete(repo.root);
    cache.set(repo.root, entry);
    if (cache.size > 12) cache.delete(cache.keys().next().value);
    entry.result.catch(() => cache.get(repo.root) === entry && cache.delete(repo.root));
    return entry.result;
  }
  const header = ({ repo, graph, time, cached }) => ({ repository: repo.root, branch: repo.branch || 'unborn', head: repo.head || 'unborn', uncommitted: repo.counts,
    snapshot: time, cached, typescript: graph.engine || 'unavailable: JS/TS imports and complexity are not analyzed', partial: graph.summary.partial });
  const relative = (repo, file) => (path.isAbsolute(file) ? path.relative(repo.root, file) : file).split(path.sep).join('/').replace(/^\.\//, '');
  return {
    async quality_report(args) {
      const current = await snapshot(args);
      const { cycleFiles, ...insights } = current.graph.insights;
      return { ...header(current), summary: current.graph.summary, insights, coverage };
    },
    async file_impact(args) {
      if (typeof args.file !== 'string' || !args.file) throw new Error('file is required.');
      const current = await snapshot(args), file = relative(current.repo, args.file);
      if (!current.graph.nodes.includes(file)) {
        const name = path.posix.basename(file).toLowerCase();
        const similar = current.graph.nodes.filter(node => node.toLowerCase().endsWith(name)).slice(0, 10);
        throw new Error(`${file} is not in the indexed snapshot.` + (similar.length ? ' Did you mean: ' + similar.join(', ') : ''));
      }
      const { files, unanalyzed, modules, total, map, ...impact } = queryGraph(current.graph, { target: file, depth: args.depth });
      return { ...header(current), ...impact, coverage };
    },
    async architecture(args) {
      const current = await snapshot(args), folder = typeof args.folder === 'string' ? relative(current.repo, args.folder).replace(/\/+$/, '') : '';
      if (folder && !current.graph.nodes.some(node => node.startsWith(folder + '/'))) throw new Error(`${folder} has no indexed files.`);
      return { ...header(current), ...architectureMap(current.graph, folder) };
    },
    locate: ({ path: folder, ...args }) => symbols.locate({ ...args, folder: checked(folder) }),
    find_symbol: ({ path: folder, ...args }) => symbols.findSymbol({ ...args, folder: checked(folder) }),
    outline: ({ path: folder, ...args }) => symbols.outline({ ...args, folder: checked(folder) }),
    warm: () => symbols.warm(cwd)
  };
}

function createServer(tools) {
  const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
  const failure = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  return async function handle(line) {
    let message;
    try { message = JSON.parse(line); } catch { return failure(null, -32700, 'Parse error'); }
    const { id, method, params = {} } = message || {};
    if (id === undefined || id === null) return; // Notifications need no response.
    if (method === 'initialize') {
      tools.warm?.().catch(() => { /* Queries build the index on demand. */ });
      return reply(id, {
      protocolVersion: protocols.includes(params.protocolVersion) ? params.protocolVersion : protocols.at(-1),
      capabilities: { tools: {} }, serverInfo: { name: 'chat-atlas', version },
      instructions: agentGuidance + '\n\nAlso: file_impact before changing a shared file, quality_report for risky code, architecture for folder dependencies.'
    }); }
    if (method === 'ping') return reply(id, {});
    if (method === 'tools/list') return reply(id, { tools: definitions });
    if (method !== 'tools/call') return failure(id, -32601, `Method not found: ${method}`);
    if (!definitions.some(tool => tool.name === params.name)) return failure(id, -32602, `Unknown tool: ${params.name}`);
    try {
      return reply(id, { content: [{ type: 'text', text: (result => typeof result === 'string' ? result : JSON.stringify(result))(await tools[params.name](params.arguments || {})) }] });
    } catch (error) {
      return reply(id, { content: [{ type: 'text', text: error.message }], isError: true });
    }
  };
}

function serve(input = process.stdin, output = process.stdout) {
  const handle = createServer(createTools(loadCompiler()));
  readline.createInterface({ input }).on('line', async line => {
    if (!line.trim()) return;
    const response = await handle(line);
    if (response) output.write(JSON.stringify(response) + '\n');
  });
}

if (require.main === module) serve();
module.exports = { agentGuidance, createServer, createTools, serve };
