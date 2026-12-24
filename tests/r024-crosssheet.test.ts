// 0.24.0, item 1: a room's ceilings, bulkheads and shadow gaps drawn on the ceiling plan - another sheet, scale and turn than
// the plan its outline is on. Every figure as if it had been drawn on the plan; never from a guess; old jobs as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, overAlignId, type QtoModel } from '../src/engine/qto/model';
import { alignBetween, alignOps, ghostsOn, guessAlign, inverse, partsElsewhere, placeOf, placeOps, toOutline, xoFor, type Matrix } from '../src/engine/qto/crosssheet';
import { copyShapesOps, splitLineOps } from '../src/engine/qto/ops';
import { pickEdgeLineOps } from '../src/engine/qto/roomops';
import { roomWorking } from '../src/engine/qto/rooms';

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
const over = (to: string, from: string, m: Matrix): Op[] => { const p = `dwg:${to}.0|dwg:${from}.0`, id = overAlignId(p); return [[id, 'p', p], [id, 'm', J(m)]]; };
const PLACED = over('plan', 'rcp', M);

const base: Op[] = [['dwg:x', 'name', 'x'], ['dwg:plan', 'name', 'A-101.pdf'], ['dwg:rcp', 'name', 'A-201.pdf'], ['pg:dwg:plan.0', 'sc', S100], ['pg:dwg:rcp.0', 'sc', S50]].map((o) => [o[0], o[1], o[2]] as Op);
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: 'poly' | 'line', pts: P[], on: 'plan' | 'rcp', f: Record<string, string | number> = {}): Op[] =>
  [[id, 'ti', ti], [id, 'dwg', 'dwg:' + on], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(pts.map(on === 'plan' ? plan : rcp).flat())], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];

// a room 6 × 4 with a door; a false ceiling at 2.70 over its left half (3 × 4), one at 2.40 over 1.5 × 4 beside it, the rest soffit;
// a shadow gap all round; a bulkhead along the edge between the two
const ROOM: P[] = [[0, 0], [6, 0], [6, 4], [0, 4]], C1: P[] = [[0, 0], [3, 0], [3, 4], [0, 4]], C2: P[] = [[3, 0], [4.5, 0], [4.5, 4], [3, 4]], BH: P[] = [[3, 0], [3, 4]];
const rm = { cs: true, rmh: 3.2, hs: 0.1, wc: 'PT-01', kc: 'SK-01', cc: 'PT-05', gc: 'SG-01', gm: 'all', bc: 'AF-01', fc: 'FT-01' };
const room = (f: Record<string, string | number | boolean> = {}): Op[] => [...base, ...item('ti:r', 'room', { ...rm, ...f }), ...shape('sh:r', 'ti:r', 'poly', ROOM, 'plan')];
const ceil = (id: string, pts: P[], on: 'plan' | 'rcp', lv: number, xo = on === 'rcp' ? 'sh:r' : ''): Op[] =>
  [...item('ti:' + id, 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv }), ...shape('sh:' + id, 'ti:' + id, 'poly', pts, on, xo ? { xo } : {})];
