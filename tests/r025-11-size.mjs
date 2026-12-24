// r025 audit 11: what the size boxes make of mm, "200mm", "3.6m"; a drag of a few pixels; the bar at 1366 while drawing
import { run, sleep } from './r025-lib.mjs';
await run('a11', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  await t.key('a', 'r'); await t.c(3, 3); await t.c(11, 8); await t.key('Escape', 'Escape', 'Escape'); await t.c(9, 7); await sleep(250);
  const put = async (name, v) => { const b = page.locator(`.field[data-num="${name}"] input`).first(); await b.click(); await b.fill(v); await b.press('Enter'); await sleep(250); const q = (await t.items())[0]; console.log(`   ${name} typed "${v}": box "${await b.inputValue()}"`, JSON.stringify({ area: q.area, vol: q.vol, warea: q.warea }), '| panel', (await page.locator('.qd-big').innerText()).replace(/\s+/g, ' ')); };
  await put('d', '200'); await t.shot('01-thickness-200'); await t.toastNow(); await put('d', '200mm'); await put('d', '0.2 m'); await put('d', '0.2'); await put('ah', '3600'); await put('ah', '3.6m'); await put('ah', '360cm'); await t.toastNow();
  await put('ah', ''); await put('d', '');
  // a drag of 3, 5 and 9 px on a picked area: does it move?
  await t.key('Escape', 'Escape'); const box = await page.locator('.qto-center.live canvas').first().boundingBox(); console.log('   canvas', JSON.stringify(box));
  const pts = async () => JSON.stringify((await t.shapes())[0].pts[0]);
  await t.c(9, 7); const a = await pts(); for (const px of [2, 4, 6, 10]) { await t.go(9, 7); const at = await page.evaluate(() => null); await page.mouse.down(); const p = await t.p(9, 7); await page.mouse.move(p[0] + px, p[1], { steps: 2 }); await page.mouse.up(); await sleep(200); console.log(`   dragged ${px} px:`, a, '->', await pts()); if ((await pts()) !== a) { await t.toastNow(); await t.key('Control+z'); await sleep(150); } }
  // a drag beginning off any shape
  await page.setViewportSize?.({ width: 1366, height: 768 }).catch(() => {}); 
});
