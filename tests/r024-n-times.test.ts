// 0.24.0, real drawings A1: a wall's Times is not in the door schedule's count (it also means both faces of a wall). The wall says so, and
// one change turns Times into the shapes' repeat, which the schedule counts: the wall's own figures stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { wallTimes } from '../src/engine/qto/doorcount';
import { ownership } from '../src/engine/qto/owners';

let stamp = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'asha', a: 'asha', t: 0, o: ops }); return s; };
const of = (id: string, f: Record<string, string | number | boolean>): Op[] => Object.entries(f).map(([k, v]) => [id, k, v] as Op);
const wall = (f: Record<string, string | number | boolean> = {}) => of('ti:w', { kind: 'wall', name: 'Sample wall', ord: 'a0', h: 3, d: 0.2, x: 3, ...f });
const line = (id: string, y: number, f: Record<string, string | number | boolean> = {}) => of('sh:' + id, { ti: 'ti:w', dwg: 'dwg:p', pg: 0, k: 'line', p: JSON.stringify([0, y, 10, y]), by: 'asha', ...f });
const door = (id: string, on: string, x: number, y: number, f: Record<string, string | number | boolean> = {}) => of('op:' + id, { sh: 'sh:' + on, k: 'door', door: 'ds:1', tag: 'D01', x, y, ...f });
const base: Op[] = [['dwg:p', 'name', 'A-101.pdf'], ['pg:dwg:p.0', 'sc', 1], ...of('ds:1', { tag: 'D01', sw: 1, sh: 2, cw: 0.9, ch: 2, ord: 'a0' })];
const model = (...o: Op[][]) => { const s = add(new Store(), [...base, ...o.flat()]); return { s, m: buildQtoModel(s, null) }; };
const figures = (m: QtoModel) => { const { byTag, ...q } = m.qty.get('ti:w')!; const r = (v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);
  return [Object.fromEntries(Object.entries(q).map(([k, v]) => [k, r(v)])), [...byTag].map(([k, e]) => [k, Object.fromEntries(Object.entries(e).map(([a, v]) => [a, r(v)]))])]; };
const turned = (what: string, was: number, now: number, ...o: Op[][]) => {
  const { s, m } = model(...o);
  assert.equal(m.doorCount.get('ds:1'), was, what + ': the schedule is as it was');
  const t = wallTimes(m, m.itemById.get('ti:w')!)!;
  assert.equal(t.doors, was, what);
  assert.ok(t.repeat, what + ': can be turned');
  const before = figures(m);
  add(s, t.repeat!);
  const after = buildQtoModel(s, null);
  assert.deepEqual(figures(after), before, what + ": the wall's own figures");
  assert.equal(after.doorCount.get('ds:1'), now, what + ': the schedule');
  assert.equal(after.itemById.get('ti:w')!.x, 1);
  assert.equal(wallTimes(after, after.itemById.get('ti:w')!), null, what + ': nothing left to say');
  return after;
};

test('blockwork, a wall finish, concrete: the same figures, the door three times in the schedule', () => {
  turned('blockwork', 1, 3, wall(), line('a', 0), door('1', 'a', 5, 0));
  turned('plaster with waste', 1, 3, wall({ waste: 5, dmin: 1, d: 0 }), line('a', 0), door('1', 'a', 5, 0));
  turned('shear wall', 1, 3, wall({ sk: 'sw', sr: 120 }), line('a', 0), line('b', 5, { xh: 4 }), door('1', 'a', 5, 0));
  turned('retaining wall', 1, 3, wall({ sk: 'rw', sr: 90, wsd: true, wvh: 2, wfc: 2, wb: true }), line('a', 0), door('1', 'a', 5, 0));
});

test('repeats that are mixed or halves are multiplied each for itself', () => {
  const m = turned('mixed', 4.5, 13.5, wall(), line('a', 0), line('b', 5, { m: 3 }), line('c', 9, { m: 0.5 }), door('1', 'a', 5, 0), door('2', 'b', 5, 5), door('3', 'c', 5, 9));
  assert.deepEqual(m.shapes.map((s) => s.m), [3, 9, 1.5]);
  assert.deepEqual(turned('tenths', 0.1, 0.3, wall(), line('a', 0, { m: 0.1 }), door('1', 'a', 5, 0)).shapes.map((s) => s.m), [0.3]);
});

test('nothing is said where Times and the schedule agree, or where the wall is not in the schedule', () => {
  const said = (...o: Op[][]) => { const { m } = model(...o); return wallTimes(m, m.itemById.get('ti:w')!); };
  assert.equal(said(wall({ x: 1 }), line('a', 0), door('1', 'a', 5, 0)), null);
  assert.equal(said(wall(), line('a', 0)), null);
  assert.equal(said(wall({ kind: 'line' }), line('a', 0), door('1', 'a', 5, 0)), null, 'doors on a plain length are not in the schedule');
  assert.equal(said(wall({ priv: true, by: 'asha' }), line('a', 0), door('1', 'a', 5, 0)), null, 'a scratch wall is not in it');
  assert.equal(said(wall(), line('a', 0), of('op:1', { sh: 'sh:a', k: 'open', w: 1, h: 1, x: 5, y: 0 })), null, 'an opening is not in it');
});

test('no button where it would not be the same: a broken Times, openings measured in another take-off', () => {
  const ops = (...o: Op[][]) => { const { m } = model(...o); const t = wallTimes(m, m.itemById.get('ti:w')!)!; assert.equal(t.doors, 1); return t.repeat; };
  assert.equal(ops(wall({ x: 1.5 }), line('a', 0), door('1', 'a', 5, 0)), null);
  // the windows come off once for each of the wall's Times, whatever its shapes' repeat
  const windows = [...of('ti:win', { kind: 'count', name: 'Windows', ord: 'a1', ow: 1, oh: 1 }), ...of('sh:win', { ti: 'ti:win', dwg: 'dwg:p', pg: 0, k: 'pt', p: '[3,3]' })];
  assert.equal(ops(wall({ ded: '["ti:win"]', 'dd:ti:win': true }), line('a', 0), door('1', 'a', 5, 0), windows), null);
  assert.ok(ops(wall({ ded: '["ti:gone"]', 'dd:ti:gone': true }), line('a', 0), door('1', 'a', 5, 0)), 'a deleted take-off takes nothing off');
});

test("somebody else's shapes on the wall: only who may change them", () => {
  const { m } = model(wall(), line('a', 0), line('b', 5, { by: 'bilal' }), door('1', 'a', 5, 0));
  const ops = wallTimes(m, m.itemById.get('ti:w')!)!.repeat!;
  assert.deepEqual(ownership(m, ops, 'asha', false).locked.map((s) => s.id), ['sh:b']);
  assert.deepEqual(ownership(m, ops, 'asha', true).ops, [['sh:b', 'co:asha', true]]);
});
