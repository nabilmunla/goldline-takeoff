// r025 part 2, 5: with the hands: a door twice on one spot, doors only in rooms, windows one after the other, the next room, a wall with its door linked to a room, a ceiling on another sheet, What
import { run, sleep } from './r025-lib.mjs';
await run('b5', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const M = 28.3464567; let n = 0; const rid = (p) => p + 'b5' + (++n).toString(36).padStart(4, '0');
  const ids = await t.model((m) => m.drawings.map((d) => [d.name, d.id])); const sheetId = (r) => ids.find(([q]) => r.test(q))[1]; const dwg = sheetId(/A-101/), dw2 = sheetId(/A-102/);
  const shp = (ti, k, pts, d = dwg) => { const id = rid('sh:'); return { id, ops: [[id, 'ti', ti], [id, 'dwg', d], [id, 'pg', 0], [id, 'k', k], [id, 'p', JSON.stringify(pts.map((v) => +(v * M).toFixed(4)))]] }; };
  const it = (kind, name, f = {}) => { const id = rid('ti:'); return { id, ops: [[id, 'kind', kind], [id, 'name', name], [id, 'color', '#1971c2'], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const op = (sh, x, y, f) => { const id = rid('op:'); return [[id, 'sh', sh], [id, 'x', +(x * M).toFixed(3)], [id, 'y', +(y * M).toFixed(3)], ...Object.entries(f).map(([a, b]) => [id, a, b])]; };
  const L = (a, b) => console.log('   ' + a + ': ' + b);
  const on = () => page.evaluate(() => [...document.querySelectorAll('.qto-center.live .qto-bar button.on')].map((b) => b.innerText.replace(/\s+/g, ' ')).join(' + '));
  const room = async (id) => t.model((m, i) => { const q = m.fin.qty.get(i); return [...q.byKey.values()].map((f) => `${f.name} ${f.qty.toFixed(3)}`).join(' | ') + ' | flags ' + ([...q.flags].join(',') || '-'); }, id);
  const d1 = rid('ds:'); await t.commit([[d1, 'tag', 'D01'], [d1, 'sw', 0.9], [d1, 'sh', 2.1]], 'door');
  // 1. a wall by hand, height 3; D; a double click where the door is
  await t.key('b'); await t.c(3, 8); await t.c(11, 8); await t.key('Enter'); await sleep(200);
  const w = await t.model((m) => m.items.find((i) => i.kind === 'wall').id); await t.commit([[w, 'h', 3], [w, 'd', 0.2]], 'h');
  await t.go(5, 9); await t.key('d'); await t.c(5, 8); await sleep(250); await page.keyboard.type('D01'); await sleep(150); await t.key('Enter'); await sleep(300);
  L('one door on the wall, 24 - 1.89 = 22.11', await t.model((m, i) => m.qty.get(i).area.toFixed(3) + ' doors ' + m.qty.get(i).doors, w)); L('on', await on());
  await t.c(5, 8); await sleep(300); await t.toastNow(); L('a second click on the same door', await t.model((m, i) => m.qty.get(i).area.toFixed(3) + ' doors ' + m.qty.get(i).doors, w)); await t.shot('01-door-twice');
  // 2. windows one after the other
  await t.go(8, 9); await t.key('o'); await t.c(8, 8); await sleep(250); await page.keyboard.type('1500'); await t.key('Tab'); await page.keyboard.type('1500'); await t.key('Enter'); await sleep(300); L('after a window, on', await on());
  await t.go(9.5, 9); await t.c(9.9, 8); await sleep(250); L('a click for the next window without O', (await t.bar()) + ' | picker ' + await page.locator('.opick').count()); await t.shot('02-next-window'); await t.key('Escape', 'Escape'); await t.key('o'); await t.c(9.9, 8); await sleep(250); L('with O: boxes', JSON.stringify(await page.locator('.opick input').evaluateAll((l) => l.map((x) => x.type + ':' + x.value)))); await t.key('Escape', 'Escape', 'Escape', 'Escape', 'Escape');
  // 3. rooms by hand: the next room
  await t.key('f'); await sleep(150); await t.key('r'); await t.c(3, 3); await t.c(11, 8); await sleep(400); await t.toastNow(); await t.shot('03-first-room'); await t.c(3, 8); await t.c(11, 13); await sleep(400); await t.toastNow(); L('a second room drawn right after', JSON.stringify(await t.model((m) => m.items.filter((i) => i.kind === 'room').map((i) => [i.name, m.shapesByItem.get(i.id).length, +m.fin.qty.get(i.id).byKey.get('floor')?.qty.toFixed(2)])))); L('bar', await t.bar());
  await t.key('Escape', 'Escape', 'Escape', 'Escape'); await t.key('f'); await sleep(250); L('F again', await t.bar()); await t.shot('04-room-again'); await t.key('Escape', 'Escape', 'Escape');
  // 4. a wall with its door linked to a room's wall: the door in the room too, or not
  const R = it('room', 'Suite', { rmh: 3, cs: true, wc: 'PT-01', cc: 'PT-02', fc: 'FT-01' }), r = shp(R.id, 'poly', [14, 17, 19, 17, 19, 21, 14, 21]);
  const G = it('line', 'Marble wall', { h: 3, fcode: 'MB-01' }), g = shp(G.id, 'line', [14, 17, 19, 17]);
  await t.commit([...R.ops, ...r.ops, ...G.ops, ...g.ops, ...op(g.id, 16, 17, { k: 'door', door: d1, ln: true, lint: false }), [G.id, 'rm', R.id], [G.id, 'rk', 'link'], [G.id, 'rcat', 'wall']], 'link');
  L('Suite 5 x 4 x 3, marble on one wall with the door on the marble only: paint is the other walls 13 x 3 = 39, marble 13.11', await room(R.id));
  await t.commit(op(r.id, 16, 17, { k: 'door', door: d1 }), 'room door'); L('... the same door put in the room too', await room(R.id));
  // 5. a false ceiling drawn on the ceiling plan (another sheet, not placed)
  const F = it('area', 'False ceiling', { rm: R.id, rk: 'add', rcat: 'ceiling', lv: 2.5, fcode: 'GB-01' }), f = shp(F.id, 'poly', [14, 17, 19, 17, 19, 19, 14, 19], dw2); await t.commit([...F.ops, ...f.ops], 'fc');
  L('a 5 x 2 ceiling at 2.50 drawn on A-102 (its scale not set, not placed)', await room(R.id)); await page.locator('.irow:has-text("Suite")').first().click(); await sleep(400); L('its warnings', (await page.locator('[data-roomwarn]').innerText().catch(() => '(none)')).replace(/\s+/g, ' ')); await t.shot('05-suite');
  // 6. doors only in rooms: what the Doors tab and the schedule say
  const d2 = rid('ds:'); await t.commit([[d2, 'tag', 'D02'], [d2, 'sw', 0.8], [d2, 'sh', 2.1], ...op(r.id, 18, 21, { k: 'door', door: d2 }), ...op(r.id, 15, 21, { k: 'door', door: d2 })], 'D02');
  await page.click('[data-finalize]'); await page.waitForSelector('[data-finsum]'); await page.click('[data-fintab="doors"]'); await sleep(300); L('Doors tab', (await page.locator('[data-finsum]').innerText()).replace(/\s+/g, ' ')); await page.click('.imp-foot button:has-text("Close")'); await page.click('[data-scheds]'); await page.waitForSelector('.modal .dsched'); await sleep(300); L('door schedule', (await page.locator('.modal').innerText()).replace(/\s+/g, ' ').slice(0, 900)); await t.shot('06-schedule'); await t.key('Escape'); await sleep(200);
  // 7. What
  await page.locator('[data-what-btn]').first().click(); await sleep(250); L('What', (await page.locator('[data-what-menu]').innerText()).replace(/\s+/g, ' ')); await t.shot('07-what-menu'); await page.locator('[data-what-menu] input[type=checkbox], [data-what]').first().click().catch(() => {}); await sleep(300); await t.shot('08-what'); await t.key('Escape');
  await page.setViewportSize({ width: 1366, height: 768 }); await sleep(300); await t.shot('09-1366');
});
