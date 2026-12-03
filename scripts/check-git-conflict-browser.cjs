async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click();
  await page.getByRole('button',{name:'Git',exact:true}).click(); await page.waitForSelector('.git-patch');
  // Checkbox staging in the normal fixture.
  const box = page.getByRole('checkbox',{name:'Staged: media/board.js',exact:true});
  if (await box.isChecked()) throw Error('Unstaged file shows as staged');
  await box.check(); await page.getByRole('button',{name:'Commit staged (1)',exact:true}).waitFor();
  if (!await page.getByRole('checkbox',{name:'Staged: media/board.js',exact:true}).isChecked()) throw Error('Staged file not ticked');
  await page.getByRole('checkbox',{name:'Staged: media/board.js',exact:true}).uncheck(); await page.getByRole('button',{name:'Commit all (3)',exact:true}).waitFor();
  // A paused merge with one conflicted file, and a refused pull that offers Stash and pull.
  // The demo host answers each read about 80 ms later, so a fixture is only injected once that reply has landed.
  const conflict = async resolved => { await page.waitForTimeout(400); await inject(resolved); };
  const inject = resolved => page.evaluate(resolved => { const m = window.atlasMessages.filter(m => m.type === 'gitDashboard').at(-1); const base = {root:'Conflict fixture',branch:'main',head:'a'.repeat(40),commits:[],branchRefs:[],remotes:['origin'],upstream:'origin/main',tracking:[1,1],indexVersion:'demo',operation:'merge'};
    window.postMessage({type:'gitDashboard',projectKey:m.projectKey,requestId:m.requestId,dashboard:{...base,changes:[{file:'media/board.js',code:resolved?'M ':'UU'},{file:'notes.txt',code:'A '}]}});
    const d = window.atlasMessages.filter(m => m.type === 'gitDiff').at(-1);
    window.postMessage({type:'gitDiff',projectKey:d.projectKey,requestId:d.requestId,diff:{files:['media/board.js','notes.txt'],file:'media/board.js',changes:[{file:'media/board.js',code:resolved?'M ':'UU'},{file:'notes.txt',code:'A '}],patch:'@@ -1,2 +1,6 @@\n context\n+<<<<<<< HEAD\n+mine\n+=======\n+incoming\n+>>>>>>> origin/main',truncated:false}}); }, resolved);
  await conflict(false); await page.getByRole('button',{name:'Abort merge',exact:true}).waitFor();
  await page.getByRole('button',{name:'media/board.js, Unmerged',exact:true}).waitFor(); await page.getByRole('button',{name:'Keep mine',exact:true}).waitFor();
  const state = await page.evaluate(() => ({ text: document.querySelector('.git-conflict-state').textContent, proceed: document.querySelector('[data-action=continue]').disabled, pull: document.querySelector('[data-action=pull]').disabled, commit: document.querySelector('.git-commit-form .primary').disabled, heading: [...document.querySelectorAll('.git-file-heading button')].map(n => n.textContent) }));
  if (state.text !== 'Merge in progress: 1 file in conflict' || !state.proceed || !state.pull || !state.commit || !['Keep mine','Take incoming','Open file','Mark resolved'].every(name => state.heading.includes(name))) throw Error('Conflict state: ' + JSON.stringify(state));
  const shots = [];
  for (const theme of ['dark','pearl']) { await page.evaluate(theme => window.dispatchEvent(new MessageEvent('message',{data:{type:'theme',theme}})), theme);
    for (const width of [1440,390]) { await page.setViewportSize({width,height:1000}); await page.evaluate(() => window.scrollTo(0,0));
      const layout = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const check = r('.git-file-check'), row = r('.git-file-row.checkable'), status = r('.git-file-row.checkable .git-file-status');
        return { overflow: document.documentElement.scrollWidth > innerWidth, checkInsideRow: check.left >= row.left && check.right <= status.left + 1, centered: Math.abs((check.top + check.bottom) / 2 - (status.top + status.bottom) / 2) <= 1,
          actions: [...document.querySelectorAll('.git-operation-actions button')].map(n => { const b = n.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height)]; }) }; });
      if (layout.overflow || !layout.checkInsideRow || !layout.centered || layout.actions[0][0] !== layout.actions[1][0] || layout.actions[0][1] !== layout.actions[1][1]) throw Error('Conflict layout ' + theme + ' ' + width + ': ' + JSON.stringify(layout));
      await page.screenshot({path:`output/playwright/conflict-${theme}-${width}.png`,fullPage:true}); shots.push(theme + ' ' + width); } }
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'Keep mine',exact:true}).click();
  const sent = await page.evaluate(() => window.atlasMessages.filter(m => m.type === 'gitOperation').at(-1));
  if (sent.action !== 'resolve' || sent.side !== 'mine' || sent.file !== 'media/board.js') throw Error('Resolve message: ' + JSON.stringify(sent));
  await page.waitForFunction(() => document.querySelector('.git-operation-status')?.textContent.includes('completed'));
  await conflict(true); await page.waitForFunction(() => document.querySelector('.git-conflict-state')?.textContent === 'Merge in progress: all conflicts resolved');
  if (await page.locator('[data-action=continue]').isDisabled() || !await page.locator('[data-action=continue]').evaluate(n => n.classList.contains('primary'))) throw Error('Continue should be the enabled next step');
  // Refused pull offers the stash retry inside the status line.
  await page.evaluate(() => { const m = window.atlasMessages.filter(m => m.type === 'gitDashboard').at(-1); window.postMessage({type:'gitDashboard',projectKey:m.projectKey,requestId:m.requestId,dashboard:{root:'Fixture',branch:'main',head:'a'.repeat(40),commits:[],branchRefs:[],remotes:['origin'],upstream:'origin/main',tracking:[0,1],indexVersion:'demo',operation:'',changes:[{file:'media/board.js',code:' M'}]}});
    window.normalAtlasPost = window.atlasPreview.postMessage; window.atlasPreview.postMessage = m => m.type === 'gitOperation' && m.action === 'pull' && !m.autostash ? setTimeout(() => window.postMessage({type:m.type,projectKey:m.projectKey,requestId:m.requestId,error:'Pull stopped: incoming commits change files you edited (media/board.js). Nothing was changed. Stash and pull sets your changes aside, pulls, and puts them back.',autostash:true}),50) : window.normalAtlasPost(m); });
  await page.locator('[data-action=pull]:not([disabled])').click(); await page.getByRole('button',{name:'Stash and pull',exact:true}).click();
  await page.waitForFunction(() => window.atlasMessages.some(m => m.type === 'gitOperation' && m.action === 'pull' && m.autostash === true));
  return {shots, errors, checks:['checkbox staging','conflict state','file resolution actions','continue after resolving','stash and pull retry']};
}
