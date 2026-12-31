// Several finishes on the lines of one length (docs/r031/PLAN.md, A12 to A18): copied, deleted and moved without touching the first
// one's lines; in the BOQ, Excel, the quantities of a sheet and "Show only this"; whose lines they are.
// Run: node --import tsx --test --test-force-exit tests/r031-linefins-list.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/engine/store';
import type { FsApi, Op, Value } from '../src/engine/types';
import { createProject } from '../src/engine/projects';
import { ProjectSession } from '../src/engine/session';
import { readXlsx } from '../src/engine/xlsx';
import { buildQtoModel, type QtoModel, type Shape } from '../src/engine/qto/model';
import { deleteItemOps, duplicateItemOps, linkOps, newFromPartOps, openingOps } from '../src/engine/qto/ops';
import { addLineFinishOps } from '../src/engine/qto/linefins';
import { deleteNodesOps, deleteQuestion, duplicateHeadingOps, sheetQty } from '../src/engine/qto/listops';
import { notMineIn, ownership } from '../src/engine/qto/owners';
import { splitItem } from '../src/engine/qto/peoplesplit';
import { NO_FILTER, shapeShown } from '../src/engine/qto/showfilter';
import { exportQto } from '../src/engine/qto/export';
import { headSums } from '../src/ui/takeoff/listview';
import { moveRefusal, moveTargets } from '../src/ui/takeoff/movefits';

const nodefs: FsApi = createRequire(import.meta.url)('../electron/nodefs.cjs');
type Pt = [number, number];
const M = 20; // sheet points for 1 m
const P = (x: number, y: number): Pt => [x * M, y * M];
let n = 0;
const add = (s: Store, ...o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o });
const item = (id: string, kind: string, o: Record<string, unknown> = {}): Op[] => Object.entries({ kind, name: id, ord: 'a' + id, ...o }).map(([f, v]) => ['ti:' + id, f, v] as Op);
const shape = (id: string, ti: string, k: 'line' | 'pt', pts: Pt[], o: Record<string, unknown> = {}): Op[] =>
  Object.entries({ ti: 'ti:' + ti, dwg: 'dwg:d1', pg: 0, k, p: JSON.stringify(pts.flat()), ...o }).map(([f, v]) => ['sh:' + id, f, v] as Op);
const build = (s: Store, viewer: Parameters<typeof buildQtoModel>[1] = null) => buildQtoModel(s, viewer);
const close = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) < 1e-6, `${what}: ${got} is not ${want}`);

/** the heading Walls: 10 m of Plaster, 3 m high, with a door; P (nothing typed) and T (1.2 m high) on its line. After them, Skirting */
function base(...ops: Op[]): { s: Store; p: string; t: string } {
  const s = new Store();
  add(s, ['dwg:d1', 'title', 'A-101'], ['dwg:d1', 'name', 'A-101'], ['dwg:d1', 'pages', 1], ['pg:dwg:d1.0', 'w', 1000], ['pg:dwg:d1.0', 'h', 700], ['pg:dwg:d1.0', 'sc', 1 / M], ['pg:dwg:d1.0', 'scl', '1:100'],
    ['ds:1', 'tag', 'D01'], ['ds:1', 'sw', 1], ['ds:1', 'sh', 2.1], ['hd:w', 'name', 'Walls'], ['hd:w', 'ord', 'a1']);
  add(s, ...item('a', 'line', { name: 'Plaster', h: 3, owner: 'omar', par: 'hd:w' }), ...shape('a', 'a', 'line', [P(3, 3), P(13, 3)], { by: 'omar' }),
    ...openingOps({ sh: 'sh:a', x: 5 * M, y: 3 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }).ops);
  add(s, ...item('z', 'line', { name: 'Skirting', owner: 'omar', par: 'hd:w', ord: 'az' }));
  const ids = ['P', 'T'].map((name) => { const r = addLineFinishOps(build(s), 'ti:a', 'omar')!; add(s, ...r.ops); add(s, [r.id, 'name', name]); return r.id; });
  add(s, [ids[1], 'h', 1.2]);
  if (ops.length) add(s, ...ops);
  return { s, p: ids[0], t: ids[1] };
}
const boq: Op[] = ['L1', 'L2', 'L3'].flatMap((l): Op[] => [['b:' + l, 'bt', 'item'], ['b:' + l, 'desc', l], ['b:' + l, 'unit', 'm2']]);
const linked = () => { const x = base(...boq); add(x.s, ...linkOps('ti:a', 'b:L1', 'area', 1).ops, ...linkOps(x.p, 'b:L2', 'area', 1).ops, ...linkOps(x.t, 'b:L3', 'area', 1).ops); return x; };

