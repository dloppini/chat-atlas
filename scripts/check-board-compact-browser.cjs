async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.waitForSelector('.card');
  // The selected chat carries a full frame in the foreground colour, in the board and in the sidebar.
  await page.locator('.card .card-open').first().click();
  const frame = await page.evaluate(() => { const c = document.querySelector('.card.selected'), s = getComputedStyle(c);
    return { width: s.outlineWidth, style: s.outlineStyle, color: s.outlineColor, text: getComputedStyle(document.body).color }; });
  if (frame.width !== '2px' || frame.style !== 'solid' || frame.color !== frame.text) throw Error('Selected card frame: ' + JSON.stringify(frame));
  await page.keyboard.press('Escape');
  const shots = [];
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    await page.screenshot({path:`output/playwright/selected-${theme}-1440.png`}); shots.push('selected ' + theme); }
  const state = () => page.evaluate(() => { const visible = id => !!document.querySelector(id)?.getClientRects().length, rail = document.querySelector('#project-sidebar').getBoundingClientRect();
    const controls = ['#conversation-switch','#git-switch','#engineering-switch','#usage-switch','#new-chat','#settings','#feedback','#refresh'].map(id => document.querySelector(id));
    return { main: visible('main'), board: visible('#board'), rail: Math.round(rail.width), inner: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > innerWidth,
      inSidebar: controls.every(b => b.closest('#project-sidebar')), inside: controls.filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().right <= rail.right + 1 && b.getBoundingClientRect().left >= rail.left) }; });
  const projectChats = name => page.evaluate(name => { const row = [...document.querySelectorAll('#projects .project-entry')].find(r => r.querySelector('.project-name').textContent === name); let n = 0;
    for (let c = row.nextElementSibling; c?.classList.contains('project-chat'); c = c.nextElementSibling) if (!c.classList.contains('project-chat-more')) n++; return { n, count: Number(row.querySelector('.project-count').textContent) }; }, name);
  // Every project lists four chats; the arrow reveals up to ten more and Show fewer folds them back (Race Studio has 5).
  await page.getByRole('button',{name:/^Race Studio, \d+ conversations/}).click();
  let race = await projectChats('Race Studio');
  if (race.n !== 4 || race.count <= 4) throw Error('Latest chats: ' + JSON.stringify(race));
  await page.getByRole('button',{name:'Show more chats in Race Studio'}).focus(); await page.keyboard.press('Enter');
  race = await projectChats('Race Studio');
  if (race.n !== Math.min(14, race.count)) throw Error('More chats: ' + JSON.stringify(race));
  if (!await page.evaluate(() => document.activeElement.closest('.project-chat-more'))) throw Error('Show more lost keyboard focus');
  await page.keyboard.press('Enter');
  if ((await projectChats('Race Studio')).n !== 4) throw Error('Show fewer failed');
  // Compact: the list folds away, the sidebar fills the board and every header control moves into it.
  await page.getByRole('button',{name:/^Chat Atlas, \d+ conversations/}).click();
  await page.locator('#board-compact').click();
  if (await page.evaluate(() => document.activeElement.id) !== 'board-compact') throw Error('Compact toggle lost focus');
  for (const theme of ['dark','pearl']) for (const width of [1440, 900, 390, 240]) {
    await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    await page.setViewportSize({width,height:width === 390 ? 844 : 1000});
    const s = await state();
    if (s.main || s.board || s.rail !== s.inner || s.overflow || !s.inSidebar || !s.inside) throw Error(`Compact ${theme} ${width}: ` + JSON.stringify(s));
    await page.screenshot({path:`output/playwright/compact-${theme}-${width}.png`}); shots.push(`compact ${theme} ${width}`);
  }
  // Git keeps the controls in the sidebar and opens beside it; a panel docked at the bottom takes the main area when the list is hidden.
  await page.setViewportSize({width:940,height:1000});
  await page.locator('#git-switch').click();
  if (!(await state()).main || !(await state()).inSidebar) throw Error('Git view: ' + JSON.stringify(await state()));
  await page.getByRole('button',{name:'Keep at bottom'}).click(); await page.locator('#conversation-switch').click();
  const docked = await state();
  if (!docked.main || docked.board || !docked.inSidebar || !docked.inside || docked.overflow) throw Error('Docked Git: ' + JSON.stringify(docked));
  const handle = await page.locator('#sidebar-resizer').boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, 500); await page.mouse.down(); await page.mouse.move(handle.x + handle.width / 2 + 200, 500, {steps:4}); await page.mouse.up();
  const wide = await state();
  if (Math.abs(wide.rail - docked.rail - 200) > 2 || wide.overflow || !wide.inside) throw Error('Compact drag: ' + JSON.stringify([docked, wide]));
  await page.screenshot({path:'output/playwright/compact-git-940.png'}); shots.push('compact git 940');
  await page.locator('#board-compact').click();
  const back = await state();
  if (!back.board || back.inSidebar || back.rail !== wide.rail) throw Error('Compact did not turn off: ' + JSON.stringify(back));
  await page.screenshot({path:'output/playwright/compact-off-940.png'});
  if (errors.length) throw Error(errors.join('\n'));
  return shots;
}
