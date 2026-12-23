'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const zlib = require('node:zlib');
const path = require('node:path');
const { classify, parseSession, reconcile, SessionIndex, sample, publicSessions, passages } = require('../src/core');
const { openNativeSession, openNewProjectChat } = require('../src/providers');
const { usagePrice, usageCost, formatTokens, activityAge, canonicalProjectPath, originalProjectKey, projectGroupKey, projectCatalog, linkProjectFolder, remapProjectKeys, effectiveSubfolder, groupSubfolders, groupProjects, resolveProjectSelection, orderedProjects, moveProject } = require('../media/projects');
const id = '12345678-1234-1234-1234-123456789abc';
const meta = { type: 'session_meta', payload: { id, cwd: 'C:/Code/example', timestamp: '2026-10-01T12:00:00Z' } };
const prompt = text => ({ type: 'response_item', timestamp: '2026-10-01T12:01:00Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
const answer = text => ({ ...prompt(text), payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] } });
const toolCall = workdir => ({ type: 'response_item', payload: { type: 'function_call', arguments: JSON.stringify({ workdir }) } });
const stat = { birthtimeMs: 1, mtimeMs: 1791000000000, size: 1000 };
test('Search index includes older messages and text beyond the detail truncation for both providers', () => {
  for (const provider of ['codex', 'claude']) {
    const records = [meta, prompt('Opening request'), answer('x'.repeat(13000) + ' HiddenNeedle'), ...Array.from({ length: 15 }, (_, i) => prompt(`Follow up ${i}`))];
    const input = provider === 'codex' ? records : records.slice(1).map(r => ({ type: r.payload.role, sessionId: id, message: { content: r.payload.content } }));
    const session = parseSession(provider, `${id}.jsonl`, input, stat);
    assert.ok(session.searchText.toLowerCase().includes('hiddenneedle'));
    assert.ok(session.searchText.toLowerCase().includes('opening request'));
    assert.ok(!session.messages.some(m => m.text.includes('HiddenNeedle')));
    const published = publicSessions([session], reconcile([session], {}))[0];
    assert.equal(published.searchText, session.searchText);
    assert.equal(published.messages, undefined);
  }
});
test('Search includes Codex event-only prompts and replies', () => {
  const event = (type, message) => ({ type: 'event_msg', payload: { type, message } });
  const records = [meta, prompt('Opening'), event('user_message', 'Opening'), event('user_message', 'Rare prompt'), event('agent_message', 'Rare reply')];
  const session = parseSession('codex', id + '.jsonl', records, stat);
  assert.equal(session.searchText, 'Opening\nRare prompt\nRare reply');
});
test('The preview is the last message even when only tool output follows it, and live checks update it', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-last-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, `${id}.jsonl`);
  const padding = { type: 'tool-output', value: 'x'.repeat(280000) };
  await fs.writeFile(file, [meta, prompt('Opening request'), padding, answer('Last words'), padding].map(JSON.stringify).join('\n') + '\n');
  const index = new SessionIndex();
  const session = await index.readSession('codex', file, await fs.stat(file));
  assert.equal(session.preview, 'Last words');
  await fs.appendFile(file, JSON.stringify(answer('Newer words')) + '\n');
  const [live] = await index.refreshActivity([session]);
  assert.equal(live.preview, 'Newer words');
});
test('Compressed Codex transcripts are listed and read like plain ones', { skip: !zlib.zstdCompressSync }, async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-zst-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const sessions = path.join(dir, 'sessions'), plain = path.join(dir, `${id}.jsonl`), file = path.join(sessions, `${id}.jsonl.zst`);
  await fs.mkdir(sessions);
  const time = new Date('2026-11-09T12:00:00Z');
  for (const filler of [10, 280000]) {
    const padding = { type: 'tool-output', value: 'x'.repeat(filler) };
    const text = [meta, prompt('Opening request'), padding, answer('MiddleOnlyNeedle'), padding, answer('Latest reply')].map(JSON.stringify).join('\n') + '\n';
    await fs.writeFile(plain, text); await fs.writeFile(file, zlib.zstdCompressSync(text));
    await fs.utimes(plain, time, time); await fs.utimes(file, time, time);
    const index = new SessionIndex(), options = { codexHome: dir, claudeHome: path.join(dir, 'absent') };
    const quick = await index.scan({ ...options, quick: true });
    assert.equal(quick.sessions[0]?.title, 'Opening request');
    const { sessions: [session], errors } = await index.scan(options);
    const { file: _plain, ...expected } = await new SessionIndex().readSession('codex', plain, await fs.stat(plain));
    const { file: found, ...actual } = session;
    assert.equal(found, file); assert.deepEqual(errors, []); assert.deepEqual(actual, expected);
    assert.equal((await passages(session, 'MiddleOnlyNeedle')).length, 1);
  }
  await fs.writeFile(file, 'not zstd');
  assert.match((await new SessionIndex().scan({ codexHome: dir, claudeHome: path.join(dir, 'absent') })).errors[0], /1 conversation files could not be read/);
});
test('Search reads the omitted middle of large transcripts, caches it and updates after append', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-search-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, `${id}.jsonl`);
  const padding = { type: 'tool-output', value: 'x'.repeat(280000) };
  await fs.writeFile(file, [meta, prompt('Opening request'), padding, answer('MiddleOnlyNeedle'), padding, answer('Latest reply')].map(JSON.stringify).join('\n') + '\n');
  const index = new SessionIndex();
  const first = await index.readSession('codex', file, await fs.stat(file));
  assert.equal(first.sampled, true);
  assert.ok(first.searchText.toLowerCase().includes('middleonlyneedle'));
  assert.ok(!first.messages.some(m => m.text.includes('MiddleOnlyNeedle')));
  assert.equal(await index.readSession('codex', file, await fs.stat(file)), first);
  await fs.appendFile(file, JSON.stringify(prompt('AppendedNeedle')) + '\n');
  const next = await index.readSession('codex', file, await fs.stat(file));
  assert.ok(next.searchText.toLowerCase().includes('middleonlyneedle'));
  assert.ok(next.searchText.toLowerCase().includes('appendedneedle'));
  // Appends are indexed incrementally: a half-written line waits for its newline, and usage is not counted twice.
  const usage = { type: 'event_msg', timestamp: '2026-10-01T12:05:00Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } } } };
  const line = JSON.stringify(prompt('SplitNeedle'));
  await fs.appendFile(file, JSON.stringify(usage) + '\n' + line.slice(0, 20));
  const partial = await index.readSession('codex', file, await fs.stat(file));
  assert.ok(!partial.searchText.toLowerCase().includes('splitneedle'));
  await fs.appendFile(file, line.slice(20) + '\n');
  const done = await index.readSession('codex', file, await fs.stat(file));
  const fresh = await new SessionIndex().readSession('codex', file, await fs.stat(file));
  assert.ok(done.searchText.toLowerCase().includes('splitneedle'));
  assert.equal(done.searchText, fresh.searchText);
  assert.deepEqual(done.usage, fresh.usage);
  assert.equal(done.usage.days[0].output, 5);
});
test('Manual project sorting survives alphabetical mode and appends new projects without losing saved order', () => {
  const groups = groupProjects([{ project: 'Zulu', cwd: '/z' }, { project: 'Alpha', cwd: '/a' }, { project: 'Beta', cwd: '/b' }]);
  const keys = (mode, order) => orderedProjects(groups, mode, order).map(([key]) => key);
  // The newest chat decides the order in 'recent'; a project without chats comes last, then by name.
  const recent = orderedProjects([['b', { name: 'Beta', latest: 5 }], ['a', { name: 'Alpha', latest: 9 }], ['e', { name: 'Empty' }], ['c', { name: 'Cora', latest: 9 }]], 'recent').map(([key]) => key);
  assert.deepEqual(recent, ['a', 'c', 'b', 'e']);
  const order = ['path:/z', 'path:/a'];
  assert.deepEqual(keys('manual', order), ['path:/z', 'path:/a', 'path:/b']);
  assert.deepEqual(keys('alphabetical', order), ['path:/a', 'path:/b', 'path:/z']);
  assert.deepEqual(order, ['path:/z', 'path:/a']);
  const moved = moveProject(keys('manual', order), 'path:/b', 'path:/z');
  assert.deepEqual(moved, ['path:/b', 'path:/z', 'path:/a']);
  assert.deepEqual(moveProject(moved, 'path:/b', 'path:/a', true), ['path:/z', 'path:/a', 'path:/b']);
  assert.deepEqual(moveProject(moved, 'missing', 'path:/a'), moved);
  assert.deepEqual(moveProject(moved, 'path:/b', 'path:/b'), moved);
  assert.deepEqual(keys('manual', JSON.parse(JSON.stringify(moved))), moved);
});
test('Sidebar combines equivalent Windows paths and distinguishes folders with matching names', () => {
  const sessions = [
    { project: 'Example', cwd: 'C:\\Code\\Example' },
    { project: 'Example', cwd: 'c:/Code/Example/' },
    { project: 'Example', cwd: '\\\\?\\C:\\Code\\Example' },
    { project: 'example', cwd: 'D:/Archive/example' },
    { project: 'Other conversations', cwd: '' },
    { project: 'Other conversations', cwd: 'C:/Code/Other conversations' }
  ];
  const groups = groupProjects(sessions);
  assert.equal(groups.size, 4);
  assert.equal(groups.get('path:c:/code/example').count, 3);
  assert.equal(groups.get('path:c:/code/example').folders.size, 1);
  assert.equal(groups.get('path:c:/code/example').showPath, true);
  assert.equal(groups.get('path:d:/archive/example').count, 1);
  assert.equal(resolveProjectSelection('C:\\Code\\Example', sessions, groups), 'path:c:/code/example');
  assert.equal(resolveProjectSelection('path:c:/code/example', sessions, groups), 'path:c:/code/example');
  assert.equal(resolveProjectSelection('C:/Code/Unavailable', sessions, groups), 'C:/Code/Unavailable');
  assert.equal(sessions.filter(s => projectGroupKey(s) === 'path:c:/code/example').length, 3);
  assert.equal(sessions[0].cwd, 'C:\\Code\\Example');
  assert.equal(canonicalProjectPath('/code/Example/'), '/code/Example');
  assert.notEqual(canonicalProjectPath('/code/Example'), canonicalProjectPath('/code/example'));
  assert.equal(canonicalProjectPath('/'), '/');
  assert.equal(canonicalProjectPath('C:\\'), 'c:/');
  assert.equal(canonicalProjectPath('\\\\?\\UNC\\Server\\Share\\Example\\'), '//server/share/example');
  assert.equal(groupProjects([{ project: 'Unique', cwd: '/code/unique' }]).get('path:/code/unique').showPath, false);
});
test('Subfolder hints use a clear working directory and preserve parent project grouping', () => {
  const records = [meta, prompt('Fix the model'), toolCall('c:\\CODE\\example\\CarModel'), toolCall('C:/Code/example/CarModel/src'), toolCall('C:/Code/example/CarModel/test'), toolCall('C:/Code/example/DataAccess')];
  const s = parseSession('codex', `${id}.jsonl`, records, stat);
  assert.equal(s.subfolderHint, 'CarModel');
  assert.equal(projectGroupKey(s), 'path:c:/code/example');
  assert.equal(parseSession('codex', `${id}.jsonl`, [meta, toolCall('C:/Code/example/CarModel'), toolCall('C:/Code/example/DataAccess')], stat).subfolderHint, '');
  const folders = { 'path:c:/code/example': ['CarModel', 'DataAccess'] };
  const sessions = [s, { ...s, subfolder: 'DataAccess' }, { ...s, subfolder: '' }];
  assert.equal(effectiveSubfolder(s, folders[projectGroupKey(s)]), 'CarModel');
  assert.equal(effectiveSubfolder(sessions[2], folders[projectGroupKey(s)]), '');
  const grouped = groupSubfolders(sessions, folders).get(projectGroupKey(s));
  assert.deepEqual([...grouped.folders], [['CarModel', 1], ['DataAccess', 1]]);
  assert.equal(grouped.unassigned, 1);
  assert.equal(groupProjects(sessions).get(projectGroupKey(s)).count, 3);
  const state = { topics: [{ id: 'general', name: 'General' }], cards: { [s.key]: { topic: 'general', subfolder: 'DataAccess' } } };
  reconcile([s], state);
  assert.equal(publicSessions([s], state)[0].subfolder, 'DataAccess');
});
test('Manual project placement changes board grouping while retaining the recorded folder', () => {
  const s = parseSession('codex', `${id}.jsonl`, [meta, prompt('Build Chat Atlas')], stat);
  const state = { topics: [{ id: 'general', name: 'General' }], customProjects: [{ id, name: 'Chat Atlas' }], cards: { [s.key]: { topic: 'general', projectOverride: `custom:${id}` } } };
  const placed = publicSessions([s], state)[0];
  assert.equal(placed.project, 'Chat Atlas');
  assert.equal(placed.cwd, 'C:/Code/example');
  assert.equal(originalProjectKey(placed), 'path:c:/code/example');
  assert.equal(projectGroupKey(placed), `custom:${id}`);
  const catalog = projectCatalog([s], state.customProjects);
  const groups = groupProjects([placed], catalog);
  assert.equal(groups.get('path:c:/code/example').count, 0);
  assert.equal(groups.get(`custom:${id}`).count, 1);
  assert.equal(groups.get(`custom:${id}`).name, 'Chat Atlas');
  const other = { ...s, key: 'codex:other', cwd: 'C:/Code/other', project: 'other' };
  state.cards[s.key].projectOverride = 'path:c:/code/other';
  const moved = publicSessions([s, other], state)[0];
  assert.equal(moved.project, 'other');
  assert.equal(moved.cwd, 'C:/Code/example');
  assert.equal(groupProjects([moved, other], projectCatalog([s, other], state.customProjects)).get('path:c:/code/other').count, 2);
  delete state.cards[s.key].projectOverride;
  const automatic = publicSessions([s], state)[0];
  assert.equal(projectGroupKey(automatic), 'path:c:/code/example');
  assert.equal(automatic.project, 'example');
});
test('A folder-backed project collects future chats started in that folder', () => {
  const current = parseSession('codex', `${id}.jsonl`, [meta, prompt('Update Chat Atlas')], stat);
  const folder = 'C:/Code/chat-atlas';
  const future = { ...current, key: 'codex:future', cwd: folder, project: 'chat-atlas' };
  const state = { customProjects: [{ id, name: 'Chat Atlas', cwd: folder }], cards: { [current.key]: { projectOverride: 'path:c:/code/chat-atlas' }, [future.key]: {} } };
  const sessions = publicSessions([current, future], state);
  assert.equal(sessions[0].cwd, 'C:/Code/example');
  assert.equal(sessions[1].project, 'Chat Atlas');
  assert.equal(projectGroupKey(sessions[0]), projectGroupKey(sessions[1]));
  assert.equal(groupProjects(sessions, projectCatalog([current, future], state.customProjects)).get('path:c:/code/chat-atlas').count, 2);
});

