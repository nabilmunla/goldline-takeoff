// 0.24.0: whose shapes a change touches (A2-1: doors in rooms and on plain lengths; a ceiling put in place for another outline;
// an area's height), and what a delete question says goes: a room's own ceilings and bulkheads (A2-2), on other sheets too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { ownership, shapesChanged } from '../src/engine/qto/owners';
import { deleteNodesOps, deleteQuestion, removeSheetQuestion } from '../src/engine/qto/listops';

let stamp = 0;
const model = (ops: Op[]) => { const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return buildQtoModel(s, null); };
const J = JSON.stringify;
const ent = (id: string, f: Record<string, string | number | boolean>): Op[] => Object.entries(f).map(([k, v]) => [id, k, v] as Op);
const box = (x: number, w = 4) => J([x, 0, x + w, 0, x + w, 4, x, 4]);
const sh = (id: string, ti: string, dwg: string, x: number, f: Record<string, string | number> = {}) => ent(id, { ti, dwg, pg: 0, k: 'poly', p: box(x), ...f });
const SHEETS: Op[] = [...ent('dwg:p', { name: 'plan.pdf', sheet: 'A-101' }), ['pg:dwg:p.0', 'sc', 1], ...ent('dwg:c', { name: 'rcp.pdf', sheet: 'A-201' }), ['pg:dwg:c.0', 'sc', 1], ...ent('dwg:s', { name: 'Sections.pdf' }), ['pg:dwg:s.0', 'sc', 1]];
const J1 = (id: string, room: string, f: Record<string, string | number | boolean> = {}) => ent(id, { kind: 'area', name: 'False ceiling', rm: room, rk: 'add', rcat: 'ceiling', fcode: 'GB-01', ...f });

test('A2-1: a door schedule row changed: the rooms and lengths its doors are in are changed too', () => {
  const m = model([...SHEETS, ...ent('ds:d', { tag: 'D1', sw: 1, sh: 2.1 }), ...ent('ds:e', { tag: 'D2', sw: 1, sh: 2.1 }),
    ...ent('ti:w', { kind: 'wall', name: 'Wall', h: 3 }), ...ent('sh:w', { ti: 'ti:w', dwg: 'dwg:p', pg: 0, k: 'line', p: J([0, 20, 9, 20]), by: 'sara' }),
    ...ent('ti:r', { kind: 'room', name: 'Office', wc: 'PT-01' }), ...sh('sh:r', 'ti:r', 'dwg:p', 0, { by: 'sara' }),
    ...ent('ti:l', { kind: 'line', name: 'Skirting' }), ...ent('sh:l', { ti: 'ti:l', dwg: 'dwg:p', pg: 0, k: 'line', p: J([0, 30, 9, 30]), by: 'sara' }),
    ...ent('op:w', { sh: 'sh:w', x: 4, y: 20, k: 'door', door: 'ds:d' }), ...ent('op:r', { sh: 'sh:r', x: 2, y: 0, k: 'door', door: 'ds:d' }), ...ent('op:l', { sh: 'sh:l', x: 4, y: 30, k: 'door', door: 'ds:d' })]);
  assert.deepEqual([m.openings.length, m.roomOpenings.length], [1, 2]);
  const ids = (ops: Op[]) => shapesChanged(m, ops).map((s) => s.id).sort();
  assert.deepEqual(ids([['ds:d', 'sw', 1.2]]), ['sh:l', 'sh:r', 'sh:w']);
  assert.deepEqual(ids([['ds:d', 'sf', 'off']]), ['sh:l', 'sh:r', 'sh:w'], 'its subframe switched off');
  assert.deepEqual(ids([['ds:e', 'sw', 1.2]]), []);
  // the door itself changed or taken off, on a room or a length
  assert.deepEqual(ids([['op:r', 'w', 0.8]]), ['sh:r']);
  assert.deepEqual(ids([['op:l', 'del', true]]), ['sh:l']);
  assert.deepEqual(ownership(m, [['op:r', 'del', true]], 'ahmed', false).locked.map((s) => s.id), ['sh:r']);
  assert.deepEqual(ownership(m, [['op:r', 'del', true]], 'ahmed', true).ops, [['sh:r', 'co:ahmed', true]]);
});

