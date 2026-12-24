// r025 audit 10: a viewport over the corner of a measured area; nodes; redo; Finalize; two clicks per count; window at 1366
import { run, sleep } from './r025-lib.mjs';
await run('a10', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const say = async (w) => console.log('   ' + w + ':', JSON.stringify((await t.items()).map((i) => [i.name, i.kind, i.area, i.perim, i.len, i.cnt])));
  await t.key('a', 'r'); await t.c(3, 3); await t.c(11, 8); await t.key('Escape', 'Escape', 'Escape'); await say('8 x 5: 40 / 26');
  await t.key('w'); await t.drag([2, 2], [5, 5]); await sleep(300); await page.click('.modal .chip:has-text("1:20")'); await sleep(300); await t.toastNow(); await say('viewport 1:20 over its corner (starts inside; middle outside). By piece: 40 / 26 - 4 + 0.8 = 22.8'); await t.shot('01-corner');
  await t.key('v'); await t.c(9, 7); await sleep(250); console.log('   panel:', (await page.locator('.qd-stats').innerText().catch(() => '-')).replace(/\s+/g, ' ')); await t.shot('02-corner-picked'); await t.key('Escape');
  await t.key('w'); await t.drag([20, 20], [20.05, 20.05]); await sleep(250); console.log('   a tiny box:', await t.bar(), '| dialog', await page.locator('.modal').count()); await t.toastNow(); await t.key('Escape', 'Escape');
  // the viewport's own menu: from inside the box
  await t.c(4, 2.5, { button: 'right' }); await sleep(250); console.log('   right-click in the viewport:', (await page.locator('.ctx, .qmenu, .menu').last().innerText().catch(() => '-')).replace(/\s*\n\s*/g, ' | ').slice(0, 400)); await t.shot('03-viewport-menu'); await t.key('Escape');
  // redo
  await t.key('l'); await t.c(22, 3); await t.c(27, 3); await t.c(32, 3); await t.key('Control+z'); console.log('   Ctrl+Z mid-line:', await t.bar()); await t.key('Control+y'); console.log('   Ctrl+Y:', await t.bar()); await t.key('Enter'); await say('10 m'); await t.key('Control+z'); await sleep(200); await say('Ctrl+Z'); await t.key('Control+y'); await sleep(200); await say('Ctrl+Y'); await t.key('Escape', 'Escape', 'Escape');
  await t.key('c'); await t.c(23, 25); await t.c(24, 25); await t.key('Escape', 'Escape', 'Escape');
  await page.click('button:has-text("Finalize")'); await sleep(500); for (const tab of ['Miscellaneous']) { await page.click('.modal button:has-text("' + tab + '"), button:has-text("' + tab + '")'); await sleep(400); await t.shot('04-finalize-misc'); console.log('   Finalize ' + tab + ':', (await page.locator('.fin, .modal').last().innerText().catch(() => '-')).replace(/\s+/g, ' ').slice(0, 600)); }
});