test('Linking a folder preserves project metadata and placements, including cards outside the scan', () => {
  const current = parseSession('codex', `${id}.jsonl`, [meta, prompt('Build Chat Atlas')], stat);
  const previousKey = `custom:${id}`, cwd = 'C:/Code/Chat Atlas';
  const state = { customProjects: [{ id, name: 'Chat Atlas' }], cards: {
    [current.key]: { projectOverride: previousKey, note: 'Keep this', topic: 'features', status: 'Done', pinned: true },
    unscanned: { projectOverride: previousKey, subfolder: 'Old folder', note: 'Still assigned' },
    unrelated: { projectOverride: 'path:/elsewhere', subfolder: 'Keep folder' }
  } };
  const key = linkProjectFolder(state, previousKey, cwd);
  const restored = JSON.parse(JSON.stringify(state));
  const future = { ...current, key: 'codex:future', cwd: 'c:/code/chat atlas/', project: 'chat atlas' };
  const sessions = publicSessions([current, future], restored);
  assert.equal(key, 'path:c:/code/chat atlas');
  assert.equal(sessions[0].cwd, 'C:/Code/example');
  assert.equal(sessions[0].note, 'Keep this');
  assert.equal(sessions[0].status, 'Done');
  assert.equal(sessions[0].pinned, true);
  assert.equal(projectGroupKey(sessions[0]), key);
  assert.equal(sessions[1].project, 'Chat Atlas');
  assert.equal(restored.cards.unscanned.projectOverride, key);
  assert.equal(restored.cards.unscanned.subfolder, undefined);
  assert.equal(restored.cards.unrelated.subfolder, 'Keep folder');
  const groups = groupProjects(sessions, projectCatalog([current, future], restored.customProjects));
  assert.equal(groups.get(key).count, 2);
  assert.deepEqual([...groups.get(key).folders.values()], ['c:/code/chat atlas/']);
  assert.equal(groups.has(previousKey), false);
  assert.deepEqual(remapProjectKeys(['path:/other', previousKey, key], previousKey, key), ['path:/other', key]);
  assert.deepEqual(remapProjectKeys([previousKey], previousKey, key), [key]);
});

