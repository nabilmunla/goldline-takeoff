// 0.24.0, review A11: a repeated room repeats whole. Its ceilings and bulkheads go along with its outline's repeat when they had
// the same one, in one step that says so; a new one starts with it. What is stored does not change by itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, overAlignId, type QtoModel } from '../src/engine/qto/model';
import { repeatLess, repeatOps } from '../src/engine/qto/roomops';
import { repeatOf } from '../src/engine/qto/elsewhere';
import { roomWarnings } from '../src/ui/takeoff/roomui';

let stamp = 0;
const J = (v: unknown) => JSON.stringify(v);
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
type P = [number, number];
const rect = (x: number, y: number, w: number, h: number): P[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
/** 1 point = 1 m on the plan, 0.5 m on the ceiling plan, which lies over it from its corner */
const shape = (id: string, ti: string, k: string, pts: P[], on: 'plan' | 'rcp' = 'plan', f: Record<string, string | number> = {}): Op[] =>
  [[id, 'ti', ti], [id, 'dwg', 'dwg:' + on], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(pts.map((p) => p.map((x) => (on === 'rcp' ? x * 2 : x))).flat())], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];
const pair = 'dwg:plan.0|dwg:rcp.0';
const base: Op[] = [['dwg:plan', 'name', 'A-101.pdf'], ['dwg:rcp', 'name', 'A-201.pdf'], ['pg:dwg:plan.0', 'sc', 1], ['pg:dwg:rcp.0', 'sc', 0.5], [overAlignId(pair), 'p', pair], [overAlignId(pair), 'm', J([0.5, 0, 0, 0.5, 0, 0])]];
const lobby = (m = 1): Op[] => [...item('ti:r', 'room', { cs: true, rmh: 3.2, cc: 'PT-05', fc: 'FT-01', bc: 'AF-01' }).filter((o) => o[1] !== 'name'), ['ti:r', 'name', 'Lobby'] as Op, ...shape('sh:r', 'ti:r', 'poly', rect(0, 0, 6, 4), 'plan', m > 1 ? { m } : {})];
const ceil = (n: string, pts: P[], on: 'plan' | 'rcp', f: Record<string, string | number> = {}): Op[] => [...item('ti:' + n, 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.7 }), ...shape('sh:' + n, 'ti:' + n, 'poly', pts, on, on === 'rcp' ? { xo: 'sh:r', ...f } : f)];
const bh = (f: Record<string, string | number> = {}): Op[] => [...item('ti:b', 'line', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', ak: 'bh', fcode: 'AF-01', bh: 0.3 }), ...shape('sh:b', 'ti:b', 'line', [[3, 0], [3, 4]], 'plan', f)];
/** an additional floor area, and a miscellaneous item (stored as one of the floor, ak 'misc') */
const flo = (n: string, pts: P[], on: 'plan' | 'rcp' = 'plan', f: Record<string, string | number> = {}): Op[] => [...item('ti:' + n, 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor', fcode: 'FT-02' }), ...shape('sh:' + n, 'ti:' + n, 'poly', pts, on, f)];
const misc = (f: Record<string, string | number> = {}): Op[] => [...item('ti:mi', 'area', { rm: 'ti:r', rk: 'add', rcat: 'misc', ak: 'misc', fcode: 'MI-01' }), ...shape('sh:mi', 'ti:mi', 'poly', rect(1, 1, 1, 1), 'plan', f)];
const store = (...o: Op[][]) => add(new Store(), [...base, ...o.flat()]);
const model = (s: Store): QtoModel => buildQtoModel(s, null);
const reps = (s: Store) => Object.fromEntries(model(s).shapes.map((x) => [x.id.slice(3), x.m]));
const fin = (s: Store, k: string) => Math.round(model(s).fin.qty.get('ti:r')!.byKey.get(k)!.qty * 100) / 100;

test('the outline × 3 takes its ceilings and bulkheads along, on both sheets: floor 72, ceilings 72, no soffit left over', () => {
  const s = store(lobby(), ceil('c1', rect(0, 0, 3, 4), 'plan'), ceil('c2', rect(3, 0, 3, 4), 'rcp'), bh());
  const r = repeatOps(model(s), ['sh:r'], 3);
  assert.equal(r.said, 'Lobby × 3, its 2 ceilings and bulkhead too');
  add(s, r.ops);
  assert.deepEqual(reps(s), { r: 3, c1: 3, c2: 3, b: 3 });
  assert.deepEqual([fin(s, 'floor'), fin(s, 'ti:c1') + fin(s, 'ti:c2'), fin(s, 'ceiling'), fin(s, 'ti:b')], [72, 72, 0, 12]);
  const back = repeatOps(model(s), ['sh:r'], 1);
  assert.deepEqual(back.ops.map((o) => o[2]), [null, null, null, null]);
  assert.equal(back.said, 'Lobby × 1, its 2 ceilings and bulkhead too');
});

test('its additional floor areas go along in the same way; its miscellaneous items are counted as drawn', () => {
  const s = store(lobby(), ceil('c1', rect(0, 0, 6, 4), 'plan'), flo('f1', rect(0, 0, 1, 1)), flo('f2', rect(1, 0, 1, 1), 'rcp'), misc());
  assert.equal(model(s).fin.partById.get('ti:mi')!.ak, 'misc');
  const r = repeatOps(model(s), ['sh:r'], 3);
  assert.equal(r.said, 'Lobby × 3, its ceiling and 2 floor areas too');
  add(s, r.ops);
  assert.deepEqual(reps(s), { r: 3, c1: 3, f1: 3, f2: 3, mi: 1 });
  assert.deepEqual([fin(s, 'floor'), fin(s, 'ti:f1'), fin(s, 'ti:f2'), fin(s, 'ti:mi')], [66, 3, 3, 1], 'the floor and the two areas out of it: 72 together, as the outline');
  assert.equal(repeatOps(model(store(lobby(), ceil('c1', rect(0, 0, 6, 4), 'plan'), flo('f1', rect(0, 0, 1, 1)), bh())), ['sh:r'], 2).said, 'Lobby × 2, its ceiling, bulkhead and floor area too');
  // one with a repeat of its own stays; of two outlines only what is in the one
  assert.deepEqual(repeatOps(model(store(lobby(), flo('f1', rect(0, 0, 1, 1), 'plan', { m: 2 }))), ['sh:r'], 3), { ops: [['sh:r', 'm', 3]], said: '' });
  const two = model(store(lobby(), shape('sh:r2', 'ti:r', 'poly', rect(20, 0, 6, 4)), flo('f1', rect(1, 1, 1, 1)), flo('f2', rect(21, 1, 1, 1))));
  assert.deepEqual(repeatOps(two, ['sh:r2'], 3).ops.map((o) => o[0]), ['sh:r2', 'sh:f2']);
});

test('one that has another repeat stays; a project stored so keeps its figures', () => {
  const s = store(lobby(3), ceil('c1', rect(0, 0, 6, 4), 'plan'), bh({ m: 3 }));
  assert.deepEqual([fin(s, 'floor'), fin(s, 'ti:c1'), fin(s, 'ceiling')], [72, 24, 48]);
  const r = repeatOps(model(s), ['sh:r'], 4);
  assert.equal(r.said, 'Lobby × 4, its bulkhead too');
  add(s, r.ops);
  assert.deepEqual(reps(s), { r: 4, c1: 1, b: 4 });
});

test('a ceiling alone, an outline with nothing drawn in it, a take-off that is no room, the same repeat again: nothing goes along, nothing said', () => {
  const s = store(lobby(), ceil('c1', rect(0, 0, 6, 4), 'plan'), item('ti:x', 'area'), shape('sh:x', 'ti:x', 'poly', rect(9, 9, 1, 1)));
  assert.deepEqual(repeatOps(model(s), ['sh:c1', 'sh:x'], 2), { ops: [['sh:c1', 'm', 2], ['sh:x', 'm', 2]], said: '' });
  assert.deepEqual(repeatOps(model(store(lobby())), ['sh:r'], 2), { ops: [['sh:r', 'm', 2]], said: '' });
  assert.equal(repeatOps(model(s), ['sh:r'], 1).said, '');
  // outline and ceiling selected together: each once
  assert.deepEqual(repeatOps(model(s), ['sh:r', 'sh:c1'], 2).ops, [['sh:r', 'm', 2], ['sh:c1', 'm', 2]]);
});

test('a room of two outlines: only what is in the one', () => {
  const s = store(lobby(), shape('sh:r2', 'ti:r', 'poly', rect(20, 0, 6, 4)), ceil('c1', rect(0, 0, 6, 4), 'plan'), ceil('c2', rect(20, 0, 6, 4), 'plan'), ceil('c3', rect(20, 0, 6, 4), 'rcp', { xo: 'sh:r2' }));
  add(s, repeatOps(model(s), ['sh:r2'], 3).ops);
  assert.deepEqual(reps(s), { r: 1, r2: 3, c1: 1, c2: 3, c3: 3 });
  const m = model(s);
  assert.equal(repeatOf(m, 'ti:c1', { dwg: 'dwg:plan', pg: 0 }, rect(21, 1, 2, 2)), 3);
  assert.equal(repeatOf(m, 'ti:c1', { dwg: 'dwg:plan', pg: 0 }, rect(1, 1, 2, 2)), 1);
  assert.equal(repeatOf(m, 'ti:c1', { dwg: 'dwg:rcp', pg: 0 }, rect(42, 2, 4, 4)), 3);
});

test('somebody else’s ceiling, view only: left as it is, and said', () => {
  const s = store(lobby(), ceil('c1', rect(0, 0, 3, 4), 'plan'), ceil('c2', rect(3, 0, 3, 4), 'plan'));
  const r = repeatOps(model(s), ['sh:r'], 3, (x) => x.id !== 'sh:c2');
  assert.equal(r.said, 'Lobby × 3, its ceiling too (1 drawn by somebody else stays × 1)');
  assert.deepEqual(r.ops.map((o) => o[0]), ['sh:r', 'sh:c1']);
});

test('a new ceiling, bulkhead or floor area starts with the outline’s repeat, on its sheet and on another; a miscellaneous item and a take-off do not', () => {
  const m = model(store(lobby(3), ceil('c1', rect(0, 0, 3, 4), 'plan'), bh(), item('ti:f', 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor', fcode: 'X' }), misc(), item('ti:x', 'area')));
  for (const at of ['plan', 'rcp']) for (const [p, n] of [['ti:c1', 3], ['ti:b', 3], ['ti:f', 3], ['ti:mi', 1], ['ti:x', 1]] as const) assert.equal(repeatOf(m, p, { dwg: 'dwg:' + at, pg: 0 }, rect(1, 1, 1, 1)), n, p + ' ' + at);
});

// ---- a project stored before: said on the room, put right by a click
const less = (s: Store) => repeatLess(model(s), 'ti:r');

test('a ceiling drawn once in a room × 3: a note that says so, and one step that repeats it; no figure moves before', () => {
  const s = store(lobby(3), ceil('c1', rect(0, 0, 6, 4), 'plan'), bh({ m: 3 }));
  const m = model(s);
  assert.deepEqual(less(s), { notes: ['c1 is counted once, the room 3 times'], ops: [['sh:c1', 'm', 3]] });
  // a note, no error: not among the room's flags, nor the warnings that turn it red
  assert.deepEqual([m.fin.qty.get('ti:r')!.flags, roomWarnings(m, 'ti:r')], [[], []]);
  assert.deepEqual([fin(s, 'floor'), fin(s, 'ti:c1'), fin(s, 'ceiling')], [72, 24, 48]);
  add(s, less(s).ops);
  assert.deepEqual([fin(s, 'floor'), fin(s, 'ti:c1'), fin(s, 'ceiling')], [72, 72, 0]);
  assert.deepEqual(less(s), { notes: [], ops: [] });
});

test('several: those counted alike in one line; a part of one; a floor area, not a miscellaneous item', () => {
  const s = store(lobby(4), ceil('c1', rect(0, 0, 3, 4), 'plan'), ceil('c2', rect(3, 0, 3, 4), 'rcp'), bh({ m: 2 }), flo('f1', rect(0, 0, 1, 1), 'plan', { m: 3 }), shape('sh:f1b', 'ti:f1', 'poly', rect(1, 0, 1, 1), 'plan', { m: 4 }), misc());
  assert.deepEqual(less(s).notes, ['b is counted twice, the room 4 times', 'c1 and c2 are counted once, the room 4 times', 'Part of f1 is counted 3 times, the room 4 times']);
  add(s, less(s).ops);
  assert.deepEqual(reps(s), { r: 4, c1: 4, c2: 4, b: 4, f1: 4, f1b: 4, mi: 1 });
  const many = store(lobby(2), ...['c1', 'c2', 'c3', 'c4', 'c5'].map((n, i) => ceil(n, rect(i, 0, 1, 4), 'plan')));
  assert.deepEqual(less(many).notes, ['c1, c2, c3 and 2 more are counted once, the room twice']);
});

test('no note: a room drawn once, one all alike, a ceiling repeated more often, one of full room area; of two outlines only the repeated one', () => {
  for (const s of [store(lobby(), ceil('c1', rect(0, 0, 6, 4), 'plan')), store(lobby(3), ceil('c1', rect(0, 0, 6, 4), 'plan', { m: 3 })), store(lobby(2), ceil('c1', rect(0, 0, 6, 4), 'plan', { m: 5 })), store(lobby(3)),
    store(lobby(3), flo('f1', rect(0, 0, 1, 1)), [['ti:f1', 'full', true]])]) assert.deepEqual(less(s), { notes: [], ops: [] });
  const two = store(lobby(), shape('sh:r2', 'ti:r', 'poly', rect(20, 0, 6, 4), 'plan', { m: 3 }), ceil('c1', rect(0, 0, 6, 4), 'plan'), ceil('c2', rect(20, 0, 6, 4), 'plan'), ceil('c3', rect(20, 0, 6, 4), 'rcp', { xo: 'sh:r2' }));
  assert.deepEqual(less(two), { notes: ['c2 and c3 are counted once, the room 3 times'], ops: [['sh:c2', 'm', 3], ['sh:c3', 'm', 3]] });
  assert.deepEqual(repeatLess(model(two), 'ti:c1'), { notes: [], ops: [] });
});
