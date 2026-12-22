async page => {
  const results=[];
  const phoneContext=await page.context().browser().newContext({viewport:{width:390,height:900},hasTouch:true,isMobile:true});
  try {
    const phone=await phoneContext.newPage();
    for (const [surface,width] of [[page,1440],[phone,390]]) {
      await surface.setViewportSize({width,height:900});await surface.goto('http://127.0.0.1:4317');
      for (const theme of ['dark','pearl']) {
        await surface.evaluate(theme => window.dispatchEvent(new MessageEvent('message', {data: {type: 'theme', theme}})), theme);
        await surface.getByRole('button',{name:'Features and settings',exact:true}).click();
        const menu=surface.locator('#features-menu');await menu.waitFor();
        await surface.waitForSelector('.feature-row');
        const geometry=await surface.evaluate(()=>{
          const m=document.getElementById('features-menu').getBoundingClientRect();
          const rows=[...document.querySelectorAll('.feature-row')].map(r=>{const c=r.querySelector('.feature-switch,.feature-choice').getBoundingClientRect(),h=r.querySelector('.feature-help').getBoundingClientRect();
            return {name:r.querySelector('.feature-name').textContent,on:r.classList.contains('on'),bg:getComputedStyle(r).backgroundColor,controlRight:Math.round(c.right),helpH:h.height,controlH:c.height};});
          return {left:m.left,right:m.right,overflow:document.documentElement.scrollWidth>innerWidth,rows};
        });
        if(geometry.overflow||geometry.left<0||geometry.right>width)throw Error('Features menu leaves the viewport '+JSON.stringify({width,l:geometry.left,r:geometry.right,o:geometry.overflow}));
        if(new Set(geometry.rows.map(r=>r.controlRight)).size!==1)throw Error('Feature controls are not right-aligned');
        if(!geometry.rows.find(r=>r.name==='Connect Claude Code').on||geometry.rows.find(r=>r.name==='Connect Codex').on)throw Error('Connected MCP row is not marked active');
        if(width===390&&geometry.rows.some(r=>r.helpH<44))throw Error('Small help touch target');
        const help=surface.getByRole('button',{name:'About Behind-main alerts'});await help.hover();
        await surface.waitForFunction(()=>getComputedStyle(document.getElementById('feature-behind-help')).opacity==='1');
        await surface.screenshot({path:`output/playwright/features-${theme}-${width}.png`});
        await surface.getByRole('switch',{name:'Highlight active files'}).click();
        await surface.waitForFunction(()=>document.querySelector('[aria-labelledby=feature-highlight]').getAttribute('aria-checked')==='true');
        await surface.getByRole('switch',{name:'Highlight active files'}).click();
        await surface.keyboard.press('Escape');
        if(await menu.evaluate(n=>n.matches(':popover-open')))throw Error('Escape does not close the menu');
        results.push({width,theme,...geometry});
      }
    }
  } finally {await phoneContext.close();}
  return results;
}
