'use strict';
const path = require('node:path');
const HTML_EDITOR = 'chatAtlas.rendered', MARKDOWN_EDITOR = 'vscode.markdown.preview.editor';
// Files that open rendered while the feature is on. Markdown uses VS Code's own preview editor; HTML has none, so Chat Atlas provides it.
const associations = { '*.html': HTML_EDITOR, '*.htm': HTML_EDITOR, '*.md': MARKDOWN_EDITOR };
// VS Code styles bare webview pages with editor colors; these restore what a browser shows. The page's own styles come later and win.
const browserDefaults = '<style>html{background:#fff}body{color:#000;font-family:serif;font-size:16px;margin:8px;padding:0}</style>';
// A webview cannot follow links itself, so clicks are handed to the extension: local pages load in the same tab, web links open in the browser.
const linkBridge = '<script>(()=>{const api=acquireVsCodeApi();addEventListener("click",e=>{const a=e.target.closest&&e.target.closest("a[href]");const href=a&&a.getAttribute("href");if(!href||href[0]==="#"||e.defaultPrevented)return;e.preventDefault();api.postMessage({href});});})();</script>';
// Relative stylesheets, scripts and images resolve against the file's own folder inside the webview.
function withBase(html, base) {
  const head = `<base href="${base.replace(/\/?$/, '/')}">${browserDefaults}${linkBridge}`;
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, match => match + head) : head + html;
}
// A newly opened HTML or Markdown text tab stays as text only when the user asked for text with Reopen Editor With,
// seen as the rendered tab closing just before or still being open. Everything else is shown rendered.
const keepsText = ({ sinceRenderedClosed, renderedOpen }) => sinceRenderedClosed < 2000 || renderedOpen;
function registerRendered(vscode, context) {
  const provider = {
    openCustomDocument: uri => ({ uri, dispose() {} }),
    async resolveCustomEditor(document, panel) {
      let current = document.uri, watcher;
      const show = async uri => {
        current = uri; watcher?.dispose();
        const folder = vscode.Uri.joinPath(uri, '..');
        // Pages may load assets from their own folder and the open workspace, nothing else on disk.
        panel.webview.options = { enableScripts: true, localResourceRoots: [folder, ...(vscode.workspace.workspaceFolders || []).map(item => item.uri)] };
        const render = async () => {
          try { panel.webview.html = withBase(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'), panel.webview.asWebviewUri(folder).toString()); }
          catch { panel.webview.html = browserDefaults + '<p>This file could not be read. It may have been moved or deleted.</p>'; }
        };
        // An agent rewriting the file refreshes the open tab.
        watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, path.basename(uri.fsPath)));
        watcher.onDidChange(render); watcher.onDidCreate(render);
        await render();
      };
      panel.webview.onDidReceiveMessage(async message => {
        const href = message?.href;
        if (typeof href !== 'string') return;
        if (/^https?:/i.test(href)) { await vscode.env.openExternal(vscode.Uri.parse(href)); return; }
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return;
        let target;
        try { target = vscode.Uri.joinPath(current, '..', decodeURIComponent(href.split(/[?#]/)[0])); await vscode.workspace.fs.stat(target); } catch { return; }
        // shortcut: a link's #section is dropped when moving to another page; add scrolling to it if pages rely on that.
        if (/\.html?$/i.test(target.path)) await show(target); else await vscode.commands.executeCommand('vscode.open', target);
      });
      panel.onDidDispose(() => watcher?.dispose());
      await show(document.uri);
    }
  };
  const read = () => {
    const value = vscode.workspace.getConfiguration('workbench').get('editorAssociations');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  };
  const enabled = () => { const current = read(); return Object.entries(associations).every(([pattern, editor]) => current[pattern] === editor); };
  // Only this feature's own entries are added or removed; other editor associations stay as they are.
  async function setEnabled(on) {
    const next = { ...read() };
    for (const [pattern, editor] of Object.entries(associations)) {
      if (on) next[pattern] = editor; else if (next[pattern] === editor) delete next[pattern];
    }
    await vscode.workspace.getConfiguration('workbench').update('editorAssociations', next, vscode.ConfigurationTarget.Global);
  }
  const open = uri => {
    uri ||= vscode.window.activeTextEditor?.document.uri;
    return uri && vscode.commands.executeCommand('vscode.openWith', uri, /\.html?$/i.test(uri.path) ? HTML_EDITOR : MARKDOWN_EDITOR);
  };
  // On by default: the associations are written once; turning the feature off afterwards is remembered because this never runs again.
  if (!context.globalState.get('renderedFilesDefaulted')) void setEnabled(true).then(() => context.globalState.update('renderedFilesDefaulted', true), () => {});
  // Chat panels, search results and links open files as plain text, which skips the association, so every freshly opened HTML or Markdown text tab is swapped for the rendered page.
  const editorFor = uri => /\.html?$/i.test(uri.path) ? HTML_EDITOR : MARKDOWN_EDITOR;
  const isRendered = tab => tab.input instanceof vscode.TabInputCustom && [HTML_EDITOR, MARKDOWN_EDITOR].includes(tab.input.viewType);
  const closedAt = new Map();
  const swap = vscode.window.tabGroups?.onDidChangeTabs?.(async event => {
    for (const tab of event.closed) if (isRendered(tab)) closedAt.set(tab.input.uri.toString(), Date.now());
    for (const tab of event.opened) {
      const uri = tab.input instanceof vscode.TabInputText && tab.input.uri;
      if (!uri || uri.scheme !== 'file' || !/\.(html?|md)$/i.test(uri.path) || !enabled()) continue;
      const key = uri.toString();
      const renderedOpen = vscode.window.tabGroups.all.some(group => group.tabs.some(item => isRendered(item) && item.input.uri.toString() === key));
      if (!keepsText({ sinceRenderedClosed: Date.now() - (closedAt.get(key) || 0), renderedOpen })) {
        try { await vscode.commands.executeCommand('vscode.openWith', uri, editorFor(uri), tab.group.viewColumn); await vscode.window.tabGroups.close(tab); }
        catch { /* The text tab was already replaced or closed. */ }
      }
    }
  });
  if (swap) context.subscriptions.push(swap);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(HTML_EDITOR, provider, { supportsMultipleEditorsPerDocument: true, webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('chatAtlas.openRendered', open));
  // For callers that need the source itself, such as resolving a conflict: marks the file as a deliberate text open so it is not swapped.
  const openText = uri => { closedAt.set(uri.toString(), Date.now()); return vscode.commands.executeCommand('vscode.openWith', uri, 'default'); };
  return { enabled, setEnabled, openText };
}
module.exports = { registerRendered, withBase, keepsText };
