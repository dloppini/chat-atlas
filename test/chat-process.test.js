'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { claudeProcesses, endClaudeProcess } = require('../src/chat-process');

test('Live Claude processes are found by session id, ignoring unreadable and unrelated files', async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-process-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  assert.deepEqual(await claudeProcesses(home, 'a'), []);
  await fs.mkdir(path.join(home, 'sessions'));
  const write = (name, value) => fs.writeFile(path.join(home, 'sessions', name), value);
  await write('11.json', JSON.stringify({ pid: 11, sessionId: 'a', status: 'idle' }));
  await write('12.json', JSON.stringify({ pid: 12, sessionId: 'b' }));
  await write('13.json', '{"pid":13,"sess');
  await write('11.abc.key', '{}');
  assert.deepEqual((await claudeProcesses(home, 'a')).map(entry => entry.pid), [11]);
});
test('A process ends only when its start time matches the recorded one', { skip: process.platform !== 'win32' }, async t => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => child.kill());
  const procStart = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${child.pid}).StartTime.ToFileTimeUtc()`]).toString().trim();
  const exited = new Promise(resolve => child.once('exit', resolve));
  await endClaudeProcess({ pid: child.pid, procStart: String(BigInt(procStart) - 1n) });
  assert.equal(child.exitCode, null);
  assert.doesNotThrow(() => process.kill(child.pid, 0));
  await endClaudeProcess({ pid: child.pid, procStart });
  await exited;
});
