// r025 audit 4: Select: picking, corners, nodes, copy, split, join, delete, undo; what the usual keys do
import { run, sleep } from './r025-lib.mjs';
await run('a4', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const last = async (w) => console.log('   ' + w + ':', JSON.stringify((await t.shapes()).map((s) => [s.ti, s.k, 'x' + s.m, s.holes ? s.holes + ' holes' : '', s.pts])).slice(0, 560));
  await t.key('a', 'r'); await t.c(3, 3); await t.c(11, 8); await t.key('Escape'); console.log('bar 1 Esc:', await t.bar()); await t.key('Escape'); console.log('bar 2 Esc:', await t.bar()); await t.key('Escape'); console.log('bar 3 Esc:', await t.bar());
  await t.c(4, 7); console.log('selected:', await page.locator('.qto-detail .qd-name').inputValue().catch(() => 'no properties')); await t.shot('01-selected');
  await t.drag([11, 8], [11, 9]); await last('corner dragged 1 m down (a rectangle stays one)'); await t.log('8 x 6 = 48');
  await t.key('Control+z'); await sleep(200); await last('Ctrl+Z');
  await t.dbl(7, 3); await last('double-click on an edge: a node'); await t.dbl(7, 3); await last('double-click on it: gone');
  await t.drag([4, 7], [15, 14], { mod: 'Alt' }); await last('Alt+drag: a copy'); await t.shot('02-copied');
  await t.key('Control+c'); await sleep(150); await t.key('Control+v'); await sleep(300); await last('Ctrl+C, Ctrl+V'); await t.toastNow();
  await t.key('Control+a'); await sleep(200); console.log('Ctrl+A: selected text?', await page.evaluate(() => String(getSelection()).length), await t.bar());
  await t.key('Escape'); await t.go(12.2, 25); await t.key('Control+a'); await sleep(200); await t.shot('03-ctrl-a');
  await t.key('Escape'); await t.c(4, 7); await page.mouse.click(...t.p(4, 7), { button: 'right' }); await sleep(300); await t.shot('04-menu-area'); console.log('menu area:', (await page.locator('.rowmenu').innerText()).replace(/\n+/g, ' | ')); await page.keyboard.press('Escape');
  await t.key('Delete'); await sleep(200); await last('Delete'); await t.toastNow(); await t.key('Control+z'); await sleep(200); await last('Ctrl+Z after Delete');
  await t.key('Escape', 'Escape');
  // a length: continue, split, join, end grip
  await t.key('l'); await t.c(22, 3); await t.c(32, 3); await t.c(32, 9); await t.key('Enter', 'Escape', 'Escape', 'Escape');
  await t.c(27, 3); await page.mouse.click(...t.p(27, 3), { button: 'right' }); await sleep(300); await t.shot('05-menu-length'); console.log('menu length:', (await page.locator('.rowmenu').innerText()).replace(/\n+/g, ' | '));
  await page.click('.rowmenu button:has-text("Split here")'); await sleep(300); await t.toastNow(); await last('split'); await t.log('16 m still');
  await page.keyboard.press('Escape'); await t.c(24, 3); await page.keyboard.down('Shift'); await t.c(30, 3); await page.keyboard.up('Shift'); await page.mouse.click(...t.p(30, 3), { button: 'right' }); await sleep(300); console.log('menu two lengths:', (await page.locator('.rowmenu').innerText()).replace(/\n+/g, ' | ')); await t.shot('06-menu-two');
  await page.click('.rowmenu button:has-text("Join")'); await sleep(300); await last('joined');
  await t.c(32, 9); await sleep(200); console.log('end grip clicked:', await t.bar()); await t.shot('07-endgrip'); await t.key('7', '.', '5', 'Enter'); await sleep(200); await t.log('end 7.5: 17.5 m');
});
