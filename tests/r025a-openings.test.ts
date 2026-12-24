// 0.25.0 doors and openings (lane A): the same spot twice (M1), a window's sill on a length (M2), the rooms beside a wall (S2),
// a door in a room never counted, what is marked comes off, names of new rooms.
// Run: node --import tsx --test --test-force-exit tests/r025a-openings.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { newItemOps, openingOps } from '../src/engine/qto/ops';
import { linkedQty, type RoomPart } from '../src/engine/qto/rooms';
import { doorSummary } from '../src/engine/qto/doorsum';
import { subframeTotal } from '../src/engine/qto/subframe';
import { TEMPLATES } from '../src/engine/qto/templates';
import { alsoInOps, clashText, openingClashes, openingHere, roomsBeside } from '../src/engine/qto/openclash';
import { needsFormat25 } from '../src/engine/qto/v25';
import { lastSizes, nextRoomName, openSizeText, withLast } from '../src/ui/takeoff/openplace';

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

test('M1 a second door on the same spot is found, beside it and above it are free', () => {
  const m = build(base(wall, door('w', 6, 3)));
  near(Q(m, 'w').area, 22.11);
  assert.equal(openingHere(m, 'sh:w', P(6, 3))?.door, 'ds:1');
  assert.ok(openingHere(m, 'sh:w', P(6.4, 3)), 'its middle inside the door');
  assert.equal(openingHere(m, 'sh:w', P(6.6, 3)), null, 'its middle beside it: put there, and said');
  assert.ok(openingHere(m, 'sh:w', P(6, 3), { sill: 0.9, h: 1.5 }));
  assert.equal(openingHere(m, 'sh:w', P(6, 3), { sill: 2.2, h: 0.5 }), null, 'a light above the door');
  // (a door with no size yet, and a sheet with no scale)
  const s2 = base(wall, [['ds:1', 'sw', null], ['ds:1', 'sh', null]], door('w', 6, 3));
  assert.ok(openingHere(build(s2), 'sh:w', P(6.1, 3)));
  const s3 = base(wall, door('w', 6, 3), [['pg:dwg:d1.0', 'sc', null]]);
  assert.ok(openingHere(build(s3), 'sh:w', P(6.1, 3)));
  assert.equal(openingHere(build(s3), 'sh:w', P(7, 3)), null);
});

test('M1 two windows over each other: the 1.80 m² they share comes off once, and is said', () => {
  const m = build(base(wall, door('w', 4, 3), win('w', 7, 3, 1.5, 1.5, 0.9), win('w', 7.3, 3, 1.5, 1.5, 0.9)));
  near(Q(m, 'w').area, 24 - 1.89 - 2.7, 'v0.25.3 it came off twice');
  const c = openingClashes(m, m.itemById.get('ti:w')!);
  assert.equal(c.length, 1);
  assert.equal(c[0].ids.length, 2);
  assert.equal(clashText(m, c[0], m.openings), '2 openings overlap here: the 1.80 m² they share comes off once');
});

test('M1 the same door twice, a wall of its own height, both faces, small ones left in', () => {
  const twice = [...door('w', 6, 3), ...door('w', 6.05, 3)];
  const v = (...more: Op[][]) => { const m = build(base(wall, twice, ...more)); return openingClashes(m, m.itemById.get('ti:w')!); };
  near(v()[0].v, 0.85 * 2.1);
  near(v([['ti:w', 'h', 2]])[0].v, 0.85 * 2, 'no higher than the wall');
  near(v([['ti:w', 'x', 2]])[0].v, 2 * 0.85 * 2.1);
  assert.equal(v([['ti:w', 'dmin', 2]])[0].v, 0, 'nothing comes off: nothing twice');
  assert.equal(v([['ti:w', 'h', null]]).length, 1, 'still two doors on one spot');
  const three = build(base(wall, twice, door('w', 6.1, 3)));
  near(openingClashes(three, three.itemById.get('ti:w')!)[0].v, 3 * 0.9 * 2.1 - 1 * 2.1);
});

test('M1 an opening wider than its wall; a node in the middle of a straight wall is no end', () => {
  const short = [...item('s', 'wall', { h: 3 }), ...shape('s', 's', 'line', [P(3, 3), P(4, 3)])];
  const m = build(base(short, win('s', 3.5, 3, 2, 1.5, 0, { tag: 'W1' })));
  assert.equal(openingClashes(m, m.itemById.get('ti:s')!).map((c) => clashText(m, c, m.openings)).join(), 'W1 is wider than its wall: 1.50 m² too much comes off');
  const cut = [...item('s', 'wall', { h: 3 }), ...shape('s', 's', 'line', [P(3, 3), P(4, 3), P(9, 3), P(9, 9)])];
  const m2 = build(base(cut, win('s', 3.9, 3, 2, 1.5), win('s', 4.2, 3, 1, 1)));
  const c = openingClashes(m2, m2.itemById.get('ti:s')!);
  assert.deepEqual(c.map((x) => x.k), ['overlap'], 'over the node they still meet, and none is too wide');
  near(c[0].v, 1);
  assert.equal(openingClashes(build(base(wall, door('w', 4, 3), door('w', 6, 3))), build(base(wall)).itemById.get('ti:w')!).length, 0);
});

