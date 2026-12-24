// r025 part 2, 4: a room with everything in it by hand; a wall linked to a room; Finalize's tabs; its Excel against the hand figures
import { readFileSync, existsSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { run, sleep } from './r025-lib.mjs';
await run('b4', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const M = 28.3464567; let n = 0; const rid = (p) => p + 'b4' + (++n).toString(36).padStart(4, '0');
  const dwg = await t.model((m) => m.drawings.find((d) => /A-101/.test(d.name)).id);
  const shp = (ti, k, pts, f = {}) => { const id = rid('sh:'); return { id, ops: [[id, 'ti', ti], [id, 'dwg', dwg], [id, 'pg', 0], [id, 'k', k], [id, 'p', JSON.stringify(pts.map((v) => +(v * M).toFixed(4)))], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const it = (kind, name, f = {}) => { const id = rid('ti:'); return { id, ops: [[id, 'kind', kind], [id, 'name', name], [id, 'color', '#1971c2'], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const op = (sh, x, y, f) => { const id = rid('op:'); return [[id, 'sh', sh], [id, 'x', +(x * M).toFixed(3)], [id, 'y', +(y * M).toFixed(3)], ...Object.entries(f).map(([a, b]) => [id, a, b])]; };
  const door = (tag, w, h) => { const id = rid('ds:'); return { id, ops: [[id, 'tag', tag], [id, 'sw', w], [id, 'sh', h]] }; };
  const room = async (id) => t.model((m, i) => { const q = m.fin.qty.get(i); return [...q.byKey.values()].map((f) => `${f.name} [${f.code || 'no code'}] ${f.qty.toFixed(3)} ${f.unit}${f.note ? ' (' + f.note + ')' : ''}`).join('\n        ') + '\n        flags ' + ([...q.flags].join(',') || '-'); }, id);
  const L = (a, b) => console.log('   ' + a + ':\n        ' + b);
  const D1 = door('D01', 0.9, 2.1), D2 = door('D02', 0.8, 2.1);
  const A = it('room', 'Bedroom', { rmh: 3.2, cs: true, wc: 'PT-01', hs: 0.1, kc: 'SK-01', fc: 'FT-01', cc: 'PT-02', plc: 'PL-01', gm: 'all', gc: 'SG-01', bc: 'PT-03' }), a = shp(A.id, 'poly', [3, 3, 8, 3, 8, 7, 3, 7]);
  const F = it('area', 'False ceiling', { rm: A.id, rk: 'add', rcat: 'ceiling', lv: 2.7, fcode: 'GB-01' }), f = shp(F.id, 'poly', [3, 3, 8, 3, 8, 5, 3, 5]);
  const B = it('line', 'Bulkhead', { rm: A.id, rk: 'add', rcat: 'ceiling', ak: 'bh', bh: 2.7, fcode: 'BH-01' }), b = shp(B.id, 'line', [3, 5, 8, 5]);
  const V = it('count', 'Wardrobe', { rm: A.id, rk: 'add', rcat: 'misc', ak: 'misc', mq: 2, fcode: 'WR-01' });
  await t.commit([...D1.ops, ...D2.ops, ...A.ops, ...a.ops, ...F.ops, ...f.ops, ...B.ops, ...b.ops, ...V.ops, ...op(a.id, 5, 3, { k: 'door', door: D1.id }), ...op(a.id, 5, 7, { k: 'open', w: 1.5, h: 1.5, sill: 0.9 })], 'A');
  L('Bedroom by hand: floor 20; wall 9x2.7 + 9x3.1 - 1.8 - 2.25 = 48.15; band 9x0.4 = 3.6; plaster 57.6 - 4.14 = 53.46; skirting 17.1; soffit 10; false ceiling 10; gap 9; bulkhead 5 m, drop 0.5; wardrobe 2', await room(A.id));
  const C = it('room', 'Bath', { rmh: 2.7, cs: true, hw: 2.7, wc: 'CT-01', fc: 'CT-02', cc: 'PT-02', pm: 'up', pc: 'WP-01', pu: 0.3, x: 4 }), c = shp(C.id, 'poly', [14, 18, 16.5, 18, 16.5, 20, 14, 20]);
  await t.commit([...C.ops, ...c.ops, ...op(c.id, 15, 18, { k: 'door', door: D2.id })], 'C');
  L('Bath x 4 by hand: floor 20; wall (24.3 - 1.68) x 4 = 90.48; WP floor 20, upturn (2.7 - 0.24) x 4 = 9.84; soffit 20', await room(C.id));
  // the blockwork beside: W 5 m x 3.2 with the same D01 and window; then linked to the room's wall
  const W = it('wall', 'Block 200', { h: 3.2, d: 0.2 }), w = shp(W.id, 'line', [3, 2.9, 8, 2.9]);
  const K = it('line', 'Marble dado', { h: 1.2, fcode: 'MB-01' }), k = shp(K.id, 'line', [3, 6.9, 8, 6.9]);
  await t.commit([...W.ops, ...w.ops, ...op(w.id, 5, 2.9, { k: 'door', door: D1.id }), ...K.ops, ...k.ops], 'W');
  await t.commit([[K.id, 'rm', A.id], [K.id, 'rk', 'link'], [K.id, 'rcat', 'wall']], 'link');
  L('Bedroom with a 5 x 1.2 dado linked to its wall (its skirting stays 0.1): PT-01 is 48.15 - 6.00 = 42.15 at face value; the paint behind it is 5 x 1.1 = 5.5 (the band 0 to 0.1 is skirting)', await room(A.id));
  // the count of doors
  L('doors', JSON.stringify(await t.model((m) => m.doors.map((d) => [d.tag, m.doorCount.get(d.id) ?? 0]))));
  await page.locator('.irow:has-text("Bedroom")').first().click(); await sleep(400); await t.shot('01-bedroom');
  const pane = page.locator('.qto-right').first(); console.log('   PANEL:', (await page.locator('.rm-detail').innerText()).replace(/\s+/g, ' ').slice(0, 2600));
  for (const [i, y] of [[2, 500], [3, 1000], [4, 1500]]) { await page.evaluate((v) => { const e = document.querySelector('.rm-detail'); let q = e; while (q && q.scrollHeight <= q.clientHeight + 4) q = q.parentElement; if (q) q.scrollTop = v; }, y); await sleep(150); await t.shot('0' + i + '-bedroom-' + y); }
  // Finalize
  await page.click('[data-finalize]'); await page.waitForSelector('[data-finsum]');
  for (const tab of ['fin', 'block', 'doors', 'misc']) { await page.click(`[data-fintab="${tab}"]`); await sleep(300); console.log('   TAB ' + tab + ':', (await page.locator('[data-finsum]').innerText()).replace(/\s+/g, ' ').slice(0, 1500)); await t.shot('1' + tab); }
  const out = '/tmp/r025-b4.xlsx'; await t.app.evaluate(({ dialog, shell }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); shell.openPath = async () => ''; }, out);
  await page.click('[data-fintab="fin"]'); await sleep(200); await page.click('[data-finexport]'); await sleep(900);
  if (existsSync(out)) { const z = unzipSync(readFileSync(out)); const ss = z['xl/sharedStrings.xml'] ? [...strFromU8(z['xl/sharedStrings.xml']).matchAll(/<si>(.*?)<\/si>/gs)].map((x) => x[1].replace(/<[^>]+>/g, '')) : [];
    for (const [name, v] of Object.entries(z).filter(([q]) => /worksheets\/sheet/.test(q))) { const rows = [...strFromU8(v).matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map((r) => [...r[1].matchAll(/<c ([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)].map((q) => { const val = (q[2] ?? '').replace(/<[^>]+>/g, ''); return /t="s"/.test(q[1]) ? ss[+val] : val; }).join(' | ')); console.log('   XLSX ' + name + '\n        ' + rows.join('\n        ')); } }
  await page.setViewportSize({ width: 1366, height: 768 }); await sleep(300); await t.shot('20-finalize-1366');
});
