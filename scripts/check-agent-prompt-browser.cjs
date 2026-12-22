async page => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const prompt = page.locator('#agent-prompt'), shots = [];
  const post = data => page.evaluate(data => window.dispatchEvent(new MessageEvent('message', { data })), data);
  const mcp = value => post({ type: 'features', features: { skills: [], mcp: value } });
  await page.setViewportSize({width:1440,height:1000}); await prompt.waitFor();
  await mcp({ claude: false, codex: true });
  if (!/^Claude Code is not connected/.test(await prompt.innerText())) throw Error('Prompt does not name the missing agent');
  for (const theme of ['dark','pearl']) for (const width of [1440,900,390]) {
    await post({ type: 'theme', theme }); await page.setViewportSize({width,height:width === 390 ? 844 : 1000});
    if (width === 390) await page.locator('#sidebar-toggle').click();
    await prompt.waitFor();
    const fits = await page.evaluate(() => { const a = document.querySelector('#agent-prompt').getBoundingClientRect(), b = document.querySelector('#project-sidebar').getBoundingClientRect(), list = document.querySelector('#projects').getBoundingClientRect();
      return a.left >= b.left && a.right <= b.right && a.bottom <= innerHeight && a.top >= list.bottom - 1 && document.documentElement.scrollWidth <= innerWidth; });
    if (!fits) throw Error(`Prompt layout ${theme} ${width}`);
    await page.screenshot({path:`output/playwright/agent-prompt-${theme}-${width}.png`}); shots.push(`${theme} ${width}`);
    if (width === 390) await page.keyboard.press('Escape');
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('button',{name:'Connect Claude Code to Chat Atlas'}).click();
  await page.waitForFunction(() => /^Codex is not connected/.test(document.querySelector('#agent-prompt').innerText)); // The demo starts with Codex unconnected.
  const sent = await page.evaluate(() => window.atlasMessages.findLast(m => m.type === 'registerMcp'));
  if (sent.connect !== true || sent.agents.join() !== 'claude') throw Error('Wrong request: ' + JSON.stringify(sent));
  // A failed attempt keeps the prompt and says why.
  await post({ type: 'mcpRegistered', text: 'Install Node.js and add it to PATH.' }); await mcp({ claude: false, codex: null });
  if (!/Install Node\.js/.test(await prompt.innerText())) throw Error('Failure reason missing');
  // Not now lasts across reloads (the demo reports Codex unconnected), and a connection lost later is reported again.
  await mcp({ claude: true, codex: false });
  await page.getByRole('button',{name:/^Not now/}).click();
  if (await prompt.isVisible()) throw Error('Not now was ignored');
  await page.reload(); await page.locator('.card').first().waitFor(); await mcp({ claude: true, codex: false });
  if (await prompt.isVisible()) throw Error('Not now was forgotten');
  await mcp({ claude: true, codex: true }); await mcp({ claude: true, codex: false });
  if (!await prompt.isVisible()) throw Error('Lost connection was not reported');
  if (errors.length) throw Error(errors.join('\n'));
  return shots;
}
