async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click();
  await page.getByRole('button',{name:'Git',exact:true}).click(); await page.waitForSelector('.git-patch');
  const height = selector => page.evaluate(selector => Math.round(document.querySelector(selector).getBoundingClientRect().height), selector);
  const drag = async (locator, dx, dy) => { const b = await locator.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, {steps:4}); await page.mouse.up(); };
  // Fit window: the separator between history and local changes.
  const tree = page.getByRole('separator',{name:'Resize history',exact:true});
  const order = await page.evaluate(() => [...document.querySelector('#git-dashboard').children].map(n => n.className.split(' ')[0]).filter(name => ['git-history','git-split','git-inspector'].includes(name)).join(' '));
  if (!order.startsWith('git-history git-split git-inspector')) throw Error('Separator is not between the panes: ' + order);
  const before = await height('.git-history-scroll'), diffBefore = await height('.git-diff-layout');
  await drag(tree, 0, 120);
  const after = await height('.git-history-scroll'), diffAfter = await height('.git-diff-layout');
  if (Math.abs(after - before - 120) > 2 || diffBefore - diffAfter < 100) throw Error('History drag: ' + JSON.stringify({before, after, diffBefore, diffAfter}));
  await tree.focus(); await page.keyboard.press('ArrowDown');
  if (await height('.git-history-scroll') !== after + 16) throw Error('Arrow key did not resize the history');
  if (await tree.getAttribute('aria-valuenow') !== String(after + 16)) throw Error('Separator value not announced');
  const shots = [];
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    for (const width of [1440,390]) { await page.setViewportSize({width,height:1000});
      const layout = await page.evaluate(() => { const split = document.querySelector('.git-split').getBoundingClientRect(), history = document.querySelector('.git-history').getBoundingClientRect(), inspector = document.querySelector('.git-inspector').getBoundingClientRect();
        return { overflow: document.documentElement.scrollWidth > innerWidth, between: split.top >= history.bottom - 1 && split.bottom <= inspector.top + 1, gap: Math.round(inspector.top - history.bottom) }; });
      if (layout.overflow || !layout.between) throw Error('Separator layout ' + theme + ' ' + width + ': ' + JSON.stringify(layout));
      await page.screenshot({path:`output/playwright/separators-${theme}-${width}.png`}); shots.push(theme + ' ' + width); } }
  await page.setViewportSize({width:1440,height:1000});
  await page.reload(); await page.getByRole('button',{name:'Git',exact:true}).click(); await page.waitForSelector('.git-patch');
  if (await height('.git-history-scroll') !== after + 16) throw Error('History height was not remembered');
  await page.getByRole('separator',{name:'Resize history',exact:true}).dblclick();
  if (await height('.git-history-scroll') > 200) throw Error('Double-click did not return the history to its automatic size');
  // Custom sizes: the diff has its own separator and the number field follows it.
  await page.getByRole('button',{name:'Fit window',exact:true}).click();
  const diff = page.getByRole('separator',{name:'Resize diff',exact:true}); await diff.scrollIntoViewIfNeeded();
  const diffCustom = await height('.git-diff-layout'); await drag(diff, 0, -100);
  if (Math.abs(await height('.git-diff-layout') - (diffCustom - 100)) > 2) throw Error('Diff drag failed');
  if (await page.getByRole('spinbutton',{name:'Diff height in pixels'}).inputValue() !== String(diffCustom - 100)) throw Error('Diff height field not updated');
  await page.getByRole('button',{name:'Fit window',exact:true}).click();
  if (await diff.isVisible()) throw Error('Diff separator shown in Fit window, where the diff already fills the space');
  // Docked: history and changes sit side by side with a vertical separator.
  await page.getByRole('button',{name:'Keep at bottom',exact:true}).click();
  const dock = page.getByRole('separator',{name:'Resize history',exact:true}); await dock.waitFor();
  if (await dock.getAttribute('aria-orientation') !== 'vertical') throw Error('Docked separator should be vertical');
  const width = () => page.evaluate(() => Math.round(document.querySelector('.git-history').getBoundingClientRect().width));
  const dockBefore = await width(); await drag(dock, -120, 0);
  if (Math.abs(await width() - (dockBefore - 120)) > 2) throw Error('Docked drag: ' + dockBefore + ' -> ' + await width());
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Docked overflow ' + theme);
    await page.screenshot({path:`output/playwright/separators-docked-${theme}.png`}); shots.push('docked ' + theme); }
  await page.getByRole('button',{name:'Keep at bottom',exact:true}).click();
  return {shots, errors, checks:['history separator drag','keyboard resize','remembered size','double-click reset','diff separator in custom sizes','docked vertical separator']};
}
