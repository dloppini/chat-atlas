async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.waitForSelector('.project-chat');
  const names = () => page.evaluate(() => [...document.querySelectorAll('#projects .project-entry .project-name')].map(n => n.textContent));
  const chats = () => page.evaluate(() => [...document.querySelectorAll('#projects .project-chat-title')].map(n => n.textContent));
  const all = await names();
  const search = page.locator('#project-search');
  // Project name, loose: case-insensitive and inside a word.
  await search.fill('SUSPENS'); let shown = await names();
  if (!shown.includes('Suspension Lab') || shown.length >= all.length) throw Error('Name search: ' + shown);
  // Chat content: the project appears with only its matching chats.
  await search.fill('replay picker'); shown = await names(); let titles = await chats();
  if (JSON.stringify(shown) !== '["Race Studio"]' || JSON.stringify(titles) !== '["Replay picker navigation"]') throw Error('Chat search: ' + JSON.stringify({shown, titles}));
  // Matched words are marked, in the chat title and in the project name, without changing the visible text.
  const marks = await page.evaluate(() => ({ chat: [...document.querySelectorAll('#projects .project-chat-title .search-hit')].map(m => m.textContent), title: document.querySelector('#projects .project-chat-title').textContent }));
  if (JSON.stringify(marks.chat) !== '["Replay","picker"]' || marks.title !== 'Replay picker navigation') throw Error('Chat marks: ' + JSON.stringify(marks));
  await search.fill('lab SUSP'); const nameMarks = await page.evaluate(() => [...document.querySelectorAll('#projects .project-name .search-hit')].map(m => m.textContent));
  if (JSON.stringify(nameMarks) !== '["Susp","Lab"]') throw Error('Name marks: ' + JSON.stringify(nameMarks));
  await search.fill('replay picker');
  // No match says so; Escape clears and restores every project.
  await search.fill('zzqx'); if (await page.locator('.project-search-empty').count() !== 1) throw Error('Empty state missing');
  await search.press('Escape'); if (await search.inputValue() !== '' || JSON.stringify(await names()) !== JSON.stringify(all)) throw Error('Escape did not clear');
  const shots = [];
  await search.fill('race');
  for (const theme of ['dark','pearl']) for (const width of [1440, 390]) {
    await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    await page.setViewportSize({width,height:width === 390 ? 844 : 1000});
    if (width === 390) { await page.locator('#sidebar-toggle').click(); await page.locator('#project-drawer #project-search').waitFor(); }
    const layout = await page.evaluate(() => { const box = document.querySelector('#project-search').closest('.search').getBoundingClientRect(), sort = document.querySelector('#project-sort').getBoundingClientRect(), rail = document.querySelector('#project-sidebar').getBoundingClientRect();
      return { overflow: document.documentElement.scrollWidth > innerWidth, inside: box.left >= rail.left && sort.right <= rail.right + 1, // In a sidebar too narrow for one row the search sits above the sort control.
        centred: sort.top >= box.bottom || Math.abs((box.top + box.bottom) / 2 - (sort.top + sort.bottom) / 2) <= 1.5 }; });
    if (layout.overflow || !layout.inside || !layout.centred) throw Error(`Search layout ${theme} ${width}: ` + JSON.stringify(layout));
    await page.screenshot({path:`output/playwright/project-search-${theme}-${width}.png`}); shots.push(`${theme} ${width}`);
    if (width === 390) await page.locator('#close-projects').click();
  }
  if (errors.length) throw Error(errors.join('\n'));
  return shots;
}
