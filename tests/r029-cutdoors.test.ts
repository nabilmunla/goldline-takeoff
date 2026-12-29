// v0.29 doors and openings on the sides of a cut-out (Nabil, 28 Dec 2026: "the cutout has to be treated like the external perimeter
// wall"). By hand: a room 10 x 8, 3.00 high, a shaft 3 x 2 cut out of it. The window: tests/e2e-r029-cutdoors.mjs.
//   node --import tsx --test --test-force-exit tests/r029-cutdoors.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, cutAt, openingsOf, type QtoModel } from '../src/engine/qto/model';
import { copyShapesOps, moveShapesOps, openingOps, vertexOps } from '../src/engine/qto/ops';
import { deleteRoomOps, duplicateRoomOps, roomOpeningOps } from '../src/engine/qto/roomops';
import { copyWithRoomsOps, deleteShapesOps, outlineFollowOps, removeCutsOps, roomDoorRefusal } from '../src/engine/qto/roomdraw';
import { rectOps } from '../src/engine/qto/rectedit';
import { alsoInOps, openingClashes, openingHere, roomsBeside, roomsNear } from '../src/engine/qto/openclash';
import { openingsBeside, takeOverOps } from '../src/engine/qto/roomdoors';

type Pt = [number, number];
const M = 20; // sheet points for 1 m
const P = (x: number, y: number): Pt => [x * M, y * M];
let n = 0;
const add = (s: Store, o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o } as never);
const ring = (...v: number[]) => v.map((x) => x * M);
const SHAFT = ring(4, 3, 7, 3, 7, 5, 4, 5);
function base(room: Record<string, unknown> = {}, holes: number[][] = [SHAFT]): Store {
  const s = new Store();
  add(s, [['dwg:d1', 'kind', 'dwg'], ['dwg:d1', 'title', 'A-101'], ['dwg:d1', 'pages', 1], ['pg:dwg:d1.0', 'w', 1000], ['pg:dwg:d1.0', 'h', 700], ['pg:dwg:d1.0', 'sc', 1 / M], ['ds:1', 'tag', 'D01'], ['ds:1', 'sw', 1], ['ds:1', 'sh', 2]]);
  add(s, Object.entries({ kind: 'room', name: 'Corridor', ord: 'a', rmh: 3, cs: true, wc: 'WF', kc: 'SK', pc: 'PL', cfw: true, ...room }).map(([f, v]) => ['ti:r', f, v] as Op));
  add(s, Object.entries({ ti: 'ti:r', dwg: 'dwg:d1', pg: 0, k: 'poly', p: JSON.stringify(ring(0, 0, 10, 0, 10, 8, 0, 8)), holes: JSON.stringify(holes) }).map(([f, v]) => ['sh:r', f, v] as Op));
  return s;
}
const build = (s: Store) => buildQtoModel(s, null);
const near = (a: number | undefined, b: number, what = '') => assert.ok(a !== undefined && Math.abs(a - b) < 0.005, `${what} ${a} is not ${b}`);
const q = (m: QtoModel, k: string, r = 'ti:r') => m.fin.qty.get(r)!.byKey.get(k)?.qty;
const put = (s: Store, at: Pt, o: Record<string, unknown> = {}) => { const r = roomOpeningOps(build(s), 'sh:r', { k: 'door', door: 'ds:1', tag: 'D01', x: at[0], y: at[1], ...o }); assert.ok('ops' in r, JSON.stringify(r)); add(s, r.ops); return r.id; };

test('a door on the shaft: off the wall finish and the skirting there, on the shaft and not on the outline', () => {
  const s = base();
  near(q(build(s), 'wall'), (36 + 10) * 3); near(q(build(s), 'skirting'), 46);
  const id = put(s, P(5.5, 3)), m = build(s), o = m.roomOpenings.find((x) => x.id === id)!;
  assert.deepEqual([o.cut, o.seg, +o.t.toFixed(3), o.sh], [1, 0, 0.5, 'sh:r']);
  near(q(m, 'wall'), 46 * 3 - 2); near(q(m, 'skirting'), 45);
  assert.equal(m.openings.length, 0); assert.equal(m.fin.qty.get('ti:r')!.openings.length, 1);
  assert.equal(m.openingsByShape.get('sh:r'), undefined); assert.equal(openingsOf(m.openingsByShape, m.shapes[0]).length, 1);
});

test('the outline’s edge beside it is open: the door on the shaft still comes off, and off the shaft only', () => {
  const s = base(); add(s, [['sh:r', 'sg', JSON.stringify(['~o', null, null, null])]]);
  near(q(build(s), 'wall'), 36 * 3); put(s, P(5.5, 3)); near(q(build(s), 'wall'), 36 * 3 - 2);
  assert.ok(!build(s).fin.qty.get('ti:r')!.flags.includes('doorOnOpen' as never));
});