/** [id, name, m²] of every take-off, in the list's order; `fin`: those on the lines of this one */
const rows = (m: QtoModel, fin?: string) => m.items.filter((it) => !fin || it.lf === fin).map((it) => [it.name, Math.round(m.qty.get(it.id)!.area * 1e6) / 1e6]);
/** these changes leave everything there was as it is: they only write what is new, and no field twice (the first value would win) */
function onlyNew(s: Store, ops: Op[]) {
  assert.deepEqual(ops.filter(([e]) => s.ents.has(e)), [], 'written on what was there');
  const keys = ops.map(([e, f]) => e + ' ' + f);
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [], 'a field twice');
}
const raw = (s: Store) => (ti: string): [string, Value][] => [...(s.ents.get(ti) ?? new Map<string, { v: Value }>())].map(([f, c]) => [f, c.v]);
const gone = (ops: Op[]) => ops.filter(([, f, v]) => f === 'del' && v === true).map(([e]) => e).sort();

test('A12: BOQ links, the Finishes Summary by code, the heading', () => {
  const x = linked();
  add(x.s, [x.p, 'fcode', 'PT-01'], [x.t, 'fcode', 'WT-01']);
  const m = build(x.s);
  ([['L1', 27.9], ['L2', 27.9], ['L3', 10.8]] as const).forEach(([l, want]) => close(m.boqQty.get(l)!.total, want, l));
  assert.deepEqual(m.fin.atoms.map((a) => [a.code, a.unit, Math.round(a.qty * 1e6) / 1e6]).sort(), [['PT-01', 'm²', 27.9], ['WT-01', 'm²', 10.8]]);
  close(headSums(m, NO_FILTER, () => true).get('hd:w')!.units.get('m²')!.all, 66.6, 'the heading');
});

test('A13: Excel: a row each in Take-offs and Measured per sheet, the segments once', () => {
  const x = base(), wb = readXlsx(exportQto(build(x.s), { project: 'P', by: 'omar' }));
  const at = (sheet: string, col: number) => [...wb.sheet(sheet).rows.values()].filter((r) => [r[2]?.v, r[3]?.v].some((v) => ['Plaster', 'P', 'T'].includes(String(v)))).map((r) => r[col]?.v);
  assert.deepEqual(at('Take-offs', 2), ['Plaster', 'P', 'T']);
  assert.deepEqual(at('Take-offs', 3), ['Length', 'Length (lines of Plaster)', 'Length (lines of Plaster)']);
  assert.deepEqual(at('By sheet', 3), ['Plaster', 'P', 'T']);
  at('By sheet', 7).forEach((v, i) => close(Number(v), [27.9, 27.9, 10.8][i], 'by sheet'));
  assert.deepEqual(at('Segments', 2), ['Plaster']);
});

test('A14: a finish deleted: only itself and its links', () => {
  const x = linked(), m = build(x.s), lk = m.linksByItem.get(x.t)![0].id;
  assert.deepEqual(gone(deleteItemOps(m, x.t)), [lk, x.t].sort());
  const r = deleteNodesOps(m, [x.t]);
  assert.deepEqual([r.items, r.parts, r.shapes, r.links], [[x.t], [], 0, 1]);
  add(x.s, ...r.ops);
  const after = build(x.s);
  assert.deepEqual(rows(after), [['Plaster', 27.9], ['P', 27.9], ['Skirting', 0]]);
  assert.deepEqual([after.shapes.length, after.roomOpenings.length, after.links.length], [1, 1, 2]);
});

