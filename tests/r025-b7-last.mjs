// r025 part 2, 7: 1366 wide; Esc before the next room; a sill on a length in the data; the 1 m2 rule; O after the picker, where the keyboard is
import { run, sleep } from './r025-lib.mjs';
await run('b7', {}, async (t) => {
  const { page } = t; await page.setViewportSize({ width: 1366, height: 768 }); await sleep(300); await t.scale100(); await t.fit();
  const L = (a, b) => console.log('   ' + a + ': ' + b);
  const M = 28.3464567; let n = 0; const rid = (p) => p + 'b7' + (++n).toString(36).padStart(4, '0');
  const dwg = await t.model((m) => m.drawings.find((d) => /A-101/.test(d.name)).id);
  const shp = (ti, pts) => { const id = rid('sh:'); return { id, ops: [[id, 'ti', ti], [id, 'dwg', dwg], [id, 'pg', 0], [id, 'k', 'line'], [id, 'p', JSON.stringify(pts.map((v) => +(v * M).toFixed(4)))]] }; };
  const it = (kind, name, f = {}) => { const id = rid('ti:'); return { id, ops: [[id, 'kind', kind], [id, 'name', name], [id, 'color', '#1971c2'], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const op = (sh, x, y, f) => { const id = rid('op:'); return [[id, 'sh', sh], [id, 'x', +(x * M).toFixed(3)], [id, 'y', +(y * M).toFixed(3)], ...Object.entries(f).map(([a, b]) => [id, a, b])]; };
  const q = async (id) => t.model((m, i) => { const v = m.qty.get(i); return `area ${v.area.toFixed(3)} len ${v.len.toFixed(3)} lintels ${v.lcnt}`; }, id);
  const on = () => page.evaluate(() => [...document.querySelectorAll('.qto-center.live .qto-bar button.on')].map((b) => b.innerText.replace(/\s+/g, ' ')).join(' + '));
  for (const [name, f, sill, want] of [['Dado', { h: 1.2 }, 0.9, '11.55'], ['Skirting', {}, 0.9, 'length 10 (window above it)']]) { const i = it('line', name, f), s = shp(i.id, [22, 6 + n / 10, 32, 6 + n / 10]); await t.commit([...i.ops, ...s.ops, ...op(s.id, 25, 6, { k: 'open', w: 1.5, h: 1.5, sill, ln: true, lint: false })], name); L(name + ' 10 m, window with sill 0.9 in the data, by hand ' + want, await q(i.id)); }
  for (const [name, dmin] of [['Wall as the tool makes it', null], ['Wall with 1 m2 as in Blockwork 200 mm', 1]]) { const i = it('wall', name, { h: 3, d: 0.2, ...(dmin ? { dmin } : {}) }), s = shp(i.id, [22, 9 + n / 10, 32, 9 + n / 10]); await t.commit([...i.ops, ...s.ops, ...op(s.id, 25, 9 + n / 10, { k: 'open', w: 0.8, h: 1.2 })], name); L(name + ', window 0.8 x 1.2', await q(i.id)); }
  // the next room: how many Esc
  for (let e = 1; e <= 3; e++) { const before = await t.model((m) => m.items.filter((i) => i.kind === 'room').length); await t.key('f'); await sleep(150); await t.key('r'); await t.c(3, 3); await t.c(6, 5); await sleep(300); const mid = await t.model((m) => m.items.filter((i) => i.kind === 'room').length); for (let k = 0; k < e; k++) { await t.key('Escape'); await sleep(80); } await t.key('f'); await sleep(150); await t.key('r'); await t.c(3, 11); await t.c(6, 13); await sleep(300); L(e + ' Esc between two rooms', before + ' -> ' + mid + ' -> ' + await t.model((m) => m.items.filter((i) => i.kind === 'room').length)); await t.key('Escape', 'Escape', 'Escape', 'Escape', 'Escape'); }
  await t.key('f'); await sleep(150); await t.key('r'); await sleep(150); await t.shot('01-room-bar-1366'); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  await t.key('b'); await sleep(150); await t.c(12, 11); await t.c(18, 11); await t.key('Enter'); await sleep(200); await t.key('d'); await t.c(14, 11); await sleep(300); await t.shot('02-picker-1366'); await page.keyboard.type('D01'); await t.key('Enter'); await sleep(300); L('after Enter in the picker the keyboard is on', await page.evaluate(() => document.activeElement?.tagName + '.' + document.activeElement?.className)); await t.key('o'); await sleep(150); L('O at once', await on()); await t.shot('03-wall-bar-1366');
  await t.c(16.5, 11); await sleep(200); L('and the next click', (await t.bar()));
});
