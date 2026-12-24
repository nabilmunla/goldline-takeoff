// r025 part 3, 1: every structural element by hand (concrete, formwork, steel), and what happens where two meet; the Structure tab and its Excel
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { run, sleep } from './r025-lib.mjs';
await run('c1', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const M = 28.3464567; let n = 0; const rid = (p) => p + 'c1' + (++n).toString(36).padStart(4, '0');
  const D = await t.model((m) => m.drawings.map((d) => [d.name, d.id])); const sheet = (r) => D.find(([q]) => r.test(q))[1]; const dwg = sheet(/A-101/), dw2 = sheet(/A-102/);
  const all = [], C = (ops) => { all.push(...ops); return t.commit(ops, 'c1'); };
  const shp = (ti, k, pts, f = {}, d = dwg) => { const id = rid('sh:'); return { id, ops: [[id, 'ti', ti], [id, 'dwg', d], [id, 'pg', 0], [id, 'k', k], [id, 'p', JSON.stringify(pts.map((v) => +(v * M).toFixed(4)))], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const it = (kind, name, f = {}) => { const id = rid('ti:'); return { id, ops: [[id, 'kind', kind], [id, 'name', name], [id, 'color', '#1971c2'], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const typ = (pre, name, f) => { const id = rid(pre + ':'); return { id, ops: [[id, 'name', name], [id, 'color', '#c2255c'], ...Object.entries(f).map(([a, b]) => [id, a, b])] }; };
  const fig = async (label, hand, id) => console.log(`   ${label}\n        hand ${hand}\n        app  ` + await t.model((m, i) => { const q = m.qty.get(i); const f = (v) => +v.toFixed(3); return `conc ${f(q.vol)} form ${f(q.form)} steel ${f(q.kg)} | area ${f(q.area)} len ${f(q.len)} nr ${f(q.cnt)}` + (q.soffitOff ? ` soffit off ${f(q.soffitOff)}` : '') + (q.wph || q.wpv ? ` wph ${f(q.wph)} wpv ${f(q.wpv)}` : '') + (q.blv || q.pea ? ` blinding ${f(q.blv)} polythene ${f(q.pea)}` : '') + (q.untyped ? ` untyped ${f(q.untyped)}` : '') + (q.steps ? ` steps ${q.steps}` : ''); }, id));
  const rect = (x0, y0, x1, y1) => [x0, y0, x1, y0, x1, y1, x0, y1];
  const B1 = typ('bt', 'B1', { w: 0.3, d: 0.6, r: 150 }), C1 = typ('ct', 'C1', { w: 0.6, d: 0.6, r: 200 }), CW = typ('wt', 'CW1', { w: 0.25, r: 120 }), RT = typ('rt', 'RW1', { w: 0.3, r: 100 }), SW = typ('st', 'SW1', { w: 2, d: 0.25, r: 130 }), F1 = typ('ft', 'F1', { w: 2, d: 1.5, t: 0.5, r: 90 });
  await C([...B1.ops, ...C1.ops, ...CW.ops, ...RT.ops, ...SW.ops, ...F1.ops]);
  // a bay: slab 8 x 5 x 0.25, beams on its four sides and one across, four columns
  const S = it('area', 'Slab GF', { sk: 'slab', d: 0.25, sr: 100, fdx: true }), s = shp(S.id, 'poly', rect(3, 3, 11, 8)); await C([...S.ops, ...s.ops]);
  await fig('Slab 8 x 5 x 0.25, steel 100', 'conc 10 form 40 + 26 x 0.25 = 46.5 steel 1000', S.id);
  const B = it('beam', 'Beams GF', { bt: B1.id }), b1 = shp(B.id, 'line', [3, 3, 11, 3, 11, 8, 3, 8, 3, 3]), b2 = shp(B.id, 'line', [7, 3, 7, 8]); await C([...B.ops, ...b1.ops, ...b2.ops]);
  await fig('Beams B1 300 x 600, 31 m to the column centres, "Slab" left empty', 'less the slab: 31 x 0.3 x 0.35 = 3.255, form 31.0; clear of the columns 28.6 m: 3.003, form 28.6', B.id);
  await fig('... the slab with the beams under it', 'soffit 40 - 5.22 + edges 6.5 = 41.28', S.id);
  await page.locator('.irow:has-text("Beams GF")').first().click(); await sleep(300); console.log('   PANEL beams, Slab empty:', (await page.locator('.qto-right').first().innerText()).replace(/\s+/g, ' ').slice(120, 1100)); await t.shot('01-beams-noslab');
  await C([[B.id, 'st', 0.25]]); await fig('... "Slab" 0.25', 'conc 3.255 form 31 steel 488.25', B.id);
  const K = it('count', 'Columns GF', { sk: 'col', h: 4, bt: C1.id }), ks = [[3, 3], [11, 3], [11, 8], [3, 8]].map((p) => shp(K.id, 'pt', p)); await C([...K.ops, ...ks.flatMap((q) => q.ops)]);
  await fig('4 columns 600 x 600, floor to floor 4.00, "Slab" empty', 'to the soffit: 0.36 x 3.75 x 4 = 5.40, form 36', K.id); await C([[K.id, 'cst', 0.25]]); await fig('... "Slab" 0.25', 'conc 5.40 form 36 steel 1080', K.id);
  // a slab with a drop and a column in it, an opening 2 x 1
  const S2 = it('area', 'Slab 1F', { sk: 'slab', d: 0.25, fdx: true }), s2 = shp(S2.id, 'poly', rect(24, 14, 34, 21), { holes: JSON.stringify([rect(31, 19, 33, 20).map((v) => +(v * M).toFixed(3))]) });
  const DP = it('area', 'Drops 1F', { sk: 'drop', d: 0.2 }), dp = shp(DP.id, 'poly', rect(27, 16, 29, 18)); const K2 = it('count', 'Columns 1F', { sk: 'col', h: 4, cst: 0.25, bt: C1.id }), k2 = shp(K2.id, 'pt', [28, 17]);
  await C([...S2.ops, ...s2.ops, ...DP.ops, ...dp.ops, ...K2.ops, ...k2.ops]); await fig('Slab 10 x 7 x 0.25 with an opening 2 x 1 and a drop 2 x 2 under it', 'conc 68 x 0.25 = 17; soffit 68 - 4 = 64, edges (34 + 6) x 0.25 = 10, form 74', S2.id); console.log('        its cut-outs', await t.model((m, i) => m.shapesByItem.get(i)[0].holes.length, S2.id));
  await fig('Drop 2 x 2 x 0.2', 'conc 0.8 form 4 + 1.6 = 5.6', DP.id); await fig('Column through the drop', 'to the drop: 0.36 x (4 - 0.45) = 1.278, form 8.52', K2.id);
  // core wall 3 x 4 on the centre line, a door 1.0 x 2.2; the shear wall counted
  const W = it('wall', 'Core GF', { sk: 'shear', h: 4, bt: CW.id }), w = shp(W.id, 'line', [22, 3, 25, 3, 25, 7, 22, 7, 22, 3]); await C([...W.ops, ...w.ops]); await fig('Core wall 3 x 4 on centre, 250 thick, 4.00 high', 'conc 14 x 4 x 0.25 = 14, form 112 (outside 60 + inside 52), steel 1680', W.id);
  const od = rid('op:'); await C([[od, 'sh', w.id], [od, 'x', +(23.5 * M).toFixed(3)], [od, 'y', +(3 * M).toFixed(3)], [od, 'k', 'open'], [od, 'w', 1], [od, 'h', 2.2]]); await fig('... a door 1.0 x 2.2', 'conc 13.45, form 112 - 4.4 = 107.6, plus its edges (1.0 + 4.4) x 0.25 = 1.35 -> 108.95', W.id);
  const V = it('count', 'Shear GF', { sk: 'sw', h: 4, cst: 0.25, bt: SW.id }), v = shp(V.id, 'pt', [15, 6]); await C([...V.ops, ...v.ops]); await fig('Shear wall 2000 x 250, counted, 4.00 less 0.25', 'conc 1.875 form 16.875 steel 243.75', V.id);
  // substructure
  const X = { wb: true, wsd: true, bln: true, pe: true };
  const R = it('area', 'Raft', { sk: 'raft', d: 0.6, sr: 110, ...X }), r = shp(R.id, 'poly', rect(3, 11, 11, 16)); await C([...R.ops, ...r.ops]); await fig('Raft 8 x 5 x 0.6', 'conc 24 form 15.6 steel 2640 wph 40 wpv 15.6 blinding 8.1 x 5.1 x 0.05 = 2.066 polythene 41.31', R.id);
  const Q = it('wall', 'RW', { sk: 'rw', h: 3, bt: RT.id, ...X }), q = shp(Q.id, 'line', [3, 11.15, 11, 11.15]); await C([...Q.ops, ...q.ops]); await fig('Retaining wall 8 x 3 x 0.3 standing on that raft, all ticked', 'conc 7.2 form 48 steel 720 wpv 24; under it nothing (the raft has it)', Q.id);
  const G = it('area', 'SOG', { sk: 'sog', d: 0.15, mesh: true, bln: true, pe: true }), g = shp(G.id, 'poly', rect(13, 11, 21, 16)); await C([...G.ops, ...g.ops]); await fig('Slab on grade 8 x 5 x 0.15, mesh', 'conc 6 form 3.9 blinding 2.066 polythene 41.31, mesh 40', G.id);
  const F = it('count', 'Footings', { sk: 'ftg', bt: F1.id, ...X }), fs = [[14, 19], [18, 19]].map((p) => shp(F.id, 'pt', p)); await C([...F.ops, ...fs.flatMap((z) => z.ops)]); await fig('2 footings 2.0 x 1.5 x 0.5', 'conc 3 form 7 steel 270 wph 6 wpv 7 blinding 2.1 x 1.6 x 0.05 x 2 = 0.336 polythene 6.72', F.id);
  const T = it('area', 'Stair', { sk: 'stair', tr: 0.28, ri: 0.16, ow: 1.2, d: 0.15, st: 0.15, sr: 120 }), f1 = shp(T.id, 'poly', rect(13, 3, 15.8, 4.2)), f2 = shp(T.id, 'poly', rect(15.8, 3, 17, 5.4), { sp: 'l' }); await C([...T.ops, ...f1.ops, ...f2.ops]);
  await fig('Flight 2.80 x 1.20 (10 treads, 11 risers), landing 1.2 x 2.4', 'steps 0.269 + waist 0.580 + landing 0.432 = 1.281; form risers 1.92 + step sides 0.448 + soffit 3.87 + landing 2.88 = 9.118; also waist sides 0.97, last riser 0.19, landing edges', T.id);
  const U = it('beam', 'Upstand', { bt: '', up: true, st: 0.25 }), u = shp(U.id, 'line', [22, 9, 27, 9], { xw: 0.2, xd: 0.8 }); await C([...U.ops, ...u.ops]); await fig('Upstand 200 x 800 overall, 5 m', 'conc 5 x 0.2 x 0.55 = 0.55 form 5.5', U.id);
  // the beams on another sheet than the slab
  const S3 = it('area', 'Slab 2F', { sk: 'slab', d: 0.25, fdx: true }), s3 = shp(S3.id, 'poly', rect(3, 3, 11, 8), {}, dw2); await C([...S3.ops, ...s3.ops]); await page.locator('.drow:has-text("A-102")').click(); await sleep(900); console.log('   sheet A-102 scale:', await t.bar().catch(() => '')); await fig('Slab 8 x 5 on A-102, its beams on A-101', 'soffit less the beams 41.28', S3.id);
  await page.locator('.drow:has-text("A-101")').click(); await sleep(700);
  // Finalize, Structure
  await page.click('[data-finalize]'); await page.waitForSelector('[data-finsum]'); await page.click('[data-fintab="struct"]'); await sleep(400); console.log('   TAB:', (await page.locator('[data-finsum]').innerText()).replace(/\s+/g, ' ').slice(0, 2600)); await t.shot('02-structure');
  const out = '/tmp/r025-c1.xlsx'; rmSync(out, { force: true }); await t.app.evaluate(({ dialog, shell }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); shell.openPath = async () => ''; }, out); await page.click('[data-finexport]'); await sleep(900);
  if (existsSync(out)) { const z = unzipSync(readFileSync(out)); const ss = z['xl/sharedStrings.xml'] ? [...strFromU8(z['xl/sharedStrings.xml']).matchAll(/<si>(.*?)<\/si>/gs)].map((x) => x[1].replace(/<[^>]+>/g, '')) : [];
    for (const [name, vv] of Object.entries(z).filter(([k]) => /worksheets\/sheet/.test(k))) console.log('   XLSX ' + name + '\n        ' + [...strFromU8(vv).matchAll(/<row[^>]*>(.*?)<\/row>/gs)].map((rr) => [...rr[1].matchAll(/<c ([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)].map((c) => { const val = (c[2] ?? '').replace(/<[^>]+>/g, ''); return /t="s"/.test(c[1]) ? ss[+val] : /^-?\d+\.\d{4,}$/.test(val) ? (+val).toFixed(3) : val; }).join(' | ')).slice(0, 34).join('\n        ')); }
  await page.setViewportSize({ width: 1366, height: 768 }); await sleep(300); await t.shot('03-structure-1366');
});
