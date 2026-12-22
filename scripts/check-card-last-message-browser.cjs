async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.card').first().waitFor();
  const last = 'Last reply: the replay picker keeps its place now. ' + 'Longer text that must be cut. '.repeat(12);
  const target = await page.evaluate(last => { const board = JSON.parse(localStorage.getItem('atlasDemoData')), s = board.sessions.find(s => s.title === 'Replay picker navigation');
    s.preview = last; s.note = 'Check the picker on a phone'; s.status = 'Waiting'; s.searchText = 'Keep the Zebra crossing visible on replay.'; localStorage.setItem('atlasDemoData', JSON.stringify(board)); return { key: s.key, project: s.project }; }, last);
  await page.reload(); await page.locator('.card').first().waitFor();
  const card = page.locator(`article.card[data-key="${target.key}"]`), shots = [];
  for (const search of ['', 'zebra']) {
    await page.setViewportSize({width:1440,height:1000});
    if (!search) await page.locator('.project-name', {hasText: target.project}).first().click();
    await page.locator('#search').fill(search);
    for (const theme of ['dark','pearl']) for (const width of [1440,768,390]) {
      await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
      await page.setViewportSize({width,height:width === 390 ? 844 : 1000});
      await card.waitFor();
      const seen = await card.evaluate(card => { const lines = [...card.querySelectorAll('.card-preview')].map(e => { const r = e.getBoundingClientRect(); return { text: e.textContent.slice(0, 40), left: Math.round(r.left), top: r.top, bottom: r.bottom, height: r.height }; });
        return { lines, bottom: card.querySelector('.card-bottom').getBoundingClientRect().top, open: Math.round(card.querySelector('.card-open').getBoundingClientRect().left), overflow: document.documentElement.scrollWidth > innerWidth }; });
      const where = `${search || 'next'} ${theme} ${width}`;
      if (seen.lines.length !== 2 || !seen.lines[1].text.startsWith('Last reply') || !seen.lines[1].height) throw Error(where + ' last message missing ' + JSON.stringify(seen));
      if (seen.lines[0].left !== seen.lines[1].left || seen.lines[1].top < seen.lines[0].bottom) throw Error(where + ' misaligned ' + JSON.stringify(seen));
      if (seen.overflow) throw Error(where + ' overflow');
      await page.screenshot({path:`output/playwright/card-last-${search || 'next'}-${theme}-${width}.png`}); shots.push(where);
    }
  }
  await page.setViewportSize({width:1440,height:1000}); await page.locator('#search').fill('');
  await page.evaluate(key => window.dispatchEvent(new MessageEvent('message',{data:{type:'activity',sessions:[{key,running:true,attention:'',preview:'Newest reply <b>as text</b>'}]}})), target.key);
  if (await card.locator('.card-last').textContent() !== 'Newest reply <b>as text</b>') throw Error('Live update missing');
  if (errors.length) throw Error(errors.join('\n'));
  return shots;
}
