// r025 audit 6: cut-outs: none selected, over the edge, under the "leave in" rule, rectangle, circle; typical floor finish; X/Y scale; Repeat, Times, Waste, Thickness
import { run, sleep } from './r025-lib.mjs';
await run('a6', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const say = async (w) => { const x = (await t.items()).at(-1); console.log('   ' + w + ':', JSON.stringify(x)); };
  await t.key('h'); console.log('cut-out with nothing selected:', await t.bar()); await t.c(6, 5); console.log('   a click:', await t.bar()); await t.shot('01-nothing-selected'); await t.key('Escape'); console.log('   Esc:', await t.bar());
  await t.key('a', 'r'); await t.c(3, 3); await t.c(11, 8); await t.key('h'); console.log('cut-out tool right after the area:', await t.bar());
  await t.key('r'); await t.c(6, 5); await t.go(7, 6); console.log('   live:', await t.bar()); await t.shot('02-cut-live'); await t.c(7, 6); await say('rectangle cut-out 1 x 1: 39 / 30'); console.log('   after it:', await t.bar());
  await t.c(9, 6); await t.go(9.5, 6); await t.key('0', '.', '5', 'Enter'); await sleep(200); await say('circle? (rectangle mode, 0.5 typed)');
  await t.key('o'); await t.c(4.5, 4.5); await t.go(5.2, 4.5); await t.key('1', '.', '0', 'Enter'); await sleep(200); await t.toastNow(); await say('circle r 1.0 typed: -3.14');
  await t.key('p'); await t.c(10, 4); await t.c(12, 4); await t.c(12, 5); await t.c(10, 5); await t.key('Enter'); await sleep(300); await t.toastNow(); await say('over the edge'); console.log('   can it be brought back?', await t.bar()); await t.shot('03-over-the-edge');
  await t.key('Escape', 'Escape', 'Escape', 'Escape');
  // typical floor finish: openings up to 1 m2 are left in
  await page.click('[data-newmore]'); await sleep(200); await t.shot('04-more'); await page.click('[data-newtypical="flr"]'); await sleep(300); console.log('bar typical floor:', await t.bar());
  await t.fit(); await t.key('r'); await t.c(3, 3); await t.c(11, 8); await t.key('h', 'r'); await t.c(6, 5); await t.c(7, 6); await sleep(300); await t.toastNow(); await say('typical floor, cut-out 1 x 1 drawn: 39 or 40?'); console.log('   properties:', (await page.locator('.qd-stats').innerText().catch(() => '-')).replace(/\s+/g, ' ')); await t.shot('05-left-in');
  await t.key('Escape', 'Escape', 'Escape');
  // the same area with a height and the rule: does the inner wall of the cut-out count?
  const id = await t.model((m) => m.items.at(-1).id); await t.commit([[id, 'ah', 3]], 'h'); await sleep(200); await say('with height 3: walls (26 + 4) x 3 = 90'); 
  await t.commit([[id, 'dmin', null]], 'h'); await sleep(200); await say('... and no rule'); 
  // times, waste, thickness, repeat
  await t.commit([[id, 'ah', null], [id, 'x', 2], [id, 'waste', 10], [id, 'd', 0.1]], 'h'); await sleep(200); await say('39 x 2 x 1.1 = 85.8, vol 8.58');
  const sh = await t.model((m) => m.shapes.at(-1).id); await t.commit([[sh, 'm', 3]], 'rep'); await sleep(200); await say('repeat x3 = 257.4'); await t.shot('06-repeat');
  // X/Y scale
  const pg = await t.model((m) => 'pg:' + m.drawings[0].id + '.0'); await t.commit([[pg, 'scy', 0.05 * 25.4 / 72], [pg, 'scyl', '1:50'], [id, 'x', null], [id, 'waste', null], [sh, 'm', null]], 'y'); await sleep(300); await say('Y at 1:50: 8 x 2.5 - 0.5 = 19.5, perim 21 + 3 = 24'); 
});
