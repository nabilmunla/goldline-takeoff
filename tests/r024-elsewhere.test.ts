// 0.24.0 (3.1): the steps of drawing a room's ceiling on another sheet than its outline (engine/qto/elsewhere.ts): what is asked and
// when, how the two sheets are laid over each other by hand, which outline a shape is for, and the ceilings from before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { alignOps, inverse, through, type Matrix } from '../src/engine/qto/crosssheet';
import { firstLay, gapAlong, goesElsewhere, layGhosts, layOff, movedLay, outlineFor, outlinesHere, pointLay, putInPlaceOps, settleAllOps, settleOps, ghostsToShow, toPlace, turnedLay } from '../src/engine/qto/elsewhere';
import { pickEdgeLineOps, setEdgeOps } from '../src/engine/qto/roomops';
import type { Op } from '../src/engine/types';

let stamp = 0;
const store = (ops: Op[]) => add(new Store(), ops);
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
const model = (s: Store) => buildQtoModel(s, null);
const J = (v: unknown) => JSON.stringify(v);
const S100 = (100 * 0.0254) / 72, S50 = S100 / 2;
type P = [number, number];
/** metres -> points of the plan (1:100) and of the ceiling plan (1:50, turned 90° and somewhere else) */
const plan = ([x, y]: P): P => [x / S100 + 100, y / S100 + 80];
const rcp = ([x, y]: P): P => [-y / S50 + 700, x / S50 + 50];
/** ceiling plan -> plan */
const M: Matrix = [0, -0.5, 0.5, 0, 75, 430];

const base: Op[] = [['dwg:x', 'name', 'x'], ['dwg:plan', 'name', 'A-101.pdf'], ['dwg:rcp', 'name', 'A-201.pdf'], ['pg:dwg:plan.0', 'sc', S100], ['pg:dwg:rcp.0', 'sc', S50]].map((o) => [o[0], o[1], o[2]] as Op);
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: 'poly' | 'line', pts: P[], on: 'plan' | 'rcp', f: Record<string, string | number> = {}): Op[] =>
  [[id, 'ti', ti], [id, 'dwg', 'dwg:' + on], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(pts.map(on === 'plan' ? plan : rcp).flat())], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];

// a room 6 × 4 with a door; a false ceiling at 2.70 over its left half (3 × 4), one at 2.40 over 1.5 × 4 beside it, the rest soffit;
// a shadow gap all round; a bulkhead along the edge between the two
const ROOM: P[] = [[0, 0], [6, 0], [6, 4], [0, 4]], C1: P[] = [[0, 0], [3, 0], [3, 4], [0, 4]], C2: P[] = [[3, 0], [4.5, 0], [4.5, 4], [3, 4]], BH: P[] = [[3, 0], [3, 4]];
const rm = { cs: true, rmh: 3.2, hs: 0.1, wc: 'PT-01', kc: 'SK-01', cc: 'PT-05', gc: 'SG-01', gm: 'all', bc: 'AF-01', fc: 'FT-01' };
const room = (f: Record<string, string | number | boolean> = {}): Op[] => [...base, ...item('ti:r', 'room', { ...rm, ...f }), ...shape('sh:r', 'ti:r', 'poly', ROOM, 'plan')];
const ceil = (id: string, pts: P[], on: 'plan' | 'rcp', f: Record<string, string> = {}, r = 'ti:r'): Op[] =>
  [...item('ti:' + id, 'area', { rm: r, rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.7 }), ...shape('sh:' + id, 'ti:' + id, 'poly', pts, on, f)];
const PLAN = { dwg: 'dwg:plan', pg: 0 }, RCP = { dwg: 'dwg:rcp', pg: 0 }, ALL: P[] = ROOM;
const TRUE = inverse(M)!; // (plan -> ceiling plan)
const near = (a: Matrix, b: Matrix, what: string) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < (i < 4 ? 1e-6 : 1e-3)), `${what}: ${a} / ${b}`);
const none = new Set<string>();
const qty = (m: QtoModel, key: string) => m.fin.qty.get('ti:r')!.byKey.get(key)?.qty ?? 0;