test('Linking rejects missing projects, empty folders and another custom project with the same folder', () => {
  const state = { customProjects: [{ id, name: 'Unlinked' }, { id: 'linked', name: 'Linked', cwd: 'C:/Code/Example' }], cards: {} };
  const snapshot = structuredClone(state);
  assert.throws(() => linkProjectFolder(state, 'custom:missing', '/code/new'), /without a linked folder/);
  assert.throws(() => linkProjectFolder(state, `custom:${id}`, ''), /existing folder/);
  assert.throws(() => linkProjectFolder(state, `custom:${id}`, 'c:\\CODE\\example\\'), /already linked/);
  assert.throws(() => linkProjectFolder(state, 'custom:linked', '/code/new'), /without a linked folder/);
  assert.deepEqual(state, snapshot);
});
test('Codex prompt excludes instructions, preserves identity and reads user text', () => {
  const s = parseSession('codex', `${id}.jsonl`, [meta, prompt('# AGENTS.md instructions\nDo stuff'), prompt('Fix the broken login')], stat);
  assert.equal(s.title, 'Fix the broken login'); assert.equal(s.cwd, 'C:/Code/example'); assert.equal(s.messages.length, 1);
  assert.equal(classify(s.title, s.preview), 'fixes');
});
test('Claude extracts text only, title and project, excludes tool output', () => {
  const records = [{ type: 'user', sessionId: id, cwd: '/code/demo', timestamp: '2026-10-01T12:00:00Z', message: { content: [{ type: 'tool_result', content: 'secret tool output' }, { type: 'text', text: 'Create dashboard layout' }] } }, { type: 'custom-title', customTitle: 'Dashboard UX' }];
  const s = parseSession('claude', `${id}.jsonl`, records, stat);
  assert.equal(s.title, 'Dashboard UX'); assert.equal(s.preview, 'Create dashboard layout'); assert.equal(s.project, 'demo');
  assert.equal(s.key, `claude:${id}`);
});
test('Running indicator follows Codex task markers and expires stale activity', () => {
  const event = type => ({ type: 'event_msg', payload: { type } });
  const started = parseSession('codex', `${id}.jsonl`, [meta, prompt('Build board'), event('task_started')], stat);
  const state = reconcile([started], {});
  assert.equal(publicSessions([started], state, stat.mtimeMs + 30000)[0].running, true);
  assert.equal(publicSessions([started], state, stat.mtimeMs + 11 * 60000)[0].running, true);
  assert.equal(publicSessions([started], state, stat.mtimeMs + 61 * 60000)[0].running, false);
  const completed = parseSession('codex', `${id}.jsonl`, [meta, event('task_started'), event('task_complete'), event('thread_settings_applied')], stat);
  assert.equal(publicSessions([completed], state, stat.mtimeMs + 1000)[0].running, false);
  const aborted = parseSession('codex', `${id}.jsonl`, [meta, event('task_started'), event('turn_aborted')], stat);
  assert.equal(publicSessions([aborted], state, stat.mtimeMs + 1000)[0].running, false);
});
test('Running indicator treats recent unfinished Claude turns conservatively', () => {
  const user = { type: 'user', sessionId: id, cwd: '/code/demo', message: { content: [{ type: 'text', text: 'Build the dashboard' }] } };
  const toolResult = { ...user, sourceToolAssistantUUID: 'tool-1', message: { content: [{ type: 'tool_result', content: 'done' }] } };
  const assistant = stop_reason => ({ type: 'assistant', sessionId: id, message: { content: [{ type: 'text', text: 'Working' }], stop_reason } });
  const started = parseSession('claude', `${id}.jsonl`, [user], stat);
  const state = reconcile([started], {});
  assert.equal(publicSessions([started], state, stat.mtimeMs + 30000)[0].running, true);
  assert.equal(publicSessions([started], state, stat.mtimeMs + 3 * 60000)[0].running, true);
  assert.equal(publicSessions([started], state, stat.mtimeMs + 61 * 60000)[0].running, false);
  const working = parseSession('claude', `${id}.jsonl`, [user, assistant('tool_use'), toolResult], stat);
  assert.equal(publicSessions([working], state, stat.mtimeMs + 30000)[0].running, true);
  const finished = parseSession('claude', `${id}.jsonl`, [user, assistant('end_turn'), toolResult], stat);
  assert.equal(publicSessions([finished], state, stat.mtimeMs + 30000)[0].running, false);
});
test('Codex previews the latest conversation text and ignores page context before and after it', () => {
  const page = '<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>';
  const context = '<codex_apps_open_page_instructions>Internal page context.</codex_apps_open_page_instructions>';
  const s = parseSession('codex', `${id}.jsonl`, [meta, prompt(page), prompt('Fix telemetry map overlay'), answer('Both maps now show recorded paths.'), prompt(page), prompt(context)], stat);
  assert.equal(s.title, 'Fix telemetry map overlay');
  assert.equal(s.preview, 'Both maps now show recorded paths.');
  assert.deepEqual(s.messages.map(m => m.text), ['Fix telemetry map overlay', 'Both maps now show recorded paths.']);
  const followUp = parseSession('codex', `${id}.jsonl`, [meta, prompt('Initial task'), answer('Completed.'), prompt(`${page}\nPlease check the latest chat preview.`)], stat);
  assert.equal(followUp.preview, 'Please check the latest chat preview.');
});
test('Message cleanup preserves conversation markup and removes internal citation blocks', () => {
  const text = 'Use <section>Latest message</section> in the card.';
  const s = parseSession('codex', `${id}.jsonl`, [meta, prompt('Build card'), answer(`${text}\n<oai-mem-citation>Internal references</oai-mem-citation>`)], stat);
  assert.equal(s.preview, text);
  assert.equal(s.messages.at(-1).text, text);
  const empty = parseSession('codex', `${id}.jsonl`, [meta, prompt('<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>')], stat);
  assert.equal(empty.preview, '');
  assert.equal(empty.title, 'Untitled conversation');
});
test('Titles skip placeholders and skill invocations without changing message text or manual titles', () => {
  const linked = '[$impeccable](C:/Users/example/.codex/skills/impeccable/SKILL.md) Fix the chat title';
  for (const text of [linked, '$impeccable $ponytail Fix the chat title', '[$impeccable](C:/My Skills (local)/SKILL.md) Fix the chat title']) {
    const session = parseSession('codex', `${id}.jsonl`, [meta, prompt(text)], stat, { thread_name: ' Untitled ' });
    assert.equal(session.title, 'Fix the chat title');
    assert.equal(session.messages[0].text, text);
    const state = reconcile([session], {});
    state.cards[session.key].title = 'My custom title';
    assert.equal(publicSessions([session], state)[0].title, 'My custom title');
  }
  const records = [meta, prompt('$impeccable'), prompt('<skill><name>impeccable</name><instructions>Internal instructions</instructions></skill>'), prompt('Fix the chat title')];
  assert.equal(parseSession('codex', `${id}.jsonl`, records, stat).title, 'Fix the chat title');
  assert.equal(parseSession('codex', `${id}.jsonl`, records, stat, { thread_name: 'Provider title' }).title, 'Provider title');
  assert.equal(parseSession('codex', `${id}.jsonl`, [meta, prompt('Budget $100 and $PATH')], stat).title, 'Budget $100 and $PATH');
  assert.equal(parseSession('codex', `${id}.jsonl`, [meta, prompt('$100 budget')], stat).title, '$100 budget');
  const claude = [{ type: 'user', sessionId: id, message: { content: linked } }, { type: 'custom-title', customTitle: 'New chat' }];
  assert.equal(parseSession('claude', `${id}.jsonl`, claude, stat).title, 'Fix the chat title');
});
test('Claude previews the latest assistant or user message rather than the opening prompt', () => {
  const user = { type: 'user', sessionId: id, message: { content: 'Create dashboard layout' } };
  const assistant = { type: 'assistant', sessionId: id, message: { content: [{ type: 'text', text: 'The dashboard layout is ready.' }] } };
  const tool = { type: 'user', sessionId: id, message: { content: [{ type: 'tool_result', content: 'Tool-only output' }] } };
  const s = parseSession('claude', `${id}.jsonl`, [user, assistant, tool], stat);
  assert.equal(s.title, 'Create dashboard layout');
  assert.equal(s.preview, 'The dashboard layout is ready.');
});
test('Subagents and invalid identifiers do not become main conversation cards', () => {
  assert.equal(parseSession('codex', 'x', [{ ...meta, payload: { ...meta.payload, source: { subagent: {} } } }], stat), null);
  assert.equal(parseSession('claude', 'x.jsonl', [{ sessionId: 'x;calc.exe', type: 'user' }], stat), null);
});
test('Completion, notes and manual topic persist across new messages and restarts', () => {
  const s = parseSession('codex', `${id}.jsonl`, [meta, prompt('Add sidebar')], stat);
  const state = reconcile([s], {}); Object.assign(state.cards[s.key], { status: 'Done', topic: 'research', note: 'Shipped', pinned: true, completedAt: 50 });
  const reloaded = JSON.parse(JSON.stringify(state)); reconcile([{ ...s, title: 'Fix deployment', updatedAt: 9999999999999 }], reloaded);
  assert.deepEqual(reloaded.cards[s.key], state.cards[s.key]);
  const result = publicSessions([s], reloaded)[0]; assert.equal(result.status, 'Done'); assert.equal(result.file, undefined); assert.equal(result.messages, undefined);
});
test('Custom topic keywords work and classification stays stable on title updates', () => {
  const state = { topics: [{ id: 'general', keywords: '' }, { id: 'engineer', keywords: 'telemetry engineer' }] };
  const s = { key: 'codex:a', title: 'Improve telemetry', preview: '' }; reconcile([s], state);
  assert.equal(state.cards[s.key].topic, 'engineer'); reconcile([{ ...s, title: 'Other title' }], state); assert.equal(state.cards[s.key].topic, 'engineer');
});
test('Scanner tolerates incomplete lines, updates cached files, applies index titles and reports missing providers', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-test-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, 'sessions'), { recursive: true });
  const file = path.join(dir, 'sessions', `${id}.jsonl`);
  await fs.writeFile(file, [meta, prompt('Initial task')].map(JSON.stringify).join('\n') + '\n{"unfinished":');
  await fs.writeFile(path.join(dir, 'session_index.jsonl'), JSON.stringify({ id, thread_name: 'Human title' }));
  const index = new SessionIndex(), opts = { codexHome: dir, claudeHome: path.join(dir, 'absent') };
  let r = await index.scan(opts); assert.equal(r.sessions.length, 1); assert.equal(r.sessions[0].title, 'Human title'); assert.equal(r.sources[1].state, 'missing');
  await fs.appendFile(file, '\n' + JSON.stringify(prompt('Follow-up')) + '\n');
  r = await index.scan(opts); assert.equal(r.sessions[0].messages.at(-1).text, 'Follow-up');
  assert.equal(r.sessions[0].preview, 'Follow-up');
  await fs.writeFile(path.join(dir, 'session_index.jsonl'), JSON.stringify({ id, thread_name: 'Untitled conversation' }));
  r = await index.scan(opts); assert.equal(r.sessions[0].title, 'Initial task');
  await fs.writeFile(path.join(dir, 'session_index.jsonl'), JSON.stringify({ id, thread_name: '[$impeccable](skill://impeccable) Human title' }));
  r = await index.scan(opts); assert.equal(r.sessions[0].title, 'Human title');
  await fs.writeFile(path.join(dir, 'session_index.jsonl'), JSON.stringify({ id, thread_name: '<external_codex_apps_selected_page_part_1_of_1>Companion Page snapshot part 1 of 1:' }));
  r = await index.scan(opts); assert.equal(r.sessions[0].title, 'Initial task');
});
test('Bounded samples retain the start and end without interpreting partial records', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-sample-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'large.jsonl');
  await fs.writeFile(file, JSON.stringify(meta) + '\n' + JSON.stringify(prompt('First')) + '\n' + JSON.stringify({ type: 'tool_result', text: 'x'.repeat(500000) }) + '\n' + JSON.stringify(prompt('Last')) + '\n');
  const r = await sample(file, (await fs.stat(file)).size);
  assert.equal(r[0].type, 'session_meta'); assert.equal(r.at(-1).payload.content[0].text, 'Last');
  const s = parseSession('codex', file, r, await fs.stat(file));
  assert.equal(s.title, 'First'); assert.equal(s.preview, 'Last');
});
test('Codex routes the exact session to sidebar or beside the board', async () => {
  const calls = [];
  const vscode = { extensions: { getExtension: name => name === 'openai.chatgpt' }, commands: { executeCommand: (...args) => calls.push(args) }, Uri: { from: v => v, parse: v => v }, ViewColumn: { Beside: -2 }, env: { uriScheme: 'vscode', openExternal: uri => { calls.push(uri); return true; } } };
  assert.equal(await openNativeSession(vscode, { provider: 'codex', id }), true);
  assert.equal(calls[0], `vscode://openai.chatgpt/local/${id}`);
  await openNativeSession(vscode, { provider: 'codex', id }, true);
  assert.equal(calls[1][1].path, `/local/${id}`); assert.equal(calls[1][3].viewColumn, -2);
});
test('Claude activates extension and requests the exact session in preferred sidebar', async () => {
  const calls = []; let activated = false;
  const vscode = { extensions: { getExtension: name => name === 'anthropic.claude-code' ? { activate: async () => { activated = true; } } : undefined }, commands: { getCommands: async () => ['claude-vscode.editor.open', 'claude-vscode.sidebar.open'], executeCommand: async (...args) => calls.push(args) } };
  assert.equal(await openNativeSession(vscode, { provider: 'claude', id }), true); assert.ok(activated);
  assert.equal(calls[0][0], 'claude-vscode.sidebar.open'); assert.equal(calls[1][1], id); assert.equal(calls[1][6].programmatic, 'honor-preferred-location');
});
test('Missing native extensions return false and untrusted session IDs are rejected', async () => {
  const vscode = { extensions: { getExtension: () => undefined } };
  assert.equal(await openNativeSession(vscode, { provider: 'claude', id }), false);
  await assert.rejects(openNativeSession(vscode, { provider: 'codex', id: 'x;calc' }), /Invalid session/);
});
async function newChatFixture(t, cwd = 'C:/Code/chat-atlas') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atlas-chat-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const calls = [], storage = new Map();
  const context = { findBinary: async () => 'fixture-codex', createChat: async (_binary, cwd) => ({ provider: 'codex', id, cwd }), globalStorageUri: { fsPath: root }, globalState: { get: (key, fallback) => storage.get(key) ?? fallback, update: async (key, value) => { storage.set(key, value); } } };
  const vscode = {
    workspace: { workspaceFolders: [{ uri: { scheme: 'file', fsPath: cwd } }], getConfiguration: () => ({ get: (_key, fallback) => fallback }) },
    extensions: { getExtension: () => ({ activate: async () => {} }) },
    commands: {
      getCommands: async () => ['chatgpt.openSidebar', 'chatgpt.newChat', 'claude-vscode.editor.open', 'claude-vscode.sidebar.open', 'claude-vscode.newConversation'],
      executeCommand: async (...args) => calls.push(args)
    },
    Uri: { file: fsPath => ({ scheme: 'file', fsPath }), parse: value => value },
    env: { uriScheme: 'vscode', openExternal: async uri => { calls.push(['openExternal', uri]); return true; } },
    window: { createTerminal: () => assert.fail('New chats must use the provider UI') }
  };
  return { vscode, context, calls, storage };
}
test('Codex pins the selected cwd even in the current project and Claude uses its matching workspace', async t => {
  const { vscode, context, calls, storage } = await newChatFixture(t);
  await openNewProjectChat(vscode, 'codex', 'c:\\code\\chat-atlas\\', context);
  assert.deepEqual(calls, [['openExternal', `vscode://openai.chatgpt/local/${id}`]]);
  calls.length = 0;
  await openNewProjectChat(vscode, 'claude', 'C:/Code/chat-atlas', context);
  assert.deepEqual(calls, [['claude-vscode.sidebar.open'], ['claude-vscode.newConversation']]);
  assert.equal(storage.size, 0);
  await assert.rejects(openNewProjectChat(vscode, 'invalid', 'C:/Code/chat-atlas', context), /Invalid new-chat target/);
});
test('Claude cross-project sidebar drafts stay editable and file the submitted task while preserving resume cwd', async t => {
  const { vscode, calls } = await newChatFixture(t);
  const cwd = path.resolve('Project B'), host = 'C:/Code/chat-atlas';
  let preference = 'panel', writes = 0;
  vscode.workspace.getConfiguration = () => ({
    get: () => preference, inspect: () => ({}),
    update: async (_, value) => { await Promise.resolve(); preference = value; writes++; }
  });
  for (const version of ['2.1.325', '2.1.330']) {
    calls.length = 0;
    vscode.extensions.getExtension = () => ({ packageJSON: { version }, activate: async () => {} });
    await openNewProjectChat(vscode, 'claude', cwd);
    const draft = version === '2.1.330' ? calls[0][1].prompt : calls[0][2];
    assert.ok(draft.includes(cwd) && draft.endsWith('\n\n'));
    if (version === '2.1.330') assert.deepEqual(calls, [['claude-vscode.sidebar.open', { prompt: draft }]]);
    else assert.deepEqual(calls, [['claude-vscode.editor.open', undefined, draft, undefined, undefined, false, { programmatic: 'honor-preferred-location' }]]);
    assert.equal(writes, 1);
    const session = parseSession('claude', id + '.jsonl', [{ type: 'user', cwd: host, sessionId: id, message: { content: draft + 'Check my brakes' } }], stat);
    const state = reconcile([session], { customProjects: [{ id: 'b', name: 'Project B', cwd }] });
    const [card] = publicSessions([session], state);
    assert.equal(card.title, 'Check my brakes');
    assert.equal(card.projectOverride, originalProjectKey({ cwd }));
    assert.equal(card.cwd, host);
    delete state.cards[session.key].projectOverride;
    reconcile([session], state);
    assert.equal(state.cards[session.key].projectOverride, undefined);
  }
});
test('Missing provider extensions or UI commands fail without a terminal fallback', async t => {
  const { vscode, context, calls } = await newChatFixture(t);
  vscode.extensions.getExtension = () => undefined;
  await assert.rejects(openNewProjectChat(vscode, 'codex', 'C:/Code/chat-atlas', context), /Install the Codex VS Code extension/);
  vscode.extensions.getExtension = () => ({ activate: async t => {} });
  vscode.commands.getCommands = async () => [];
  await assert.rejects(openNewProjectChat(vscode, 'claude', 'C:/Code/chat-atlas', context), /new-chat UI is unavailable/);
  assert.deepEqual(calls, []);
});
test('An older Claude workspace explicitly configured for editor tabs gets an actionable sidebar error', async t => {
  const { vscode, calls } = await newChatFixture(t);
  vscode.workspace.getConfiguration = () => ({ get: () => 'panel', inspect: () => ({ workspaceValue: 'panel' }) });
  await assert.rejects(openNewProjectChat(vscode, 'claude', path.resolve('Project B')), /Preferred Location to Sidebar/);
  assert.deepEqual(calls, []);
});
test('Codex creates a project chat in the background and opens its native sidebar in the same window', async t => {
  const { vscode, calls } = await newChatFixture(t);
  const folders = structuredClone(vscode.workspace.workspaceFolders);
  vscode.workspace.getConfiguration = () => ({ get: (_key, fallback) => fallback });
  vscode.env = { uriScheme: 'vscode', openExternal: async uri => { calls.push(['openExternal', uri]); return true; } };
  vscode.Uri.parse = value => value;
  const options = { findBinary: async () => 'fixture-codex', createChat: async (binary, cwd) => { assert.equal(binary, 'fixture-codex'); assert.equal(cwd, 'C:/Code/other'); return { provider: 'codex', id, cwd }; } };
  await openNewProjectChat(vscode, 'codex', 'C:/Code/other', options);
  assert.deepEqual(calls, [['openExternal', `vscode://openai.chatgpt/local/${id}`]]);
  assert.deepEqual(vscode.workspace.workspaceFolders, folders);
  calls.length = 0;
  options.createChat = async () => { throw new Error('Could not create thread'); };
  await assert.rejects(openNewProjectChat(vscode, 'codex', 'C:/Code/other', options), /Could not create thread/);
  assert.deepEqual(calls, []);
});
test('Claude opens the primary project in a multi-root workspace without interrupting other sessions', async t => {
  const { vscode, calls, context } = await newChatFixture(t);
  vscode.workspace.workspaceFolders.push({ uri: { scheme: 'file', fsPath: 'C:/Code/other' } });
  const original = structuredClone(vscode.workspace.workspaceFolders);
  await openNewProjectChat(vscode, 'claude', 'C:/Code/chat-atlas', context);
  assert.deepEqual(calls, [['claude-vscode.sidebar.open'], ['claude-vscode.newConversation']]);
  calls.length = 0;
  await openNativeSession(vscode, { provider: 'claude', id, cwd: 'C:/Code/chat-atlas' });
  assert.equal(calls[0][0], 'claude-vscode.sidebar.open');
  assert.equal(calls[1][1], id);
  assert.deepEqual(calls[1][6], { programmatic: 'honor-preferred-location' });
  calls.length = 0;
  await openNativeSession(vscode, { provider: 'claude', id, cwd: 'C:/Code/chat-atlas' }, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][6], { programmatic: 'panel' });
  assert.deepEqual(vscode.workspace.workspaceFolders, original);
});
test('Without an open folder, Claude chats from the home folder use the sidebar', async t => {
  const { vscode, calls, context } = await newChatFixture(t);
  for (const folders of [undefined, []]) {
    vscode.workspace.workspaceFolders = folders;
    calls.length = 0;
    await openNativeSession(vscode, { provider: 'claude', id, cwd: os.homedir() });
    assert.deepEqual(calls.map(call => call[0]), ['claude-vscode.sidebar.open', 'claude-vscode.editor.open']);
    assert.deepEqual(calls[1][6], { programmatic: 'honor-preferred-location' });
    calls.length = 0;
    await openNewProjectChat(vscode, 'claude', os.homedir(), context);
    assert.deepEqual(calls, [['claude-vscode.sidebar.open'], ['claude-vscode.newConversation']]);
  }
});