test('an opening with a sill, wider than a side: round the corner of the shaft, as on an outline', () => {
  const s = base(); put(s, P(6.9, 3), { k: 'open', door: null, w: 1, h: 1, sill: 1 });
  near(q(build(s), 'wall'), 46 * 3 - 1); near(q(build(s), 'skirting'), 46, 'a window: the skirting goes on');
});

test('a void, a side on the outline: refused, and why; a door put there before is shown and takes nothing off', () => {
  const v = base({ cfw: null });
  assert.match(roomDoorRefusal(build(v), 'sh:r', P(5.5, 3))!, /void/); assert.ok('error' in roomOpeningOps(build(v), 'sh:r', { k: 'door', x: P(5.5, 3)[0], y: P(5.5, 3)[1] }));
  assert.equal(roomDoorRefusal(build(v), 'sh:r', P(5.5, 0)), null);
  const s = base(); put(s, P(5.5, 3)); add(s, [['ti:r', 'cfw', null]]);
  const x = build(s).fin.qty.get('ti:r')!; near(q(build(s), 'wall'), 108); near(q(build(s), 'skirting'), 36);
  assert.deepEqual([x.openings.length, x.openings[0].onOpen, [...x.flags].includes('doorOnVoid' as never)], [1, true, true]);
  const e = base({}, [ring(4, 0, 6, 0, 6, 1, 4, 1)]); // against the outline's top edge
  assert.equal(roomDoorRefusal(build(e), 'sh:r', P(5, 1)), null); assert.equal(cutAt(build(e).shapes[0], P(5, 0)), null);
});

test('no scale yet: it goes on, nothing refused', () => {
  const s = base(); add(s, [['pg:dwg:d1.0', 'sc', null]]); assert.equal(roomDoorRefusal(build(s), 'sh:r', P(5.5, 3)), null); put(s, P(5.5, 3)); assert.equal(build(s).roomOpenings[0].cut, 1);
});

test('one there already is found; two over each other come off once', () => {
  const s = base(); put(s, P(5.5, 3)); const m = build(s);
  assert.ok(openingHere(m, 'sh:r', P(5.6, 3), { h: 2 })); assert.equal(openingHere(m, 'sh:r', P(5.5, 5), { h: 2 }), null); assert.equal(openingHere(m, 'sh:r', P(5.5, 0), { h: 2 }), null);
  put(s, P(6, 3)); const c = openingClashes(build(s), build(s).itemById.get('ti:r')!);
  assert.equal(c.length, 1); assert.equal(c[0].shape, 'sh:r'); near(c[0].v, 1, 'shared'); near(q(build(s), 'wall'), 46 * 3 - 3);
});

test('a round cut-out: its short sides are one wall', () => {
  const k = 48, c = Array.from({ length: k }, (_, i) => [(5 + 1.5 * Math.cos((2 * Math.PI * i) / k)) * M, (4 + 1.5 * Math.sin((2 * Math.PI * i) / k)) * M]).flat();
  const s = base({}, [c]), was = q(build(s), 'wall')!; put(s, P(6.5, 4)); const m = build(s);
  near(q(m, 'wall'), was - 2); assert.deepEqual(openingClashes(m, m.itemById.get('ti:r')!), []); assert.ok(openingHere(m, 'sh:r', P(6.49, 4.2), { h: 2 }));
});

test('moved, copied, duplicated, deleted: the door goes along', () => {
  const s = base(); put(s, P(5.5, 3)); put(s, P(1, 0)); let m = build(s);
  add(s, moveShapesOps(m.shapes, 40, 20, m.openingsByShape)); m = build(s);
  assert.deepEqual(m.roomOpenings.map((o) => [o.x, o.y, o.cut]).sort(), [[150, 80, 1], [60, 20, undefined]].sort()); near(q(m, 'wall'), 46 * 3 - 4);
  add(s, copyWithRoomsOps(m, m.shapes, { dwg: 'dwg:d1', pg: 0 }, 'n', 300, 0).ops); m = build(s); near(q(m, 'wall'), 2 * (46 * 3 - 4)); assert.equal(m.roomOpenings.filter((o) => o.cut === 1).length, 2);
  add(s, deleteShapesOps(m, [m.shapes.find((x) => x.id !== 'sh:r')!.id])); m = build(s); assert.equal(m.roomOpenings.length, 2);
  const live = [...s.ents].filter(([id, e]) => id.startsWith('op:') && e.get('del')?.v !== true).length; assert.equal(live, 2, 'none left behind');
  const d = duplicateRoomOps(m, 'ti:r', 'n', { shapes: true } as never); add(s, 'ops' in d ? d.ops : (d as never)); m = build(s);
  const id = [...m.fin.roomById.keys()].find((x) => x !== 'ti:r')!; near(q(m, 'wall', id), 46 * 3 - 4, 'the copy');
  add(s, deleteRoomOps(m, 'ti:r')); assert.equal([...s.ents].filter(([x, e]) => x.startsWith('op:') && e.get('del')?.v !== true).length, 2);
  void copyShapesOps;
});