test('a ceiling put in place for an outline, an area given a height: a change of whose it is', () => {
  const m = model([...SHEETS, ...ent('ti:r', { kind: 'room', name: 'Office' }), ...sh('sh:r', 'ti:r', 'dwg:p', 0, { by: 'sara' }), ...J1('ti:c', 'ti:r'), ...sh('sh:c', 'ti:c', 'dwg:c', 0, { by: 'sara' }),
    ...ent('ti:a', { kind: 'area', name: 'Shaft' }), ...sh('sh:a', 'ti:a', 'dwg:p', 50, { by: 'sara' })]);
  const locked = (ops: Op[]) => ownership(m, ops, 'ahmed', false).locked.map((s) => s.id);
  assert.deepEqual(locked([['sh:c', 'xo', 'sh:r']]), ['sh:c']);
  assert.deepEqual(locked([['ti:a', 'ah', 3]]), ['sh:a']);
  assert.deepEqual(locked([['ti:a', 'aq', 'area']]), ['sh:a']);
});

/** three rooms on A-101: ceilings of two on A-201 (one also a bulkhead there), one on its own sheet; under a heading */
const rooms = () => model([...SHEETS, ...ent('hd:h', { name: 'Level 1' }),
  ...[1, 2, 3].flatMap((i) => [...ent('ti:r' + i, { kind: 'room', name: 'Room ' + i, par: 'hd:h' }), ...sh('sh:r' + i, 'ti:r' + i, 'dwg:p', i * 10), ...J1('ti:c' + i, 'ti:r' + i), ...sh('sh:c' + i, 'ti:c' + i, i === 3 ? 'dwg:p' : 'dwg:c', i * 10)]),
  ...ent('ti:b1', { kind: 'line', name: 'Bulkhead', rm: 'ti:r1', rk: 'add', rcat: 'ceiling', ak: 'bh', fcode: 'BH' }), ...ent('sh:b1', { ti: 'ti:b1', dwg: 'dwg:c', pg: 0, k: 'line', p: J([10, 0, 10, 4]) }),
  ...ent('ti:w', { kind: 'wall', name: 'Wall', h: 3, par: 'hd:h' }), ...ent('sh:w', { ti: 'ti:w', dwg: 'dwg:s', pg: 0, k: 'line', p: J([0, 20, 9, 20]) })]);

test('A2-2: the question counts a room\'s own parts, as they are deleted', () => {
  const m = rooms();
  const r = deleteNodesOps(m, ['ti:r1']);
  assert.equal(r.shapes, 3);
  assert.equal(r.shapes, r.ops.filter((o) => o[0].startsWith('sh:') && o[1] === 'del').length);
  assert.deepEqual([r.items, r.parts.sort()], [['ti:r1'], ['ti:b1', 'ti:c1']]);
  assert.equal(deleteNodesOps(m, ['ti:c1']).shapes, 1);
  assert.equal(deleteNodesOps(m, ['ti:c1', 'ti:r1']).shapes, 3, 'none twice');
  assert.equal(deleteNodesOps(m, ['hd:h']).shapes, 8);
});

test('the question names what goes on other sheets: a room, a heading, several', () => {
  const m = rooms();
  assert.equal(deleteQuestion(m, ['ti:r1']).detail, '3 shapes on every sheet, its ceilings and bulkheads on A-201 too. Ctrl+Z brings it back.');
  assert.equal(deleteQuestion(m, ['ti:r2']).detail, '2 shapes on every sheet, its ceilings on A-201 too. Ctrl+Z brings it back.');
  assert.equal(deleteQuestion(m, ['ti:r3']).detail, '2 shapes on every sheet. Ctrl+Z brings it back.');
  assert.equal(deleteQuestion(m, ['hd:h']).detail, "Everything under it goes: 4 take-offs with 8 shapes, 2 rooms' ceilings and 1 room's bulkheads on A-201 too. Ctrl+Z brings it all back.");
  assert.equal(deleteQuestion(m, ['ti:r2', 'ti:w']).detail, "3 shapes on every sheet, 1 room's ceilings on A-201 too. Ctrl+Z brings it all back.");
});

test('a drawing removed: its shapes, and the ceilings on it of rooms drawn on other sheets', () => {
  const m = rooms();
  const c = removeSheetQuestion(m, 'dwg:c');
  assert.equal(c.shapes, 3);
  assert.equal(c.title, 'Remove A-201 from the project?');
  assert.equal(c.detail, "3 shapes on it no longer count, 2 rooms' ceilings and 1 room's bulkheads among them (the rooms are on A-101). The file itself is not touched. Ctrl+Z brings it all back.");
  assert.equal(removeSheetQuestion(m, 'dwg:s').detail, '1 shape on it no longer counts. The file itself is not touched. Ctrl+Z brings it all back.');
  assert.equal(removeSheetQuestion(m, 'dwg:p').shapes, 4);
  const none = removeSheetQuestion(model(SHEETS), 'dwg:s');
  assert.deepEqual([none.title, none.shapes, none.detail], ['Remove Sections from the project?', 0, 'Nothing is measured on it. The file itself is not touched.']);
});