test('Companion Page snapshots never supply titles, previews or conversation activity', () => {
  const snapshot = part => `<external_codex_apps_selected_page_part_${part}_of_2>Companion Page snapshot part ${part} of 2: {"page_id":null,"document_view":null}</external_codex_apps_selected_page_part_${part}_of_2>`;
  const records = [meta, prompt(snapshot(1)), prompt(snapshot(2)), prompt('Improve Git branch navigation'), answer('Updated the branch view.'), prompt(snapshot(1))];
  for (const thread_name of [undefined, snapshot(1), snapshot(1).slice(0, 100), 'Companion Page snapshot part 1 of 2: {"page_id":null}']) {
    const session = parseSession('codex', `${id}.jsonl`, records, stat, {thread_name});
    assert.equal(session.title, 'Improve Git branch navigation');
    assert.equal(session.preview, 'Updated the branch view.');
    assert.deepEqual(session.messages.map(m => m.text), ['Improve Git branch navigation', 'Updated the branch view.']);
    assert.ok(!session.searchText.includes('page_id'));
    assert.equal(publicSessions([session], reconcile([session], {}), stat.mtimeMs)[0].running, false);
  }
  const mixed = parseSession('codex', `${id}.jsonl`, [meta, prompt(`${snapshot(1)} Fix the selected branch`)], stat);
  assert.equal(mixed.title, 'Fix the selected branch');
  const state = reconcile([mixed], {}); state.cards[mixed.key].title = 'My own title';
  assert.equal(publicSessions([mixed], state)[0].title, 'My own title');
});

