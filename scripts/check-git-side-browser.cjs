async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click();
  await page.getByRole('button',{name:'Git',exact:true}).click(); await page.waitForSelector('.git-patch');
  await page.getByRole('button',{name:'Keep at side',exact:true}).click();
  const panel = page.locator('#git-dashboard'); await page.waitForSelector('.git-dock-side #git-dashboard .git-patch');
  const geometry = () => page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), dash = r('#git-dashboard'), main = r('#main');
    return { parent: document.querySelector('#git-dashboard').parentElement.tagName, dashLeft: Math.round(dash.left), dashRight: Math.round(dash.right), dashTop: Math.round(dash.top), dashHeight: Math.round(dash.height), mainRight: Math.round(main.right), view: innerWidth, viewH: innerHeight,
      overflow: document.documentElement.scrollWidth > innerWidth, boardVisible: !document.querySelector('#board').hidden, resizerShown: !document.querySelector('#git-side-resizer').hidden }; });
  let g = await geometry();
  if (g.parent !== 'DIV' || g.dashLeft < g.mainRight - 1 || g.dashRight > g.view + 1 || g.dashHeight !== g.viewH || g.overflow || !g.boardVisible || !g.resizerShown) throw Error('Side layout: ' + JSON.stringify(g));
  if (await page.getByRole('button',{name:'Keep at side',exact:true}).getAttribute('aria-pressed') !== 'true' || await page.getByRole('button',{name:'Keep at bottom',exact:true}).getAttribute('aria-pressed') !== 'false') throw Error('Placement buttons do not show the active side');
  // The panel's own sections stack and nothing in it overflows sideways.
  const inner = await page.evaluate(() => { const dash = document.querySelector('#git-dashboard'); return { sideways: dash.scrollWidth > dash.clientWidth, order: ['.git-history','.git-split','.git-inspector'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().top)), diff: Math.round(document.querySelector('.git-diff-layout').getBoundingClientRect().height) }; });
  if (inner.sideways || !(inner.order[0] < inner.order[1] && inner.order[1] < inner.order[2]) || inner.diff < 280) throw Error('Panel content: ' + JSON.stringify(inner));
  // Resizing: drag the grip, arrow keys, double-click, and persistence.
  const grip = page.getByRole('separator',{name:'Resize Git panel',exact:true}); const b = await grip.boundingBox();
  const width = () => page.evaluate(() => Math.round(document.querySelector('#git-dashboard').getBoundingClientRect().width));
  const before = await width(); await page.mouse.move(b.x + b.width / 2, b.y + 200); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 - 100, b.y + 200, {steps:4}); await page.mouse.up();
  if (Math.abs(await width() - (before + 100)) > 2) throw Error('Side drag: ' + before + ' -> ' + await width());
  await grip.focus(); await page.keyboard.press('ArrowRight'); if (await width() !== before + 100 - 16) throw Error('Arrow key did not narrow the panel');
  const kept = await width(); await page.reload(); await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click(); await page.waitForSelector('.git-dock-side #git-dashboard .git-commit');
  if (await width() !== kept) throw Error('Width not remembered');
  await grip.dblclick(); if (await width() !== 520) throw Error('Double-click did not reset the width');
  // The same Git state works in the side panel: stage a file and keep the placement.
  await page.getByRole('checkbox',{name:'Staged: media/board.js',exact:true}).check(); await page.getByRole('button',{name:'Commit staged (1)',exact:true}).waitFor();
  if (!await page.evaluate(() => document.body.classList.contains('git-dock-side'))) throw Error('Staging moved the panel');
  const shots = [];
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    await page.screenshot({path:`output/playwright/git-side-${theme}-1440.png`}); shots.push(theme + ' 1440'); }
  // Detail panel and side panel can both be open.
  await page.getByRole('button',{name:'Details'}).first().click(); await page.waitForSelector('#detail:not([hidden])');
  g = await geometry(); if (g.overflow || g.dashRight > g.view) throw Error('Detail beside side panel: ' + JSON.stringify(g));
  await page.screenshot({path:'output/playwright/git-side-detail-1440.png'});
  await page.locator('#detail .detail-head button').click();
  // Narrow window: the side choice is kept but the panel sits at the bottom.
  await page.setViewportSize({width:1000,height:900}); await page.waitForFunction(() => document.querySelector('#git-dashboard').parentElement.tagName === 'MAIN');
  g = await geometry(); if (g.parent !== 'MAIN' || g.resizerShown || g.overflow) throw Error('Narrow window: ' + JSON.stringify(g));
  await page.setViewportSize({width:1440,height:900}); await page.waitForFunction(() => document.querySelector('#git-dashboard').parentElement.tagName === 'DIV').catch(() => {}); g = await geometry(); if (g.parent !== 'DIV') throw Error('Side panel did not return when the window grew');
  // Switching placement: bottom, then release.
  await page.getByRole('button',{name:'Keep at bottom',exact:true}).click(); g = await geometry(); if (g.parent !== 'MAIN' || g.resizerShown) throw Error('Bottom placement: ' + JSON.stringify(g));
  if (await page.getByRole('button',{name:'Keep at bottom',exact:true}).getAttribute('aria-pressed') !== 'true') throw Error('Bottom not pressed');
  await page.screenshot({path:'output/playwright/git-bottom-after-side-1440.png'}); shots.push('bottom 1440');
  await page.getByRole('button',{name:'Keep at bottom',exact:true}).click();
  if (await page.locator('#git-dashboard').isVisible()) throw Error('Panel still shown after release');
  if (errors.length) throw Error(errors.join('; '));
  return {shots, checks:['side column','stacked sections','drag, keys, reset, remembered','staging in the side panel','with details open','narrow window falls back to bottom','switch to bottom and release']};
}
