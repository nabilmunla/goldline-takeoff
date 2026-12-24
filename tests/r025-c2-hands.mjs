// r025 part 3, 2: with the hands: schedules from Excel, marks on the sheet, the Structure button, what is said when a height, a type or a steel ratio is missing
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { run, sleep, drawing, M as PT } from './r025-lib.mjs';
const w = (str, a, b, sz = 8) => `BT /F1 ${sz} Tf ${(a * PT).toFixed(3)} ${(841.89 - b * PT).toFixed(3)} Td (${str}) Tj ET\n`;
const marks = [['C1', 24.4, 13.6], ['C1', 28.6, 13.6], ['C1', 33.2, 13.6], ['C2', 24.4, 22.9], ['C2', 33.2, 22.9], ['B1', 24.5, 3.5], ['B2', 29.5, 3.5], ['SW1', 14.6, 9], ['F1', 14, 18.6], ['F1', 18, 18.6], ['CW1', 22.3, 8.5], ['COLUMN SCHEDULE', 36, 4], ['C1', 36, 5], ['400x600', 38, 5], ['C2', 36, 6], ['500 DIA', 38, 6]].map((x) => w(...x)).join('');
const X = (n) => join('/tmp', 'r025-c2-' + n + '.xlsx');
execFileSync('npx', ['tsx', '-e', `import { writeXlsx } from './src/engine/xlsxwrite'; import { writeFileSync } from 'node:fs';
 const W = (f, name, rows) => writeFileSync(f, writeXlsx([{ name, rows }]));
 W('${X('col')}', 'Columns', [['COLUMN SCHEDULE'], ['Mark', 'Size (mm)', 'Steel (kg/m3)'], ['C1', '400x600', 220], ['C2', '500 DIA', 200]]);
 W('${X('beam')}', 'Beams', [['BEAM SCHEDULE'], ['Beam', 'Width', 'Depth', 'Steel kg/m3'], ['B1', 300, 600, 150], ['B2', 200, 800, null]]);
 W('${X('ftg')}', 'Footings', [['FOOTING SCHEDULE'], ['Type', 'L x W x D (mm)', 'Steel kg/m3'], ['F1', '2000x1500x500', 90]]);
 W('${X('swall')}', 'Shear walls', [['Mark', 'Length', 'Thickness', 'Steel kg/m3'], ['SW1', 2000, 250, 130]]);
 W('${X('wall')}', 'Core walls', [['Mark', 'Thickness', 'Steel kg/m3'], ['CW1', 250, 120]]);`], { cwd: process.cwd() });
await run('c2', { files: { 'S-101 Ground floor.pdf': drawing(marks), 'S-102 First floor.pdf': drawing('% two\n') } }, async (t) => {
  const { page } = t; await t.scale100(); await t.fit(); const L = (a, b) => console.log('   ' + a + ': ' + b); const txt = async (s) => (await page.locator(s).first().innerText().catch(() => '(none)')).replace(/\s+/g, ' ');
  // 1. the schedules from Excel
  await page.click('[data-scheds]'); await page.waitForSelector('[data-schedtabs]');
  for (const k of ['col', 'beam', 'ftg', 'swall', 'wall']) { await page.selectOption('[data-schedtabs]', k); await sleep(150); await t.app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }); }, X(k)); await page.click('[data-beamimport]'); await page.waitForSelector('[data-beamapply]', { timeout: 15000 }); if (k === 'beam') { L('import window', (await txt('.modal')).slice(0, 700)); await t.shot('01-import'); } await page.click('[data-beamapply]'); await sleep(300); }
  L('types', await t.model((m) => JSON.stringify([...m.colTypes, ...m.beamTypes, ...m.ftgTypes, ...m.swTypes, ...m.wallTypes].map((x) => [x.name, x.w, x.d, x.t, x.r, x.round])))); await page.selectOption('[data-schedtabs]', 'col'); await sleep(200); await t.shot('02-schedule');
  // 2. columns from their marks
  await page.keyboard.press('Escape'); await page.click('[data-tbcaret="struct"]'); await page.click('[data-tbunder="struct"]'); await page.click('[data-tbpick="colmarks"]'); await sleep(900); await t.shot('03-col-marks'); L('bar of the marks', await page.evaluate(() => document.querySelector('[data-colkeep]')?.parentElement?.innerText.replace(/\s+/g, ' '))); await page.click('[data-colkeep]'); await sleep(400); await t.toastNow();
  const q = async (re) => t.model((m, r) => JSON.stringify(m.items.filter((i) => new RegExp(r).test(i.name)).map((i) => { const v = m.qty.get(i.id); return [i.name, 'nr ' + v.cnt, 'conc ' + v.vol.toFixed(3), 'form ' + v.form.toFixed(2), 'kg ' + v.kg.toFixed(1), 'untyped ' + v.untyped]; })), re);
  L('placed (5 on the plan, 2 in the printed table)', await q('Column')); L('panel', (await txt('.qto-right')).slice(150, 900)); await t.shot('04-col-panel'); L('bar', await t.bar());
  await t.key('Escape', 'Escape', 'Escape', 'Escape');
  // 3. beams by hand, then their marks
  await t.key('e'); await t.c(22, 3); await t.c(27, 3); await t.c(32, 3); await t.key('Enter'); await sleep(300); L('beam bar', await t.bar()); L('beams drawn, no type', await q('Beam')); L('beam panel', (await txt('.qto-right')).slice(150, 1000)); await t.shot('05-beam');
  await page.click('[data-scheds]'); await sleep(200); await page.selectOption('[data-schedtabs]', 'beam'); await sleep(200); await page.keyboard.press('Escape'); await page.click('[data-tbcaret="struct"]'); await page.click('[data-tbunder="struct"]'); await page.click('[data-tbpick="beammarks"]'); await sleep(700); await page.click('[data-beamkeep]'); await sleep(300); await t.toastNow(); L('B1 5 m, B2 5 m, no slab given: 0.9 + 0.8 = 1.70', await q('Beam')); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  // 4. the ▾ of Structure, a slab, a core wall, a stair
  await page.click('[data-structmenu]').catch(() => {}); await sleep(250); await t.shot('06-structure-menu'); L('Structure menu', await txt('.structmenu, .popmenu, .pop')); await page.locator('[data-structpick="slab"]').first().click(); await sleep(200); await t.key('r'); await t.c(24, 14); await t.c(34, 21.5); await sleep(400); L('slab panel', (await txt('.qto-right')).slice(150, 1200)); await t.shot('07-slab'); await t.key('Escape', 'Escape', 'Escape');
  await page.click('[data-structmenu]').catch(() => {}); await sleep(200); await page.locator('[data-structpick="stair"]').first().click(); await sleep(200); await t.key('r'); await t.c(12, 11); await t.c(15, 12.2); await sleep(400); L('stair bar', await t.bar()); L('stair panel', (await txt('.qto-right')).slice(150, 1300)); await t.shot('08-stair'); await t.key('Escape', 'Escape', 'Escape');
  // 5. what the Structure tab says of what is missing
  await page.click('[data-finalize]'); await page.waitForSelector('[data-finsum]'); await page.click('[data-fintab="struct"]'); await sleep(300); L('Structure tab', await txt('[data-finsum]')); await t.shot('09-structure'); await page.setViewportSize({ width: 1366, height: 768 }); await sleep(300); await t.shot('10-structure-1366');
});
