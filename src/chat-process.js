'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');

// Claude Code keeps one <pid>.json per live process, with its session id, start time and idle or busy status.
async function claudeProcesses(claudeHome, sessionId) {
  const folder = path.join(claudeHome, 'sessions');
  const names = (await fs.readdir(folder).catch(() => [])).filter(name => /^\d+\.json$/.test(name));
  const entries = await Promise.all(names.map(name => fs.readFile(path.join(folder, name), 'utf8').then(JSON.parse).catch(() => null)));
  return entries.filter(entry => entry?.sessionId === sessionId && Number.isInteger(entry.pid) && entry.pid > 0);
}
// A crashed process leaves its file behind and the system can reuse its id, so the process must prove it is the recorded one.
function endClaudeProcess({ pid, procStart }) {
  const run = (file, args) => new Promise(resolve => execFile(file, args, { timeout: 60000, windowsHide: true }, (error, stdout) => resolve(error ? '' : String(stdout))));
  if (process.platform === 'win32') {
    if (!/^\d+$/.test(procStart || '')) return Promise.resolve();
    return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p -and $p.StartTime.ToFileTimeUtc() -eq ${procStart}) { Stop-Process -InputObject $p -Force }`]);
  }
  return run('ps', ['-p', String(pid), '-o', 'command=']).then(command => { if (/claude/i.test(command)) try { process.kill(pid); } catch { /* It has already ended. */ } });
}
module.exports = { claudeProcesses, endClaudeProcess };