const room = (id: string, y0: number, y1: number, o = {}) => [...item(id, 'room', { rmh: 3, hw: 3, hs: 0.1, cs: true, wc: 'WF', kc: 'SK', ...o }), ...shape(id, id, 'poly', [P(3, y0), P(11, y0), P(11, y1), P(3, y1)])];

test('M1 in a room: said there too, on an outline that ends anywhere', () => {
  const m = build(base(room('r', 3, 8), win('r', 3.2, 3, 0.4, 1, 1), win('r', 7, 3, 1.5, 1.5, 0.9), win('r', 7.3, 3, 1.5, 1.5, 0.9), win('r', 7, 3, 1, 0.3, 2.6)));
  const c = openingClashes(m, m.itemById.get('ti:r')!);
  assert.equal(c.length, 1);
  near(c[0].v, 1.8);
  // (no heights: along the floor)
  const f = build(base(room('r', 3, 8, { rmh: null, hw: null }), door('r', 6, 3), door('r', 6.3, 3), win('r', 9, 3, 1, 1, 1), win('r', 9.1, 3, 1, 1, 1)));
  assert.deepEqual(openingClashes(f, f.itemById.get('ti:r')!).map((x) => [x.unit, +x.v.toFixed(2)]), [['m', 0.6]]);
});

test('M2 a window with a sill leaves a skirting whole, a door takes its width off', () => {
  const skt = [...item('k', 'line'), ...shape('k', 'k', 'line', [P(3, 3), P(13, 3)])];
  const len = (...o: Op[][]) => Q(build(base(skt, ...o)), 'k').len;
  near(len(win('k', 6, 3, 1.5, 1.5, 0.9, { ln: true })), 10);
  near(len(win('k', 6, 3, 1.5, 1.5, 0, { ln: true })), 8.5, 'one put there before, with no sill, stays as it was:');
  near(len(door('k', 6, 3, 'ds:1', { ln: true })), 9.1);
  const dado = [...item('k', 'line', { h: 1.2 }), ...shape('k', 'k', 'line', [P(3, 3), P(13, 3)])];
  near(Q(build(base(dado, win('k', 6, 3, 1.5, 1.5, 0.9, { ln: true }))), 'k').area, 11.55);
});

test('M2 a length with no height linked to a room’s walls: the window’s area comes off once', () => {
  const link = (sill: number) => {
    const m = build(base([...item('k', 'line'), ...shape('k', 'k', 'line', [P(3, 3), P(11, 3)])], win('k', 6, 3, 1.5, 1.5, sill, { ln: true })));
    return linkedQty(m, { it: m.itemById.get('ti:k')!, cat: 'wall', rh: 3 } as RoomPart, Q(m, 'k')).v;
  };
  near(link(0), 21.75);
  near(link(0.9), 21.75, 'the same hole at another height');
  near(link(2), 22.5, 'half of it over the walls');
});

test('S2 the rooms on both sides of the wall, not those further off or with a door there', () => {
  const m = build(base(wall, room('north', -3, 2.9), room('south', 3.1, 8), room('far', 3.6, 9)));
  const at = roomsBeside(m, 'sh:w', P(6, 3));
  assert.deepEqual(at.map((x) => x.name), ['north', 'south']);
  near(at[0].p[1] / M, 2.9); near(at[0].p[0] / M, 6);
  assert.deepEqual(roomsBeside(m, 'sh:w', P(3, 3)).length, 0, 'at the very corner: no edge runs along there');
  const across = build(base(wall, [...item('x', 'room'), ...shape('x', 'x', 'poly', [P(6, 0), P(9, 0), P(9, 6), P(6, 6)])]));
  assert.equal(roomsBeside(across, 'sh:w', P(6.02, 3)).length, 0, 'an edge across the wall');
  const has = build(base(wall, room('north', -3, 2.9), room('south', 3.1, 8), door('south', 6, 3.1)));
  assert.deepEqual(roomsBeside(has, 'sh:w', P(6, 3)).map((x) => x.name), ['north']);
  const open = build(base(wall, [...room('south', 3.1, 8), ['sh:south', 'sg', '["~o",null,null,null]'] as Op]));
  assert.equal(roomsBeside(open, 'sh:w', P(6, 3)).length, 0, 'an open edge has no wall');
});