test('the cut-out is reshaped or taken out: its door stays on its side, or goes', () => {
  const s = base({}, [SHAFT, ring(1, 6, 2, 6, 2, 7, 1, 7)]); const id = put(s, P(5.5, 3)); let m = build(s), sh = m.shapes[0];
  // a corner of the first cut-out: half way along its top edge still
  add(s, [...vertexOps(sh, 1, 1, P(8, 2)), ...outlineFollowOps(m, sh, { k: 'move', idx: 1, p: P(8, 2) }, 1)]); m = build(s);
  let o = m.roomOpenings.find((x) => x.id === id)!; assert.deepEqual([o.x, o.y, o.cut, o.seg], [6 * M, 2.5 * M, 1, 0]);
  // a rectangle by its corner, the other cut-out: the door of the first one stays
  add(s, rectOps(m, m.shapes[0], 2, 0, P(0.5, 5.5))); m = build(s); o = m.roomOpenings[0]; assert.deepEqual([o.x, o.y, o.cut], [6 * M, 2.5 * M, 1]);
  const s2 = base(); put(s2, P(5.5, 3)); let m2 = build(s2); add(s2, rectOps(m2, m2.shapes[0], 1, 0, P(3, 2))); m2 = build(s2); assert.deepEqual([m2.roomOpenings[0].x, m2.roomOpenings[0].y, m2.roomOpenings[0].cut], [5 * M, 2 * M, 1]);
  // the outline's own corner moved: nothing on the cut-out moves
  assert.deepEqual(outlineFollowOps(m2, m2.shapes[0], { k: 'move', idx: 0, p: P(-1, -1) }), []);
  add(s2, removeCutsOps(m2, m2.shapes[0])); m2 = build(s2); assert.equal(m2.roomOpenings.length, 0); near(q(m2, 'wall'), 108);
  // taken out by an older version, which leaves the door: no wall, no door, nothing off the outline
  const s3 = base(); put(s3, P(5.5, 3)); add(s3, [['sh:r', 'holes', null]]); near(q(build(s3), 'wall'), 108); assert.equal(build(s3).roomOpenings.length, 0);
});

test('a measured wall round the shaft: its door also in the corridor, once', () => {
  const s = base(); add(s, [...Object.entries({ kind: 'wall', name: 'W1', h: 3, d: 0.2, ord: 'b' }).map(([f, v]) => ['ti:w', f, v] as Op), ...Object.entries({ ti: 'ti:w', dwg: 'dwg:d1', pg: 0, k: 'line', p: JSON.stringify(ring(4, 3.1, 7, 3.1)) }).map(([f, v]) => ['sh:w', f, v] as Op)]);
  let m = build(s); const r = roomsBeside(m, 'sh:w', P(5.5, 3.1), { h: 2 }); assert.deepEqual(r.map((x) => [x.shape, x.cut]), [['sh:r', 1]]);
  const w = openingOps({ sh: 'sh:w', x: P(5.5, 3.1)[0], y: P(5.5, 3.1)[1], k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }); add(s, w.ops);
  m = build(s); const b = openingsBeside(m, 'ti:r'); assert.equal(b.length, 1); near(q(m, 'wall'), 138);
  const s1 = new Store(); void s1; add(s, takeOverOps(m, b)); m = build(s); near(q(m, 'wall'), 136); assert.equal(openingsBeside(m, 'ti:r').length, 0); assert.equal(m.openings.length, 1);
  add(s, [[w.id, 'del', true]]); near(q(build(s), 'wall'), 138, 'the wall’s door deleted: here too');
  // not on a wall: near the shaft's side
  const s4 = base(); m = build(s4); const nr = roomsNear(m, 'dwg:d1', 0, P(5.5, 3.2)); assert.deepEqual(nr.beside.map((x) => x.cut), [1]); add(s4, alsoInOps(m, nr.beside, { k: 'door', door: 'ds:1', tag: 'D01' })); near(q(build(s4), 'wall'), 136);
  assert.equal(roomsNear(build(base({ cfw: null })), 'dwg:d1', 0, P(5.5, 3.2)).beside.length, 0, 'a void has no wall');
});
