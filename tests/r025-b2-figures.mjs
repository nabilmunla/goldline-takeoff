// r025 part 2, 2: figures by hand against the app's: walls, rooms, doors, windows; overlapping openings, a column in the room, the same door in wall and room, typical
import { run, sleep } from './r025-lib.mjs';
await run('b2', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const M = 28.3464567; let n = 0; const rid = (p) => p + 'b2' + (++n).toString(36).padStart(4, '0');
  const dwg = await t.model((m) => m.drawings.find((d) => /A-101/.test(d.name)).id);
  const shp = (ti, k, pts, f = {}) => { const id = rid('sh:'); return { id, ops: [[id, 'ti', ti], [id, 'dwg', dwg], [id, 'pg', 0], [id, 'k', k], [id, 'p', JSON.stringify(pts.map((v) => +(v * M).toFixed(4)))], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const it = (kind, name, f = {}) => { const id = rid('ti:'); return { id, ops: [[id, 'kind', kind], [id, 'name', name], [id, 'color', '#1971c2'], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const op = (sh, x, y, f) => { const id = rid('op:'); return [[id, 'sh', sh], [id, 'x', +(x * M).toFixed(3)], [id, 'y', +(y * M).toFixed(3)], ...Object.entries(f).map(([a, b]) => [id, a, b])]; };
  const door = (tag, w, h) => { const id = rid('ds:'); return { id, ops: [[id, 'tag', tag], [id, 'sw', w], [id, 'sh', h]] }; };
  const take = async (id) => t.model((m, i) => { const q = m.qty.get(i); return `area ${q.area.toFixed(3)} gross ${q.gross.toFixed(3)} ded ${q.dedArea.toFixed(3)} len ${q.len.toFixed(3)} vol ${q.vol.toFixed(3)} lintels ${q.lcnt} / ${q.llen.toFixed(2)} m doors ${q.doors} opens ${q.opens}`; }, id);
  const room = async (id) => t.model((m, i) => { const q = m.fin.qty.get(i); return [...q.byKey.values()].map((f) => `${f.key.startsWith('ti:') ? f.name : f.key} ${f.qty.toFixed(3)}`).join(' | ') + ' | flags ' + ([...q.flags].join(',') || '-'); }, id);
  const L = (a, b) => console.log('   ' + a + ': ' + b);
  const D1 = door('D01', 0.9, 2.1), D9 = door('D09', 1.0, null);
  await t.commit([...D1.ops, ...D9.ops], 'doors');
  // --- walls
  const w1 = it('wall', 'W1', { h: 3, d: 0.2 }), s1 = shp(w1.id, 'line', [22, 3, 32, 3]);
  await t.commit([...w1.ops, ...s1.ops, ...op(s1.id, 24, 3, { k: 'door', door: D1.id }), ...op(s1.id, 28, 3, { k: 'open', w: 1.5, h: 1.5 })], 'wall'); L('W1 10 x 3 - 1.89 - 2.25 = 25.86; lintels 1.3 + 1.9', await take(w1.id));
  await t.commit(op(s1.id, 28.3, 3, { k: 'open', w: 1.5, h: 1.5 }), 'over'); L('... a second window 0.3 m beside the first (over it): the hole is 1.8 x 1.5 = 2.70, so 30 - 1.89 - 2.70 = 25.41', await take(w1.id));
  const w2 = it('wall', 'W2', { h: 3, d: 0.2 }), s2 = shp(w2.id, 'line', [22, 6, 22, 7]);
  await t.commit([...w2.ops, ...s2.ops, ...op(s2.id, 22, 6.5, { k: 'open', w: 2, h: 1 })], 'short'); L('W2 1 m long, an opening 2 m wide on it: 3 - 1 = 2', await take(w2.id));
  // --- a plain length
  const l1 = it('line', 'Skirting', {}), s3 = shp(l1.id, 'line', [22, 9, 32, 9]); await t.commit([...l1.ops, ...s3.ops, ...op(s3.id, 24, 9, { k: 'open', w: 1.5, h: 1.5, ln: true, lint: false })], 'len'); L('Skirting 10 m, a window 1.5 x 1.5 on it: 10 if it is above the skirting', await take(l1.id));
  const l2 = it('line', 'Dado tiles', { h: 1.2 }), s4 = shp(l2.id, 'line', [22, 10, 32, 10]); await t.commit([...l2.ops, ...s4.ops, ...op(s4.id, 24, 10, { k: 'open', w: 1.5, h: 1.5, ln: true, lint: false })], 'len2'); L('Dado 10 x 1.2, a window with its sill at 0.9: 12 - 1.5 x 0.3 = 11.55', await take(l2.id));
  // --- a room 8 x 5 x 3, skirting 0.1, paint, plaster, a column 1 x 1 in it
  const base = { rmh: 3, wc: 'PT-01', hs: 0.1, kc: 'SK-01', fc: 'FT-01', cc: 'PT-02', cs: true, plc: 'PL-01' };
  const r1 = it('room', 'Office', base), o1 = shp(r1.id, 'poly', [3, 3, 11, 3, 11, 8, 3, 8]);
  await t.commit([...r1.ops, ...o1.ops], 'room'); L('Office 8 x 5: floor 40, skirting 26, walls 26 x 2.9 = 75.4, plaster 78', await room(r1.id));
  await t.commit([...op(o1.id, 5, 3, { k: 'door', door: D1.id }), ...op(o1.id, 9, 3, { k: 'open', w: 1.5, h: 1.5, sill: 0.9 })], 'ops'); L('... door and window: skirting 25.1; walls 75.4 - 0.9 x 2 - 2.25 = 71.35; plaster 78 - 1.89 - 2.25 = 73.86', await room(r1.id));
  await t.commit(op(o1.id, 9.3, 3, { k: 'open', w: 1.5, h: 1.5, sill: 0.9 }), 'over'); L('... a second window over the first (2.70 in all): walls 70.90, plaster 73.41', await room(r1.id));
  const r2 = it('room', 'Lobby', base), o2 = shp(r2.id, 'poly', [3, 11, 11, 11, 11, 16, 3, 16]);
  await t.commit([...r2.ops, ...o2.ops], 'room2');
  // (the column cut out with the Cut-out tool)
  await t.c(4, 12); await sleep(200); await t.key('h', 'r'); await t.c(6, 13); await t.c(7, 14); await sleep(300); await t.toastNow(); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  L('Lobby 8 x 5 with a column 1 x 1 as a cut-out: floor 39; with the column faces skirting 30, walls 87, plaster 90', await room(r2.id)); L('   its cut-outs', await t.model((m, i) => JSON.stringify(m.shapesByItem.get(i).map((s) => s.holes.length)), r2.id));
  const r3 = it('room', 'Store', base), o3 = shp(r3.id, 'poly', [14, 18, 18, 18, 18, 21, 14, 21]); await t.commit([...r3.ops, ...o3.ops, ...op(o3.id, 16, 18, { k: 'door', door: D9.id })], 'room3'); L('Store 4 x 3, door D09 1.0 wide without a height: skirting 13, walls 14 x 2.9 = 40.6 less it?', await room(r3.id));
  // --- typical: Times and Repeat
  await t.commit([[r3.id, 'x', 5]], 'x5'); L('Store Times 5: floor 60', await room(r3.id)); await t.commit([[r3.id, 'x', null], [o3.id, 'm', 5]], 'm5'); L('Store, its outline Repeat 5: the same', await room(r3.id));
  // --- the same door in the wall and in the room
  const sched = async () => L('door schedule', JSON.stringify(await t.model((m) => m.doors.map((d) => [d.tag, m.doorCount.get(d.id) ?? 0]))));
  await sched();
  const cw = it('wall', 'W1 x 2', { h: 3, d: 0.2, x: 2 }), sc = shp(cw.id, 'line', [22, 13, 32, 13]); await t.commit([...cw.ops, ...sc.ops, ...op(sc.id, 24, 13, { k: 'door', door: D1.id })], 'x2'); L('a wall Times 2 with one door: (30 - 1.89) x 2 = 56.22', await take(cw.id)); await sched();
  await t.shot('01-all'); await page.locator('.irow:has-text("W1")').first().click(); await sleep(300); await t.shot('02-wall');
  await page.locator('.irow:has-text("Lobby")').first().click(); await sleep(300); await t.shot('03-lobby'); console.log('   Lobby warns:', (await page.locator('[data-roomwarn]').innerText().catch(() => '(none)')).replace(/\s+/g, ' '));
  await page.locator('.irow:has-text("Office")').first().click(); await sleep(300); console.log('   Office warns:', (await page.locator('[data-roomwarn]').innerText().catch(() => '(none)')).replace(/\s+/g, ' ')); console.log('   working:'); await page.locator('[data-working]').click(); await sleep(200); console.log((await page.locator('[data-workingtext]').innerText()).slice(0, 1600)); await t.shot('04-office-working');
});