test('A14: the first one deleted: its finishes and their links in the same change, one undo brings all back', async () => {
  const x = linked(), root = mkdtempSync(join(tmpdir(), 'r031-linefins-list-'));
  const ops: Op[] = [];
  for (const [e, ent] of x.s.ents) for (const [f, c] of ent) ops.push([e, f, c.v]);
  const { dir } = await createProject(nodefs, root, 'Walls', 'omar', 'PC1', []);
  const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: join(root, 'local'), user: 'omar', host: 'PC1', pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 });
  await s.open();
  s.commit(ops);
  const m = build(s.store), r = deleteNodesOps(m, ['ti:a']);
  assert.deepEqual([r.items, r.parts, r.shapes, r.links], [['ti:a'], [x.p, x.t], 1, 3]);
  assert.deepEqual(gone(r.ops), ['ti:a', x.p, x.t, 'sh:a', ...m.links.map((l) => l.id)].sort());
  s.commit(r.ops, 'Deleted take-off');
  let now = build(s.store);
  assert.deepEqual([rows(now), now.shapes.length, now.links.length], [[['Skirting', 0]], 0, 0]);
  s.undo();
  now = build(s.store);
  assert.deepEqual(rows(now), [['Plaster', 27.9], ['P', 27.9], ['T', 10.8], ['Skirting', 0]]);
  assert.deepEqual([now.shapes.length, now.links.length], [1, 3]);
  await s.close();
});

test('the heading, or the first one picked with its finishes: they go with it, as its parts', () => {
  const x = linked(), m = build(x.s);
  for (const ids of [['hd:w'], ['ti:a', x.p, x.t, 'ti:z'], [x.t, 'ti:z', 'ti:a']]) {
    const r = deleteNodesOps(m, ids);
    assert.deepEqual([[...r.items].sort(), r.parts, r.shapes, r.links], [['ti:a', 'ti:z'], [x.p, x.t], 1, 3], ids.join());
    assert.ok([x.p, x.t].every((f) => gone(r.ops).includes(f)));
  }
});

test('the question before deleting', () => {
  const x = linked(), m = build(x.s), q = (...ids: string[]) => { const r = deleteQuestion(m, ids); return [r.title, r.detail]; };
  assert.deepEqual(q(x.p), ['Delete P?', 'The lines and the other finishes on them stay. 1 BOQ link goes with it. Ctrl+Z brings it back.']);
  assert.deepEqual(q(x.p, x.t), ['Delete 2 take-offs?', 'The lines and the other finishes on them stay. 2 BOQ links go with them. Ctrl+Z brings it all back.']);
  const first = ['Delete Plaster and all its measurements?', '1 shape on every sheet, the 2 finishes on its lines and 3 BOQ links. Ctrl+Z brings it back.'];
  assert.deepEqual(q('ti:a'), first);
  assert.deepEqual(q('ti:a', x.p), first);
  assert.deepEqual(q('ti:a', 'ti:z'), ['Delete 2 take-offs and all their measurements?', '1 shape on every sheet, the 2 finishes on their lines too. Ctrl+Z brings it all back.']);
  assert.deepEqual(q('hd:w'), ['Delete the heading Walls and everything under it?', 'Everything under it goes: 2 take-offs with 1 shape, the 2 finishes on their lines too. Ctrl+Z brings it all back.']);
  // (without a link and without a finish, as before)
  const y = base(), my = build(y.s);
  assert.equal(deleteQuestion(my, ['ti:a']).detail, '1 shape on every sheet and the 2 finishes on its lines. Ctrl+Z brings it back.');
  assert.equal(deleteQuestion(my, [y.t]).detail, 'The lines and the other finishes on them stay. Ctrl+Z brings it back.');
  assert.equal(deleteQuestion(my, ['ti:z']).detail, '0 shapes on every sheet. Ctrl+Z brings it back.');
});

