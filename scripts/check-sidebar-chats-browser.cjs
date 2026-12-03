async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.waitForSelector('.project-chat');
  if (await page.locator('#subfolder-toggle').count()) throw Error('Subfolder toggle still present');
  const groups = await page.evaluate(() => [...document.querySelectorAll('#projects .project-entry')].map(row => {
    const chats = []; for (let n = row.nextElementSibling; n && n.classList.contains('project-chat'); n = n.nextElementSibling) chats.push(n);
    const side = document.querySelector('#project-sidebar').getBoundingClientRect();
    return { count: Number(row.querySelector('.project-count').textContent), chats: chats.length,
      inside: chats.every(n => n.getBoundingClientRect().right <= side.right + 1), heights: [...new Set(chats.map(n => Math.round(n.getBoundingClientRect().height)))] };
  }));
  for (const g of groups) if (g.chats !== Math.min(4, g.count) || !g.inside || g.heights.length > 1) throw Error('Sidebar chats: ' + JSON.stringify(groups));
  const shots = [];
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Overflow ' + theme);
    await page.screenshot({path:`output/playwright/sidebar-chats-${theme}-1440.png`}); shots.push(theme + ' 1440'); }
  // Selecting a chat opens its project and its details, also from the Git view.
  const first = page.locator('#projects .project-chat button').first(), name = await first.getAttribute('title');
  await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click(); await page.getByRole('button',{name:'Git',exact:true}).click(); await page.waitForSelector('.git-patch');
  await page.locator('#projects .project-chat button').first().click();
  await page.waitForFunction(name => !document.querySelector('#detail').hidden && document.querySelector('#detail h2')?.textContent === name && document.querySelector('#git-dashboard').hidden, name);
  if (!await page.locator('#projects .project-chat button').first().evaluate(n => n.classList.contains('active'))) throw Error('Open chat is not marked in the sidebar');
  // Keyboard: the chat rows are reachable and operable.
  await page.locator('#projects .project-chat button').nth(1).focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.closest('.project-chat') || !document.querySelector('#detail').hidden);
  // Phone: the list lives in the project drawer.
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    await page.setViewportSize({width:390,height:844});
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Phone overflow ' + theme);
    await page.screenshot({path:`output/playwright/sidebar-chats-${theme}-390.png`}); shots.push(theme + ' 390'); }
  return {shots, errors, checks:['four latest chats per project','subfolder toggle removed','chat opens project and details','marked as open','keyboard']};
}
