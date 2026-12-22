async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.card').first().waitFor();
  await page.evaluate(() => { const board = JSON.parse(localStorage.getItem('atlasDemoData')), s = board.sessions.find(s => s.title === 'Replay picker navigation');
    s.searchText = 'First message about nothing.\n' + 'Filler words. '.repeat(40) + '\nKeep the Zebra crossing visible on replay.'; localStorage.setItem('atlasDemoData', JSON.stringify(board)); });
  await page.reload(); await page.locator('.card').first().waitFor();
  // A sidebar chat turns the board to its project.
  await page.locator('.project-chat .nav').filter({hasText:'Shared setup library'}).click();
  if (await page.locator('#heading').textContent() !== 'Suspension Lab') throw Error('Board did not follow the sidebar chat');
  // A sidebar search hit shows the words in place, opens the chat and lists the match in Details.
  await page.locator('#project-search').fill('zebra');
  if (!/Zebra crossing/.test(await page.locator('.project-chat-match').innerText())) throw Error('Sidebar match text missing');
  await page.locator('.project-chat .nav').first().click();
  await page.locator('#detail-matches .search-hit').waitFor();
  if (await page.locator('#heading').textContent() !== 'Race Studio') throw Error('Search hit did not select its project');
  if (!await page.evaluate(() => { const r = document.querySelector('#detail-matches .search-hit').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })) throw Error('Match is not in view');
  await page.locator('#project-search').fill(''); await page.getByRole('button',{name:'Close details'}).click();
  // The board search shows the matching words on the card.
  await page.locator('#search').fill('zebra');
  const shots = [];
  for (const theme of ['dark','pearl']) for (const width of [1440,390]) {
    await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    await page.setViewportSize({width,height:width === 390 ? 844 : 1000});
    const hit = page.locator('.card-match .search-hit'); await hit.waitFor();
    if (!await page.evaluate(() => { const a = document.querySelector('.card-match .search-hit').getBoundingClientRect(), b = document.querySelector('.card-match').getBoundingClientRect(); return a.bottom <= b.bottom + 1 && a.right <= b.right + 1; })) throw Error('Card match is clipped at ' + width);
    await page.locator('.card-match').click(); await page.locator('#detail-matches .search-hit').waitFor();
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Overflow ' + width);
    await page.screenshot({path:`output/playwright/search-hit-${theme}-${width}.png`}); shots.push(`${theme} ${width}`);
    await page.getByRole('button',{name:'Close details'}).click();
  }
  await page.setViewportSize({width:1440,height:1000}); await page.locator('#search').fill(''); await page.locator('#all-projects').click();
  // A pinned chat is unpinned from its own chip, and focus moves to the next one.
  const pins = await page.locator('.focus-chip').count();
  await page.screenshot({path:'output/playwright/pins.png'});
  await page.locator('.focus-unpin').first().click();
  if (await page.locator('.focus-chip').count() !== pins - 1) throw Error('Unpin failed');
  if (!await page.evaluate(() => document.activeElement.matches('.focus-unpin, #search'))) throw Error('Unpin lost focus');
  if (errors.length) throw Error(errors.join('\n'));
  return shots;
}