test('A15: Plaster duplicated with its shapes: two finishes on the copy\'s line, which follow the copy', () => {
  const x = linked(), r = duplicateItemOps(build(x.s), 'ti:a', 'omar', { links: false, shapes: true })!;
  onlyNew(x.s, r.ops);
  add(x.s, ...r.ops);
  let m = build(x.s);
  assert.deepEqual(rows(m), [['Plaster', 27.9], ['P', 27.9], ['T', 10.8], ['Plaster (copy)', 27.9], ['P', 27.9], ['T', 10.8], ['Skirting', 0]]);
  assert.deepEqual([m.shapes.length, m.links.length, rows(m, r.id).length], [2, 3, 2]);
  add(x.s, [r.id, 'h', 2.8]);
  m = build(x.s);
  assert.deepEqual([rows(m, 'ti:a'), rows(m, r.id)], [[['P', 27.9], ['T', 10.8]], [['P', 25.9], ['T', 10.8]]]);
  // with its links: those of the finishes too
  const l = duplicateItemOps(m, 'ti:a', 'omar', { links: true, shapes: true })!;
  onlyNew(x.s, l.ops);
  add(x.s, ...l.ops);
  m = build(x.s);
  assert.deepEqual(['L1', 'L2', 'L3'].map((b) => Math.round(m.boqQty.get(b)!.total * 10) / 10), [55.8, 55.8, 21.6]);
  // without its shapes: its finishes all the same, nothing measured
  const e = duplicateItemOps(m, 'ti:a', 'omar', { links: false, shapes: false })!;
  onlyNew(x.s, e.ops);
  add(x.s, ...e.ops);
  assert.deepEqual(rows(build(x.s), e.id), [['P', 0], ['T', 0]]);
});

test('A15: a finish duplicated: with its shapes one more on the same lines, without them a plain length', () => {
  const y = base(['ti:a', 'dmin', 0.5], ['ti:a', 'x', 2], ['ti:a', 'priv', true], ['ti:a', 'ded', '["ti:z"]']);
  const c = duplicateItemOps(build(y.s), y.t, 'omar', { links: false, shapes: true })!;
  onlyNew(y.s, c.ops);
  assert.deepEqual(c.ops.filter(([, f]) => ['lf', 'h', 'x', 'dmin', 'ded', 'priv'].includes(f)).map(([, f, v]) => [f, v]), [['lf', 'ti:a'], ['h', 1.2]]);
  add(y.s, ...c.ops);
  let m = build(y.s);
  assert.deepEqual([m.shapes.length, m.finsByLine.get('ti:a')], [1, [y.p, y.t, c.id]]);
  assert.equal(m.itemById.get(c.id)!.name, 'T (copy)');
  assert.equal(m.qty.get(c.id)!.area, m.qty.get(y.t)!.area);
  // (P typed nothing: the length has what it counted with)
  for (const [f, h] of [[y.t, 1.2], [y.p, 3]] as const) {
    const e = duplicateItemOps(m, f, 'omar', { links: false, shapes: false })!;
    onlyNew(y.s, e.ops);
    add(y.s, ...e.ops);
    m = build(y.s);
    const it = m.itemById.get(e.id)!;
    assert.deepEqual([it.lf, it.h, it.x, it.dmin, it.ded, it.priv, m.qty.get(e.id)!.len], [undefined, h, 2, 0.5, ['ti:z'], true, 0]);
  }
});

