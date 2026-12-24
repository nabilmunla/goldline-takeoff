// v0.25.3 the faults the review of 24 Dec 2026 found, each fixed where it starts (docs/PATCHES.md)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { copyShapesOps, openingOps } from '../src/engine/qto/ops';
import { alsoInOps, roomsBeside } from '../src/engine/qto/openclash';
import { ownOpeningOps, setOpeningSillOps, setRoomOps } from '../src/engine/qto/roomops';
import { roomsFollowing, setDefaultOps } from '../src/engine/qto/defaults';
import { onCounted } from '../src/engine/qto/samespot';
import { roomSelection } from '../src/ui/takeoff/roomui';
import { linkedQty, type RoomPart } from '../src/engine/qto/rooms';

type Pt = [number, number];
const M = 20; // sheet points for 1 m
const P = (x: number, y: number): Pt => [x * M, y * M];
let n = 0;
const add = (s: Store, o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o });
const item = (id: string, kind: string, o: Record<string, unknown> = {}): Op[] => Object.entries({ kind, name: id, ord: 'a' + id, ...o }).map(([f, v]) => ['ti:' + id, f, v] as Op);
const shape = (id: string, ti: string, k: 'line' | 'poly', pts: Pt[], o: Record<string, unknown> = {}): Op[] =>
  Object.entries({ ti: 'ti:' + ti, dwg: 'dwg:d1', pg: 0, k, p: JSON.stringify(pts.flat()), ...o }).map(([f, v]) => ['sh:' + id, f, v] as Op);
function base(...ops: Op[][]): Store {
  const s = new Store();
  add(s, [['dwg:d1', 'kind', 'dwg'], ['dwg:d1', 'title', 'A-101'], ['dwg:d1', 'pages', 1], ['pg:dwg:d1.0', 'w', 1000], ['pg:dwg:d1.0', 'h', 700], ['pg:dwg:d1.0', 'sc', 1 / M], ['pg:dwg:d1.0', 'scl', '1:100'],
    ['ds:1', 'tag', 'D01'], ['ds:1', 'desc', 'Metal door'], ['ds:1', 'sw', 0.9], ['ds:1', 'sh', 2.1], ['ds:2', 'tag', 'D02'], ['ds:2', 'desc', 'Metal door'], ['ds:2', 'sw', 1], ['ds:2', 'sh', 2.1]]);
  for (const o of ops) add(s, o);
  return s;
}
const wall = [...item('w', 'wall', { h: 3, d: 0.2 }), ...shape('w', 'w', 'line', [P(3, 3), P(11, 3)])];
const door = (sh: string, x: number, y: number, id = 'ds:1', o = {}) => openingOps({ sh: 'sh:' + sh, x: x * M, y: y * M, k: 'door', door: id, tag: 'D01', w: null, h: null, lint: true, ...o }).ops;
const win = (sh: string, x: number, y: number, w: number, h: number, sill = 0, o = {}) => openingOps({ sh: 'sh:' + sh, x: x * M, y: y * M, k: 'open', door: null, tag: '', w, h, lint: true, sill, ...o }).ops;
const Q = (m: QtoModel, id: string) => m.qty.get('ti:' + id)!;
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 0.005, `${what} ${a} is not ${b}`);
const build = (s: Store) => buildQtoModel(s, null);


const room = (id: string, y0: number, y1: number, o = {}) => [...item(id, 'room', { rmh: 3, hs: 0.1, cs: true, wc: 'WF', kc: 'SK', plc: 'PL', ...o }), ...shape(id, id, 'poly', [P(3, y0), P(11, y0), P(11, y1), P(3, y1)])];
const main = (m: QtoModel, id = 'r') => ['wall', 'skirting', 'plaster'].map((t) => { const f = m.fin.qty.get('ti:' + id)!.finishes.find((x) => x.cat === t || x.type === t); return f ? +f.qty.toFixed(3) : null; });

function doorInBoth(): { s: Store; op: string; copy: string } {
  const s = base(wall, room('r', 3, 8)), was = build(s), d = openingOps({ sh: 'sh:w', x: 6 * M, y: 3 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true });
  const also = alsoInOps(was, roomsBeside(was, 'sh:w', P(6, 3)), { k: 'door', door: 'ds:1', tag: 'D01', wo: d.id });
  add(s, [...d.ops, ...also]);
  return { s, op: d.id, copy: also[0][0] };
}

