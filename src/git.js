'use strict';
const { execFile, spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');
// On Windows `git` is a launcher that starts the real git.exe; killing only the launcher (Node's own timeout/abort)
// leaves that git.exe running orphaned, so timeouts and cancels end the whole process tree.
function limit(child, timeout, signal) {
  if (!child?.once) return;
  const stop = reason => {
    if (child.exitCode != null || child.signalCode != null || child.stopped) return;
    child.stopped = reason;
    if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => child.kill());
    else child.kill();
  };
  const timer = setTimeout(stop, timeout, 'timeout'), abort = () => stop('abort');
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  child.once('close', () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); });
}
const stoppedMessage = reason => reason === 'abort' ? 'Git was canceled.' : 'Git timed out. Refresh repository status before retrying.';
const run = (cwd, args, timeout = 15000, extraEnv, signal) => new Promise((resolve, reject) => {
  let child;
  child = execFile('git', ['--no-pager', '--no-optional-locks', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', ...extraEnv }, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
    const stopped = child?.stopped;
    if (error) reject(Object.assign(new Error(error.code === 'ENOENT' ? 'Git is unavailable. Install Git and restart VS Code.' : (stopped || error.killed ? stoppedMessage(stopped) : stderr || error.message).trim()), { code: error.code }));
    else resolve(stdout);
  });
  limit(child, timeout, signal);
});
function readPatch(cwd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['--no-pager', '--no-optional-locks', ...args], {
      cwd, windowsHide:true, stdio:['ignore','pipe','pipe'],
      env:{...process.env, GIT_TERMINAL_PROMPT:'0', GCM_INTERACTIVE:'Never'}
    });
    limit(child, 15000);
    const decoder = new StringDecoder('utf8');
    let patch = '', stderr = '', remaining = 512 * 1024, truncated = false;
    // Drain the full stream so truncation never masks a later Git failure.
    child.stdout.on('data', chunk => {
      const length = Math.min(remaining, chunk.length);
      if (length) patch += decoder.write(chunk.subarray(0, length));
      remaining -= length;
      if (length < chunk.length) truncated = true;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(0, 64 * 1024); });
    child.on('error', error => reject(new Error(error.code === 'ENOENT' ? 'Git is unavailable. Install Git and restart VS Code.' : error.message)));
    child.on('close', (code, signal) => {
      if (code !== 0) reject(new Error(child.stopped || child.killed ? stoppedMessage(child.stopped) : stderr.trim() || `Git diff failed (${signal || code}).`));
      else resolve({patch:patch + (truncated ? '' : decoder.end()), truncated});
    });
  });
}
const indexVersion = async root => createHash('sha256').update(await run(root, ['ls-files', '--stage', '-z'])).digest('hex');
function azureRepositoryUrl(remote) {
  try {
    let host, parts;
    const ssh = remote.match(/^(?:[^@/]+@)?(ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com):v3\/([^\s?#]+)$/i);
    if (ssh) { host = 'dev.azure.com'; parts = ssh[2].split('/'); }
    else {
      const url = new URL(remote);
      if (url.port || url.search || url.hash) return null;
      host = url.hostname.toLowerCase(); parts = url.pathname.replace(/^\//, '').replace(/\/$/, '').split('/');
      if (url.protocol === 'ssh:' && ['ssh.dev.azure.com', 'vs-ssh.visualstudio.com'].includes(host) && parts.shift() === 'v3') host = 'dev.azure.com';
      else if (url.protocol === 'https:' && host === 'dev.azure.com' && parts.length === 4 && parts[2] === '_git') parts.splice(2, 1);
      else if (url.protocol === 'https:' && /^[a-z0-9-]+\.visualstudio\.com$/.test(host)) {
        if (parts[0] === 'DefaultCollection') parts.shift();
        if (parts.length !== 3 || parts[1] !== '_git') return null;
        parts.splice(1, 1); parts.unshift(host.split('.')[0]); host = 'dev.azure.com';
      } else return null;
    }
    if (parts.length !== 3) return null;
    parts = parts.map(part => decodeURIComponent(part));
    if (parts.some(part => !part || part === '.' || part === '..' || /[\\/\x00-\x1f]/.test(part))) return null;
    return `https://${host}/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}/_git/${encodeURIComponent(parts[2])}`;
  } catch { return null; }
}
async function readGitDashboard(cwd, focusRef = '') {
  const root = (await run(cwd, ['rev-parse', '--show-toplevel'])).trim();
  // Each Git spawn costs ~100 ms on Windows, so independent reads share one parallel round.
  const logArgs = revisions => ['log', ...revisions, '--topo-order', '-100', '--format=%H%x00%P%x00%s%x00%an%x00%aI%x00%D'];
  const [branch, status, refs, head, remoteList, trackingCount, version, gitDir, allLog] = await Promise.all([
    run(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => 'Detached HEAD'),
    run(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']),
    run(root, ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(upstream:short)%00%(upstream:remotename)%00%(upstream:remoteref)', 'refs/heads', 'refs/remotes']),
    run(root, ['rev-parse', '--verify', 'HEAD']).then(s => s.trim()).catch(() => ''),
    // Same push URLs as `remote get-url --push --all` (pushInsteadOf applied), for every remote in one call.
    run(root, ['remote', '-v']),
    run(root, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']).then(s => s.trim().split(/\s+/).map(Number)).catch(() => null),
    indexVersion(root),
    run(root, ['rev-parse', '--absolute-git-dir']).then(s => s.trim()),
    // The history walk is the slowest read, so the usual all-branches view starts it with the others instead of in a second round.
    // It fails only without any commit on HEAD; the second round then retries from the listed refs.
    focusRef === '' ? run(root, logArgs(['--all', 'HEAD'])).catch(() => null) : null
  ]);
  // A merge, rebase or cherry-pick that stopped part-way; the view offers Continue and Abort for it.
  const inProgress = name => require('node:fs').existsSync(require('node:path').join(gitDir, name));
  const operation = inProgress('rebase-merge') || inProgress('rebase-apply') ? 'rebase' : inProgress('MERGE_HEAD') ? 'merge' : inProgress('CHERRY_PICK_HEAD') ? 'cherry-pick' : '';
  const branchRefs = refs.trim().split('\n').filter(Boolean).map(line => {
    const [ref, hash, upstream, remote, remoteRef] = line.split('\0');
    return { ref, hash, upstream, remote, remoteRef, name: ref.replace(/^refs\/heads\//, '').replace(/^refs\/remotes\//, 'remotes/') };
  });
  if (typeof focusRef !== 'string' || (focusRef && !branchRefs.some(branch => branch.ref === focusRef))) throw new Error('This branch is no longer available. Show all branches or refresh.');
  const current = branchRefs.find(ref => ref.ref === 'refs/heads/' + branch.trim());
  const remoteLines = remoteList.split('\n').filter(Boolean);
  const remotes = [...new Set(remoteLines.map(line => line.split('\t')[0]))];
  const azureRemotes = remotes.map(name => {
    const urls = remoteLines.filter(line => line.startsWith(name + '\t') && line.endsWith(' (push)')).map(line => line.slice(name.length + 1, -7));
    const url = urls.length === 1 ? azureRepositoryUrl(urls[0]) : null;
    return url ? { name, url } : null;
  }).filter(Boolean);
  const upstream = current?.upstream || '';
  const tracking = head && upstream ? trackingCount : null;
  // focusRef is only passed to Git after it matched a listed ref above.
  const revisions = focusRef ? [focusRef] : ['--all', ...(branch.trim() === 'Detached HEAD' ? ['HEAD'] : [])];
  const changes = parseGitChanges(status);
  const hasHistory = refs.trim() || branch.trim() === 'Detached HEAD';
  const [comparison, log] = await Promise.all([
    head && focusRef ? run(root, ['rev-list', '--left-right', '--count', `HEAD...${focusRef}`]).then(s => s.trim().split(/\s+/).map(Number)) : null,
    allLog ?? (hasHistory ? run(root, logArgs(revisions)) : '')
  ]);
  const commits = log.trimEnd().split('\n').filter(Boolean).map(line => {
    const [hash, parents, subject, author, date, refs] = line.split('\0');
    return { hash, parents: parents.split(' ').filter(Boolean), subject, author, date, refs };
  });
  return { head, operation, remotes, azureRemotes, indexVersion: version, upstream, tracking, comparison, root, branch: branch.trim(), changes, commits, branchRefs, focusRef };
}
function parseGitChanges(status) {
  const changes = [], entries = status.split('\0');
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) continue;
    const code = entry.slice(0, 2), file = entry.slice(3);
    const original = /[RC]/.test(code) ? entries[++i] : '';
    changes.push({ code, file, original });
  }
  return changes;
}
// `--name-status -z` rows: a status token (R and C carry a score, then the original path), then the path.
function parseNameStatus(output) {
  const parts = output.split('\0'), changes = [];
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i][0];
    if (!code) continue;
    const original = code === 'R' || code === 'C' ? parts[++i] : '';
    changes.push({ code, file: parts[++i], original });
  }
  return changes;
}
async function readGitDiff(cwd, selection) {
  const root = (await run(cwd, ['rev-parse', '--show-toplevel'])).trim();
  const { mode, commit, file } = selection;
  if (!['all', 'working', 'staged', 'untracked', 'commit'].includes(mode)) throw new Error('Invalid comparison.');
  if (mode === 'commit' && !/^[a-f0-9]{40,64}$/.test(commit || '')) throw new Error('Invalid commit.');
  const options = ['--no-ext-diff', '--no-textconv', '--no-color'];
  const base = mode === 'commit' ? ['show', '--format=', '--diff-merges=first-parent', ...options, commit] : ['diff', ...options, ...(mode === 'staged' ? ['--cached'] : [])];
  const [status, headLookup] = await Promise.all([
    mode === 'all' ? run(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']) : null,
    mode === 'all' ? run(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(value => value.trim()).catch(error => { if (error.code === 1) return ''; throw error; }) : ''
  ]);
  const changes = status === null ? null : parseGitChanges(status);
  // Every comparison reports a status per file, so new, modified and deleted files stay distinguishable in commits too.
  const listed = changes || (mode === 'untracked'
    ? (await run(root, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean).map(name => ({ code: '??', file: name, original: '' }))
    : parseNameStatus(await run(root, [...base, '--name-status', '-z'])));
  const files = [...new Set(listed.map(change => change.file))];
  if (file !== undefined && !files.includes(file)) throw new Error('This file is no longer in the comparison. Refresh and select it again.');
  const selected = file === undefined ? files[0] : file;
  const change = changes?.findLast(item => item.file === selected);
  const head = change && change.code !== '??' ? headLookup : '';
  const comparison = { files, file: selected || '', changes: listed };
  let patch = '';
  if (selected && (mode === 'untracked' || change?.code === '??' || (!head && change?.code[0] === 'A' && change.code[1] !== 'D'))) {
    const fs = require('node:fs/promises'), path = require('node:path');
    const target = await fs.realpath(path.join(root, selected)), realRoot = await fs.realpath(root);
    const relative = path.relative(realRoot, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Cannot preview a link outside this repository.');
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size > 512 * 1024) patch = 'Preview unavailable: not a regular file or larger than 512 KB.';
    else {
      const buffer = await fs.readFile(target);
      patch = buffer.includes(0) ? 'Binary file: text preview unavailable.' : '@@ New untracked file @@\n' + buffer.toString('utf8').split('\n').map(line => '+' + line).join('\n');
    }
  } else if (selected) {
    const paths = change?.original ? [change.original, selected] : [selected];
    if (change) {
      base.push(head || '--cached');
      if (change.original) base.push('--find-renames');
    }
    return { ...comparison, ...await readPatch(root, [...base, '--patch', '--', ...paths.map(name => `:(literal)${name}`)]) };
  }
  const truncated = patch.length > 512 * 1024;
  return { ...comparison, patch: patch.slice(0, 512 * 1024), truncated };
}
// Per repository: the running operation's promise. Later operations wait their turn, so a background fetch never fails a Pull or Push.
const operations = new Map();
async function lockRepository(root) {
  while (operations.has(root)) await operations.get(root);
  let release;
  operations.set(root, new Promise(resolve => { release = resolve; }));
  return () => { operations.delete(root); release(); };
}
// Network operations the user started may open the credential manager's sign-in window; background reads never prompt.
const interactive = { GCM_INTERACTIVE: 'Auto' };
const commitCount = count => count + (count === 1 ? ' commit' : ' commits');
// Puts the recovery step before Git's own wording for the failures users hit most.
function explainGitFailure(error, action) {
  const text = error.message;
  const blocked = text.split('\n').filter(line => line.startsWith('\t')).map(line => line.trim()).join(', ');
  const dirty = /would be overwritten|cannot (pull with )?rebase: (You have|Your index contains)/i.test(text);
  const hint = dirty ? 'Pull stopped: ' + (/rebase/i.test(text) ? 'rebasing needs a clean working tree' : 'incoming commits change files you edited' + (blocked ? ' (' + blocked + ')' : '')) + '. Nothing was changed. Stash and pull sets your changes aside, pulls, and puts them back.'
    : /Authentication failed|could not read (Username|Password)|Cannot prompt|terminal prompts disabled|Permission denied \(publickey|HTTP 40[13]/i.test(text) ? 'Sign-in to the remote failed. Run "git fetch" once in a terminal to sign in, then retry.'
    : /Could not resolve host|unable to access|Could not read from remote|timed out/i.test(text) ? 'The remote could not be reached. Check your connection or VPN, then retry.'
    : action === 'push' && /rejected|fetch first|non-fast-forward/i.test(text) ? 'Push rejected: the remote has commits you do not have. Pull first, then push.'
    : '';
  return hint ? Object.assign(new Error(/^Pull stopped/.test(hint) ? hint : hint + ' Git said: ' + text.split('\n')[0]), { code: error.code, autostash: dirty }) : error;
}
const unmerged = changes => changes.filter(change => /^(DD|AU|UD|UA|DU|AA|UU)$/.test(change.code));
const files = count => count + (count === 1 ? ' file' : ' files');
async function runGitOperation(cwd, action, expectedHead, expectedBranch, options = {}) {
  if (!['fetch', 'pull', 'push', 'stage', 'unstage', 'commit', 'createPr', 'resolve', 'abort', 'continue'].includes(action)) throw new Error('Invalid Git action.');
  const root = (await run(cwd, ['rev-parse', '--show-toplevel'])).trim();
  const release = await lockRepository(root);
  try {
    const repo = await readGitDashboard(root);
    const network = (args, failing = action) => run(root, args, 120000, interactive).catch(error => { throw explainGitFailure(error, failing); });
    if (action === 'fetch') {
      if (!repo.remotes.length) throw new Error('No remote configured. Add a remote in Git first.');
      await network(['fetch', '--all', '--prune']); return 'Fetch complete. Remote references are updated.';
    }
    // Pull only brings commits in, so a commit made since the last refresh does not block it; the branch must still match.
    if (action !== 'pull' && repo.head !== expectedHead || repo.branch !== expectedBranch) throw new Error('HEAD changed. Refresh and review the current branch before retrying.');
    const branch = repo.branchRefs.find(ref => ref.ref === 'refs/heads/' + repo.branch);
    const push = async () => {
      const ref = 'refs/heads/' + repo.branch;
      if (!branch?.upstream) {
        if (!repo.remotes.includes(options.remote)) throw new Error('No upstream configured. Select a remote to publish this branch.');
        await network(['-c', 'push.followTags=false', '-c', 'remote.' + options.remote + '.mirror=false', 'push', '--no-force', '--set-upstream', '--', options.remote, ref + ':' + ref], 'push');
        return 'Branch published: ' + repo.branch + ' / ' + options.remote + '.';
      }
      if (!repo.remotes.includes(branch.remote) || !branch.remoteRef?.startsWith('refs/heads/')) throw new Error('No remote upstream configured for this branch. Set its upstream in Git first.');
      await network(['-c', 'push.followTags=false', '-c', 'remote.' + branch.remote + '.mirror=false', 'push', '--no-force', '--', branch.remote, ref + ':' + branch.remoteRef], 'push');
      return 'Push complete: ' + repo.branch + ' / ' + branch.upstream + '.';
    };
    if (action === 'resolve') {
      const change = unmerged(repo.changes).find(change => change.file === options.file);
      if (!change || !['mine', 'incoming'].includes(options.side)) throw new Error('This file is no longer in conflict. Refresh and review it.');
      // Git's "ours" is the branch being built on: your side in a merge, but the incoming side in a rebase or when a stash is put back.
      const mineIsOurs = repo.operation === 'merge' || repo.operation === 'cherry-pick';
      const target = ':(literal)' + change.file;
      const kept = await run(root, ['checkout', (options.side === 'mine') === mineIsOurs ? '--ours' : '--theirs', '--', target])
        .then(() => true, error => { if (/does not have (our|their) version/.test(error.message)) return false; throw error; });
      await run(root, kept ? ['add', '--', target] : ['rm', '--quiet', '--force', '--', target]);
      return change.file + (options.side === 'mine' ? ': kept your version' : ': took the incoming version') + (kept ? '.' : ', which deletes the file.');
    }
    if (action === 'abort' || action === 'continue') {
      if (!repo.operation) throw new Error('No merge or rebase is in progress.');
      const name = repo.operation[0].toUpperCase() + repo.operation.slice(1);
      if (action === 'abort') { await run(root, [repo.operation, '--abort'], 120000); return name + ' aborted. The branch is back where it was.'; }
      const left = unmerged(repo.changes).length;
      if (left) throw new Error('Resolve the ' + files(left) + ' still in conflict first.');
      try { await run(root, repo.operation === 'merge' ? ['commit', '--no-edit'] : ['-c', 'core.editor=true', repo.operation, '--continue'], 120000); }
      catch (error) {
        // A rebase replays one commit at a time, so the next one can stop on its own conflicts.
        const next = await readGitDashboard(root);
        if (!next.operation || !unmerged(next.changes).length) throw error;
        return 'The next commit conflicts too: ' + files(unmerged(next.changes).length) + '. Resolve and continue again.';
      }
      return name + ' complete.';
    }
    if (['stage', 'unstage', 'commit'].includes(action)) {
      if (options.indexVersion !== repo.indexVersion) throw new Error('Staged changes changed. Refresh and review them before retrying.');
      if (action === 'commit') {
        if (repo.branch === 'Detached HEAD') throw new Error('Check out a branch before committing.');
        if (typeof options.message !== 'string' || !options.message.trim() || options.message.length > 10000 || options.message.includes('\0')) throw new Error('Enter a commit message of 1 to 10,000 characters.');
        if ((await run(root, ['diff', '--name-only', '--diff-filter=U'])).trim()) throw new Error('Resolve and stage all conflicts before committing.');
        if (options.all === true) await run(root, ['add', '--all']);
        if (!(await run(root, ['diff', '--cached', '--name-only'])).trim()) throw new Error('Stage at least one change before committing.');
        await run(root, ['commit', '-m', options.message.trim()], 120000);
        const done = options.all === true ? 'Commit complete. All changes were committed.' : 'Commit complete. Only staged changes were committed.';
        if (options.push !== true) return done;
        // The commit already exists, so a failed push is reported without failing the commit.
        return push().then(pushed => 'Commit complete. ' + pushed, error => done + ' Push failed: ' + error.message);
      }
      if (!Array.isArray(options.files) || !options.files.length || options.files.length > 10000 || options.files.some(file => typeof file !== 'string')) throw new Error('Select changed files before staging or unstaging.');
      const paths = new Set();
      for (const file of options.files) {
        const change = repo.changes.find(change => change.file === file);
        const eligible = change && (action === 'stage' ? change.code[1] !== ' ' : ![' ', '?'].includes(change.code[0]));
        if (!eligible) throw new Error('Selected files changed. Refresh and select them again.');
        paths.add(file);
        if (change.original && (action === 'unstage' && change.code[0] === 'R' || action === 'stage' && change.code[1] === 'R')) paths.add(change.original);
      }
      const args = action === 'stage' ? ['add', '--all'] : repo.head ? ['reset', '-q', 'HEAD'] : ['rm', '--cached', '--force', '--quiet'];
      await run(root, [...args, '--', ...[...paths].map(file => ':(literal)' + file)]);
      return action === 'stage' ? 'Selected changes staged.' : 'Selected changes unstaged. Working files are preserved.';
    }
    if (!repo.head || repo.branch === 'Detached HEAD') throw new Error('Check out a branch with a commit before pulling, pushing or creating a PR.');
    if (action === 'createPr') {
      const remote = repo.azureRemotes.find(remote => remote.name === options.remote);
      if (!remote) throw new Error('Select an Azure DevOps Services remote.');
      const source = branch?.remote === remote.name ? branch.remoteRef?.replace(/^refs\/heads\//, '') : repo.branch;
      const published = repo.branchRefs.find(ref => ref.ref === 'refs/remotes/' + remote.name + '/' + source);
      if (!published || (await run(root, ['rev-list', '--count', published.hash + '..' + repo.head])).trim() !== '0') throw new Error('Push this branch to the selected Azure remote before creating a PR.');
      return { url: remote.url + '/pullrequestcreate?sourceRef=' + encodeURIComponent(source) };
    }
    if (action === 'push') return await push();
    if (!branch?.upstream || !repo.remotes.includes(branch.remote) || !branch.remoteRef?.startsWith('refs/heads/')) throw new Error('No remote upstream configured for this branch. Set its upstream in Git first.');
    if (repo.operation || unmerged(repo.changes).length) throw new Error('Finish or abort the ' + (repo.operation || 'conflict resolution') + ' in progress before pulling.');
    let paused = '';
    const pull = async () => {
      await network(['fetch', '--', branch.remote]);
      const [ahead, behind] = (await run(root, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'])).trim().split(/\s+/).map(Number);
      if (!behind) return 'Already up to date with ' + branch.upstream + '.';
      // Local edits stay in place: Git itself refuses, before changing anything, when an incoming commit touches an edited file.
      if (!ahead) {
        await run(root, ['merge', '--ff-only', '@{upstream}'], 120000).catch(error => { throw explainGitFailure(error, action); });
        return 'Pull complete: ' + commitCount(behind) + ' from ' + branch.upstream + '.';
      }
      // Diverged: follow the user's pull.rebase setting, otherwise merge as plain "git pull" does.
      const mode = (await run(root, ['config', '--get', 'pull.rebase']).catch(() => '')).trim();
      const rebase = !!mode && mode !== 'false';
      try { await run(root, rebase ? ['rebase', ...(mode === 'merges' ? ['--rebase-merges'] : []), '@{upstream}'] : ['merge', '--no-edit', '@{upstream}'], 120000); }
      catch (error) {
        // Conflicts leave the merge or rebase open; the view lists the files with Continue and Abort.
        const stopped = await readGitDashboard(root);
        if (!stopped.operation) throw explainGitFailure(error, action);
        paused = stopped.operation;
        return 'Pull paused: ' + files(unmerged(stopped.changes).length) + ' in conflict. Resolve them under Local changes, then Continue. Abort returns the branch to where it was.';
      }
      return 'Pull complete: ' + commitCount(behind) + ' from ' + branch.upstream + (rebase ? ' (your ' + commitCount(ahead) + ' rebased on top).' : ' merged with your ' + commitCount(ahead) + '.');
    };
    if (options.autostash !== true || !repo.changes.length) return await pull();
    // Stash and pull: local changes step aside for the pull and come back afterwards; any failure puts them back first.
    const restore = () => run(root, ['stash', 'pop', '--index']).catch(() => run(root, ['stash', 'pop']));
    await run(root, ['stash', 'push', '--include-untracked', '--message', 'Chat Atlas: before pull']);
    let message;
    try { message = await pull(); }
    catch (error) { await restore(); throw error; }
    if (paused) {
      await run(root, [paused, '--abort']); await restore();
      throw new Error('Pull stopped: your commits and the incoming ones conflict. Commit your local changes first, then pull again to resolve the conflicts here. Nothing was changed.');
    }
    return restore().then(() => message + ' Your local changes are back in place.',
      () => message + ' Putting your local changes back hit conflicts: resolve them under Local changes. They also remain in the stash "Chat Atlas: before pull".');
  } finally { release(); }
}
const readOnlyGit = (cwd, args, signal) => run(cwd, ['-c', 'core.fsmonitor=false', ...args], 15000, { GIT_NO_LAZY_FETCH: '1' }, signal);
async function engineeringStatus(root, signal) {
  const keys = await readOnlyGit(root, ['config', '--null', '--name-only', '--get-regexp', '^filter[.].*[.](clean|process|required)$'], signal)
    .catch(error => { if (error.code === 1) return ''; throw error; });
  const overrides = [...new Set(keys.split('\0').filter(Boolean))].flatMap(key => ['-c', key + (key.endsWith('.required') ? '=false' : '=')]);
  return readOnlyGit(root, [...overrides, '-c', 'status.submoduleSummary=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all'], signal);
}
async function readEngineeringGit(cwd, signal) {
  let root;
  try { root = (await readOnlyGit(cwd, ['rev-parse', '--show-toplevel'], signal)).trimEnd(); }
  catch (error) {
    if (/not a git repository/i.test(error.message)) return null;
    throw error;
  }
  const [commonDir, worktree, branch, log, status] = await Promise.all([
    readOnlyGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'], signal),
    readOnlyGit(root, ['rev-parse', '--absolute-git-dir'], signal),
    readOnlyGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'], signal).catch(() => 'Detached HEAD'),
    readOnlyGit(root, ['log', '-1', '--no-show-signature', '--format=%H%x00%aI%x00%s'], signal).catch(() => ''),
    engineeringStatus(root, signal)
  ]);
  const [head, date, subject] = log.trimEnd().split('\0');
  const records = status.split('\0');
  const counts = { staged: 0, unstaged: 0, untracked: 0 };
  for (let i = 0; i < records.length && records[i]; i++) {
    const code = records[i].slice(0, 2);
    if (code === '??') counts.untracked++;
    else {
      if (code[0] !== ' ') counts.staged++;
      if (code[1] !== ' ') counts.unstaged++;
    }
    if (/[RC]/.test(code)) i++;
  }
  return { root, commonDir: commonDir.trimEnd(), worktree: worktree.trimEnd(), branch: branch.trim(), head, date, subject, counts,
    statusFingerprint: createHash('sha256').update(status).digest('hex') };
}
// One porcelain code per changed file, as the Git view lists them, so the sidebar can count new/modified/deleted. null when not a repository.
// A folder inside a huge repository (e.g. one at the user's home) makes every status walk the whole tree;
// after one timeout or overflow it is skipped for 30 minutes instead of rescanned every refresh.
const slowStatus = new Map();
async function readGitStatusCodes(cwd, now = Date.now()) {
  if (slowStatus.get(cwd) > now) return null;
  const status = await run(cwd, ['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignore-submodules=all'], 5000, { GIT_NO_LAZY_FETCH: '1' }).catch(error => {
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || /timed out/i.test(error.message)) slowStatus.set(cwd, now + 1800000);
    return null;
  });
  return status === null ? null : parseGitChanges(status).map(change => change.code);
}
// Checked-out branch for the sidebar: its short name, or `detached <short hash>`; '' without a commit or repository.
async function readCurrentBranch(cwd) {
  const branch = await readOnlyGit(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']).catch(() => '');
  if (branch.trim()) return branch.trim();
  const head = await readOnlyGit(cwd, ['rev-parse', '--short', 'HEAD']).catch(() => '');
  return head.trim() ? `detached ${head.trim()}` : '';
}
// Commits on the remote main branch (origin/HEAD, else main or master) that HEAD lacks. Fetching only updates remote-tracking refs. null without a remote main.
async function readBehindMain(cwd, fetch) {
  try {
    const root = (await run(cwd, ['rev-parse', '--show-toplevel'])).trim();
    const remotes = (await run(root, ['remote'])).split(/\r?\n/).filter(Boolean);
    const remote = remotes.includes('origin') ? 'origin' : remotes[0];
    if (!remote) return null;
    // Holds the repository lock so a Pull or Push started meanwhile waits instead of racing on remote refs.
    if (fetch && !operations.has(root)) {
      const release = await lockRepository(root);
      try { await run(root, ['fetch', '--quiet', '--no-tags', '--', remote], 60000).catch(() => {}); } finally { release(); }
    }
    let base = (await run(root, ['symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`]).catch(() => '')).trim();
    for (const name of base ? [] : ['main', 'master']) {
      if (await run(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${name}`]).then(() => true, () => false)) { base = `${remote}/${name}`; break; }
    }
    if (!base) return null;
    const [count, hash] = await Promise.all([run(root, ['rev-list', '--count', `HEAD..refs/remotes/${base}`]), run(root, ['rev-parse', `refs/remotes/${base}`])]);
    return { base, behind: Number(count.trim()), hash: hash.trim() };
  } catch { return null; }
}
module.exports = { readGitDashboard, readGitDiff, runGitOperation, azureRepositoryUrl, readEngineeringGit, readOnlyGit, readGitStatusCodes, readCurrentBranch, readBehindMain };