test('A15: a heading duplicated: its finishes on the copies\' lines', () => {
  const x = linked();
  add(x.s, [x.t, 'ded', '["ti:z"]']);
  const r = duplicateHeadingOps(build(x.s), 'hd:w', 'omar', true, raw(x.s))!;
  onlyNew(x.s, r.ops);
  assert.deepEqual([r.items, r.shapes, r.links], [4, 1, 3]);
  add(x.s, ...r.ops);
  let m = build(x.s);
  const under = (hid: string) => m.items.filter((it) => it.par === hid);
  const [a, p, t, z] = under(r.id);
  assert.deepEqual([a, p, t, z].map((it) => [it.name, it.lf, Math.round(m.qty.get(it.id)!.area * 10) / 10]), [['Plaster', undefined, 27.9], ['P', a.id, 27.9], ['T', a.id, 10.8], ['Skirting', undefined, 0]]);
  assert.deepEqual([p.own!.h, t.own!.h, t.own!.ded, p.own!.ded], [null, 1.2, [z.id], null]);
  // without values: finishes of the copy all the same
  const e = duplicateHeadingOps(m, 'hd:w', 'omar', false, raw(x.s))!;
  onlyNew(x.s, e.ops);
  add(x.s, ...e.ops);
  m = build(x.s);
  assert.deepEqual(under(e.id).map((it) => it.lf), [undefined, under(e.id)[0].id, under(e.id)[0].id, undefined]);
  assert.equal(m.shapes.length, 2);
});

test('A15: a heading with a finish of a length elsewhere: on the same lines with values, a plain length without', () => {
  const x = base(['hd:o', 'name', 'Other'], ['hd:o', 'ord', 'a2']);
  add(x.s, [x.p, 'par', 'hd:o'], [x.p, 'x', 1], ['ti:a', 'x', 2]);
  const r = duplicateHeadingOps(build(x.s), 'hd:o', 'omar', true, raw(x.s))!;
  onlyNew(x.s, r.ops);
  assert.deepEqual([r.items, r.shapes], [1, 0]);
  add(x.s, ...r.ops);
  let m = build(x.s);
  const of = (hid: string) => m.items.find((it) => it.par === hid)!;
  assert.deepEqual([of(r.id).lf, of(r.id).own, m.shapes.length], ['ti:a', { h: null, x: 1, dmin: null, ded: null }, 1]);
  close(m.qty.get(of(r.id).id)!.area, 27.9, 'Times 1 of its own');
  const e = duplicateHeadingOps(m, 'hd:o', 'omar', false, raw(x.s))!;
  onlyNew(x.s, e.ops);
  add(x.s, ...e.ops);
  m = build(x.s);
  assert.deepEqual([of(e.id).lf, of(e.id).h, m.qty.get(of(e.id).id)!.len], [undefined, 3, 0]);
});

test('A15: lines moved to a new take-off: it has the finishes too, without links', () => {
  const x = linked();
  add(x.s, ...shape('a2', 'a', 'line', [P(3, 8), P(8, 8)], { by: 'omar' }), [x.t, 'ded', '["ti:z"]'], ['ti:a', 'ded', '["ti:z"]'], [x.p, 'fcode', 'PT-01']);
  const m0 = build(x.s), r = newFromPartOps(m0, m0.itemById.get('ti:a')!, 'omar', 'East');
  onlyNew(x.s, r.ops);
  add(x.s, ...r.ops, ['sh:a2', 'ti', r.id]);
  const m = build(x.s);
  assert.deepEqual(rows(m), [['Plaster', 27.9], ['P', 27.9], ['T', 10.8], ['Skirting', 0], ['East', 15], ['P', 15], ['T', 6]]);
  const [p, t] = m.finsByLine.get(r.id)!.map((id) => m.itemById.get(id)!);
  assert.deepEqual([p.fcode, p.own, t.own, m.links.length], ['PT-01', { h: null, x: null, dmin: null, ded: null }, { h: 1.2, x: null, dmin: null, ded: null }, 3]);
});

