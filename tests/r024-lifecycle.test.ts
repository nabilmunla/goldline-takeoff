// 0.24.0: what happens to a room's parts, images and placings over the life of a job - a drawing split into sheets (undone, split
// again), somebody a moment behind, copies of rooms and headings, a revision taken out and brought in again (S2-1, S2-2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createProject } from '../src/engine/projects';
import { ProjectSession } from '../src/engine/session';
import { Store } from '../src/engine/store';
import type { FsApi, Op } from '../src/engine/types';
import { buildQtoModel, overAlignId, type QtoModel } from '../src/engine/qto/model';
import { placeOf, toOutline } from '../src/engine/qto/crosssheet';
import { duplicateItemOps } from '../src/engine/qto/ops';
import { duplicateHeadingOps } from '../src/engine/qto/listops';
import { copyWithRoomsOps } from '../src/engine/qto/roomdraw';
import { makeCurrentOps, newRevisionOps, pageSheetId, replacedInPlaceOps, splitBinderOps } from '../src/engine/qto/revisions';

const nodefs: FsApi = createRequire(import.meta.url)('../electron/nodefs.cjs');
let stamp = 0;
const add = (s: Store, ops: Op[], who = 'qs1') => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: who, u: who, a: who, t: 0, o: ops }); return s; };
const model = (s: Store) => buildQtoModel(s, null);
const J = (v: unknown) => JSON.stringify(v);
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} is not ${b}`);
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, p: number[], pg: number, f: Record<string, string | number> = {}, dwg = 'dwg:old'): Op[] => [[id, 'ti', ti], [id, 'dwg', dwg], [id, 'pg', pg], [id, 'k', 'poly'], [id, 'p', J(p)], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];
const align = (a: string, b: string, m: number[]): Op[] => { const p = `${a}|${b}`, id = overAlignId(p); return [[id, 'p', p], [id, 'm', J(m)]]; };
const M = [0.5, 0, 0, 0.5, 0, 0];

/** (1 point = 1 m on the plan) a bound set of three pages: a plan, one with a scale of its own up and down, a ceiling plan twice as
 *  large; a room 6 × 4 on the first, its ceiling on the third */
const binder = (): Op[] => [
  ['dwg:old', 'name', 'Arch set.pdf'], ['dwg:old', 'path', 'S:\\Arch set.pdf'], ['dwg:old', 'hash', 'h1'], ['dwg:old', 'size', 5], ['dwg:old', 'mtime', 6], ['dwg:old', 'pages', 3],
  ['pg:dwg:old.0', 'sc', 1], ['pg:dwg:old.1', 'sc', 1], ['pg:dwg:old.1', 'scy', 2], ['pg:dwg:old.2', 'sc', 0.5],
  ...item('ti:r', 'room', { cs: true, rmh: 3.2, hs: 0.1, wc: 'PT-01', cc: 'PT-05', gc: 'SG-01', gm: 'all' }), ...shape('sh:r', 'ti:r', [0, 0, 6, 0, 6, 4, 0, 4], 0),
  ...item('ti:c', 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.7 }), ...shape('sh:c', 'ti:c', [0, 0, 6, 0, 6, 8, 0, 8], 2, { xo: 'sh:r' }),
  ...item('ti:a', 'area'), ...shape('sh:a', 'ti:a', [0, 0, 5, 0, 5, 5, 0, 5], 1),
  ...align('dwg:old.0', 'dwg:old.2', M), [overAlignId('dwg:old.0|dwg:old.2'), 'tn', '#1971c2'],
  ['im:1', 'dwg', 'dwg:old'], ['im:1', 'pg', 2], ['im:1', 'x0', 1], ['im:1', 'y0', 1], ['im:1', 'x1', 9], ['im:1', 'y1', 9], ['im:1', 'file', 'img-abcdefgh12.png'], ['im:1', 'by', 'qs1'], ['im:1', 'pub', true],
];
/** every figure, whatever the sheets are called */
const totals = (m: QtoModel) => ({ a: m.qty.get('ti:a')!.area, room: m.fin.qty.get('ti:r')!.finishes.map((f) => [f.key, Number(f.qty.toFixed(6))]), flags: m.fin.qty.get('ti:r')!.flags });
const split = (s: Store, who = 'qs1') => { const m = model(s); return splitBinderOps(s, m, m.dwgById.get('dwg:old')!, [], who); };

test('split, undone, an up-down scale cleared, split again: the totals of the drawing as it is now', async () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gt-r024-life-'));
  const { dir } = await createProject(nodefs, tmp(), 'Split twice', 'QS1', 'PC1', binder(), undefined, 'takeoff');
  const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: tmp(), user: 'QS1', host: 'PC-1', pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 });
  await s.open();
  try {
    const t0 = totals(model(s.store));
    near(t0.a, 50); assert.ok(!t0.flags.includes('ceilElsewhere'));
    s.commit(split(s.store).ops, 'Split into separate sheets');
    assert.deepEqual(totals(model(s.store)), t0, 'split');
    s.undo();
    assert.deepEqual(totals(model(s.store)), t0, 'undone');
    s.commit([['pg:dwg:old.1', 'scy', null], [overAlignId('dwg:old.0|dwg:old.2'), 'tn', null]], 'Same scale both ways');
    const t1 = totals(model(s.store));
    near(t1.a, 25);
    s.commit(split(s.store).ops, 'Split into separate sheets');
    const m = model(s.store);
    assert.deepEqual(totals(m), t1, 'split again: the scale of the first split must not come back');
    assert.equal([...m.overAligns.values()].find((x) => x.pair.startsWith(pageSheetId('dwg:old', 0)))?.tn, '');
    // a scale taken off altogether
    s.undo();
    s.commit([['pg:dwg:old.1', 'del', true]], 'Scale off');
    s.commit(split(s.store).ops, 'Split into separate sheets');
    assert.equal(model(s.store).qty.get('ti:a')!.unscaled, 1);
  } finally { await s.close(); }
});

test('split: the image and the placing go with their page', () => {
  const s = add(new Store(), [...binder(), ...align('dwg:x.0', 'dwg:old.1', [1, 0, 0, 1, 3, 3]), ['dwg:x', 'name', 'x.pdf']]);
  const r = split(s);
  add(s, r.ops);
  const m = model(s);
  assert.deepEqual(m.images.map((i) => [i.id, i.dwg, i.pg]), [['im:1', r.ids[2], 0]]);
  assert.deepEqual(m.overAligns.get(`${r.ids[0]}.0|${r.ids[2]}.0`)?.m, M);
  assert.equal(m.overAligns.get(`${r.ids[0]}.0|${r.ids[2]}.0`)?.tn, '#1971c2');
  assert.deepEqual(m.overAligns.get(`dwg:x.0|${r.ids[1]}.0`)?.m, [1, 0, 0, 1, 3, 3], 'over another drawing too');
  assert.equal(placeOf(m, m.shapes.find((x) => x.id === 'sh:c')!), 'placed');
});

test('somebody who had not seen the split: his image, his placing, his ceiling go onto the page\'s sheet', () => {
  const s = add(new Store(), binder().filter((o) => !o[0].startsWith('oa:') && !o[0].startsWith('im:') && o[0] !== 'sh:c' && o[0] !== 'ti:c'));
  const r = split(s);
  add(s, r.ops);
  add(s, binder().filter((o) => o[0].startsWith('oa:') || o[0].startsWith('im:') || o[0] === 'sh:c' || o[0] === 'ti:c'), 'qs2');
  const m = model(s);
  assert.deepEqual(m.images.map((i) => [i.dwg, i.pg]), [[r.ids[2], 0]]);
  assert.equal(placeOf(m, m.shapes.find((x) => x.id === 'sh:c')!), 'placed');
  assert.deepEqual(totals(m), totals(model(add(new Store(), binder()))));
  // both have placed the two pages: the later one counts, whichever order the changes came in
  const t = add(new Store(), binder()), q = split(t);
  add(t, q.ops);
  const key = `${q.ids[0]}.0|${q.ids[2]}.0`;
  assert.deepEqual(model(t).overAligns.get(key)?.m, M);
  add(t, align('dwg:old.0', 'dwg:old.2', [0.5, 0, 0, 0.5, 9, 9]), 'qs2');
  assert.deepEqual(model(t).overAligns.get(key)?.m, [0.5, 0, 0, 0.5, 9, 9]);
  add(t, align(`${q.ids[0]}.0`, `${q.ids[2]}.0`, [0.5, 0, 0, 0.5, 7, 7]));
  assert.deepEqual(model(t).overAligns.get(key)?.m, [0.5, 0, 0, 0.5, 7, 7]);
});

test('a room copied, or its heading: the copy\'s ceiling is for the copy\'s outline', () => {
  const s = add(new Store(), [...binder(), ['hd:h', 'name', 'Level 1'], ['hd:h', 'ord', 'a0'], ['ti:r', 'par', 'hd:h'], ...shape('sh:r2', 'ti:r', [10, 0, 16, 0, 16, 4, 10, 4], 0)]);
  const before = totals(model(s));
  const parts = (m: QtoModel, room: string) => (m.roomParts.get(room) ?? []).flatMap((p) => m.shapesByItem.get(p) ?? []);
  const d = duplicateItemOps(model(s), 'ti:r', 'qs1', { links: false, shapes: true })!;
  add(s, d.ops);
  let m = model(s);
  const c = parts(m, d.id)[0];
  assert.equal(m.itemById.get(m.shapes.find((x) => x.id === c.xo)!.ti)!.id, d.id, 'its own outline');
  assert.equal(toOutline(m, c)!.outline.pts[0][0], 0, 'and the right one of the two');
  assert.deepEqual(m.fin.qty.get(d.id)!.finishes.map((f) => f.qty.toFixed(4)), m.fin.qty.get('ti:r')!.finishes.map((f) => f.qty.toFixed(4)));
  // the heading, without a second outline: its only one
  const t = add(new Store(), [...binder(), ['hd:h', 'name', 'Level 1'], ['hd:h', 'ord', 'a0'], ['ti:r', 'par', 'hd:h']]);
  const raw = (ti: string) => [...(t.ents.get(ti)?.entries() ?? [])].map(([f, x]) => [f, x.v] as [string, never]);
  add(t, duplicateHeadingOps(model(t), 'hd:h', 'qs1', true, raw)!.ops);
  m = model(t);
  const copy = m.items.find((i) => i.kind === 'room' && i.id !== 'ti:r')!;
  assert.equal(toOutline(m, parts(m, copy.id)[0])!.outline.ti, copy.id);
  assert.deepEqual(totals(m), totals(model(add(new Store(), binder()))));
  assert.deepEqual(totals(model(s)), before, 'the original is as it was');
});

test('an outline copied to another sheet: the ceiling on the ceiling plan stays the first one\'s', () => {
  const s = add(new Store(), [...binder(), ['dwg:l2', 'name', 'L2.pdf'], ['pg:dwg:l2.0', 'sc', 1]]);
  const m0 = model(s);
  const r = copyWithRoomsOps(m0, [m0.shapes.find((x) => x.id === 'sh:r')!], { dwg: 'dwg:l2', pg: 0 }, 'qs1');
  assert.equal(r.ids.length, 1, 'the ceiling of the other sheet is not taken');
  add(s, r.ops);
  const m = model(s), c = m.shapes.find((x) => x.id === 'sh:c')!;
  assert.equal(toOutline(m, c)!.outline.id, 'sh:r');
  const q = m.fin.qty.get('ti:r')!;
  near(q.A, 48); near(q.finishes.find((f) => f.key === 'ti:c')!.qty, 12); near(q.finishes.find((f) => f.key === 'ceiling')!.qty, 36, 'the copy has no ceiling yet');
});

test('S2-2: a revision made current and superseded again is in the register again', () => {
  const file = (p: string) => ({ path: p, size: 1, mtime: 1 });
  const ctx = (rev: string) => ({ user: 'qs1', issue: 'PTA', unc: () => '', now: 1, rev });
  const s = add(new Store(), [['dwg:a', 'name', 'A-101.pdf'], ['dwg:a', 'path', 'S:\\1\\A-101.pdf'], ['dwg:a', 'hash', 'h1'], ['dwg:a', 'size', 1], ['dwg:a', 'mtime', 1], ['dwg:a', 'pages', 1], ['dwg:a', 'rev', 'A']]);
  const revs = () => (model(s).revisions.get('dwg:a') ?? []).map((r) => r.rev).sort();
  const issue = (rev: string) => { const m = model(s); add(s, newRevisionOps(m, m.dwgById.get('dwg:a')!, file(`S:\\${rev}\\A-101.pdf`), ctx(rev) as never)); add(s, [['dwg:a', 'hash', 'h-' + rev]]); };
  issue('B');
  assert.deepEqual(revs(), ['A']);
  const back = () => { const m = model(s); add(s, makeCurrentOps(m.dwgById.get('dwg:a')!, m.revisions.get('dwg:a')!.find((r) => r.rev === 'A')!, 'qs1')); };
  back();
  assert.deepEqual(revs(), ['B']);
  issue('C');
  assert.deepEqual(revs(), ['A', 'B'], 'the file that was current until now');
  // the same through a file replaced in place
  back();
  assert.deepEqual(revs(), ['B', 'C']);
  { const m = model(s); add(s, replacedInPlaceOps(m, m.dwgById.get('dwg:a')!, { hash: 'h9', size: 2, mtime: 2, pages: 1 }, { user: 'qs1', rev: 'D', issue: '' })); }
  assert.deepEqual(revs(), ['A', 'B', 'C']);
});

test('Ctrl+Z after a sheet\'s first scale takes the scale back', async () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'r024-pg-'));
  const { dir } = await createProject(nodefs, tmp(), 'First scale', 'QS1', 'PC1', [], undefined, 'takeoff');
  const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: tmp(), user: 'QS1', host: 'PC-1', pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 });
  await s.open();
  try {
    s.commit([['dwg:a', 'name', 'A.pdf'], ...item('ti:a', 'area'), ...shape('sh:a', 'ti:a', [0, 0, 5, 0, 5, 5, 0, 5], 0, {}, 'dwg:a')], 'drawing');
    assert.ok(!model(s.store).qty.get('ti:a')!.area, 'no scale yet');
    s.commit([['pg:dwg:a.0', 'w', 800], ['pg:dwg:a.0', 'sc', 1]], 'Scale 1:100');
    near(model(s.store).qty.get('ti:a')!.area, 25);
    s.undo();
    assert.ok(!model(s.store).qty.get('ti:a')!.area, 'the scale is gone again');
    s.redo();
    near(model(s.store).qty.get('ti:a')!.area, 25);
  } finally { await s.close(); }
});