test('1 a door put on a wall and in the room beside it: taken off the wall, it is gone from the room', () => {
  const none = main(build(base(wall, room('r', 3, 8)))), { s, op, copy } = doorInBoth();
  const withDoor = main(build(s));
  assert.notDeepEqual(withDoor, none);
  assert.equal(build(s).openings.length, 1, 'counted once, on the wall');
  for (const e of [op, 'sh:w', 'ti:w']) {
    add(s, [[e, 'del', true]]);
    assert.deepEqual(main(build(s)), none, e);
    assert.equal(build(s).roomOpenings.length, 0);
    add(s, [[e, 'del', null]]);
    assert.deepEqual(main(build(s)), withDoor, 'undone: ' + e);
  }
  assert.ok(copy);
});

test('1 changed on the wall it is changed in the room; changed in the room it is the room’s own', () => {
  const { s, op, copy } = doorInBoth();
  add(s, [[op, 'k', 'open'], [op, 'door', null], [op, 'tag', null], [op, 'w', 2], [op, 'h', 1], [op, 'sill', 1]]);
  let o = build(s).roomOpenings[0];
  assert.deepEqual([o.k, o.w, o.h, o.sill], ['open', 2, 1, 1]);
  add(s, [...ownOpeningOps(o), ...setOpeningSillOps(copy, 0.5)]);
  add(s, [[op, 'w', 3], [op, 'del', true]]);
  o = build(s).roomOpenings[0];
  assert.deepEqual([o.k, o.w, o.h, o.sill], ['open', 2, 1, 0.5]);
  assert.deepEqual(ownOpeningOps(o), [], 'nothing to undo twice');
});

test('1 a door copied with its room to another place stands alone', () => {
  const { s, op } = doorInBoth(), m = build(s), sh = m.shapes.find((x) => x.id === 'sh:r')!;
  add(s, copyShapesOps([sh], { dwg: 'dwg:d1', pg: 0 }, 'n', 0, 200, undefined, m.openingsByShape).ops);
  add(s, [[op, 'del', true]]);
  assert.equal(build(s).roomOpenings.length, 1);
});

test('2 overlapping openings in a room, a length and a concrete wall: what they share comes off once', () => {
  const two = (sh: string) => [...win(sh, 7, 3, 1.5, 1.5, 0.9), ...win(sh, 7.3, 3, 1.5, 1.5, 0.9)], apart = (sh: string) => [...win(sh, 5, 3, 1.5, 1.5, 0.9), ...win(sh, 7.3, 3, 0.3, 1.5, 0.9)];
  assert.deepEqual(main(build(base(room('r', 3, 8), two('r')))), main(build(base(room('r', 3, 8), apart('r')))));
  // (a door under a window: a part of its height, the skirting once)
  const a = build(base(room('r', 3, 8), door('r', 6, 3), win('r', 6, 3, 0.9, 1, 1.5))), b = build(base(room('r', 3, 8), win('r', 6, 3, 0.9, 2.5)));
  assert.deepEqual(main(a), main(b));
  assert.equal(a.fin.qty.get('ti:r')!.openings.length, 2, 'both are listed');
  const len = (o: Op[], h: number | null) => Q(build(base(item('k', 'line', { h }), shape('k', 'k', 'line', [P(3, 3), P(11, 3)]), o)), 'k');
  near(len([...win('k', 6, 3, 1, 1, 1, { ln: true }), ...win('k', 6.5, 3, 1, 1, 1, { ln: true })], 3).dedArea, 1.5);
  near(len([...win('k', 6, 3, 1, 2, 0, { ln: true }), ...win('k', 6.5, 3, 1, 2, 0, { ln: true })], null).dedLen, 1.5);
  const conc = (o: Op[]) => build(base(item('c', 'wall', { sk: 'shear', h: 3, d: 0.3 }), shape('c', 'c', 'line', [P(3, 3), P(11, 3)]), o));
  near(Q(conc(two('c')), 'c').dedArea, 2.7);
  near(Q(conc(apart('c')), 'c').dedArea, 2.7);
});