test('activityAge gives compact relative labels and falls back to a date after 30 days', () => {
  const now = Date.UTC(2026, 10, 26, 12);
  assert.equal(activityAge(now - 20e3, now), 'just now');
  assert.equal(activityAge(now + 60e3, now), 'just now');
  assert.equal(activityAge(now - 5 * 60e3, now), '5m ago');
  assert.equal(activityAge(now - 3 * 3600e3, now), '3h ago');
  assert.equal(activityAge(now - 2 * 86400e3, now), '2d ago');
  assert.doesNotMatch(activityAge(now - 40 * 86400e3, now), /ago/);
});

test('Token usage counts each Claude message once, derives Codex turns from cumulative totals and keeps the latest rate limits', () => {
  const usage = (id, output, model = 'claude-fable-5-1') => ({ type: 'assistant', sessionId: id.length === 36 ? id : undefined, timestamp: '2026-10-01T12:05:00Z', message: { id: 'msg_' + id, model, usage: { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: output }, content: [{ type: 'text', text: 'ok' }] } });
  const claude = parseSession('claude', `${id}.jsonl`, [{ type: 'user', sessionId: id, cwd: '/code/demo', timestamp: '2026-10-01T12:00:00Z', message: { content: 'Count tokens' } },
    usage('a', 5), usage('a', 50), usage('b', 7, 'claude-opus-5-5'), { ...usage('c', 1), timestamp: '2026-10-02T09:00:00Z' }], stat);
  assert.deepEqual(claude.usage.days.map(d => [d.day, d.model, d.input, d.cacheWrite, d.cacheRead, d.output]).sort(),
    [['2026-10-01', 'claude-fable-5-1', 10, 100, 1000, 50], ['2026-10-01', 'claude-opus-5-5', 10, 100, 1000, 7], ['2026-10-02', 'claude-fable-5-1', 10, 100, 1000, 1]]);
  assert.equal(claude.usage.model, 'claude-fable-5-1');
  const count = (total, last, extra = {}) => ({ type: 'event_msg', timestamp: '2026-10-01T12:02:00Z', payload: { type: 'token_count', info: total ? { total_token_usage: total, last_token_usage: last } : { last_token_usage: last }, ...extra } });
  const t1 = { input_tokens: 500, cached_input_tokens: 400, cache_write_input_tokens: 0, output_tokens: 20, total_tokens: 520 };
  const t2 = { input_tokens: 1100, cached_input_tokens: 950, cache_write_input_tokens: 0, output_tokens: 45, total_tokens: 1145 };
  const limits = { rate_limits: { plan_type: 'plus', primary: { used_percent: 40, window_minutes: 300, resets_at: 1800000000 }, secondary: null, credits: { balance: '12.5' } } };
  const codex = parseSession('codex', `${id}.jsonl`, [meta, { type: 'turn_context', payload: { model: 'gpt-6.1-terra' } }, prompt('Count'), count(t1, t1), count(t1, t1), count(t2, null, limits),
    count(null, { input_tokens: 30, cached_input_tokens: 0, output_tokens: 3, total_tokens: 33 })], stat);
  assert.deepEqual(codex.usage.days, [{ day: '2026-10-01', model: 'gpt-6.1-terra', input: 150 + 30, cacheRead: 950, cacheWrite: 0, output: 48 }]);
  assert.equal(codex.usage.limits.plan, 'plus'); assert.equal(codex.usage.limits.credits, '12.5'); assert.equal(codex.usage.limits.primary.used_percent, 40);
  assert.equal(parseSession('codex', `${id}.jsonl`, [meta, prompt('No usage')], stat).usage, undefined);
  const price = usagePrice('claude-opus-5-5-20260401', { 'claude-opus-5': { input: 5, output: 25 }, 'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 } });
  assert.equal(price.input, 4);
  assert.equal(usageCost({ input: 1e6, output: 1e6, cacheRead: 10e6, cacheWrite: 0 }, price), 26);
  assert.equal(usageCost({ input: 1 }, usagePrice('gpt-6.1-terra', {})), null);
  assert.deepEqual([999, 1200, 2_400_000, 12_000_000].map(formatTokens), ['999', '1k', '2.4M', '12M']);
});

test('Recent usage keeps 15-minute slots from the last day for the live chart', () => {
  const now = Date.now(), slot = 15 * 60000, iso = ms => new Date(ms).toISOString();
  const usage = (id, at, output) => ({ type: 'assistant', timestamp: iso(at), message: { id: 'msg_' + id, model: 'claude-opus-5-5', usage: { input_tokens: 1, cache_read_input_tokens: 10, output_tokens: output }, content: [] } });
  const s = parseSession('claude', `${id}.jsonl`, [{ type: 'user', sessionId: id, cwd: '/code/demo', timestamp: iso(now), message: { content: 'Recent' } },
    usage('a', now - 60000, 5), usage('b', now - 60000, 7), usage('c', now - 3 * 3600e3, 2), usage('old', now - 30 * 3600e3, 9)], stat);
  const recent = s.usage.recent.sort((a, b) => a.at - b.at);
  assert.equal(recent.length, 2);
  assert.ok(recent.every(e => e.at % slot === 0 && e.at > now - 86400e3));
  assert.deepEqual(recent.map(e => e.output), [2, 12]);
  assert.equal(s.usage.days.reduce((n, d) => n + d.output, 0), 23);
});

test('Claude AI titles rank above compaction summaries, and cost-state supplies lines changed and the reported cost', () => {
  const records = [{ type: 'user', sessionId: id, cwd: '/code/demo', timestamp: '2026-10-01T12:00:00Z', message: { content: 'Build the importer' } },
    { type: 'summary', summary: 'Importer work summary' }, { type: 'ai-title', aiTitle: 'Importer validation' },
    { type: 'cost-state', sessionId: id, totalCostUSD: 1.25, totalLinesAdded: 40, totalLinesRemoved: 3, modelUsage: {} }];
  const s = parseSession('claude', `${id}.jsonl`, records, stat);
  assert.equal(s.title, 'Importer validation');
  assert.deepEqual([s.usage.reportedCost, s.usage.linesAdded, s.usage.linesRemoved, s.usage.days], [1.25, 40, 3, []]);
  assert.equal(parseSession('claude', `${id}.jsonl`, [records[0], records[1], { type: 'custom-title', customTitle: 'My title' }, records[2]], stat).title, 'My title');
});

test('Last activity comes from messages and agent steps, not from opening the chat', () => {
  const iso = ms => new Date(ms).toISOString(), worked = stat.mtimeMs - 3 * 3600e3;
  const records = [
    { type: 'user', sessionId: id, cwd: '/code/demo', timestamp: iso(worked - 60000), message: { content: 'Fix the build' } },
    { type: 'assistant', timestamp: iso(worked), message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] } },
    // Resuming or viewing the chat later appends bookkeeping records and moves the file time to stat.mtimeMs.
    { type: 'permission-mode', permissionMode: 'default', sessionId: id },
    { type: 'file-history-snapshot', messageId: 'x', snapshot: { timestamp: iso(stat.mtimeMs) } }
  ];
  assert.equal(parseSession('claude', `${id}.jsonl`, records, stat).updatedAt, worked);
  const codex = parseSession('codex', `rollout-${id}.jsonl`, [{ type: 'session_meta', timestamp: iso(worked - 60000), payload: { id, cwd: '/code/demo', timestamp: iso(worked - 60000) } },
    { type: 'response_item', timestamp: iso(worked), payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] } },
    { type: 'turn_context', timestamp: iso(stat.mtimeMs), payload: { cwd: '/code/demo' } }], stat, { thread_name: 'Renamed', updated_at: iso(stat.mtimeMs) });
  assert.equal(codex.updatedAt, worked);
  assert.equal(parseSession('claude', `${id}.jsonl`, [{ type: 'user', sessionId: id, cwd: '/code/demo', message: { content: 'No timestamps' } }], stat).updatedAt, stat.mtimeMs);
});

test('Changelog releases return the newest five versions with their dates and bullets', () => {
  const { changelogReleases } = require('../src/core');
  const text = '# Changelog\r\n\r\n' + Array.from({ length: 7 }, (_, i) => `## 0.1.${70 - i} - ${i + 1} December 2026\r\n\r\n- First **bold** change\r\n- Second \`code\` change\r\nwrapped text is ignored\r\n`).join('\r\n');
  const releases = changelogReleases(text);
  assert.equal(releases.length, 5);
  assert.deepEqual(releases[0], { version: '0.1.70', date: '1 December 2026', items: ['First **bold** change', 'Second `code` change'] });
  assert.equal(releases[4].version, '0.1.66');
  assert.deepEqual(changelogReleases('no sections'), []);
});
