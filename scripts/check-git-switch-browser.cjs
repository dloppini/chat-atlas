async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(() => localStorage.removeItem('atlasDemoUi')); await page.reload();
  await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click();
  // Ctrl+G opens Git from the conversations and returns to them, so one key flips between the two.
  await page.locator('#conversation-switch').focus();
  await page.keyboard.press('Control+g');
  await page.waitForSelector('.git-patch');
  if (await page.locator('#git-switch').getAttribute('aria-pressed') !== 'true' || !await page.locator('#git-switch:focus').count()) throw Error('Ctrl+G did not open Git');
  await page.keyboard.press('Control+g');
  if (await page.locator('#conversation-switch:focus').getAttribute('aria-pressed') !== 'true') throw Error('Ctrl+G did not return to conversations');
  // Without a selected project there is no repository to show.
  await page.getByRole('button',{name:/^All projects/}).click();
  await page.keyboard.press('Control+g');
  if (await page.locator('#git-switch').getAttribute('aria-pressed') === 'true') throw Error('Ctrl+G opened Git without a project');
  await page.getByRole('button',{name:/^Chat Atlas, 1 conversations/}).click();
  // Coming back to a repository that was read before shows it at once, while the fresh read is still running.
  await page.evaluate(() => {
    window.heldReads = []; window.normalAtlasPost = window.atlasPreview.postMessage;
    window.atlasPreview.postMessage = m => { if (m.type === 'gitDashboard' || m.type === 'gitDiff') { window.atlasMessages.push(m); window.heldReads.push(m.type); return; } return window.normalAtlasPost(m); };
  });
  const asked = await page.evaluate(() => window.atlasMessages.filter(m => m.type === 'gitDashboard').length);
  await page.keyboard.press('Control+g');
  await page.waitForSelector('.git-commit');
  const state = await page.evaluate(asked => ({ rows: document.querySelectorAll('.git-commit').length, files: document.querySelectorAll('.git-files [data-diff-file]').length,
    loading: !!document.querySelector('#git-dashboard .notice'), reads: window.atlasMessages.filter(m => m.type === 'gitDashboard').length - asked, held: window.heldReads }), asked);
  if (state.rows < 3 || state.files < 1 || state.loading) throw Error('Cached view not shown at once: ' + JSON.stringify(state));
  if (state.reads !== 1 || !state.held.includes('gitDiff')) throw Error('Fresh read and comparison were not both requested: ' + JSON.stringify(state));
  // The fresh read replaces the cached one when it arrives.
  await page.evaluate(() => { window.atlasPreview.postMessage = window.normalAtlasPost; window.postMessage({type:'refresh'}); });
  await page.keyboard.press('Control+g'); await page.keyboard.press('Control+g');
  await page.waitForSelector('.git-patch');
  if (errors.length) throw Error(errors.join('; '));
  return {errors, checks:['Ctrl+G opens Git','Ctrl+G returns','no project no Git','cached view at once','fresh read and diff requested together']};
}
