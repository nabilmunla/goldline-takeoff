// r025 audit 7: the right panel, the list, several at once, a BOQ link, BOQ tab, Finalize; 1600 and 1366 wide
import { run, sleep } from './r025-lib.mjs';
await run('a7', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  await t.commit([['b:b1', 'bt', 'bill'], ['b:b1', 'desc', 'Bill 1 Finishes'], ['b:b1', 'ord', 'a'], ...[['w', 'A', 'Plaster to shaft walls', 'm2', 'a'], ['f', 'B', 'Floor screed', 'm2', 'b'], ['k', 'C', 'Kerb', 'm', 'c'], ['d', 'D', 'Sanitary fixtures', 'nr', 'd']].flatMap(([k, r, d, u, o]) => [['b:' + k, 'bt', 'item'], ['b:' + k, 'desc', d], ['b:' + k, 'unit', u], ['b:' + k, 'ref', r], ['b:' + k, 'par', 'b:b1'], ['b:' + k, 'ord', o]])], 'boq');
  // New: Area, name offered; then the keys go to the drawing
  await page.click('.qto-new [data-new="area"]'); await sleep(200); console.log('after New Area, focus on:', await page.evaluate(() => document.activeElement?.className), '| bar:', await t.bar()); await t.shot('01-new-area');
  await page.keyboard.type('Shaft 1'); await page.keyboard.press('Enter'); await t.fit();
  await t.c(6, 5); await t.c(7, 5); await t.c(7, 6); await t.c(6, 6); await t.key('Enter'); await sleep(200); await t.log('shaft 1 x 1');
  // height as a person used to mm types it
  const H = page.locator('.qto-detail [data-num="ah"] input'); await H.fill('3000'); await H.press('Enter'); await sleep(200); console.log('height typed 3000:', JSON.stringify(await t.items())); await t.shot('02-height-3000');
  await H.fill('3.6'); await H.press('Enter'); await sleep(200); await t.log('height 3.6: 4 x 3.6 = 14.40'); await t.shot('03-height'); await t.fit(); await t.shot('03b-height-label');
  await page.click('.qto-detail button:has-text("Link to a BOQ line")'); await sleep(300); await t.shot('04-link'); await page.keyboard.press('Escape'); await sleep(200);
  const ids = await t.model((m) => m.items.map((i) => i.id)); await t.commit([['lk:1', 'ti', ids[0]], ['lk:1', 'to', 'b:w'], ['lk:1', 'q', 'warea'], ['lk:1', 'f', 1]], 'link');
  await t.key('Escape', 'Escape', 'Escape', 'Escape'); await page.click('.qto-new [data-new="line"]'); await t.fit(); await t.c(22, 3); await t.c(32, 3); await t.key('Enter', 'Escape', 'Escape', 'Escape');
  await page.click('.qto-new [data-new="count"]'); await t.fit(); await t.c(23, 25); await t.c(24, 25); await t.key('Escape', 'Escape', 'Escape');
  await t.shot('05-list'); await page.click('.irow:has-text("Shaft 1")'); await sleep(200); await page.keyboard.down('Control'); await page.click('.irow:has-text("Length")'); await page.keyboard.up('Control'); await sleep(300); await t.shot('06-two-picked'); console.log('two picked:', (await page.locator('[data-multiprops]').innerText()).replace(/\s+/g, ' ').slice(0, 500));
  await page.locator('.qto-right button:has-text("BOQ"), [data-right="boq"], .rtabs button:has-text("BOQ")').first().click().catch((e) => console.log(e.message.slice(0, 100))); await sleep(400); await t.shot('07-boq');
  await page.locator('button:has-text("Finalize")').first().click(); await sleep(600); await t.shot('08-finalize'); await page.keyboard.press('Escape'); await sleep(200); await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1366, height: 768 }); await sleep(500); await t.fit(); await t.key('a'); await t.c(3, 3); await t.c(11, 3); await t.go(11, 8); await t.shot('09-1366-drawing'); console.log('bar 1366:', await t.bar()); await t.key('o'); await sleep(200); await t.shot('10-1366-circle'); await t.key('l'); await t.shot('11-1366-length'); await t.key('h'); await t.shot('12-1366-cutout'); await t.key('c'); await t.shot('13-1366-count');
});
