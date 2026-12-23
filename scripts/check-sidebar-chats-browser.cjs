async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.waitForSelector('.project-chat');
  if (await page.locator('#subfolder-toggle').count()) throw Error('Subfolder toggle still present');
  const groups = await page.evaluate(() => [...document.querySelectorAll('#projects .project-entry')].map(row => {
    const chats = []; for (let n = row.nextElementSibling; n && n.classList.contains('project-chat'); n = n.nextElementSibling) if (!n.classList.contains('project-chat-more')) chats.push(n);
    const side = document.querySelector('#project-sidebar').getBoundingClientRect();
    // Done chats leave the recent list, so a project shows up to four of its open chats.
    const open = data.sessions.filter(s => projectGroupKey(s) === row.dataset.project && s.status !== 'Done');
    return { count: open.length, chats: chats.length, doneShown: chats.some(n => !open.some(s => s.key === n.querySelector('.nav').dataset.chat)),
      inside: chats.every(n => n.getBoundingClientRect().right <= side.right + 1), heights: [...new Set(chats.map(n => Math.round(n.getBoundingClientRect().height)))] };
  }));
  for (const g of groups) if (g.chats !== Math.min(4, g.count) || g.doneShown || !g.inside || g.heights.length > 1) throw Error('Sidebar chats: ' + JSON.stringify(groups));
  const shots = [];
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Overflow ' + theme);
    await page.screenshot({path:`output/playwright/sidebar-chats-${theme}-1440.png`}); shots.push(theme + ' 1440'); }
  // Running chats spin, and the row says so to assistive technology.
  const spin = await page.evaluate(() => { const rows = [...document.querySelectorAll('#projects .project-chat .nav')]; const on = rows.filter(n => n.querySelector('.run-indicator'));
    return { on: on.length, labelled: on.every(n => n.getAttribute('aria-label').endsWith(', running')), idleClean: rows.filter(n => !n.querySelector('.run-indicator')).every(n => !n.getAttribute('aria-label').endsWith(', running')),
      aligned: on.every(n => { const a = n.querySelector('.run-indicator').getBoundingClientRect(), b = n.querySelector('.project-count').getBoundingClientRect(), c = n.querySelector('.project-chat-title').getBoundingClientRect(); return a.left >= c.right - 1 && a.right <= b.left + 1 && a.width > 0; }) }; });
  if (!spin.on || !spin.labelled || !spin.idleClean || !spin.aligned) throw Error('Running chats: ' + JSON.stringify(spin));
  // Selecting a chat opens the chat itself and leaves the board, the Git view and the details panel alone.
  const first = page.locator('#projects .project-chat .nav').first(), chatKey = await first.getAttribute('data-chat');
  await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click(); await page.getByRole('button',{name:'Git',exact:true}).click(); await page.waitForSelector('.git-patch');
  await page.locator('#projects .project-chat .nav').first().click();
  await page.waitForFunction(key => window.atlasMessages.some(m => m.type === 'open' && m.key === key), chatKey);
  if (await page.evaluate(() => !document.querySelector('#detail').hidden || document.querySelector('#git-dashboard').hidden)) throw Error('Opening a chat changed the board view');
  if (!await page.locator('#projects .project-chat .nav').first().evaluate(n => n.classList.contains('active'))) throw Error('Open chat is not marked in the sidebar');
  // Keyboard: the chat rows are reachable and operable.
  await page.locator('#projects .project-chat .nav').nth(1).focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.atlasMessages.filter(m => m.type === 'open').length >= 2);
  // Done: the check marks the chat without opening it, keeps the age visible, and moves focus to the next chat; search finds it again to reopen.
  const row = page.locator('#projects .project-chat').first(), doneKey = await row.locator('.nav').getAttribute('data-chat'), title = await row.locator('.project-chat-title').textContent();
  await row.hover();
  const fit = await row.evaluate(n => { const a = n.querySelector('.project-count').getBoundingClientRect(), b = n.querySelector('.project-chat-done').getBoundingClientRect(), r = n.querySelector('.nav').getBoundingClientRect(); return { clear: a.right <= b.left + 1, inside: b.right <= r.right && b.top >= r.top - 1 && b.bottom <= r.bottom + 1, opacity: getComputedStyle(n.querySelector('.project-chat-done')).opacity }; });
  if (!fit.clear || !fit.inside || fit.opacity !== '1') throw Error('Done button: ' + JSON.stringify(fit));
  await page.screenshot({path:'output/playwright/sidebar-chats-done-hover.png',clip:{x:0,y:0,width:420,height:700}});
  const opens = await page.evaluate(() => window.atlasMessages.filter(m => m.type === 'open').length);
  await row.locator('.project-chat-done').focus(); await page.keyboard.press('Enter');
  const after = await page.evaluate(key => ({ sent: window.atlasMessages.some(m => m.type === 'update' && m.key === key && m.patch.done === true), listed: [...document.querySelectorAll('#projects .project-chat .nav')].some(n => n.dataset.chat === key),
    focus: document.activeElement.classList.contains('project-chat-done'), opens: window.atlasMessages.filter(m => m.type === 'open').length }), doneKey);
  if (!after.sent || after.listed || !after.focus || after.opens !== opens) throw Error('Marking done: ' + JSON.stringify(after));
  await page.locator('#project-search').fill(title);
  const reopen = page.getByRole('button',{name:'Reopen: ' + title,exact:true}); await reopen.waitFor();
  await page.screenshot({path:'output/playwright/sidebar-chats-done-search.png',clip:{x:0,y:0,width:420,height:700}});
  await reopen.click(); await page.getByRole('button',{name:'Mark done: ' + title,exact:true}).waitFor(); await page.locator('#project-search').fill('');
  // Phone: the list lives in the project drawer.
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    await page.setViewportSize({width:390,height:844});
    await page.locator('#sidebar-toggle').click(); await page.locator('#project-drawer .project-chat').first().waitFor();
    const phone = await page.evaluate(() => { const drawer = document.querySelector('#project-drawer').getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth > innerWidth, rows: [...document.querySelectorAll('#project-drawer .project-chat .nav')].map(n => n.getBoundingClientRect()).every(r => r.height >= 24 && r.right <= drawer.right + 1) }; });
    if (phone.overflow || !phone.rows) throw Error('Phone drawer ' + theme + ': ' + JSON.stringify(phone));
    await page.screenshot({path:`output/playwright/sidebar-chats-${theme}-390.png`}); shots.push(theme + ' 390');
    await page.keyboard.press('Escape'); await page.setViewportSize({width:1440,height:1000}); }
  return {shots, errors, checks:['four latest chats per project','subfolder toggle removed','running spinner','chat opens directly','marked as open','keyboard','done and reopen']};
}
