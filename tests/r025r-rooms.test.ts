// v0.25 (tools part 2): M3 the doors and windows of the walls beside a room, taken over into it - they correct its finishes and
// count nowhere; S3 the faces of a column cut out of a room, counted only when ticked. Figures by hand, as in the audit's
// tests/r025-b2 and b5.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import { roomWorking } from '../src/engine/qto/rooms';
import { addHoleOps } from '../src/engine/qto/ops';
import { cutOutOps, duplicateRoomOps, fromTemplate, newestRoom, setRoomOps } from '../src/engine/qto/roomops';
import { besideText, openingsBeside, sillsToAsk, takeOverOps } from '../src/engine/qto/roomdoors';
import { needsFormat25 } from '../src/engine/qto/v25';
import { doorSummary, doorSummaryRows } from '../src/engine/qto/doorsum';
import { subframeTotal } from '../src/engine/qto/subframe';
import { structSummary } from '../src/engine/qto/structsum';
import type { Op } from '../src/engine/types';

const S = scaleFromRatio(100), J = JSON.stringify;
type XY = [number, number];
let seq = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++seq).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return s; };
const model = (s: Store) => buildQtoModel(s, null);
const near = (a: number | undefined, b: number, msg = '') => assert.ok(a !== undefined && Math.abs(a - b) < 1e-3, `${msg}: ${a} is not ${b}`);
const pts = (l: XY[]) => J(l.flatMap(([x, y]) => [x / S, y / S]));
const rect = (x: number, y: number, w: number, h: number): XY[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const shape = (id: string, ti: string, k: 'poly' | 'line', l: XY[], f: Record<string, unknown> = {}, dwg = 'd1'): Op[] => [['sh:' + id, 'ti', 'ti:' + ti], ['sh:' + id, 'dwg', dwg], ['sh:' + id, 'pg', 0], ['sh:' + id, 'k', k], ['sh:' + id, 'p', pts(l)], ...Object.entries(f).map(([a, b]) => ['sh:' + id, a, b] as Op)];
const item = (id: string, kind: string, name: string, f: Record<string, unknown> = {}): Op[] => [['ti:' + id, 'kind', kind], ['ti:' + id, 'name', name], ...Object.entries(f).map(([a, b]) => ['ti:' + id, a, b] as Op)];
const op = (id: string, sh: string, x: number, y: number, f: Record<string, unknown>): Op[] => [['op:' + id, 'sh', 'sh:' + sh], ['op:' + id, 'x', x / S], ['op:' + id, 'y', y / S], ...Object.entries(f).map(([a, b]) => ['op:' + id, a, b] as Op)];
const base = { rmh: 3, wc: 'PT-01', hs: 0.1, kc: 'SK-01', fc: 'FT-01', cc: 'PT-02', cs: true, plc: 'PL-01' };
const D01: Op[] = [['ds:1', 'tag', 'D01'], ['ds:1', 'sw', 0.9], ['ds:1', 'sh', 2.1], ['ds:1', 'desc', 'Timber door']];
const start = () => add(new Store(), [['pg:d1.0', 'sc', S], ['pg:d2.0', 'sc', S], ...D01]);
const q = (m: QtoModel, key: string, id = 'ti:r') => m.fin.qty.get(id)?.byKey.get(key)?.qty;
/** a wall 200 thick along the top of a room 8 x 5, with D01 and a window 1.5 x 1.5 */
const office = () => {
  const s = start();
  return add(s, [...item('w', 'wall', 'W1', { h: 3, d: 0.2 }), ...shape('w', 'w', 'line', [[0, -0.1], [20, -0.1]]), ...op('d', 'w', 2, -0.1, { k: 'door', door: 'ds:1' }), ...op('o', 'w', 6, -0.1, { k: 'open', w: 1.5, h: 1.5 }),
    ...item('r', 'room', 'Office', base), ...shape('r', 'r', 'poly', rect(0, 0, 8, 5))]);
};
const all = (m: QtoModel) => ({ doors: doorSummaryRows(doorSummary(m), () => ''), count: [...m.doorCount], sub: subframeTotal(m, 'ds:1'), wall: [...m.qty].filter(([k]) => m.itemById.get(k)!.kind === 'wall').map(([k, v]) => [k, v.area, v.doors, v.opens, v.lcnt, v.llen, v.lvol]), block: structSummary(m, 'block').total.qty, openings: m.openings.length });

test('M3: a wall’s door and window missing in the room: said, and taken over they correct the finishes to the hand figures', () => {
  const s = office();
  let m = model(s);
  near(q(m, 'skirting'), 26); near(q(m, 'wall'), 75.4); near(q(m, 'plaster'), 78);
  const l = openingsBeside(m, 'ti:r');
  assert.equal(besideText(l), '1 door and 1 window on the walls beside it are not in this room.');
  assert.deepEqual(sillsToAsk(l).map((x) => [x.w, x.h]), [[1.5, 1.5]]);
  add(s, takeOverOps(m, l, new Map([[sillsToAsk(l)[0].key, 0.9]])));
  m = model(s);
  near(q(m, 'skirting'), 25.1); near(q(m, 'wall'), 71.35); near(q(m, 'plaster'), 73.86);
  assert.deepEqual(m.fin.qty.get('ti:r')!.openings.map((o) => [o.k, o.tag, o.w, o.h, o.sill, o.onOpen]).sort(), [['door', 'D01', 0.9, 2.1, 0, false], ['open', 'Opening', 1.5, 1.5, 0.9, false]]);
  assert.deepEqual(openingsBeside(m, 'ti:r'), [], 'nothing left to say');
});

test('M3, the owner’s rule: what is taken over adds nothing to the Doors tab, the door count, the lintels or the subframe', () => {
  const s = office();
  let m = model(s);
  const was = all(m);
  assert.deepEqual(was.count, [['ds:1', 1]]);
  near(was.sub, 5.1);
  add(s, takeOverOps(m, openingsBeside(m, 'ti:r'), new Map([['1.500x1.500', 0.9]])));
  m = model(s);
  assert.equal(m.roomOpenings.length, 2, 'they are in the room');
  assert.deepEqual(all(m), was, 'and nowhere else');
  // (the room on the other side takes the same door: still one door)
  add(s, [...item('r2', 'room', 'Lobby', base), ...shape('r2', 'r2', 'poly', rect(0, -5.2, 8, 5))]);
  m = model(s);
  add(s, takeOverOps(m, openingsBeside(m, 'ti:r2')));
  m = model(s);
  assert.equal(m.roomOpenings.length, 4);
  assert.deepEqual(all(m), was);
});

test('M3: a window whose sill was given in one room is not asked again in the next; two different ones are', () => {
  const s = office();
  let m = model(s);
  add(s, takeOverOps(m, openingsBeside(m, 'ti:r'), new Map([['1.500x1.500', 0.9]])));
  add(s, [...item('r2', 'room', 'Lobby', base), ...shape('r2', 'r2', 'poly', rect(0, -5.2, 8, 5))]);
  m = model(s);
  let l = openingsBeside(m, 'ti:r2');
  assert.equal(l.length, 2); assert.deepEqual(sillsToAsk(l), []); assert.equal(l.find((x) => x.o.k === 'open')!.sill, 0.9);
  add(s, op('x', 'r', 3, 5, { k: 'open', w: 1.5, h: 1.5, sill: 1.2 }));
  l = openingsBeside(model(s), 'ti:r2');
  assert.equal(sillsToAsk(l).length, 1);
});

test('M3: a marble wall with a door linked to a room: paint 39.00 after one press', () => {
  const s = start();
  add(s, [...item('r', 'room', 'Suite', { rmh: 3, cs: true, wc: 'PT-01', cc: 'PT-02', fc: 'FT-01' }), ...shape('r', 'r', 'poly', rect(0, 0, 5, 4)),
    ...item('g', 'line', 'Marble wall', { h: 3, fcode: 'MB-01', rm: 'ti:r', rk: 'link', rcat: 'wall' }), ...shape('g', 'g', 'line', [[0, 0], [5, 0]]), ...op('d', 'g', 2, 0, { k: 'door', door: 'ds:1', ln: true, lint: false })]);
  let m = model(s);
  near(q(m, 'wall'), 40.89);
  const l = openingsBeside(m, 'ti:r');
  assert.equal(besideText(l), '1 door on the walls beside it is not in this room.');
  add(s, takeOverOps(m, l));
  m = model(s);
  near(q(m, 'wall'), 39); near(q(m, 'ti:g'), 13.11);
  assert.deepEqual([m.doorCount.get('ds:1') ?? 0, m.openings.length], [0, 0]);
  // a blockwork wall behind it with the same door: one door, the room has it
  add(s, [...item('w', 'wall', 'W1', { h: 3, d: 0.2 }), ...shape('w', 'w', 'line', [[0, -0.1], [5, -0.1]]), ...op('dw', 'w', 2.05, -0.1, { k: 'door', door: 'ds:1' })]);
  assert.deepEqual(openingsBeside(model(s), 'ti:r'), []);
});

test('M3: silent where the wall is not beside the room, the edge is open, or the room has the door already', () => {
  const s = office();
  const n = () => openingsBeside(model(s), 'ti:r').length;
  assert.equal(n(), 2);
  // the wall 0.40 away from the edge (half its width + 0.15 = 0.25): not beside it; one at right angles: no
  add(s, [...item('w2', 'wall', 'W2', { h: 3, d: 0.2 }), ...shape('w2', 'w2', 'line', [[0, 5.4], [8, 5.4]]), ...op('d2', 'w2', 4, 5.4, { k: 'door', door: 'ds:1' }), ...shape('w3', 'w2', 'line', [[4, 5], [4, 9]]), ...op('d3', 'w3', 4, 5.2, { k: 'door', door: 'ds:1' })]);
  assert.equal(n(), 2);
  // a door further along the same wall, past the room's corner
  add(s, op('d4', 'w', 9, -0.1, { k: 'door', door: 'ds:1' }));
  assert.equal(n(), 2);
  // put in the room by hand, a metre off: the same door, not a second one
  add(s, op('hand', 'r', 3, 0, { k: 'door', door: 'ds:1' }));
  assert.equal(n(), 1);
  // the edge open: no wall there
  add(s, [['op:hand', 'del', true], ['sh:r', 'sg', J(['~o', null, null, null])]]);
  assert.equal(n(), 0);
});

// ---- S3
const column = (f: Record<string, unknown> = {}, hole: XY[] = rect(3, 2, 1, 1)) => add(start(), [...item('r', 'room', 'Lobby', { ...base, ...f }), ...shape('r', 'r', 'poly', rect(0, 0, 8, 5), { holes: J([hole.flatMap(([x, y]) => [x / S, y / S])]) })]);

test('S3: a column cut out of a room: its faces are said, and counted only when ticked', () => {
  const s = column();
  let m = model(s);
  near(q(m, 'floor'), 39); near(q(m, 'skirting'), 26); near(q(m, 'wall'), 75.4); near(q(m, 'plaster'), 78);
  assert.equal(m.fin.qty.get('ti:r')!.cuts.n, 1); near(m.fin.qty.get('ti:r')!.cuts.len, 4);
  assert.match(roomWorking(m, 'ti:r').join('\n'), /1 cut-out: faces 4\.00 m, not counted as walls/);
  add(s, setRoomOps(m, 'ti:r', { cfw: true }));
  m = model(s);
  near(q(m, 'floor'), 39); near(q(m, 'skirting'), 30); near(q(m, 'wall'), 87); near(q(m, 'plaster'), 90); near(m.fin.qty.get('ti:r')!.P, 30);
  add(s, duplicateRoomOps(m, 'ti:r', 'n', { shapes: true })!.ops);
  m = model(s);
  const copy = m.fin.rooms.find((r) => r.id !== 'ti:r')!;
  assert.equal(copy.cfw, true); near(q(m, 'skirting', copy.id), 30);
  add(s, setRoomOps(m, 'ti:r', { cfw: false }));
  near(q(model(s), 'skirting'), 26);
});

test('v0.25.2 S3: a cut-out ticks nothing by itself, as in 0.24.1; its faces count once ticked', () => {
  const s = add(start(), [...item('r', 'room', 'Lobby', base), ...shape('r', 'r', 'poly', rect(0, 0, 8, 5))]);
  const pts = rect(1, 1, 1, 1).map(([a, b]) => [a / S, b / S] as [number, number]);
  let m = model(s); const ops = addHoleOps(m.shapes.find((z) => z.id === 'sh:r')!, pts); assert.equal(needsFormat25(m, ops), false); add(s, ops);
  m = model(s); near(q(m, 'floor'), 39); near(q(m, 'skirting'), 26); assert.equal(m.fin.roomById.get('ti:r')!.cfw, false);
  add(s, setRoomOps(m, 'ti:r', { cfw: true })); near(q(model(s), 'skirting'), 30);
});

test('S3: a column against the wall: three faces, and no wall behind it; under a false ceiling its finish stops there too', () => {
  let s = column({}, rect(3, 0, 1, 1));
  near(model(s).fin.qty.get('ti:r')!.cuts.len, 3);
  add(s, [['ti:r', 'cfw', true]]);
  near(q(model(s), 'skirting'), 28); // 26 - 1 behind it + 3
  assert.equal(model(s).fin.qty.get('ti:r')!.open, 0);
  s = column({ cfw: true });
  add(s, [...item('c', 'area', 'False ceiling', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', lv: 2.5, fcode: 'GB-01' }), ...shape('c', 'c', 'poly', rect(0, 0, 8, 5), { holes: J([rect(3, 2, 1, 1).flatMap(([x, y]) => [x / S, y / S])]) })]);
  const m = model(s);
  near(q(m, 'wall'), 30 * (2.6 - 0.1)); near(q(m, 'band'), 30 * 0.4);
});

test('L4: a room with nothing set takes the codes and heights of the room made last, whatever its name; not its tick for cut-outs', () => {
  const s = column({ cfw: true });
  add(s, [...item('n', 'room', 'Room 2', { cs: true }), ...shape('n', 'n', 'poly', rect(20, 0, 4, 3), { holes: J([rect(21, 1, 1, 1).flatMap(([x, y]) => [x / S, y / S])]) })]);
  let m = model(s);
  const last = newestRoom(m, (r) => r.id !== 'ti:n')!;
  assert.equal(last.name, 'Lobby');
  const t = fromTemplate(m, 't', { id: 'ti:n', par: '', ord: 'b' }, last);
  add(s, [...setRoomOps(m, 'ti:n', t.settings), ...t.ops]);
  m = model(s);
  const r = m.fin.roomById.get('ti:n')!;
  assert.deepEqual([r.name, r.rmh, r.wc, r.kc, r.fc, r.hs, r.cfw], ['Room 2', 3, 'PT-01', 'SK-01', 'FT-01', 0.1, false]);
  near(q(m, 'skirting', 'ti:n'), 14);
});

test('v0.27.2 a column cut out of a room: its sides are walls; a void: not; a room with cut-outs before keeps its figures', () => {
  // 5 x 4 x 3, a column of 0.60: 54.00 m² of wall, 61.20 with it (hand)
  const M = 72 / 0.0254 / 100, J = (a: number[]) => JSON.stringify(a.map((v) => v * M)), sq = (x: number, y: number, s = 0.6) => ([[x, y], [x + s, y], [x + s, y + s], [x, y + s]] as [number, number][]).map(([a, b]) => [a * M, b * M] as [number, number]);
  const s = new Store(); let n = 0; const add = (o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o }), m = () => buildQtoModel(s, null);
  add([['pg:dwg:d.0', 'sc', 0.0254 / 72 * 100], ['ti:r', 'kind', 'room'], ['ti:r', 'name', 'R'], ['ti:r', 'rmh', 3], ['ti:r', 'cs', true], ['ti:r', 'wc', 'W'], ['ti:r', 'fc', 'F'], ['sh:r', 'ti', 'ti:r'], ['sh:r', 'dwg', 'dwg:d'], ['sh:r', 'pg', 0], ['sh:r', 'k', 'poly'], ['sh:r', 'p', J([0, 0, 5, 0, 5, 4, 0, 4])]]);
  const q = (k: string) => Math.round(m().fin.qty.get('ti:r')!.byKey.get(k)!.qty * 100) / 100, cut = (x: number, y: number, col: boolean) => { const mm = m(), r = cutOutOps(mm, mm.shapes.find((z) => z.id === 'sh:r')!, sq(x, y), col); add(r.ops); return r.others; };
  assert.equal(q('wall'), 54);
  assert.equal(cut(1, 1, false), 0); assert.deepEqual([q('wall'), q('floor')], [54, 19.64], 'a void: the floor only');
  assert.equal(cut(2, 1, true), 1, 'a second one, in a room whose first is not in the walls: said'); assert.deepEqual([q('wall'), q('floor')], [54, 19.28], 'and its figures are left alone');
  add([['sh:r', 'holes', null]]); assert.equal(cut(1, 1, true), 0); assert.deepEqual([q('wall'), q('floor')], [61.2, 19.64], 'a column: 2.40 m x 3 m more');
  assert.equal(cut(2, 1, true), 0); assert.equal(q('wall'), 68.4, 'the next one with it');
});
