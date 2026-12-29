// 0.29.0 one Door tool: the place decides. On or near a measured wall the door comes off that wall; anywhere else it is just
// counted, and off the rooms beside it when that is ticked. No door twice without a word. The window: tests/e2e-r028-doors.mjs.
//   node --import tsx --test --test-force-exit tests/r028-doors.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { openingOps } from '../src/engine/qto/ops';
import { alsoInOps, roomsBeside, roomsNear } from '../src/engine/qto/openclash';
import { countedByWall, doorCountOps, doorCountRefusal, ontoWallOps, sameDoorNear, wallNear } from '../src/engine/qto/doorcount';
import { openingsBeside } from '../src/engine/qto/roomdoors';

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
    ['ds:1', 'tag', 'D01'], ['ds:1', 'sw', 0.9], ['ds:1', 'sh', 2.1], ['ds:2', 'tag', 'D02'], ['ds:2', 'sw', 1], ['ds:2', 'sh', 2.1]]);
  for (const o of ops) add(s, o);
  return s;
}
const build = (s: Store) => buildQtoModel(s, null);
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 0.005, `${what} ${a} is not ${b}`);
const counter = item('dc', 'count', { dc: true, name: 'Doors (not on walls)' });
const count = (x: number, y: number, door = 'ds:1') => doorCountOps('ti:dc', 'dwg:d1', 0, P(x, y), door, 'n');
const wall = [...item('w', 'wall', { name: 'W1', h: 3, d: 0.2 }), ...shape('w', 'w', 'line', [P(3, 3), P(11, 3)])];
const onWall = (x: number, door = 'ds:1') => openingOps({ sh: 'sh:w', x: x * M, y: 3 * M, k: 'door', door, tag: 'D01', w: null, h: null, lint: true });
/** Bedroom 5 × 4 (x 3-8, y 3-7) and Corridor 5 × 2 (y 0.8-2.8): a wall of 0.2 m between them, not measured */
const room = (id: string, y0: number, y1: number, o = {}) => [...item(id, 'room', { rmh: 3, hw: 3, hs: 0, cs: false, wc: 'WF' }), ...shape(id, id, 'poly', [P(3, y0), P(8, y0), P(8, y1), P(3, y1)], o)];
const rooms = [...room('Bedroom', 3, 7), ...room('Corridor', 0.8, 2.8)];
const spot = P(5, 2.9);
/** the wall finish of a room */
const wf = (m: QtoModel, id: string) => m.fin.qty.get('ti:' + id)!.finishes.find((f) => f.key === 'wall')!.qty;
const list = (m: QtoModel, p: Pt) => { const r = roomsNear(m, 'dwg:d1', 0, p); return [r.beside.map((x) => x.name).join(), r.open.map((x) => x.name).join()].join('|'); };

test('the rooms beside a door on no measured wall: the edge nearest it, and the one facing it', () => {
  const m = build(base(rooms));
  assert.equal(list(m, spot), 'Bedroom,Corridor|');
  assert.deepEqual(roomsNear(m, 'dwg:d1', 0, spot).beside.map((r) => [r.p, r.seg]), [[P(5, 3), 0], [P(5, 2.8), 2]]);
  assert.equal(list(m, P(5, 3.39)), 'Bedroom,Corridor|', '0.39 m inside the Bedroom: its edge, and the one across the wall');
  assert.equal(list(m, P(5, 3.41)), '|', '0.41 m: beside nothing');
  assert.equal(list(m, P(3.05, 5)), 'Bedroom|', 'the outer wall: one room');
  // an edge with no wall, either side
  assert.equal(list(build(base(room('Bedroom', 3, 7), room('Corridor', 0.8, 2.8, { sg: '[null,null,"~o",null]' }))), spot), 'Bedroom|Corridor');
  // a door of the room's own there already: not a second one
  const own = openingOps({ sh: 'sh:Bedroom', x: 5 * M, y: 3 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }).ops;
  assert.equal(list(build(base(rooms, own)), spot), 'Corridor|');
  // no scale: no metres to say what is beside it
  assert.equal(list(build(base(rooms, [['pg:dwg:d1.0', 'sc', null]])), spot), '|');
});

test('counted away from walls, with the rooms beside it: once in the schedule, off both rooms, gone with it', () => {
  const s = base(rooms, counter), was = build(s);
  near(wf(was, 'Bedroom'), 54, 'Bedroom 18 m × 3'); near(wf(was, 'Corridor'), 42, 'Corridor 14 m × 3');
  const d = count(5, 2.9);
  add(s, [...d.ops, ...alsoInOps(was, roomsNear(was, 'dwg:d1', 0, spot).beside, { k: 'door', door: 'ds:1', tag: 'D01', wo: d.id })]);
  let m = build(s);
  assert.equal(m.doorCount.get('ds:1'), 1);
  near(wf(m, 'Bedroom'), 52.11, 'less 0.9 × 2.1'); near(wf(m, 'Corridor'), 40.11, 'less 0.9 × 2.1');
  add(s, [[d.id, 'del', true]]);
  m = build(s);
  assert.equal(m.doorCount.get('ds:1') ?? 0, 0);
  near(wf(m, 'Bedroom'), 54); near(wf(m, 'Corridor'), 42);
});

