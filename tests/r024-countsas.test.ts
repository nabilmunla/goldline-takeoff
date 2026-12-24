// 0.24.0, review A4: "Counts as" never moves a figure that is in use without asking. Which figures it would move, from what to
// what, is worked out before (areaheight.ts countsAsChange): here the same as after the change, on random projects too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, countsAs, type QtoModel } from '../src/engine/qto/model';
import { lineTotals } from '../src/engine/qto/additional';
import { areaMoves, countsAsChange, useWallAreaOps } from '../src/engine/qto/areaheight';

let stamp = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
const J = (v: unknown) => JSON.stringify(v);
type F = Record<string, string | number | boolean>;
const item = (id: string, kind: string, f: F = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const poly = (id: string, ti: string, x: number, y: number, w: number, h: number): Op[] => [[id, 'ti', ti], [id, 'dwg', 'd1'], [id, 'pg', 0], [id, 'k', 'poly'], [id, 'p', J([x, y, x + w, y, x + w, y + h, x, y + h])]];
const boq = (id: string, ref: string, desc: string, unit = 'm2'): Op[] => [['b:' + id, 'bt', 'item'], ['b:' + id, 'ref', ref], ['b:' + id, 'desc', desc], ['b:' + id, 'unit', unit], ['b:' + id, 'qty', 10]];
const link = (id: string, ti: string, to: string, q: string, f = 1): Op[] => [['lk:' + id, 'ti', ti], ['lk:' + id, 'to', to], ['lk:' + id, 'q', q], ['lk:' + id, 'f', f]];
const fl = (id: string, code: string, to: string): Op[] => [['fl:' + id, 'code', code], ['fl:' + id, 'unit', 'm²'], ['fl:' + id, 'g', '[]'], ['fl:' + id, 'to', to]];
const base: Op[] = [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1], ...boq('1', '2.1', 'Plaster'), ...boq('2', '2.2', 'Paint', 'sqft'), ...boq('3', '2.3', 'Screed', 'm3')];
const store = (...o: Op[][]) => add(new Store(), [...base, ...o.flat()]);
const model = (s: Store): QtoModel => buildQtoModel(s, null);
const r3 = (x: number) => Math.round(x * 1000) / 1000;

const opening = [...item('ti:o', 'area'), ...poly('sh:o', 'ti:o', 50, 50, 1, 1)];
const shaft = (f: F = {}, id = 's', x = 0) => [...item('ti:' + id, 'area', { ah: 3, ...f }), ...poly('sh:' + id, 'ti:' + id, x, 0, 3, 2)];

test('with an opening off it and a link by the plan area: asked, the line named, 5 → 29 (the reviewer’s 5 → 6 went in by itself)', () => {
  const s = store(shaft({ aq: 'area', ded: J(['ti:o']) }), opening, link('1', 'ti:s', 'b:1', 'area')), m = model(s);
  assert.equal(lineTotals(m).get('1'), 5);
  const c = countsAsChange(m, ['ti:s'], 'warea');
  assert.deepEqual(c.moves, [{ id: '1', name: '2.1 Plaster', unit: 'm2', was: 5, now: 29, boq: true }]);
  add(s, c.ops);
  assert.equal(lineTotals(model(s)).get('1'), 29);
  // and back: its link by the wall area gets the opening back
  assert.deepEqual(countsAsChange(model(s), ['ti:s'], 'area').moves.map((x) => [x.was, x.now]), [[29, 30]]);
});

test('nothing in use moves: no question, the links stay as they were made', () => {
  const m = model(store(shaft({ aq: 'area' }), link('1', 'ti:s', 'b:1', 'area')));
  assert.deepEqual(countsAsChange(m, ['ti:s'], 'warea'), { ops: [['ti:s', 'aq', null]], moves: [] });
  assert.deepEqual(countsAsChange(m, ['ti:s'], 'area'), { ops: [], moves: [] });
});

test('the plan area chosen for one line and the wall area for another: that choice stays', () => {
  const m = model(store(shaft({ aq: 'area', ded: J(['ti:o']) }), opening, link('1', 'ti:s', 'b:1', 'area'), link('2', 'ti:s', 'b:2', 'warea')));
  const c = countsAsChange(m, ['ti:s'], 'warea');
  assert.deepEqual(c.ops, [['ti:s', 'aq', null]]);
  assert.deepEqual(c.moves.map((x) => [x.id, r3(x.was), r3(x.now)]), [['1', 5, 6], ['2', r3(30 * 10.763910416709722), r3(29 * 10.763910416709722)]]);
});

