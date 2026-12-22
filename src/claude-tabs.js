'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const { UUID } = require('./core');
const { canonicalProjectPath } = require('../media/projects');

const scope = new AsyncLocalStorage();
let queue = Promise.resolve();
const verified = new Map();
// shortcut: private Claude panel construction; replace with an official cwd argument when available.
// Builds checked by hand. Newer builds are accepted by the shape of their code, see panelDirectoryCode.
const supportedHashes = {
  '2.1.323': 'cdc6cc5caf6a677dffe798c3805266a9e0612d0fe722b240a87bc9ce5e20060e',
  '2.1.325': '1f94855dd66098c4ef63cc54b20f14fc08483c7a766249cb16500a3f5bbff12f',
  '2.1.326': '0e3b4f5b76cc0ff00f99175410881f73cb146ecf37687807851d51141eb9f9c7',
  '2.1.327': 'ad50c87a7f56bc35777d24051cf9316961dac6ea7a986eb2e6f01e635bc6e775',
  '2.1.328': 'b8b324836541e5315a86fe0da5600404846819d08f32066d531c472f391bd653',
  '2.1.329': '52b02f9e956efe2a696ba61d0b80cd7305aa7b929e7c5e0f4bb606bd4853ecec',
  '2.1.330': 'd7d997a0dfd6634830268bb34f6292466f9a0d5a62e4c6f4d3302c3854c59089',
  '2.1.332': '29af37a51d50eb222d35ee7dd1485aec2508d30eb1dcd71b30c8cf488d4481d9',
  '2.1.334': '423d64f359f556fb8970754c869605b717029f0528be6b35f713a7e195f79125'
};

// The bridge works only while setupPanel resolves its own directory: folders()[0] or home, through one realpathSync call.
// Returns that code, or null when a Claude update changed any part of it.
function panelDirectoryCode(source) {
  const helper = (name, pattern) => {
    const at = source.indexOf(`function ${name}(`);
    return at < 0 ? null : source.slice(at, at + 400).match(pattern);
  };
  const start = source.search(/\}setupPanel\([^)]*\)\{/);
  if (start < 0 || !/"claude-vscode\.editor\.open",async\(/.test(source)) return null;
  const setup = source.slice(start, start + 2000).match(/([\w$]+)=([\w$]+)\(\)\.map\(\(([\w$]+)\)=>\3\.uri\.fsPath\),([\w$]+)=([\w$]+)\(\1\)[,;].*?=new [\w$]+\(this\.context,([\w$]+),/s);
  if (!setup || setup[4] !== setup[6]) return null;
  const folders = helper(setup[2], /^function [\w$]+\(\)\{return\(([\w$]+)\.workspace\.workspaceFolders\?\?\[\]\)\.filter\(([\w$]+)\)\}/);
  const filter = folders && helper(folders[2], /^function [\w$]+\(e\)\{return e\.uri\.scheme==="file"\|\|e\.uri\.scheme==="vscode-remote"&&([\w$]+)\.env\.remoteName!==void 0\}/);
  const directory = helper(setup[5], /^function [\w$]+\(e\)\{return ([\w$]+)\(e\[0\]\|\|([\w$]+)\.homedir\(\)\)\}/);
  const canonical = directory && helper(directory[1], /^function [\w$]+\(e\)\{let t=e;try\{t=([\w$]+)\.realpathSync\(e\)\}catch\{\}return process\.platform==="darwin"\?t\.normalize\("NFC"\):t\}/);
  if (!filter || filter[1] !== folders[1] || !canonical) return null;
  return { helpers: [folders[0], filter[0], directory[0], canonical[0]].join(';'), directory: `${setup[5]}(${setup[2]}().map((x)=>x.uri.fsPath))`,
    vscode: folders[1], os: directory[2], fs: canonical[1] };
}

function openClaudeProjectTab(vscode, extension, cwd, sessionId) {
  const operation = queue.then(async () => {
    if (sessionId !== undefined && !UUID.test(sessionId)) throw new Error('Invalid session identifier.');
    if (vscode.workspace.isTrusted === false) throw new Error('Trust this workspace before opening Claude.');
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('Claude requires an existing absolute project directory.');
    const target = await fs.promises.realpath(cwd);
    if (!(await fs.promises.stat(target)).isDirectory()) throw new Error('The Claude project path must be a directory.');
    const first = vscode.workspace.workspaceFolders?.[0];
    if (first && first.uri.scheme !== 'file') throw new Error('Claude project tabs currently require a local Windows workspace.');
    const source = await fs.promises.realpath(path.join(extension.extensionPath, 'extension.js'));
    if (!verified.has(source)) {
      const bundle = await fs.promises.readFile(source);
      const known = createHash('sha256').update(bundle).digest('hex') === supportedHashes[extension.packageJSON.version];
      if (process.platform !== 'win32' || (!known && !panelDirectoryCode(bundle.toString()))) {
        throw new Error(`Cross-project Claude tabs need a compatibility update for Claude ${extension.packageJSON.version} on ${process.platform}. No chat or workspace was changed.`);
      }
      verified.set(source, true);
    }
    await extension.activate();
    if (!(await vscode.commands.getCommands(true)).includes('claude-vscode.editor.open')) throw new Error('Claude editor command is unavailable.');
    const root = canonicalProjectPath(first?.uri.fsPath || os.homedir());
    const original = fs.realpathSync;
    const token = {};
    let intercepted = false;
    function bridge(value, ...args) {
      if (scope.getStore() === token && typeof value === 'string' && canonicalProjectPath(value) === root) {
        const stack = new Error().stack || '';
        if (stack.toLowerCase().includes(`.setuppanel (${source.toLowerCase()}:`)) {
          intercepted = true;
          fs.realpathSync = original;
          return original.call(fs, target, ...args);
        }
      }
      return original.call(fs, value, ...args);
    }
    Object.assign(bridge, original);
    const groups = vscode.window.tabGroups;
    const sideGroup = groups.all.find(group => group !== groups.activeTabGroup &&
      group.tabs.some(tab => tab.input?.viewType === 'mainThreadWebview-claudeVSCodePanel'));
    fs.realpathSync = bridge;
    try {
      // An explicit column keeps panel construction synchronous; other sessions retain their own cwd.
      await scope.run(token, () => vscode.commands.executeCommand('claude-vscode.editor.open', sessionId, undefined,
        sideGroup?.viewColumn ?? vscode.ViewColumn.Beside, undefined, true));
      if (!intercepted && sessionId === undefined) throw new Error('Claude did not create a project tab. Close the unused tab, if any, and try again.');
    } finally {
      if (fs.realpathSync === bridge) fs.realpathSync = original;
    }
  });
  queue = operation.catch(() => {});
  return operation;
}

module.exports = { openClaudeProjectTab, panelDirectoryCode };
