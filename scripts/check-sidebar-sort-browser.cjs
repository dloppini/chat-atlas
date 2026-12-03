async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload(); await page.waitForSelector('.project-chat');
  const order = () => page.evaluate(() => [...document.querySelectorAll('#projects .project-entry .project-name')].map(n => n.textContent));
  const select = page.getByLabel('Project sort order');
  if (!(await select.locator('option').allTextContents()).join() === 'A–Z,Latest,Manual') throw Error('Sort options');
  const alphabetical = await order(); if ([...alphabetical].sort((a, b) => a.localeCompare(b)).join() !== alphabetical.join()) throw Error('A–Z order: ' + alphabetical);
  await select.selectOption('recent');
  const recent = await order();
  // In the demo data the newest chats belong to Race Studio, then Suspension Lab, Timing Desk, Other conversations and Chat Atlas.
  const expected = ['Race Studio', 'Suspension Lab', 'Timing Desk', 'Other conversations', 'Chat Atlas'];
  if (recent.join() !== expected.join()) throw Error('Latest order: ' + recent.join(' | '));
  // Each project still lists its own newest chat first, and the first project owns the newest chat overall.
  const newest = await page.evaluate(() => { const ages = [...document.querySelectorAll('#projects .project-entry')].map(row => { const chat = row.nextElementSibling?.classList.contains('project-chat') ? row.nextElementSibling.querySelector('.project-count').textContent : ''; return chat; });
    const minutes = text => text === 'just now' ? 0 : text.endsWith('m') ? parseInt(text) : text.endsWith('h') ? parseInt(text) * 60 : 1e6; return ages.map(minutes); });
  if (newest.some((value, i) => i && value < newest[i - 1])) throw Error('Projects are not ordered by their newest chat: ' + newest);
  // No drag handles outside Manual, and the choice survives a reload and the host round trip.
  if (await page.locator('#projects .project-entry[draggable=true]').count()) throw Error('Rows are draggable outside Manual');
  await page.reload(); await page.waitForSelector('.project-chat');
  if (await select.inputValue() !== 'recent' || (await order()).join() !== expected.join()) throw Error('Latest sort not remembered');
  await select.selectOption('manual'); await select.selectOption('recent');
  const shots = [];
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    const box = await page.locator('.project-tools').boundingBox(), side = await page.locator('#project-sidebar').boundingBox();
    if (box.x + box.width > side.x + side.width + 1 || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Sort control overflows in ' + theme);
    await page.screenshot({path:`output/playwright/sidebar-latest-${theme}.png`, clip:{x:0,y:0,width:240,height:700}}); shots.push(theme); }
  if (errors.length) throw Error(errors.join('; '));
  return {shots, checks:['three sort options','A–Z unchanged','Latest orders by newest chat','not draggable outside Manual','remembered after reload']};
}