test('counted, then put on the wall: one door, off the wall and still off the rooms', () => {
  const s = base(rooms, wall, counter);
  const d = count(5, 2.9), was = build(s);
  add(s, [...d.ops, ...alsoInOps(was, roomsNear(was, 'dwg:d1', 0, spot).beside, { k: 'door', door: 'ds:1', tag: 'D01', wo: d.id })]);
  let m = build(s);
  near(m.qty.get('ti:w')!.area, 24, '8 × 3');
  const w = m.shapes.find((x) => x.id === 'sh:w')!;
  assert.equal(countedByWall(m, w, P(5, 3), 'ds:1')?.id, d.id);
  assert.equal(countedByWall(m, w, P(5, 3), 'ds:2'), null, 'another door');
  assert.equal(countedByWall(m, w, P(5.6, 3), 'ds:1'), null, '0.61 m away');
  const put = onWall(5);
  add(s, [...put.ops, ...ontoWallOps(m, m.shapes.find((x) => x.id === d.id)!, put.id)]);
  m = build(s);
  assert.equal(m.doorCount.get('ds:1'), 1);
  near(m.qty.get('ti:w')!.area, 22.11, '24 less 0.9 × 2.1');
  near(wf(m, 'Bedroom'), 52.11); near(wf(m, 'Corridor'), 40.11);
  // the wall's door taken off: gone from the rooms as well
  add(s, [[put.id, 'del', true]]);
  m = build(s);
  near(wf(m, 'Bedroom'), 54);
  // a private wall's door is in no count: nothing to say
  const s2 = base(wall, counter, count(5, 2.9).ops, [['ti:w', 'priv', true]]);
  const m2 = build(s2);
  assert.equal(countedByWall(m2, m2.shapes.find((x) => x.id === 'sh:w')!, P(5, 3), 'ds:1'), null);
});

test('the same door 0.50 to 1.50 m away is said, not refused', () => {
  const m = build(base(wall, counter, count(6, 5).ops, onWall(4).ops)), at = (x: number, y: number, door = 'ds:1', w = false) => sameDoorNear(m, 'dwg:d1', 0, P(x, y), door, w);
  assert.equal(doorCountRefusal(m, 'dwg:d1', 0, P(6.4, 5), 'ds:1'), 'D01 is already counted here.');
  assert.equal(at(6.4, 5), null, 'refused already');
  assert.equal(doorCountRefusal(m, 'dwg:d1', 0, P(6.9, 5), 'ds:1'), null);
  near(at(6.9, 5)!.m!, 0.9); assert.equal(at(6.9, 5)!.wall, false);
  assert.equal(at(6.9, 5, 'ds:2'), null);
  assert.equal(at(7.6, 5), null, '1.60 m: another door');
  // clicked beside a wall that has it already
  near(at(4, 3.8)!.m!, 0.8); assert.equal(at(4, 3.8)!.wall, true);
  // two of one type along one wall, clicked one after the other: nothing to say
  assert.equal(at(5, 3, 'ds:1', true), null);
});

test('how far a click is from the measured wall: from its face, up to half a metre', () => {
  const m = build(base(wall)), d = (x: number, y: number) => wallNear(m, 'dwg:d1', 0, P(x, y));
  near(d(5, 3.4)!.m, 0.3, '0.40 from the middle of 0.20 m'); assert.equal(d(5, 3.4)!.name, 'W1');
  assert.equal(d(5, 3.05)!.m, 0);
  assert.equal(d(5, 3.65), null);
});

test('a counted door in a room does not hide the same door of a wall beside it', () => {
  // the Bedroom's left wall is measured and has a D01; another D01 is counted at its top edge, in the room too
  const s = base(rooms, item('w', 'wall', { h: 3, d: 0.2 }), shape('w', 'w', 'line', [P(2.9, 3), P(2.9, 7)]), counter), was = build(s), d = count(5, 2.9);
  add(s, openingOps({ sh: 'sh:w', x: 2.9 * M, y: 5 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }).ops);
  add(s, [...d.ops, ...alsoInOps(was, roomsNear(was, 'dwg:d1', 0, spot).beside, { k: 'door', door: 'ds:1', tag: 'D01', wo: d.id })]);
  const m = build(s);
  assert.equal(m.doorCount.get('ds:1'), 2);
  assert.equal(openingsBeside(m, 'ti:Bedroom').length, 1);
  assert.equal(roomsBeside(m, 'sh:w', P(2.9, 5)).length, 1);
});

test('two scales on one sheet: metres across and up-down each at its own', () => {
  // up-down 1 pt is twice as much as across (1:100 and 1:200)
  const xy: Op[] = [['pg:dwg:d1.0', 'scy', 2 / M]], m = build(base(wall, counter, count(6, 5).ops, xy));
  near(wallNear(m, 'dwg:d1', 0, P(5, 3.15))!.m, 0.2, '0.30 m from the middle of 0.20 m'); assert.equal(wallNear(m, 'dwg:d1', 0, P(5, 3.4)), null, '0.80 m');
  near(sameDoorNear(m, 'dwg:d1', 0, P(6, 5.4), 'ds:1', false)!.m!, 0.8); near(sameDoorNear(m, 'dwg:d1', 0, P(6.8, 5), 'ds:1', false)!.m!, 0.8);
  assert.equal(doorCountRefusal(m, 'dwg:d1', 0, P(6, 5.2), 'ds:1'), 'D01 is already counted here.'); assert.equal(doorCountRefusal(m, 'dwg:d1', 0, P(6, 5.3), 'ds:1'), null, '0.60 m');
});

test('the same door on the wall beside (a cavity): said; along one wall: not', () => {
  const m = build(base(wall, item('v', 'wall', { h: 3, d: 0.1 }), shape('v', 'v', 'line', [P(3, 3.4), P(11, 3.4)]), onWall(5).ops));
  near(sameDoorNear(m, 'dwg:d1', 0, P(5, 3.4), 'ds:1', true)!.m!, 0.4); assert.equal(sameDoorNear(m, 'dwg:d1', 0, P(6, 3), 'ds:1', true), null);
});