test('A16: people: shared out by who drew the lines; a finish on somebody else\'s lines is refused', () => {
  const x = base(['ti:a', 'owner', 'omar'], ...boq);
  const o = [...x.s.ents.keys()].find((e) => e.startsWith('op:'))!;
  add(x.s, [o, 'del', true], ...shape('b', 'a', 'line', [P(3, 8), P(8, 8)], { by: 'sara' }));
  const m = build(x.s), split = splitItem(m, x.p, 'area');
  close(split.get('omar')!, 30, 'Omar'); close(split.get('sara')!, 15, 'Sara');
  const locked = (ops: Op[], me = 'sara', boqToo = false) => ownership(m, ops, me, false, { boq: boqToo }).locked.map((s) => s.id).sort();
  const lk = linkOps(x.t, 'b:L1', 'area', 1).ops;
  assert.deepEqual(locked(addLineFinishOps(m, 'ti:a', 'sara')!.ops), ['sh:a'], 'a new finish');
  assert.deepEqual(locked([[x.t, 'h', 1.5]]), ['sh:a'], 'its height');
  assert.deepEqual(locked(lk), ['sh:a'], 'its BOQ link');
  assert.deepEqual(locked(lk, 'sara', true), [], 'an estimator links it');
  assert.deepEqual(locked([[x.t, 'color', '#fff'], [x.t, 'ord', 'a5']]), [], 'its colour and place are free');
  assert.deepEqual([...notMineIn(m, 'sara').keys()].sort(), ['ti:a', x.p, x.t].sort());
  // (nobody else's lines: all his)
  add(x.s, ['sh:b', 'del', true]);
  const own = build(x.s);
  assert.deepEqual([ownership(own, [[x.t, 'h', 1.5], ...lk], 'omar', false).locked, notMineIn(own, 'omar').size], [[], 0]);
});

test('A16: a finish deleted with its links is no change of the lines: they get no joint owner', () => {
  const x = linked(), m = build(x.s);
  for (const id of [x.t, 'ti:a']) assert.deepEqual(ownership(m, deleteItemOps(m, id), 'sara', true).ops, [], id);
  // (changed, not deleted: as the lines of any take-off)
  assert.deepEqual(ownership(m, [[x.t, 'h', 1.5]], 'sara', true).ops, [['sh:a', 'co:sara', true]]);
});

test('A17: a copy of a private one is private with its finishes', () => {
  const x = linked();
  add(x.s, ['ti:a', 'priv', true]);
  const r = duplicateItemOps(build(x.s), 'ti:a', 'omar', { links: true, shapes: true })!;
  onlyNew(x.s, r.ops);
  assert.deepEqual(r.ops.filter(([, f]) => f === 'priv'), [[r.id, 'priv', true]]);
  add(x.s, ...r.ops);
  const m = build(x.s, { username: 'sara', seeAll: false });
  assert.deepEqual([m.items.map((it) => it.name), m.boqQty.size], [['Skirting'], 0]);
});

test('A18: "Show only this" on a finish shows its lines; the quantities of a sheet have all three', () => {
  const x = base(['hd:o', 'name', 'Other'], ['hd:o', 'ord', 'a2'], ...shape('z', 'z', 'line', [P(3, 9), P(8, 9)]));
  add(x.s, [x.p, 'par', 'hd:o']);
  const m = build(x.s), shown = (f: Partial<typeof NO_FILTER>) => m.shapes.filter((s) => shapeShown(m, s, { ...NO_FILTER, ...f })).map((s) => s.id);
  assert.deepEqual(shown({ only: new Set([x.t]) }), ['sh:a']);
  assert.deepEqual(shown({ heads: ['hd:o'] }), ['sh:a']);
  assert.deepEqual(shown({ only: new Set(['ti:z']) }), ['sh:z']);
  assert.deepEqual(shown({ only: new Set([x.t]), people: new Set(['sara']) }), []);
  const q = sheetQty(m, 'dwg:d1', 0);
  ([['ti:a', 27.9], [x.p, 27.9], [x.t, 10.8]] as const).forEach(([id, want]) => close(q.get(id)!.area, want, id));
  assert.equal(sheetQty(m, 'dwg:d1', 0, (s: Shape) => s.id !== 'sh:a').size, 1);
});

test('lines are moved to the first one, never to a finish', () => {
  const x = base(...shape('z', 'z', 'line', [P(3, 9), P(8, 9)])), m = build(x.s), z = m.shapes.filter((s) => s.id === 'sh:z');
  assert.equal(moveRefusal(m, z, m.itemById.get(x.t)), 'It measures the lines of Plaster: move them there.');
  assert.equal(moveRefusal(m, z, m.itemById.get('ti:a')), null);
  assert.deepEqual(moveTargets(m, z).map((it) => it.id), ['ti:a']);
});