const parts = (on: 'plan' | 'rcp', bh = on): Op[] => [...ceil('c1', C1, on, 2.7), ...ceil('c2', C2, on, 2.4),
  ...item('ti:b', 'line', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', ak: 'bh' }), ...shape('sh:b', 'ti:b', 'line', BH, bh, bh === 'rcp' ? { xo: 'sh:r' } : {})];
const Q = (m: QtoModel, id = 'ti:r') => m.fin.qty.get(id)!;
const figures = (m: QtoModel) => new Map(Q(m).finishes.map((f) => [f.key, { v: f.qty, code: f.code, unit: f.unit }]));
/** every line of the room the same: codes and units, and the figures within 0.5 % */
function same(a: QtoModel, b: QtoModel, what: string) {
  const x = figures(a), y = figures(b);
  assert.deepEqual([...x.keys()], [...y.keys()], what);
  for (const [k, f] of x) {
    const g = y.get(k)!;
    assert.deepEqual([g.code, g.unit], [f.code, f.unit], `${what}: ${k}`);
    assert.ok(Math.abs(g.v - f.v) <= Math.max(1e-6, f.v * 0.005), `${what}: ${k} is ${g.v}, on one sheet ${f.v}`);
  }
}

test('drawn on the ceiling plan (1:50, turned, elsewhere): the same room as on one sheet', () => {
  const one = model(store([...room(), ...parts('plan')]));
  assert.ok(figures(one).get('ti:c1')!.v > 11.9 && figures(one).get('gap')!.v > 5 && figures(one).get('ti:b')!.v > 3.9 && Q(one).zones.length === 3, 'the room on one sheet is what the test means');
  for (const [how, al] of [['stored plan over', PLACED], ['stored the other way round', over('rcp', 'plan', inverse(M)!)]] as const) {
    const m = model(store([...room(), ...parts('rcp'), ...al]));
    same(one, m, how);
    assert.deepEqual(Q(m).flags.filter((f) => !Q(one).flags.includes(f)), [], how);
    assert.equal(Q(m).zones.length, 3);
    const s = m.shapes.find((x) => x.id === 'sh:c1')!;
    assert.equal(placeOf(m, s), 'placed');
    const t = toOutline(m, s)!;
    assert.equal(t.outline.id, 'sh:r'); assert.equal(t.on.id, 'sh:c1'); assert.equal(t.on.dwg, 'dwg:plan');
    t.ring.forEach((p, i) => { const want = plan(C1[i]); assert.ok(Math.hypot(p[0] - want[0], p[1] - want[1]) < 1e-6); });
  }
  // the bulkhead on the plan, the ceilings on the ceiling plan (and the other way round)
  same(one, model(store([...room(), ...parts('rcp', 'plan'), ...PLACED])), 'bulkhead on the plan');
  same(one, model(store([...room(), ...parts('plan', 'rcp'), ...PLACED])), 'ceilings on the plan');
});

test('both ways stored and not agreeing: the pair of the outline\'s sheet counts; written again, both agree', () => {
  const s = store([...room(), ...parts('rcp'), ...PLACED, ...over('rcp', 'plan', [1, 0, 0, 1, 9999, 9999])]);
  assert.deepEqual(alignBetween(model(s), { dwg: 'dwg:plan', pg: 0 }, { dwg: 'dwg:rcp', pg: 0 }), M);
  add(s, alignOps(model(s), { dwg: 'dwg:plan', pg: 0 }, { dwg: 'dwg:rcp', pg: 0 }, M));
  const back = alignBetween(model(s), { dwg: 'dwg:rcp', pg: 0 }, { dwg: 'dwg:plan', pg: 0 })!;
  inverse(M)!.forEach((v, i) => assert.ok(Math.abs(v - back[i]) < 1e-5));
  assert.equal(alignBetween(model(store(base)), { dwg: 'dwg:plan', pg: 0 }, { dwg: 'dwg:rcp', pg: 0 }), null);
  assert.deepEqual(alignOps(model(s), { dwg: 'a', pg: 0 }, { dwg: 'b', pg: 0 }, [0, 0, 0, 0, 1, 1]), [], 'not a placement');
});

test('not put in place: the area counts, the walls go to the room height, it is said', () => {
  const m = model(store([...room(), ...ceil('c1', ROOM, 'rcp', 2.7)]));
  assert.equal(placeOf(m, m.shapes.find((x) => x.id === 'sh:c1')!), 'unplaced');
  const f = figures(m);
  assert.ok(Math.abs(f.get('ti:c1')!.v - 24) < 1e-6);
  assert.ok(Math.abs(f.get('wall')!.v - 20 * 3.1) < 1e-6, 'never from a guess');
  assert.ok(Q(m).flags.includes('ceilElsewhere')); assert.ok(!Q(m).flags.includes('outsideRoom'), 'where it is, is not known');
  // a room without a height, its gap all round: nothing of it can be measured, so it is said there too
  assert.ok(Q(model(store([...room({ rmh: 0 }), ...ceil('c1', ROOM, 'rcp', 2.7)]))).flags.includes('ceilElsewhere'));
});

test('a ceiling from before 0.24 (no xo): the same figures, put in place or not, until somebody says so', () => {
  const ops = [...room(), ...ceil('c1', C1, 'rcp', 2.7, '')];
  const a = model(store(ops)), s = store([...ops, ...PLACED]), b = model(s);
  assert.deepEqual(Q(b), Q(a));
  assert.equal(placeOf(b, b.shapes.find((x) => x.id === 'sh:c1')!), 'old');
  assert.ok(Q(b).flags.includes('ceilElsewhere'));
  assert.deepEqual(partsElsewhere(b, 'ti:r').map((x) => [x.part, x.place]), [['ti:c1', 'old']]);
  add(s, placeOps(b, 'ti:r'));
  same(model(store([...room(), ...ceil('c1', C1, 'plan', 2.7)])), model(s), 'put in place');
});

test('a little larger or smaller than the plan\'s room: the whole room, and the working says so', () => {
  for (const e of [0.02, -0.02]) {
    const pts: P[] = [[-e, -e], [6 + e, -e], [6 + e, 4 + e], [-e, 4 + e]];
    const m = model(store([...room({ cc: '' }), ...ceil('c1', pts, 'rcp', 2.7), ...PLACED]));
    const f = figures(m), drawn = (6 + 2 * e) * (4 + 2 * e);
    assert.ok(Math.abs(f.get('ti:c1')!.v - drawn) < 1e-3, 'the ceiling as measured on its sheet');
    assert.equal(f.get('ceiling')!.v, 0, 'no sliver of soffit');
    assert.deepEqual(Q(m).flags.filter((x) => ['soffitCode', 'outsideRoom', 'over', 'ceilElsewhere', 'placeScale'].includes(x)), []);
    assert.equal(Q(m).zones.length, 1);
    assert.ok(roomWorking(m, 'ti:r').some((l) => l.includes(`taken as the whole room, difference ${Math.abs(drawn - 24).toFixed(2)}`)));
    // the room's own ceiling (not a soffit): nothing left of it, nothing under 0
    const own = Q(model(store([...room({ cs: false, ch: 2.9 }), ...ceil('c1', pts, 'rcp', 2.7), ...PLACED])));
    assert.equal(own.finishes.find((x) => x.key === 'ceiling')!.qty, 0); assert.ok(!own.flags.includes('over'));
    // ceilings drawn by hand against the floor
    const man = Q(model(store([...room({ cs: false, cm: 'manual', ch: 2.7 }), ...item('ti:m', 'area', { rm: 'ti:r', rk: 'ceil', rcat: 'ceiling' }), ...shape('sh:m', 'ti:m', 'poly', pts, 'rcp', { xo: 'sh:r' }), ...PLACED])));
    assert.ok(!man.flags.includes('ceilFloor')); assert.ok(man.ceil.equal);
  }
  // on one sheet the area drawn stays what it is, as before
  const pts: P[] = [[0, 0], [5.95, 0], [5.95, 4], [0, 4]];
  const m = model(store([...room({ cc: '' }), ...ceil('c1', pts, 'plan', 2.7)]));
  assert.ok(Math.abs(figures(m).get('ceiling')!.v - 0.2) < 1e-6);
});

test('really outside the room, over another ceiling, or the two scales not agreeing: said', () => {
  const far: P[] = [[3, 0], [9, 0], [9, 4], [3, 4]];
  assert.ok(Q(model(store([...room(), ...ceil('c1', far, 'rcp', 2.7), ...PLACED]))).flags.includes('outsideRoom'));
  const twice = Q(model(store([...room(), ...ceil('c1', C1, 'plan', 2.7), ...ceil('c2', C1, 'rcp', 2.4), ...PLACED])));
  assert.ok(twice.flags.includes('addOverlap'));
  assert.ok(Math.abs(twice.finishes.find((x) => x.key === 'ceiling')!.qty - 12) < 1e-3, 'off the soffit once');
  const beside = Q(model(store([...room(), ...ceil('c1', C1, 'plan', 2.7), ...ceil('c2', [[2.99, 0], [6, 0], [6, 4], [2.99, 4]], 'rcp', 2.4), ...PLACED])));
  assert.ok(!beside.flags.includes('addOverlap'), 'one edge drawn on two sheets is not an overlap');
  // the ceiling plan set to 1:100 although it is 1:50: its area is four times too large
  const wrong = Q(model(add(store([...room(), ...ceil('c1', C1, 'rcp', 2.7), ...PLACED]), [['pg:dwg:rcp.0', 'sc', S100]])));
  assert.ok(wrong.flags.includes('placeScale'));
  // a plan with another scale up and down: two clicks cannot stretch the ceiling plan onto it, so it is not taken for right
  const tall = add(store([...room(), ...ceil('c1', C1, 'rcp', 2.7), ...PLACED]), [['pg:dwg:plan.0', 'scy', S100 * 1.5]]);
  assert.ok(Q(model(tall)).flags.includes('placeScale'));
});

test('the outline gone, several outlines, an outline of its own there', () => {
  const s = store([...room(), ...parts('rcp'), ...PLACED]);
  const c1 = () => { const m = model(s); return placeOf(m, m.shapes.find((x) => x.id === 'sh:c1')!); };
  // drawn again: the room's only outline takes over
  add(s, [['sh:r', 'del', true], ...shape('sh:r2', 'ti:r', 'poly', ROOM, 'plan')]);
  assert.equal(c1(), 'placed');
  same(model(store([...room(), ...parts('plan')])), model(s), 'the outline drawn again');
  // a second one: which of them is not known
  add(s, shape('sh:r3', 'ti:r', 'poly', ROOM.map(([x, y]) => [x + 10, y] as P), 'plan'));
  assert.equal(c1(), 'lost'); assert.ok(Q(model(s)).flags.includes('ceilElsewhere'));
  assert.deepEqual(placeOps(model(s), 'ti:r'), [], 'somebody must say which');
  add(s, placeOps(model(s), 'ti:r', 'sh:r2'));
  assert.equal(c1(), 'placed');
  // the outline on the ceiling plan as well: it is there
  add(s, shape('sh:r4', 'ti:r', 'poly', ROOM, 'rcp'));
  assert.equal(c1(), 'here');
});

test('round edges come through, a mirrored sheet too', () => {
  const s = store([...room(), ...ceil('c1', C1, 'rcp', 2.7), ['sh:c1', 'b', J([0, 0.4, 0, 0])], ...PLACED]);
  const m = model(s), t = toOutline(m, m.shapes.find((x) => x.id === 'sh:c1')!)!;
  assert.deepEqual(t.on.b, [0, 0.4, 0, 0]);
  assert.ok(t.ring.length > 10 && t.on.pts.length === 4);
  const mir = model(add(s, over('plan', 'rcp', [0.5, 0, 0, -0.5, 0, 0])));
  assert.deepEqual(toOutline(mir, mir.shapes.find((x) => x.id === 'sh:c1')!)!.on.b.map((x) => x || 0), [0, -0.4, 0, 0]);
});

test('ghosts: every room of a sheet put in place; a guess only for the room picked, on the same paper and scale', () => {
  const s = store([...room(), ...PLACED, ...item('ti:r2', 'room', {}), ...shape('sh:q', 'ti:r2', 'poly', C1, 'rcp')]);
  const g = ghostsOn(model(s), 'dwg:rcp', 0);
  assert.deepEqual(g.map((x) => [x.room, x.outline, x.sure]), [['ti:r', 'sh:r', true]], 'a room with an outline there has none');
  g[0].ring.forEach((p, i) => { const want = rcp(ROOM[i]); assert.ok(Math.hypot(p[0] - want[0], p[1] - want[1]) < 1e-6); });
  assert.deepEqual(ghostsOn(model(s), 'dwg:plan', 0).map((x) => x.room), ['ti:r2']);
  const t = add(store(room()), [['pg:dwg:rcp.0', 'sc', S100], ...(['plan', 'rcp'].flatMap((d) => [[`pg:dwg:${d}.0`, 'w', 2384], [`pg:dwg:${d}.0`, 'h', 1684]]) as Op[])]);
  assert.deepEqual(ghostsOn(model(t), 'dwg:rcp', 0), []);
  assert.deepEqual(ghostsOn(model(t), 'dwg:rcp', 0, 'ti:r').map((x) => x.sure), [false]);
  const A = { dwg: 'dwg:plan', pg: 0 }, B = { dwg: 'dwg:rcp', pg: 0 };
  assert.deepEqual(guessAlign(model(t), A, B), [1, 0, 0, 1, 0, 0]);
  add(t, [['pg:dwg:rcp.0', 'w', 1684]]); assert.equal(guessAlign(model(t), A, B), null, 'other paper');
  add(t, [['pg:dwg:rcp.0', 'w', 2384], ['pg:dwg:rcp.0', 'sc', S50]]); assert.equal(guessAlign(model(t), A, B), null, 'another scale');
  // ... and never in a quantity
  const u = model(add(t, [['pg:dwg:rcp.0', 'sc', S100], ...ceil('c1', ROOM, 'rcp', 2.7)]));
  assert.ok(Q(u).flags.includes('ceilElsewhere'));
});

test('what is made from a ceiling there belongs to the same outline', () => {
  const m = model(store([...room(), ...parts('rcp'), ...PLACED]));
  const get = (id: string) => m.shapes.find((x) => x.id === id)!;
  const xo = (ops: Op[]) => ops.filter((o) => o[1] === 'xo').map((o) => o[2]);
  assert.deepEqual(xo((pickEdgeLineOps(m, 'ti:b', get('sh:c2'), 1, 'x') as { ops: Op[] }).ops), ['sh:r']);
  assert.deepEqual(xo(copyShapesOps([get('sh:c1')], { dwg: 'dwg:rcp', pg: 0 }, 'x', 5, 5).ops), ['sh:r']);
  const long = { ...get('sh:b'), pts: [[0, 0], [5, 0], [9, 0]] as P[] };
  assert.deepEqual(xo(splitLineOps(long, 1, 'x')!.ops), ['sh:r', 'sh:r']);
  assert.equal(xoFor(m, 'ti:r', { dwg: 'dwg:rcp', pg: 0 }), 'sh:r');
  assert.equal(xoFor(m, 'ti:r', { dwg: 'dwg:plan', pg: 0 }), null, 'on the outline\'s own sheet: nothing to say');
});
