async page => {
  const results=[];
  await page.setViewportSize({width:1440,height:900});await page.goto('http://127.0.0.1:4317');
  for (const theme of ['dark','pearl']) {
    await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message', {data: {type: 'theme', theme}})), theme);
    await page.getByRole('button',{name:'Features and settings',exact:true}).click();
    await page.locator('#features-menu').waitFor();
    await page.getByRole('button',{name:/^Agent skills/}).click();
    await page.waitForSelector('.skill-row');
    const geometry=await page.evaluate(()=>{
      const m=document.getElementById('features-menu').getBoundingClientRect(),list=document.getElementById('feature-list');
      const rows=[...document.querySelectorAll('.skill-row')].map(r=>({right:Math.round(r.querySelector('.feature-switch').getBoundingClientRect().right),help:Math.round(r.querySelector('.feature-help').getBoundingClientRect().right),nameOverflow:r.querySelector('.feature-name').scrollWidth>r.querySelector('.feature-name').clientWidth+1}));
      const head=[...document.querySelectorAll('.features-head > *')].map(n=>{const b=n.getBoundingClientRect();return {top:Math.round(b.top),bottom:Math.round(b.bottom),h:Math.round(b.height)};});
      return {left:m.left,right:m.right,bottom:m.bottom,scrolls:list.scrollHeight>list.clientHeight,groups:document.querySelectorAll('.skill-group').length,rows,head,overflow:document.documentElement.scrollWidth>innerWidth};
    });
    if(geometry.overflow||geometry.left<0||geometry.right>1440||geometry.bottom>900)throw Error('Skills menu leaves the viewport '+JSON.stringify(geometry));
    if(new Set(geometry.rows.map(r=>r.right)).size!==1||new Set(geometry.rows.map(r=>r.help)).size!==1)throw Error('Skill controls are not aligned');
    if(geometry.rows.some(r=>r.nameOverflow))throw Error('A skill name overflows');
    if(!geometry.scrolls)throw Error('Long skill list does not scroll inside the menu');
    if(Math.abs((geometry.head[0].top+geometry.head[0].bottom)-(geometry.head[1].top+geometry.head[1].bottom))>2)throw Error('Header controls are not centred on one line '+JSON.stringify(geometry.head));
    const first=page.locator('.skill-row').first(),about=first.locator('.feature-help');
    await about.click();
    if(await first.locator('.skill-help').isHidden())throw Error('Help does not open');
    if(await about.getAttribute('aria-expanded')!=='true')throw Error('Help button does not report expanded');
    await page.screenshot({path:`output/playwright/skills-${theme}-1440.png`});
    const sw=page.locator('.skill-row').nth(1).locator('.feature-switch'),before=await sw.getAttribute('aria-checked');
    await sw.focus();await page.keyboard.press('Enter');
    await page.waitForFunction(b=>document.querySelectorAll('.skill-row')[1].querySelector('.feature-switch').getAttribute('aria-checked')!==b,before);
    if(!(await page.evaluate(()=>document.activeElement?.classList.contains('feature-switch'))))throw Error('Focus is lost after switching a skill');
    await page.keyboard.press('Enter');
    await page.waitForFunction(b=>document.querySelectorAll('.skill-row')[1].querySelector('.feature-switch').getAttribute('aria-checked')===b,before);
    await about.click();
    await page.getByRole('button',{name:'Features',exact:true}).click();
    await page.waitForSelector('.feature-row:not(.skill-row)');
    await page.keyboard.press('Escape');
    results.push({theme,groups:geometry.groups,rows:geometry.rows.length});
  }
  return results;
}
