// r025 audit 5: Scale by two points, viewport, X/Y scale, Ruler, Note, clear
import { run, sleep } from './r025-lib.mjs';
await run('a5', {}, async (t) => {
  const { page } = t;
  const sc = () => t.model((m) => m.drawings.map((d) => { const p = m.pages.get(d.id + '.0'); return d.title + ' ' + (p?.scl ?? '-') + (p?.scyl ? ' / Y ' + p.scyl : ''); }).join(', ') + ' | viewports ' + m.regions.map((r) => r.scl).join(','));
  await t.key('s'); await sleep(300); await t.shot('00-scale-pop'); await page.click('[data-scalemeasure]'); await sleep(200); console.log('bar scale:', await t.bar()); await t.c(22, 3); await sleep(200); console.log('one end:', await t.bar()); await t.c(32, 3); await sleep(400); await t.shot('01-two-points');
  await page.fill('.modal input.input', '10000'); await sleep(200); await t.shot('02-real-length'); await page.keyboard.press('Enter'); await sleep(400); await t.toastNow(); console.log(await sc()); console.log('bar after:', await t.bar());
  await t.fit(); await t.key('a', 'r'); await t.c(3, 3); await t.c(11, 8); await t.log('8 x 5');
  await t.key('Escape', 'Escape', 'Escape');
  // the detail measured before its viewport is there, then the viewport
  await t.key('a', 'r'); await t.c(24, 14); await t.c(34, 21.5); await t.log('detail at the sheet scale: 40 + 75'); await t.key('Escape', 'Escape', 'Escape');
  await t.key('w'); console.log('bar viewport:', await t.bar()); await t.shot('03-viewport-tool'); await t.drag([23.2, 13], [35, 22.6]); await sleep(400); await t.shot('04-viewport-dialog');
  await page.click('.modal .scalepick .chip:has-text("1:20")'); await sleep(400); await t.toastNow(); console.log(await sc()); await t.log('now 40 + 2.00 x 1.50 = 43'); console.log('bar after viewport:', await t.bar());
  await t.fit(); await t.shot('05-viewport');
  await t.key('q'); console.log('bar ruler:', await t.bar()); await t.c(24, 14); await t.c(34, 14); await t.go(34, 15); console.log('ruler in the viewport (2.00 m to the corner):', await t.bar()); await t.key('Enter'); console.log('ruler ended:', await t.bar()); await t.shot('06-ruler');
  await t.c(22, 3); await t.go(32, 3); console.log('ruler on 10 m:', await t.bar()); await t.dbl(32, 3); console.log('after double-click:', await t.bar());
  await t.key('Escape'); console.log('Esc 1:', await t.bar()); await t.key('Escape'); console.log('Esc 2:', await t.bar());
  // two points inside the viewport: what is it the scale of?
  await t.key('s'); await sleep(300); await page.click('[data-scalemeasure]'); await sleep(200); await t.c(24, 14); await t.c(34, 14); await sleep(400); await t.shot('07-two-points-in-viewport'); console.log('dialog:', (await page.locator('.modal').innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 420));
  await page.fill('.modal input.input', '2000'); await page.keyboard.press('Enter'); await sleep(500); await t.toastNow(); console.log(await sc()); await t.log('should be as before: 43'); await t.shot('08-after-two-points-in-viewport');
  await t.key('Control+z'); await sleep(300); console.log('undo:', await sc());
  // two points on a sheet that has shapes: asked?
  await t.fit(); await t.key('s'); await sleep(300); await page.click('[data-scalemeasure]'); await sleep(200); await t.c(22, 3); await t.c(32, 3); await sleep(300); await page.fill('.modal input.input', '5000'); await sleep(150); await page.keyboard.press('Enter'); await sleep(500); console.log('asked before the shapes change?', await page.locator('[data-scaleask], .modal').count()); await t.toastNow(); console.log(await sc()); await t.key('Control+z'); await sleep(300);
  // note
  await t.fit(); await t.key('n'); console.log('bar note:', await t.bar()); await t.c(28, 25); await sleep(300); await t.shot('09-note'); await page.fill('.modal textarea', 'Check the level here'); await page.click('.modal button:has-text("Save note")'); await sleep(400); await t.toastNow(); console.log('bar after note:', await t.bar()); await t.shot('10-note-kept');
});