test('asked once for a pair of sheets: not on the room\'s own sheet, not once they are put in place, a guess only on like paper and scale', () => {
  const s = store([...room(), ...item('ti:c', 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling' }), ...item('ti:w', 'line', { rm: 'ti:r', rk: 'add', rcat: 'wall' })]);
  const m = model(s);
  assert.equal(toPlace(m, 'ti:r', PLAN), null);
  assert.deepEqual([toPlace(m, 'ti:r', RCP)!.from, toPlace(m, 'ti:r', RCP)!.guess], [PLAN, null]);
  assert.equal(goesElsewhere(m, 'ti:c'), true, 'a ceiling');
  assert.equal(goesElsewhere(m, 'ti:w'), false, 'a wall finish runs along the outline');
  assert.deepEqual(outlinesHere(m, 'ti:r', RCP), []);
  const p = model(add(s, alignOps(m, RCP, PLAN, TRUE)));
  assert.equal(toPlace(p, 'ti:r', RCP), null);
  assert.equal(outlinesHere(p, 'ti:r', RCP)[0].id, 'sh:r');
  const like = model(add(store(room()), [['pg:dwg:rcp.0', 'sc', S100], ...['plan', 'rcp'].flatMap((d) => [[`pg:dwg:${d}.0`, 'w', 1190], [`pg:dwg:${d}.0`, 'h', 842]] as Op[])]));
  assert.deepEqual(toPlace(like, 'ti:r', RCP)!.guess, [1, 0, 0, 1, 0, 0]);
});

test('laid by hand: the size from the two scales, a quarter turn, then one point; or two points for any turn and size', () => {
  const m = model(store(room()));
  const ring = ROOM.map(plan), at = (p: P) => rcp(p);
  const a = firstLay(m, RCP, PLAN, ring, { x0: 0, y0: 0, x1: 1190, y1: 842 });
  assert.ok(Math.abs(a[0] - 2) < 1e-9, '1:100 on 1:50: twice as large');
  const mid = through(a, plan([3, 2]));
  assert.ok(Math.hypot(mid[0] - 595, mid[1] - 421) < 1e-6, 'the room in the middle of the sheet');
  const t = turnedLay(a, mid);
  assert.ok(Math.hypot(through(t, plan([3, 2]))[0] - 595, through(t, plan([3, 2]))[1] - 421) < 1e-6, 'turned about its middle');
  near(pointLay(t, { f: plan([0, 0]), t: at([0, 0]) })!, TRUE, 'turned, then a corner on its place');
  near(movedLay(t, at([0, 0])[0] - through(t, plan([0, 0]))[0], at([0, 0])[1] - through(t, plan([0, 0]))[1]), TRUE, 'or dragged');
  near(pointLay(a, { f: plan([0, 0]), t: at([0, 0]) }, { f: plan([6, 4]), t: at([6, 4]) })!, TRUE, 'not turned by hand: two corners');
  assert.equal(pointLay(a, { f: plan([0, 0]), t: at([0, 0]) }, { f: plan([6, 4]), t: at([0, 0]) }), null, 'two points on one spot');
  assert.ok(Math.abs(layOff(m, RCP, PLAN, TRUE, plan([0, 0]))!) < 1e-6);
  assert.ok(Math.abs(layOff(m, RCP, PLAN, TRUE.map((v, i) => (i < 4 ? v * 1.08 : v)) as Matrix, plan([0, 0]))! - 0.08) < 1e-6, '8 % larger than the scales say');
  assert.deepEqual(layGhosts(m, RCP, PLAN, TRUE).map((g) => [g.room, g.sure]), [['ti:r', false]]);
});

test('a ceiling from before 0.24 on the ceiling plan: put in place in the same step; the other rooms\' in one more', () => {
  const s = store([...room(), ...ceil('c1', ALL, 'rcp'), ...item('ti:q', 'room', rm), ...shape('sh:q', 'ti:q', 'poly', ROOM.map(([x, y]) => [x + 7, y] as P), 'plan'), ...ceil('c2', ROOM.map(([x, y]) => [x + 7, y] as P), 'rcp', {}, 'ti:q')]);
  const m = model(s);
  const was = qty(m, 'ti:c1');
  assert.deepEqual([settleOps(m, 'ti:r', RCP), settleAllOps(m, RCP).rooms], [[], 0], 'not before the sheets are put in place');
  const ops = putInPlaceOps(m, RCP, PLAN, TRUE, 'ti:r');
  assert.deepEqual(ops.filter((o) => o[1] === 'xo'), [['sh:c1', 'xo', 'sh:r']]);
  const p = model(add(s, ops));
  assert.ok(Math.abs(qty(p, 'ti:c1') - was) < 1e-9, 'the ceiling itself: as it counted');
  assert.ok(!p.fin.qty.get('ti:r')!.flags.includes('ceilElsewhere') && p.fin.qty.get('ti:q')!.flags.includes('ceilElsewhere'));
  const rest = settleAllOps(p, RCP);
  assert.deepEqual([rest.rooms, rest.ops], [1, [['sh:c2', 'xo', 'sh:q']]]);
});

test('a room of two outlines: the one the shape lies in, without asking', () => {
  const L: P[] = ROOM.map(([x, y]) => [x, y + 5] as P);
  const m = model(store([...room(), ...shape('sh:r2', 'ti:r', 'poly', L, 'plan')]));
  const p = model(store([...room(), ...shape('sh:r2', 'ti:r', 'poly', L, 'plan'), ...alignOps(m, RCP, PLAN, TRUE)]));
  assert.equal(outlineFor(p, 'ti:r', RCP, L.map(rcp)), 'sh:r2');
  assert.equal(outlineFor(p, 'ti:r', RCP, ROOM.map(rcp)), 'sh:r');
  assert.equal(outlineFor(p, 'ti:r', RCP, [rcp([1, 6]), rcp([2, 6])]), 'sh:r2', 'a bulkhead');
  assert.equal(outlineFor(m, 'ti:r', RCP, L.map(rcp)), null, 'not put in place: not known');
});

test('the edges of the dashed outline: a shadow gap on it is the room\'s own, a bulkhead along it is drawn here for it', () => {
  const s = store([...room({ gm: 'pick' }), ...item('ti:b', 'line', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', ak: 'bh' }), ...alignOps(model(store(room())), RCP, PLAN, TRUE)]);
  const m = model(s), g = outlinesHere(m, 'ti:r', RCP)[0];
  const r = pickEdgeLineOps(m, 'ti:b', { ...g, xo: g.id }, 0, 'nabil');
  assert.ok('ops' in r && r.on);
  const p = model(add(s, [...(r as { ops: Op[] }).ops, ...setEdgeOps(m.shapes.find((x) => x.id === 'sh:r')!, [0, 1], 'gap', true)]));
  assert.ok(Math.abs(qty(p, 'ti:b') - 6) < 0.01, 'the bulkhead, measured at this sheet\'s scale: ' + qty(p, 'ti:b'));
  assert.ok(Math.abs(qty(p, 'gap') - 10) < 0.01, 'the shadow gap on two edges: ' + qty(p, 'gap'));
  assert.equal(p.shapesByItem.get('ti:b')![0].xo, 'sh:r');
  const back = pickEdgeLineOps(p, 'ti:b', { ...g, xo: g.id }, 0, 'nabil');
  assert.ok('ops' in back && !back.on, 'picked again: taken back');
});

test('the dashed outlines shown: the room in hand, or all of them; a guess only while it is asked about', () => {
  const m = model(store([...room(), ...item('ti:q', 'room', rm), ...shape('sh:q', 'ti:q', 'poly', ROOM.map(([x, y]) => [x + 7, y] as P), 'plan')]));
  const p = model(store([...room(), ...item('ti:q', 'room', rm), ...shape('sh:q', 'ti:q', 'poly', ROOM.map(([x, y]) => [x + 7, y] as P), 'plan'), ...alignOps(m, RCP, PLAN, TRUE)]));
  const g = (all: boolean, room: string | null, hidden = none) => ghostsToShow(p, RCP, { room, all, ask: null, hidden }).map((x) => x.room);
  assert.deepEqual([g(false, null), g(false, 'ti:q'), g(true, null), g(true, null, new Set(['ti:r']))], [[], ['ti:q'], ['ti:r', 'ti:q'], ['ti:q']]);
  assert.deepEqual(ghostsToShow(m, RCP, { room: 'ti:r', all: true, ask: null, hidden: none }), []);
});

test('a shadow gap already on a ceiling\'s edge along the outline: known, so it is not offered twice', () => {
  const half: P[] = [[0, 0], [3, 0], [3, 4], [0, 4]];
  const s = store([...room({ gm: 'pick' }), ...ceil('c1', half, 'rcp', { xo: 'sh:r' }), ...alignOps(model(store(room())), RCP, PLAN, TRUE)]);
  add(s, setEdgeOps(model(s).shapes.find((x) => x.id === 'sh:c1')!, [0], 'gap', true));
  const m = model(s), out = m.shapes.find((x) => x.id === 'sh:r')!, on = (i: number) => !!gapAlong(m, out, i);
  assert.deepEqual([on(0), on(1), on(2), on(3)], [true, false, false, false]);
});