test('a finish code’s link in Finalize, and a room’s wall: both ways', () => {
  const m = model(store(shaft({ aq: 'area', fcode: 'PT-01' }), fl('1', 'PT-01', 'b:1')));
  assert.deepEqual(countsAsChange(m, ['ti:s'], 'warea').moves.map((x) => [x.name, x.was, x.now]), [['2.1 Plaster', 6, 30]]);
  const room = [...item('ti:r', 'room', { wc: 'PT-01', hw: 3 }), ...poly('sh:r', 'ti:r', 0, 0, 10, 10)];
  const inRoom = shaft({ aq: 'area', rm: 'ti:r', rk: 'link', rcat: 'wall', rded: false, fcode: 'PT-02' });
  assert.deepEqual(countsAsChange(model(store(room, inRoom, fl('1', 'PT-02', 'b:1'))), ['ti:s'], 'warea').moves.map((x) => [x.id, x.was, x.now]), [['1', 6, 30]]);
  // not in the BOQ yet: the room's figure is named
  assert.deepEqual(countsAsChange(model(store(room, inRoom)), ['ti:s'], 'warea').moves.map((x) => [x.name, x.was, x.now, x.boq]), [['r: s', 6, 30, false]]);
  assert.deepEqual(countsAsChange(model(store(room, shaft({ rm: 'ti:r', rk: 'link', rcat: 'wall', rded: false, fcode: 'PT-02' }), fl('1', 'PT-02', 'b:1'))), ['ti:s'], 'area').moves.map((x) => [x.was, x.now]), [[30, 6]]);
});

test('several take-offs on one line: one figure, all of them in it; a take-off that counts so already is left alone', () => {
  const m = model(store(shaft({ aq: 'area', ded: J(['ti:o']) }), shaft({ aq: 'area', ded: J(['ti:o']) }, 't', 20), shaft({}, 'u', 40), opening, link('1', 'ti:s', 'b:1', 'area'), link('2', 'ti:t', 'b:1', 'area')));
  const c = countsAsChange(m, ['ti:s', 'ti:t', 'ti:u'], 'warea');
  assert.deepEqual(c.moves.map((x) => [x.id, x.was, x.now]), [['1', 10, 58]]);
  assert.ok(!c.ops.some(([e]) => e === 'ti:u'));
});

test('random projects: the figures named are the ones that move, by exactly that', () => {
  let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  let asked = 0;
  for (let i = 0; i < 400; i++) {
    const o: Op[][] = [opening, [['dm:x', 'desc', 'Temp'], ['dm:x', 'unit', 'm2']], [['dm:y', 'desc', 'Matched'], ['dm:y', 'unit', 'm2'], ['dm:y', 'map', '1']]];
    for (const r of ['r1', 'r2']) o.push([...item('ti:' + r, 'room', { wc: 'PT-0' + (1 + rnd(3)), fc: 'FT-01', cc: 'CL-01', hw: 3 }), ...poly('sh:' + r, 'ti:' + r, 0, 0, 5 + rnd(5), 4)]);
    const ids = ['s', 't', 'u'].slice(0, 1 + rnd(3));
    for (const [n, id] of ids.entries()) {
      const f: F = { d: 0.1, x: 1 + rnd(2), waste: rnd(2) * 5 };
      if (rnd(2)) f.aq = 'area';
      if (rnd(2)) f.ded = J(['ti:o']);
      if (rnd(2)) f.fcode = 'PT-0' + (1 + rnd(3));
      if (rnd(4) === 0) f.priv = true;
      if (rnd(2)) Object.assign(f, { rm: 'ti:r' + (1 + rnd(2)), rk: 'link', rcat: ['wall', 'wall', 'ceiling', 'floor'][rnd(4)], rded: rnd(2) === 0 });
      o.push(shaft(f, id, n * 9));
      for (let k = rnd(4); k > 0; k--) o.push(link(id + k, 'ti:' + id, ['b:1', 'b:2', 'b:3', 'dm:x', 'dm:y'][rnd(5)], ['area', 'warea', 'vol', 'perim'][rnd(4)], 1 + rnd(2)));
    }
    if (rnd(3)) o.push(fl('1', 'PT-01', ['b:1', 'dm:x'][rnd(2)]));
    if (rnd(3)) o.push(fl('2', 'PT-02', 'b:2'));
    const s = store(...o), m = model(s), all = ids.map((x) => 'ti:' + x), way = rnd(3);
    const c = way < 2 ? countsAsChange(m, all, way ? 'warea' : 'area') : (() => { const ops = all.flatMap((x) => useWallAreaOps(m, x)); return { ops, moves: areaMoves(m, ops) }; })();
    const after = model(add(s, c.ops)), was = lineTotals(m), now = lineTotals(after);
    const moved = [...new Set([...was.keys(), ...now.keys()])].filter((k) => Math.abs((now.get(k) ?? 0) - (was.get(k) ?? 0)) > 1e-6).sort();
    assert.deepEqual(c.moves.filter((x) => x.boq).map((x) => x.id).sort(), moved, `project ${i}`);
    for (const x of c.moves.filter((y) => y.boq)) assert.ok(Math.abs(x.now - (now.get(x.id) ?? 0)) < 1e-6 && Math.abs(x.was - (was.get(x.id) ?? 0)) < 1e-6, `project ${i}, ${x.id}: ${x.now} ${now.get(x.id)}`);
    if (way < 2) for (const id of all) assert.equal(countsAs(after.itemById.get(id)!), way ? 'warea' : 'area');
    if (moved.length) asked++;
  }
  assert.ok(asked > 100, String(asked));
});