test('2 openings that only touch, or lie one above the other, come off as before', () => {
  for (const [w, x] of [[win('w', 6, 3, 1, 2), win('w', 7, 3, 1, 2)], [win('w', 6, 3, 1, 1), win('w', 6, 3, 1, 1, 1)]]) near(Q(build(base(wall, w, x)), 'w').dedArea, w[0] === x[0] ? 0 : (Number(w.find((o) => o[1] === 'h')![2]) + Number(x.find((o) => o[1] === 'h')![2])));
  // (with a smallest opening deducted, one left in takes nothing from the other)
  const m = build(base([...item('w', 'wall', { h: 3, d: 0.2, dmin: 1 }), ...shape('w', 'w', 'line', [P(3, 3), P(11, 3)])], win('w', 6, 3, 1, 2), win('w', 6, 3, 0.5, 1)));
  near(Q(m, 'w').dedArea, 2);
});

test('2 a length linked to a room: the overlap once there too', () => {
  const at = (o: Op[], h: number | null) => { const m = build(base(item('k', 'line', { h }), shape('k', 'k', 'line', [P(3, 3), P(11, 3)]), o)); return linkedQty(m, { it: m.itemById.get('ti:k')!, cat: 'wall', rh: 3 } as RoomPart, Q(m, 'k')).v; };
  for (const h of [null, 3]) near(at([...win('k', 6, 3, 1, 2, 0, { ln: true }), ...win('k', 6.5, 3, 1, 2, 0, { ln: true })], h), at(win('k', 6.25, 3, 1.5, 2, 0, { ln: true }), h), String(h));
});

test('3 a count dragged, copied or moved onto one counted there already is found', () => {
  const pt = (id: string, ti: string, x: number) => [['sh:' + id, 'ti', 'ti:' + ti], ['sh:' + id, 'dwg', 'dwg:d1'], ['sh:' + id, 'pg', 0], ['sh:' + id, 'k', 'pt'], ['sh:' + id, 'p', JSON.stringify([x, 100])]] as Op[];
  const m = build(base(item('a', 'count'), item('b', 'count'), pt('1', 'a', 100), pt('2', 'a', 200), pt('3', 'b', 100))), one = m.shapes.filter((s) => s.id === 'sh:1');
  const n2 = (o: object) => onCounted(m, one, { mark: 4, ...o }).size;
  assert.equal(n2({ d: [100, 0], moved: true }), 1);
  assert.equal(n2({ d: [1, 0], moved: true }), 0, 'a nudge of itself');
  assert.equal(n2({ d: [1, 0] }), 1, 'a copy on itself');
  assert.equal(n2({ d: [50, 0] }), 0);
  assert.equal(n2({ ti: 'ti:b' }), 1);
  assert.equal(onCounted(m, m.shapes.filter((s) => s.ti === 'ti:a'), { d: [100, 0], mark: 4, moved: true }).size, 0, 'both moved together');
});

test('5 a wall finish height typed in a room stays, the same figure as the default or not', () => {
  const s = base(room('r', 3, 8, { hw: 2.7 }), room('q', 8, 12));
  const set = (v: number | null) => { const m = build(s); add(s, [...setDefaultOps(m, '', 'hw', v), ...roomsFollowing(m, '', v)]); };
  const hw = () => ['ti:r', 'ti:q'].map((id) => build(s).fin.roomById.get(id)!.hw);
  set(2.7); assert.deepEqual(hw(), [2.7, 2.7]);
  set(3); assert.deepEqual(hw(), [2.7, 3], 'the empty one follows, the typed one stays');
  add(s, setRoomOps(build(s), 'ti:q', { hw: 3 }));
  set(2.8); assert.deepEqual(hw(), [2.7, 3], 'typed over: its own from then on');
  add(s, setRoomOps(build(s), 'ti:q', { hw: null }));
  set(2.9); assert.deepEqual(hw(), [2.7, 2.9]);
  set(null); assert.deepEqual(hw(), [2.7, null], 'up to the soffit again');
});

test('8 the finish picked is gone: its room is picked', () => {
  const m = build(base(room('r', 3, 8))), was = new Map([['ti:gone', 'ti:r']]);
  assert.deepEqual(roomSelection(m, new Set(['ti:gone']), [], was), { room: 'ti:r', focus: null });
  assert.equal(roomSelection(m, new Set(['ti:other']), [], was), null);
});