test('a door in a room corrects its finishes only: no door, no lintel, no subframe', () => {
  const s = base(wall, room('north', -3, 2.9), room('south', 3.1, 8), door('w', 6, 3));
  const count = (m: QtoModel) => ({ sched: m.doorCount.get('ds:1'), sched2: m.doorCount.get('ds:2') ?? 0, onWalls: m.openings.length, lintels: Q(m, 'w').lcnt, doors: Q(m, 'w').doors, sum: doorSummary(m).total, sub: subframeTotal(m) });
  const was = build(s), before = count(was);
  assert.equal(before.sched, 1); assert.equal(before.lintels, 1);
  // what "Also in" adds, and a door put in rooms only
  add(s, alsoInOps(was, roomsBeside(was, 'sh:w', P(6, 3)), { k: 'door', door: 'ds:1', tag: 'D01' }));
  add(s, door('south', 9, 3.1, 'ds:2'));
  const m = build(s);
  assert.equal(m.roomOpenings.length, 3);
  assert.deepEqual(count(m), before);
  const skirting = (x: QtoModel) => x.fin.qty.get('ti:north')!.finishes.find((f) => f.key === 'skirting')!.qty;
  near(skirting(was) - skirting(m), 0.9, 'the finishes are corrected:');
});

test('what is marked comes off: no ready-made take-off leaves openings in', () => {
  const m = build(base());
  for (const t of TEMPLATES) {
    const { id, ops } = newItemOps(m, 'n', t.kind, t);
    assert.ok(!ops.some((o) => o[1] === 'dmin' && o[2] !== null), t.name);
    const s = base(); add(s, ops);
    assert.equal(build(s).itemById.get(id)!.dmin, null, t.name);
  }
  // one that has the setting keeps it
  const old = build(base(wall, [['ti:w', 'dmin', 1]], win('w', 6, 3, 0.8, 1.2)));
  near(Q(old, 'w').area, 24);
});

test('a sill on a length or a wall is news to 0.24, a room’s is not', () => {
  const m = build(base(wall, room('r', 3, 8), win('w', 6, 3, 1, 1), win('r', 6, 3, 1, 1)));
  assert.equal(needsFormat25(m, win('w', 8, 3, 1, 1, 0.9)), true);
  assert.equal(needsFormat25(m, win('r', 8, 3, 1, 1, 0.9)), false);
  assert.equal(needsFormat25(m, [[m.openings[0].id, 'sill', 0.9]]), true);
  assert.equal(needsFormat25(m, [[m.roomOpenings[0].id, 'sill', 0.9]]), false);
  assert.equal(needsFormat25(m, [[m.openings[0].id, 'sill', null]]), false);
});

test('S1: the last sizes: the ones just used first, then those of the project, the sill part of the size', () => {
  const s = base(item('w', 'wall', { h: 3 }), shape('w', 'w', 'line', [P(0, 0), P(20, 0)]));
  const put = (x: number, w: number, h: number, sill: number) => add(s, openingOps({ sh: 'sh:w', x: x * M, y: 0, k: 'open', tag: '', w, h, sill, lint: true }).ops);
  put(2, 1.5, 1.5, 0.9); put(5, 1.5, 1.5, 0.9); put(8, 1.5, 1.5, 0); put(11, 0.8, 1.2, 1);
  const m = buildQtoModel(s, null), used = withLast(withLast([], { w: 1, h: 1, tag: '', sill: 0 }), { w: 0.8, h: 1.2, tag: '', sill: 1 });
  assert.deepEqual(lastSizes(m, used).map(openSizeText), ['800×1200 · sill 1000', '1000×1000', '1500×1500 · sill 900', '1500×1500']);
  assert.deepEqual(withLast(used, used[1]).map(openSizeText), ['1000×1000', '800×1200 · sill 1000'], 'used again: first, once');
});

test('a new room takes a number no room has', () => {
  const s = base(item('a', 'room', { name: 'Room 1' }), item('b', 'room', { name: 'room 3' }));
  assert.equal(nextRoomName(buildQtoModel(s, null)), 'Room 4', 'two rooms, "room 3" taken');
  assert.equal(nextRoomName(buildQtoModel(base(), null)), 'Room 1');
});

test('L2: a door with a width and no height comes off the skirting: not called "not deducted"', () => {
  const flags = (o: { w: number | null; h: number | null }) => {
    const s = base(item('r', 'room', { hw: 3, wc: 'WF', kc: 'SK' }), shape('r', 'r', 'poly', [P(0, 0), P(5, 0), P(5, 4), P(0, 4)]));
    add(s, openingOps({ sh: 'sh:r', x: 2 * M, y: 0, k: 'door', tag: 'X', w: o.w, h: o.h, lint: false }).ops);
    return buildQtoModel(s, null).fin.qty.get('ti:r')!.flags;
  };
  assert.ok(flags({ w: 0.9, h: null }).includes('noOpenHeight') && !flags({ w: 0.9, h: null }).includes('noSize'));
  assert.ok(flags({ w: null, h: null }).includes('noSize'));
  assert.deepEqual(flags({ w: 0.9, h: 2.1 }).filter((f) => /noSize|noOpen/.test(f)), []);
});
