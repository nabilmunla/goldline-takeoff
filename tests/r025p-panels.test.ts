// v0.25.0 the standard tools, the part in the panels and dialogs (docs/r025/TOOLS-1-STANDARD.md): M2, M3, M4, M5, S1, S2, S7, S12
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, itemQty, type QtoModel } from '../src/engine/qto/model';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import { pageScaleOps } from '../src/engine/qto/pagescale';
import { newRegionOps, regionScaleOps, scaleOnSheet, shapesChangedBy } from '../src/engine/qto/scalechange';
import { scaleRows } from '../src/ui/takeoff/ScaleField';
import { namedAfter, tagName, takesMarks } from '../src/ui/takeoff/tagtarget';
import { moveRefusal, moveTargets } from '../src/ui/takeoff/movefits';
import { copyScaleOf, copyScaleSaid } from '../src/ui/takeoff/copyscale';
import { cutGross, cutLeftIn } from '../src/ui/takeoff/cutouts';
import { IDLE, leaveBox, readSize, sizeText } from '../src/ui/takeoff/SizeBox';

let stamp = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
type F = Record<string, string | number | boolean>;
const item = (id: string, kind: string, f: F = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: string, p: number[], f: F = {}): Op[] => [[id, 'ti', ti], [id, 'dwg', 'd1'], [id, 'pg', 0], [id, 'k', k], [id, 'p', JSON.stringify(p)], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
const S100 = scaleFromRatio(100), S20 = scaleFromRatio(20), S50 = scaleFromRatio(50);
const M = 1 / S100; // sheet points to a metre at 1:100

/** a sheet at 1:100 with a room of 8 × 5 m, a detail in a viewport of 1:20 beside it, a second sheet at 1:50 and a third with no scale */
const job = (more: Op[] = []) => add(new Store(), [
  ['dwg:d1', 'name', 'A-101.pdf'], ['dwg:d2', 'name', 'A-102.pdf'], ['dwg:d3', 'name', 'A-103.pdf'],
  ['pg:d1.0', 'sc', S100], ['pg:d1.0', 'scl', '1:100'], ['pg:d2.0', 'sc', S50], ['pg:d2.0', 'scl', '1:50'],
  ['sr:v', 'dwg', 'd1'], ['sr:v', 'pg', 0], ['sr:v', 'r', JSON.stringify([500, 0, 800, 300])], ['sr:v', 'sc', S20], ['sr:v', 'scl', '1:20'],
  ...item('ti:room', 'area'), ...shape('sh:room', 'ti:room', 'poly', [0, 0, 8 * M, 0, 8 * M, 5 * M, 0, 5 * M]),
  ...item('ti:det', 'area'), ...shape('sh:det', 'ti:det', 'poly', [600, 100, 700, 100, 700, 200, 600, 200]),
  ...more,
]);
const area = (m: QtoModel, id: string) => m.qty.get(id)!.area;

test('M2: a viewport takes a scale of its own; the room outside keeps its 40.00 m²', () => {
  const s = job(), m = buildQtoModel(s), v = m.regions[0];
  near(area(m, 'ti:room'), 40);
  const r = regionScaleOps(v, { sc: S50, label: '1:50' });
  assert.equal(r.text, '1:50');
  assert.equal(shapesChangedBy(m, r.ops), 1);
  const m2 = buildQtoModel(add(s, r.ops));
  near(area(m2, 'ti:room'), 40);
  near(area(m2, 'ti:det'), area(m, 'ti:det') * 6.25);
});
test('M2: across or up-down only: the other direction stays, and the same both ways is one scale', () => {
  const s = job(), v = buildQtoModel(s).regions[0];
  const x = regionScaleOps(v, { sc: S50, label: '1:50', dir: 'x' });
  assert.equal(x.text, 'X 1:50 · Y 1:20'); assert.equal(x.xy, true);
  const v2 = buildQtoModel(add(s, x.ops)).regions[0];
  near(v2.sc, S50); near(v2.scy!, S20);
  const y = regionScaleOps(v2, { sc: S50, label: '1:50', dir: 'y' });
  assert.equal(y.text, '1:50'); assert.equal(y.xy, false);
  assert.equal(buildQtoModel(add(s, y.ops)).regions[0].scy, null);
});
test('M2, S7: only shapes whose figure changes are asked about', () => {
  const m = buildQtoModel(job([...item('ti:n', 'count'), ...shape('sh:n', 'ti:n', 'pt', [10, 10])]));
  const page = (sc: number, label: string, dwg = 'd1') => pageScaleOps(m, { targets: [{ dwg, pg: 0 }], sc, label }).ops;
  assert.equal(shapesChangedBy(m, page(S20, '1:20')), 1, 'the room: the detail has its own scale, a count none');
  assert.equal(shapesChangedBy(m, page(S100, '1:100')), 0, 'the same scale again');
  assert.equal(shapesChangedBy(m, page(S100, '1:100', 'd3')), 0, 'a sheet with no scale');
  const box = (x0: number, y0: number, x1: number, y1: number) => newRegionOps({ x0, y0, x1, y1 }, { dwg: 'd1', pg: 0 }, S20, '1:20', null);
  assert.equal(shapesChangedBy(m, box(0, 0, 8 * M, 5 * M)), 1, 'a viewport over the room');
  assert.equal(shapesChangedBy(m, box(0, 0, 2 * M, 2 * M)), 0, 'over its corner: its middle is outside');
});
test('R2: the scales read from the sheet come first in the list, each scale once', () => {
  const l = scaleRows([100, 75, 100, 30]);
  assert.deepEqual(l.slice(0, 3), [{ r: 100, sheet: true }, { r: 75, sheet: true }, { r: 30, sheet: true }]);
  assert.equal(new Set(l.map((x) => x.r)).size, l.length);
  for (const r of [5, 10, 20, 25, 50, 200, 500, 1000]) assert.ok(l.some((x) => x.r === r && !x.sheet), '1:' + r);
});

test('M3: a tag goes into the take-off with its own name, not into the one measured into', () => {
  const m = buildQtoModel(job([...item('ti:D01', 'count'), ...item('ti:D-02', 'count'), ...item('ti:Doors', 'count', { dc: true }), ...item('ti:C1', 'count', { sk: 'col' })]));
  const it = (id: string) => m.itemById.get(id)!;
  assert.equal(namedAfter(m.items, 'D03', it('ti:D01')), null, 'a new one');
  assert.equal(namedAfter(m.items, 'D02', it('ti:D01'))!.id, 'ti:D-02');
  assert.equal(namedAfter(m.items, 'D01', it('ti:D01'))!.id, 'ti:D01');
  assert.equal(namedAfter(m.items, 'C1', it('ti:C1')), null, 'never into columns');
  assert.equal(namedAfter(m.items, 'Doors', it('ti:Doors')), null, 'nor into the door counter');
  assert.deepEqual([it('ti:D01'), it('ti:Doors'), it('ti:C1'), it('ti:room'), null].map(takesMarks), [true, false, false, false, false]);
  assert.equal(tagName([{ text: 'D 02' }, { text: 'D-02' }], 'd02'), 'D02');
  assert.equal(tagName([{ text: 'D01' }, { text: 'D02' }], 'D'), 'D');
});

const sq = (a: number): string => JSON.stringify([[M, M, (1 + a) * M, M, (1 + a) * M, (1 + a) * M, M, (1 + a) * M]]);
test('M4, S12: what the cut-outs took off, and the small ones left in', () => {
  const s = job([['ti:room', 'dmin', 1], ['sh:room', 'holes', sq(0.9)]]);
  let m = buildQtoModel(s), q = m.qty.get('ti:room')!;
  near(q.area, 40); assert.equal(q.nCutKept, 1); near(q.cutKept, 0.81); assert.equal(q.cutOff, 0);
  m = buildQtoModel(add(s, [['ti:room', 'dmin', null]])); q = m.qty.get('ti:room')!;
  near(q.area, 39.19); assert.equal(q.nCutKept, 0); near(q.cutOff, 0.81); near(cutGross(m.itemById.get('ti:room')!, q), 40);
  // times, waste and a figure counted as wall area
  m = buildQtoModel(add(s, [['ti:room', 'x', 2], ['ti:room', 'waste', 10], ['ti:room', 'ah', 3]]));
  near(cutGross(m.itemById.get('ti:room')!, itemQty(m, m.itemById.get('ti:room')!)), 80);
});
test('M4: said at once, with the figure and the reason; nothing when it is taken off', () => {
  const s = job([['ti:room', 'dmin', 1]]);
  const cut = (a: number) => (JSON.parse(sq(a))[0] as number[]).reduce<[number, number][]>((l, v, i, all) => (i % 2 ? l : [...l, [v, all[i + 1]]]), []);
  let m = buildQtoModel(s);
  assert.equal(cutLeftIn(m, m.shapes.find((x) => x.id === 'sh:room')!, cut(0.9)), '0.81 m²: left in, because openings up to 1 m² are left in (Deductions)');
  assert.equal(cutLeftIn(m, m.shapes.find((x) => x.id === 'sh:room')!, cut(1.5)), '');
  m = buildQtoModel(add(s, [['ti:room', 'dmin', null]]));
  assert.equal(cutLeftIn(m, m.shapes.find((x) => x.id === 'sh:room')!, cut(0.9)), '');
});

test('M5: a size box reads what the drawing reads, and shows metres', () => {
  for (const t of ['200', '200mm', '0.2', '20cm', '0,2', ' 200 mm ']) assert.equal(readSize(t), 0.2, t);
  assert.equal(readSize('3600'), 3.6); assert.equal(readSize('3.6m'), 3.6); assert.equal(readSize('12'), 12);
  assert.equal(readSize('120m'), 120);
  assert.equal(readSize(''), null);
  for (const t of ['abc', '0', '-2', '3 m 20']) assert.equal(readSize(t), undefined, t);
  assert.equal(readSize('0', true), 0); assert.equal(readSize('0.00', true), 0); assert.equal(readSize('-1', true), undefined);
});
test('M5: what cannot be read stays and saves nothing; a saved figure is not read again by itself', () => {
  assert.deepEqual(leaveBox({ text: '20 bricks', bad: false }, 0.2, true, false), { next: { text: '20 bricks', bad: true } });
  assert.deepEqual(leaveBox({ text: '200', bad: false }, null, true, false), { save: 0.2, next: IDLE });
  assert.deepEqual(leaveBox({ text: '', bad: false }, 0.2, true, false), { save: null, next: IDLE });
  assert.deepEqual(leaveBox(IDLE, 3600, true, false), { next: IDLE }, 'left without typing');
  assert.equal(sizeText(3600), '3600.0'); assert.equal(sizeText(0.2), '0.2'); assert.equal(sizeText(null), '');
  for (const n of [0.2, 12, 100, 120, 3600, 150.5]) assert.equal(readSize(sizeText(n)), n, 'what is shown reads back as itself');
  // Times, waste and the like stay plain numbers: put back when they are none
  assert.deepEqual(leaveBox({ text: '120', bad: false }, 1, false, false), { save: 120, next: IDLE });
  assert.deepEqual(leaveBox({ text: 'abc', bad: false }, 1, false, false), { next: IDLE });
});

test('S1: every take-off offered is one that takes them', () => {
  const m = buildQtoModel(job([
    ...item('ti:a2', 'area'), ...item('ti:l', 'line'), ...item('ti:l2', 'line'), ...item('ti:w', 'wall'), ...item('ti:n', 'count'), ...item('ti:r1', 'room'), ...item('ti:r2', 'room'),
    ...shape('sh:l', 'ti:l', 'line', [0, 0, 100, 0]), ...shape('sh:r', 'ti:r1', 'poly', [0, 0, 100, 0, 100, 100]),
  ]));
  const to = (...ids: string[]) => { const l = m.shapes.filter((x) => ids.includes(x.id)); const t = moveTargets(m, l); for (const x of t) assert.equal(moveRefusal(m, l, x), null); return t.map((x) => x.id).sort(); };
  assert.deepEqual(to('sh:l'), ['ti:l2', 'ti:w'], 'a length: no rooms');
  assert.deepEqual(to('sh:room'), ['ti:a2', 'ti:det', 'ti:r1', 'ti:r2'], 'an area: areas and rooms');
  assert.deepEqual(to('sh:r'), ['ti:r2'], 'a room’s outline: rooms only');
  assert.deepEqual(to('sh:r', 'sh:room'), ['ti:r1', 'ti:r2']);
  assert.deepEqual(to('sh:l', 'sh:room'), []);
});

test('S2: each sheet’s scale for a copy, and said again after it', () => {
  const m = buildQtoModel(job([...item('ti:n', 'count'), ...shape('sh:n', 'ti:n', 'pt', [10, 10])]));
  const sh = (id: string) => m.shapes.filter((x) => x.id === id);
  const at = (dwg: string) => ({ dwg, pg: 0 });
  assert.deepEqual(copyScaleOf(m, sh('sh:room'), at('d2')), { text: '1:50', is: 'differs' });
  assert.deepEqual(copyScaleOf(m, sh('sh:room'), at('d3')), { text: 'no scale', is: 'none' });
  assert.deepEqual(copyScaleOf(m, sh('sh:room'), at('d1')), { text: '1:100', is: 'same' });
  assert.equal(scaleOnSheet(m, sh('sh:n'), at('d3')), 'same', 'a count needs no scale');
  assert.equal(copyScaleSaid([{ text: '1:50', is: 'differs' }, { text: 'no scale', is: 'none' }, { text: '1:100', is: 'same' }]),
    ' 1 sheet has another scale (1:50): the quantities differ there. 1 sheet has no scale yet: no quantity there until it is set.');
  assert.equal(copyScaleSaid([{ text: '1:100', is: 'same' }]), '');
});
