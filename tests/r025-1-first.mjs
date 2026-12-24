// r025 audit 1: the first day: no scale, S, Area by corners, cut-out, height; what is on screen at each step
import { run, sleep } from './r025-lib.mjs';
await run('a1', {}, async (t) => {
  const { page } = t;
  await t.shot('01-open');
  await t.key('a'); await t.shot('02-area-tool'); console.log('bar area:', await t.bar());
  await t.c(3, 3); await t.c(11, 3); await t.go(11, 8); console.log('bar 2 nodes no scale:', await t.bar());
  await t.c(11, 8); await t.go(3, 8); console.log('bar 3 nodes no scale:', await t.bar()); await t.shot('03-drawing-noscale');
  await t.c(3, 8); await t.c(3, 3); await sleep(300); await t.toastNow(); await t.shot('04-area-noscale'); await t.log('area without scale');
  await t.key('s'); await sleep(300); await t.shot('05-scale-pop');
  await page.fill('[data-scaletext]', '100'); await page.keyboard.press('Enter'); await sleep(400); await t.toastNow(); await t.log('scale 1:100: 40.00 m2, 26 m');
  console.log('tool after typed scale:', await t.bar()); await t.shot('06-after-scale');
  await t.fit();
  // cut-out: the area just drawn is selected still?
  await t.key('h'); console.log('bar cut-out:', await t.bar()); await t.shot('07-cutout-tool');
  await t.c(6, 5); await t.c(7, 5); await t.c(7, 6); await t.c(6, 6); await t.key('Enter'); await sleep(300); await t.toastNow(); await t.log('cut-out 1x1: 39.00, 30');
  console.log('bar after cut-out:', await t.bar()); await t.shot('08-after-cutout');
  // properties: height
  const H = page.locator('.qto-detail [data-num="ah"] input'); console.log('height field there:', await H.count());
  if (await H.count()) { await H.fill('3'); await H.press('Enter'); await sleep(300); await t.log('height 3: warea 90'); }
  await t.shot('09-height');
  console.log('bar now:', await t.bar());
});
