'use strict';
// A/B benchmark: the same coding tasks run headless in Claude Code with and without the Chat Atlas navigation tools.
// Agents may read but not write, so the target repository stays untouched; each answers with a unified diff that is graded below.
// Usage: node scripts/benchmark-agent-navigation.cjs <repo> [--reps 3] [--model sonnet] [--parallel 3] [--tasks theme,pdf,cap] [--conditions baseline,atlas,guided]
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const repo = path.resolve(args[0] || '.');
const reps = Number(option('reps', 3)), model = option('model', 'sonnet'), parallel = Number(option('parallel', 3));
const claude = option('claude', 'claude');
const typescript = process.env.ATLAS_TYPESCRIPT || '';
const out = path.join(__dirname, '..', 'output', 'bench', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(out, { recursive: true });

const answer = 'Do not modify any files. Investigate the code, then reply with the complete change as a unified diff with file paths relative to the repository root, followed by one line per file saying why it changes.';
const has = (text, pattern) => pattern.test(text);
// Each check is a fact a correct patch must contain; score = share of checks met.
const tasks = {
  theme: {
    prompt: `Add a new dark colour theme to the dashboard called "Sunset", with a warm magenta-orange accent, alongside the existing palettes. It must appear in the palette picker and get complete CSS tokens like the other palettes. ${answer}`,
    checks: {
      'edits lib/palettes.ts': t => has(t, /lib\/palettes\.ts/),
      'adds sunset to PaletteId': t => has(t, /PaletteId\s*=.*'sunset'/s),
      'adds a PALETTES entry': t => has(t, /id:\s*'sunset'/),
      'regenerates app/palette-tokens.css': t => has(t, /palette-tokens\.css|sync-palettes|palettes:sync/)
    }
  },
  pdf: {
    prompt: `A user in China downloaded the AI report as a PDF from the lap time dashboard, and the Chinese text in it is garbled. Find the cause and fix it. ${answer}`,
    checks: {
      'finds dashboard AI report export': t => has(t, /dashboard-inner\.tsx/) && has(t, /exportReportPdf|ai-report-\$\{|22[67]\d\d/),
      'names missing CJK glyphs in built-in fonts': t => has(t, /helvetica|standard font|built-in font|WinAnsi|glyph/i),
      'embeds a Unicode/CJK font': t => has(t, /addFont|addFileToVFS/),
      'covers other AI report PDF exports': t => has(t, /event-analysis\/page\.tsx|exportCompetitorAiReportPdf|exportEventReportPdf/)
    }
  },
  cap: {
    prompt: `Raise the daily AI report limit from 20 to 30 per user, and make sure every user-facing message about the limit stays correct. ${answer}`,
    checks: {
      'edits the API route': t => has(t, /app\/api\/timing\/ai-report\/route\.ts/),
      'sets AI_REPORT_DAILY_LIMIT to 30': t => has(t, /\+\s*const AI_REPORT_DAILY_LIMIT\s*=\s*30/),
      'keeps the message templated, not hardcoded': t => !has(t, /^\+.*limit reached \(30\b/m)
    }
  }
};
const selected = (option('tasks', Object.keys(tasks).join(','))).split(',');

const empty = path.join(out, 'mcp-none.json'), atlas = path.join(out, 'mcp-atlas.json');
fs.writeFileSync(empty, JSON.stringify({ mcpServers: {} }));
fs.writeFileSync(atlas, JSON.stringify({ mcpServers: { 'chat-atlas': { command: process.execPath, args: [path.join(__dirname, '..', 'src', 'mcp.js')], env: { ATLAS_TYPESCRIPT: typescript } } } }));
// --setting-sources project skips the user's CLAUDE.md, so the guidance block that Connect agents writes there is appended here verbatim.
const allConditions = {
  baseline: ['--mcp-config', empty],
  atlas: ['--mcp-config', atlas, '--allowedTools', 'mcp__chat-atlas'],
  guided: ['--mcp-config', atlas, '--allowedTools', 'mcp__chat-atlas', '--append-system-prompt', require('../src/mcp').agentGuidance]
};
const conditions = Object.fromEntries(option('conditions', 'baseline,guided').split(',').map(name => [name, allConditions[name]]));

function run(task, condition, rep) {
  const cli = ['-p', tasks[task].prompt, '--output-format', 'stream-json', '--verbose', '--model', model, '--no-session-persistence', '--strict-mcp-config',
    '--setting-sources', 'project', '--disallowedTools', 'Edit', 'Write', 'NotebookEdit', 'Bash', 'Task', 'Agent', ...conditions[condition]];
  const started = Date.now();
  return new Promise(resolve => {
    const child = spawn(claude, cli, { cwd: repo, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('close', code => {
      // stream-json: one event per line; the last is the result, assistant events carry the tool calls.
      const events = stdout.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
      const json = events.findLast(e => e.type === 'result') || { result: '', error: (stderr || stdout).slice(-500) };
      const tools = {};
      for (const e of events) if (e.type === 'assistant') for (const c of e.message?.content || []) if (c.type === 'tool_use') tools[c.name] = (tools[c.name] || 0) + 1;
      const text = json.result || '', u = json.usage || {};
      const checks = Object.entries(tasks[task].checks).map(([name, fn]) => [name, fn(text)]);
      const row = { task, condition, rep, code, wallMs: Date.now() - started, turns: json.num_turns, cost: json.total_cost_usd,
        input: u.input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, output: u.output_tokens || 0,
        tools, score: checks.filter(([, ok]) => ok).length / checks.length, missed: checks.filter(([, ok]) => !ok).map(([name]) => name), error: json.error || (json.is_error ? json.subtype : undefined) };
      fs.writeFileSync(path.join(out, `${task}-${condition}-${rep}.json`), JSON.stringify({ ...row, result: text, raw: json }, null, 2));
      fs.appendFileSync(path.join(out, 'runs.jsonl'), JSON.stringify(row) + '\n');
      console.log(`${task}/${condition}#${rep}: score ${row.score.toFixed(2)} cost $${(row.cost || 0).toFixed(3)} turns ${row.turns} context ${row.input + row.cacheWrite + row.cacheRead} out ${row.output} ${Math.round(row.wallMs / 1000)}s${JSON.stringify(tools)}${row.error ? ' ERROR ' + row.error : ''}`);
      resolve(row);
    });
  });
}

(async () => {
  // Conditions interleave per rep so time-of-day and cache effects hit both equally.
  const jobs = [];
  for (let rep = 1; rep <= reps; rep++) for (const task of selected) for (const condition of Object.keys(conditions)) jobs.push(() => run(task, condition, rep));
  const rows = [];
  await Promise.all(Array.from({ length: parallel }, async () => { while (jobs.length) rows.push(await jobs.shift()()); }));
  const median = list => { const s = [...list].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
  const summary = [];
  for (const task of selected) for (const condition of Object.keys(conditions)) {
    const set = rows.filter(r => r.task === task && r.condition === condition);
    summary.push({ task, condition, runs: set.length, score: median(set.map(r => r.score)), cost: median(set.map(r => r.cost || 0)),
      context: median(set.map(r => r.input + r.cacheWrite + r.cacheRead)), output: median(set.map(r => r.output)), turns: median(set.map(r => r.turns || 0)), seconds: median(set.map(r => r.wallMs / 1000)) });
  }
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ repo, model, reps, summary }, null, 2));
  console.table(summary);
  console.log(`Results: ${out}`);
})();
