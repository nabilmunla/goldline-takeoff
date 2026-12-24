// v0.25 (tools part 3, M3): what the Structure total leaves out, and concrete without a steel ratio, named under the table and in
// its Excel. The totals do not move. The case is the audit's (tests/r025-c1 and c2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import { structGaps, structSummary, structSummaryRows, GAP_HEAD } from '../src/engine/qto/structsum';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { readXlsx } from '../src/engine/xlsx';
import { NO_FILTER } from '../src/engine/qto/showfilter';
import type { Op } from '../src/engine/types';

const S = scaleFromRatio(100), J = JSON.stringify;
let seq = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++seq).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return s; };
const model = (s: Store) => buildQtoModel(s, null);
const f = (id: string, o: Record<string, unknown>): Op[] => Object.entries(o).map(([k, v]) => [id, k, v] as Op);
const shape = (id: string, ti: string, k: string, p: number[], o: Record<string, unknown> = {}, dwg = 'd1') => f('sh:' + id, { ti: 'ti:' + ti, dwg, pg: 0, k, p: J(p.map((v) => v / S)), by: 'n', ...o });
const slab = (x: number) => [x, 0, x + 10, 0, x + 10, 7.5, x, 7.5];
const project = () => {
  const s = add(new Store(), [['pg:d1.0', 'sc', S], ...f('ct:1', { name: 'C1', w: 0.4, d: 0.6, r: 220 }), ...f('bt:1', { name: 'B1', w: 0.3, d: 0.6, r: 150 }), ...f('bt:2', { name: 'B2', w: 0.2, d: 0.8 })]);
  add(s, [...f('ti:c', { kind: 'count', name: 'Columns 1', sk: 'col', bt: 'ct:1' }), ...[0, 1, 2, 3, 4, 5, 6].flatMap((i) => shape('c' + i, 'c', 'pt', [i, 20]))]);
  add(s, [...f('ti:b', { kind: 'beam', name: 'Beam 1' }), ...shape('b', 'b', 'line', [0, 30, 5, 30, 10, 30], { sg: J(['bt:1', 'bt:2']) })]);
  add(s, [...f('ti:s', { kind: 'area', name: 'Slab 1', sk: 'slab' }), ...shape('s', 's', 'poly', slab(0))]);
  add(s, [...f('ti:t', { kind: 'area', name: 'Stair 1', sk: 'stair' }), ...shape('t', 't', 'poly', [0, 40, 3, 40, 3, 41.2, 0, 41.2])]);
  return s;
};
const say = (l: { name: string; text: string }[]) => l.map((g) => `${g.name} (${g.text})`);

test('what gives no concrete is named with how much of it and why; B2 has no steel ratio', () => {
  const m = model(project()), g = structGaps(m);
  assert.deepEqual(say(g.out).sort(), ['Columns 1 (7 nr, no height)', 'Slab 1 (75.00 m², no thickness)', 'Stair 1 (a flight or landing with sizes missing)']);
  assert.deepEqual(say(g.noSteel), ['Beam 1 (B2 0.80 m³)']);
  assert.deepEqual(g.out.map((x) => x.ti).sort(), ['ti:c', 'ti:s', 'ti:t'], 'each goes to its take-off');
});

test('the totals stay as they were, and the names are in the Excel under them', () => {
  const m = model(project()), s = structSummary(m, 'struct');
  assert.ok(Math.abs(s.total.qty.vol! - 1.7) < 1e-9 && Math.abs(s.total.qty.kg! - 135) < 1e-9);
  const rows = structSummaryRows(s, 'struct', structGaps(m)), was = structSummaryRows(s, 'struct');
  assert.deepEqual(rows.slice(0, was.length), was);
  const back = [...readXlsx(writeXlsx([{ name: 'Structure', rows }])).sheet('Structure').rows.values()].map((r) => String(r[1]?.v ?? '')).join('\n');
  for (const t of [GAP_HEAD.out, 'Columns 1 (7 nr, no height)', 'Slab 1 (75.00 m², no thickness)', 'Stair 1 (', GAP_HEAD.noSteel, 'Beam 1 (B2 0.80 m³)']) assert.ok(back.includes(t), t + ' is not in the file:\n' + back);
});

test('filled in: named no more. A steel ratio of 0, typed, means none', () => {
  const s = project();
  add(s, [['ti:c', 'h', 4], ['ti:s', 'd', 0.25], ['ti:s', 'sr', 0], ['bt:2', 'r', 0], ...f('ti:t', { d: 0.15, tr: 0.3, ri: 0.15, ow: 1.2, sr: 100 })]);
  assert.deepEqual(structGaps(model(s)), { out: [], noSteel: [] });
  // of two slabs one has no ratio of its own: only its concrete
  add(s, [['ti:s', 'sr', null], ...shape('s2', 's', 'poly', slab(20), { xr: 100 })]);
  assert.deepEqual(say(structGaps(model(s)).noSteel), ['Slab 1 (18.75 m³)']);
});

test('no type, no scale, a wall without a height, a column with its own; two of one name by their heading', () => {
  const s = project();
  add(s, [['sh:c0', 'xh', 3], ['sh:c1', 'xh', 3], ...shape('b2', 'b', 'line', [0, 50, 4, 50]), ...f('ti:w', { kind: 'wall', name: 'Core', sk: 'shear' }), ...shape('w', 'w', 'line', [0, 60, 6, 60]), ...shape('s3', 's', 'poly', slab(0), {}, 'd9')]);
  add(s, [...f('wt:1', { name: 'CW1', w: 0.25 }), ['ti:w', 'bt', 'wt:1']]);

  assert.deepEqual(say(structGaps(model(s)).out).sort(), ['Beam 1 (4.00 m, no type or size)', 'Columns 1 (5 nr, no height)', 'Core (6.00 m, no height)', 'Slab 1 (1 drawn on a sheet with no scale; 75.00 m², no thickness)', 'Stair 1 (a flight or landing with sizes missing)']);
  assert.deepEqual(structGaps(model(s), { q: 'beam' }).out.map((x) => x.name), ['Beam 1'], 'of what is shown only');
  assert.equal(structGaps(model(s), { show: { ...NO_FILTER, people: new Set(['somebody']) } }).out.length, 0);
  add(s, [...f('hd:1', { name: 'GF' }), ...f('ti:s4', { kind: 'area', name: 'Slab 1', sk: 'slab', par: 'hd:1' }), ...shape('s4', 's4', 'poly', slab(40))]);
  assert.ok(say(structGaps(model(s)).out).includes('GF › Slab 1 (75.00 m², no thickness)'));
});
