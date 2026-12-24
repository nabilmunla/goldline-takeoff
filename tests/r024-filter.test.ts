// 0.24.0, items 3 and 5: "Show on drawing" as one filter for the drawing, the list, the BOQ tab and Finalize (People, What,
// Show only this, Headings), and "is everything covered?". For the screen only: no link, copy or export may see it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { summarize, summarizeByType } from '../src/engine/qto/finishes';
import { lineTotals } from '../src/engine/qto/additional';
import { exportQto } from '../src/engine/qto/export';
import { splitTargets } from '../src/engine/qto/peoplesplit';
import { structSummary } from '../src/engine/qto/structsum';
import { NO_FILTER, WHAT_KEYS, shapeShown, shownAtoms, shownFinish, shownQty, shownTarget, type ShowFilter, type WhatKey } from '../src/engine/qto/showfilter';
import { coverageOf } from '../src/engine/qto/coverage';
import { targetsFromMirror } from '../src/engine/boqfill';

let stamp = 0;
const model = (ops: Op[]): QtoModel => { const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return buildQtoModel(s, null); };
const J = JSON.stringify;
const F = (f: Partial<ShowFilter>): ShowFilter => ({ ...NO_FILTER, ...f });
const what = (...k: WhatKey[]) => F({ what: new Set(k) });
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const shape = (id: string, ti: string, k: string, p: number[], f: Record<string, string | number> = {}): Op[] => Object.entries({ ti, dwg: 'd1', pg: 0, k, p: J(p), ...f }).map(([a, v]) => [id, a, v] as Op);
const SHEETS: Op[] = [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1], ['dwg:d2', 'name', 'A-201.pdf'], ['pg:d2.0', 'sc', 1]];

/** (1 point = 1 m) a room 6 × 4 that Sara outlined with half of it and Ahmed the other; his false ceiling 3 × 4; walls under a heading */
const job = () => model([...SHEETS,
  ['hd:a', 'name', 'Ground'],
  ...item('ti:room', 'room', { owner: 'sara', cs: true, rmh: 3, fc: 'FT-01', wc: 'PT-01', kc: 'SK-01', cc: 'PT-05', hs: 0.1 }),
  ...shape('sh:r1', 'ti:room', 'poly', box(0, 0, 6, 4), { by: 'sara' }), ...shape('sh:r2', 'ti:room', 'poly', box(10, 0, 3, 4), { by: 'ahmed' }),
  ...item('ti:ceil', 'area', { owner: 'ahmed', rm: 'ti:room', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }), ...shape('sh:c', 'ti:ceil', 'poly', box(0, 0, 3, 4), { by: 'ahmed' }),
  ...item('ti:bh', 'len', { owner: 'omar', rm: 'ti:room', rk: 'add', rcat: 'ceiling', ak: 'bh', fcode: 'BH-01', bh: 2.4 }), ...shape('sh:b', 'ti:bh', 'line', [3, 0, 3, 4], { by: 'omar' }),
  ...item('ti:wall', 'wall', { owner: 'ahmed', h: 3 }), ...shape('sh:w1', 'ti:wall', 'line', [0, 9, 10, 9], { by: 'ahmed' }), ...shape('sh:w2', 'ti:wall', 'line', [0, 12, 5, 12], { by: 'sara' }),
  ...item('ti:old', 'area', { fcode: 'PT-09' }), ...shape('sh:o', 'ti:old', 'poly', box(20, 0, 2, 2)),
  ['b:l1', 'bt', 'item'], ['b:l1', 'desc', 'Block wall'], ['b:l1', 'unit', 'm2'], ['b:l1', 'qty', 40], ['lk:1', 'ti', 'ti:wall'], ['lk:1', 'to', 'b:l1'], ['lk:1', 'q', 'area'],
  ['fl:1', 'code', 'FT-01'], ['fl:1', 'to', 'b:l2'], ['b:l2', 'bt', 'item'], ['b:l2', 'desc', 'Tiles'], ['b:l2', 'unit', 'm2'],
]);
const ids = (m: QtoModel, f: ShowFilter) => m.shapes.filter((s) => shapeShown(m, s, f)).map((s) => s.id.slice(3)).sort().join(' ');

test('people: the shares of who is ticked, and of nobody known; together they are the figure', () => {
  const m = job(), P = (...u: string[]) => F({ people: new Set(u) });
  assert.deepEqual(shownQty(m, 'ti:wall', 'area', P('ahmed')), { shown: 30, all: 45 });
  assert.deepEqual(shownQty(m, 'ti:wall', 'area', P('ahmed', 'sara')), { shown: 45, all: 45 });
  assert.deepEqual(shownQty(m, 'ti:old', 'area', P('omar')), { shown: 4, all: 4 });
  assert.deepEqual(shownFinish(m, 'ti:room', 'floor', P('sara')), { shown: 24, all: 36 });
  assert.deepEqual(shownFinish(m, 'ti:room', 'ti:ceil', P('sara')), { shown: 0, all: 12 });
  assert.deepEqual(shownTarget(m, 'l1', P('sara')), { shown: 15, all: 45 });
  assert.deepEqual(shownTarget(m, 'l1', { people: null }), { shown: 45, all: 45 });
  assert.deepEqual(shownTarget(m, 'nothing', P('sara')), { shown: 0, all: 0 });
  assert.equal(ids(m, P('sara')), 'o r1 w2');
  // every atom, every person alone: the shares come to the whole
  const alone = ['sara', 'ahmed', 'omar'].map((u) => new Map(shownAtoms(m, P(u)).map((x) => [x.atom.id, x.qty])));
  for (const a of m.fin.atoms) if (a.id !== 'ti:old') assert.ok(Math.abs(alone.reduce((t, x) => t + (x.get(a.id) ?? 0), 0) - a.qty) < 1e-9, a.id);
  assert.equal(shownAtoms(m, P('omar')).some((x) => x.atom.id === 'ti:room/floor'), false, 'nothing of his: left out');
  assert.equal(shownAtoms(m, P('omar'))[0].atom, m.fin.atomById.get(shownAtoms(m, P('omar'))[0].atom.id), "m.fin's own");
});

test('what: only floors, only false ceilings, only blockwork...; a room\'s outline gives way to what is painted', () => {
  const m = job();
  assert.equal(ids(m, what('ceiling')), 'c');
  assert.equal(ids(m, what('bulkhead')), 'b');
  assert.equal(ids(m, what('block')), 'w1 w2');
  assert.equal(ids(m, what('floor')), '', 'floors have no shapes: coverage paints them');
  assert.equal(ids(m, NO_FILTER), 'b c o r1 r2 w1 w2');
  assert.deepEqual(shownAtoms(m, what('floor')).map((x) => x.atom.id), ['ti:room/floor']);
  assert.deepEqual(shownAtoms(m, what('soffit')).map((x) => [x.atom.id, x.qty]), [['ti:room/ceiling', 24]]);
  assert.equal(shownQty(m, 'ti:room', 'area', what('floor')).shown, 36);
  assert.equal(shownQty(m, 'ti:room', 'area', what('wp')).shown, 0);
  assert.equal(shownQty(m, 'ti:wall', 'area', what('floor')).shown, 0);
  assert.equal(shownTarget(m, 'l1', what('floor')).shown, 45, 'the BOQ tab: people only');
  // all kinds one by one: every atom exactly once
  const n = WHAT_KEYS.flatMap((k) => shownAtoms(m, what(k)).map((x) => x.atom.id));
  assert.deepEqual(n.sort(), m.fin.atoms.map((a) => a.id).sort());
});

test('show only this, and headings (a part goes with its room); the parts of the filter together', () => {
  const m = model([...SHEETS, ['hd:a', 'name', 'Ground'], ['hd:b', 'name', 'Rooms'], ['hd:b', 'par', 'hd:a'],
    ...item('ti:room', 'room', { par: 'hd:b', fc: 'FT-01', cs: true, rmh: 3, cc: 'PT-05' }), ...shape('sh:r', 'ti:room', 'poly', box(0, 0, 6, 4)),
    ...item('ti:ceil', 'area', { rm: 'ti:room', rk: 'add', rcat: 'ceiling', fcode: 'GB-01' }), ...shape('sh:c', 'ti:ceil', 'poly', box(0, 0, 3, 4)),
    ...item('ti:wall', 'wall', { h: 3, par: 'hd:a' }), ...shape('sh:w', 'ti:wall', 'line', [0, 9, 10, 9]), ...item('ti:free', 'area'), ...shape('sh:f', 'ti:free', 'poly', box(9, 0, 1, 1))]);
  const O = (...x: string[]) => F({ only: new Set(x) });
  assert.ok(m.headingById.size >= 2);
  assert.equal(ids(m, O('ti:room')), 'c r');
  assert.equal(ids(m, O('ti:ceil')), 'c r', 'with the outline it lies in');
  assert.equal(ids(m, O('ti:room/floor')), 'r');
  assert.equal(shownFinish(m, 'ti:room', 'ceiling', O('ti:room/floor')).shown, 0);
  assert.equal(shownFinish(m, 'ti:room', 'floor', O('ti:room/floor')).shown, 24);
  assert.deepEqual(shownAtoms(m, O('ti:ceil')).map((x) => x.atom.id), ['ti:room/ti:ceil']);
  const H = (...h: string[]) => F({ heads: h });
  assert.equal(ids(m, H('hd:b')), 'c r');
  assert.equal(ids(m, H('hd:a')), 'c r w', 'and everything under it');
  assert.equal(ids(m, H('')), 'f');
  assert.equal(ids(m, H('', 'hd:b')), 'c f r');
  assert.deepEqual(shownAtoms(m, H('')).map((x) => x.atom.id), []);
  assert.equal(ids(m, F({ heads: ['hd:a'], what: new Set(['ceiling', 'block']), only: new Set(['ti:wall', 'ti:free']) })), 'w');
});

test('SCREEN ONLY: with everything on, the model, links, filled copy and Export are what they were', () => {
  const m = job(), when = new Date(0), some: ShowFilter = { people: new Set(['sara']), what: new Set(['floor', 'block']), only: new Set(['ti:room']), heads: [''] };
  const all = (x: QtoModel) => J([[...x.qty], x.links, [...x.targets], [...x.boqQty].map(([k, v]) => [k, v.total]), x.fin.atoms, [...x.fin.linkById], summarize(x, ['room']), summarizeByType(x), [...lineTotals(x)], [...splitTargets(x)].map(([k, v]) => [k, [...v]]),
    targetsFromMirror(x.boqById.values(), x.boqImports, lineTotals(x), splitTargets(x))], (_k, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v));
  const before = all(m), file = exportQto(m, { project: 'P', by: 'n', when });
  for (const f of [some, ...WHAT_KEYS.map((k) => what(k))]) {
    m.shapes.forEach((s) => shapeShown(m, s, f)); m.items.forEach((i) => shownQty(m, i.id, 'area', f)); shownAtoms(m, f); shownTarget(m, 'l1', f); coverageOf(m, 'd1', 0, f);
    for (const x of m.fin.qty.get('ti:room')!.finishes) shownFinish(m, 'ti:room', x.key, f);
  }
  assert.equal(all(m), before);
  assert.deepEqual(exportQto(m, { project: 'P', by: 'n', when }), file);
  assert.equal(all(job()), before, 'and as a model never looked at');
});

/** n rooms 5 × 4 side by side; a false ceiling in each but those in `not` */
const rooms = (n: number, not: number[], more: (i: number) => Op[] = () => [], ceil: (i: number) => Record<string, string | number> = () => ({})) => model([...SHEETS, ...Array.from({ length: n }, (_, i): Op[] => [
  ...item('ti:r' + i, 'room', { fc: 'FT-01', wc: 'PT-01', kc: 'SK-01', hs: 0.1, cs: true, rmh: 3, cc: 'PT-05' }), ...shape('sh:r' + i, 'ti:r' + i, 'poly', box((i % 40) * 6, Math.floor(i / 40) * 5, 5, 4), { by: 'sara' }),
  ...(not.includes(i) ? [] : [...item('ti:c' + i, 'area', { rm: 'ti:r' + i, rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }), ...shape('sh:c' + i, 'ti:c' + i, 'poly', box((i % 40) * 6, Math.floor(i / 40) * 5, 5, 4), { by: 'ahmed', ...ceil(i) })]), ...more(i)]).flat()]);

test('16 rooms, 2 without a false ceiling: 14 covered, the right two hatched, and why', () => {
  const m = rooms(16, [3, 11]), c = coverageOf(m, 'd1', 0, what('ceiling'));
  assert.deepEqual([c.covered, c.rooms], [14, 16]);
  assert.deepEqual(c.missing.map((x) => [x.room, x.lacks]), [['ti:r3', ['ceiling']], ['ti:r11', ['ceiling']]]);
  assert.deepEqual(c.missing[0].ring, m.shapesByItem.get('ti:r3')![0].flat);
  assert.deepEqual(c.fill.map((x) => x.item), Array.from({ length: 16 }, (_, i) => 'ti:c' + i).filter((_, i) => i !== 3 && i !== 11));
  // two kinds: the first lacking says why; a soffit all under its false ceiling is not lacking
  const two = coverageOf(m, 'd1', 0, what('floor', 'soffit', 'ceiling'));
  assert.deepEqual([two.covered, two.missing.length], [14, 2]);
  assert.deepEqual(two.fill.filter((x) => x.what === 'soffit').map((x) => x.item), ['ti:r3', 'ti:r11']);
  assert.deepEqual(coverageOf(m, 'd1', 0, what('gap', 'bulkhead')).missing[0].lacks, ['bulkhead', 'gap']);
  // a colleague's rooms: Ahmed did the ceilings, so he sees the rooms he did
  assert.deepEqual([coverageOf(m, 'd1', 0, { ...what('ceiling'), people: new Set(['ahmed']) })].map((x) => [x.covered, x.rooms, x.fill.length]), [[14, 14, 14]]);
  assert.equal(coverageOf(m, 'd1', 0, { ...what('ceiling'), people: new Set(['sara']) }).fill.length, 0);
  assert.equal(coverageOf(m, 'd1', 0, { ...what('ceiling'), people: new Set(['omar']) }).rooms, 0);
  assert.deepEqual(coverageOf(m, 'd1', 0, { ...what('ceiling'), only: new Set(['ti:r3']) }).missing.length, 1);
  assert.equal(coverageOf(m, 'd2', 0, what('ceiling')).rooms, 0);
  for (const f of [NO_FILTER, what('block', 'other'), what()]) assert.deepEqual(coverageOf(m, 'd1', 0, f), { fill: [], stroke: [], missing: [], covered: 0, rooms: 0 });
});

test('not missing: no ceiling on purpose, a ceiling on the ceiling plan; missing: one with nothing measured', () => {
  const noted = rooms(4, [1, 2], (i) => (i === 1 ? [['ti:r1', 'cnn', 'Open to the sky']] : []));
  assert.deepEqual(coverageOf(noted, 'd1', 0, what('ceiling')).missing.map((x) => x.room), ['ti:r2']);
  const other = rooms(3, [], undefined, (i) => (i === 1 ? { dwg: 'd2' } : {}));
  assert.equal(coverageOf(other, 'd1', 0, what('ceiling')).covered, 3);
  assert.deepEqual(coverageOf(other, 'd2', 0, what('ceiling')).fill.map((x) => [x.item, x.ghost]), [['ti:c1', false]], 'painted on the sheet it is drawn on');
  // on a sheet without a scale nothing is measured
  const un = rooms(3, [], undefined, (i) => (i === 1 ? { dwg: 'd3' } : {}));
  assert.deepEqual(coverageOf(un, 'd1', 0, what('ceiling')).missing.map((x) => x.room), ['ti:r1']);
});

test('a room with two outlines is one room, hatched at both', () => {
  const m = rooms(2, [0], (i) => (i ? [] : shape('sh:r0b', 'ti:r0', 'poly', box(0, 50, 2, 2))));
  const c = coverageOf(m, 'd1', 0, what('ceiling'));
  assert.deepEqual([c.covered, c.rooms, c.missing.map((x) => x.room)], [1, 2, ['ti:r0', 'ti:r0']]);
});

const len = (pts: [number, number][]) => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
test('what is painted is what is measured: walls and skirting without doors and open edges, the gap where the ceiling is', () => {
  const m = model([...SHEETS, ...item('ti:r', 'room', { fc: 'FT-01', wc: 'PT-01', hw: 3, kc: 'SK-01', hs: 0.1, cs: true, rmh: 3, cc: 'PT-05', gm: 'all', gc: 'SG-01' }),
    ...shape('sh:r', 'ti:r', 'poly', box(0, 0, 6, 4), { sg: J([null, null, '~o', null]), h: J([[1, 1, 2, 1, 2, 2, 1, 2]]) }),
    ['op:1', 'sh', 'sh:r'], ['op:1', 'k', 'door'], ['op:1', 'x', 0], ['op:1', 'y', 0.2], ['op:1', 'w', 1], ['op:1', 'h', 2.1],
    ...item('ti:c', 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }), ...shape('sh:c', 'ti:c', 'poly', box(0, 0, 3, 4))]);
  const q = m.fin.qty.get('ti:r')!;
  const of = (k: WhatKey) => coverageOf(m, 'd1', 0, what(k)), total = (k: WhatKey) => of(k).stroke.reduce((t, x) => t + len(x.pts), 0);
  assert.equal(q.P, 14);
  assert.ok(Math.abs(total('skirting') - 13) < 1e-6, String(total('skirting')));
  assert.ok(Math.abs(total('wall') - 13) < 1e-6);
  assert.ok(Math.abs(total('gap') - q.byKey.get('gap')!.qty) < 0.3, `${total('gap')} / ${q.byKey.get('gap')!.qty}`);
  assert.deepEqual(of('soffit').fill.map((x) => x.holes.length), [q.A < 24 ? 2 : 1], 'the cut-out and the false ceiling left open');
  assert.equal(of('floor').fill[0].holes.length, q.A < 24 ? 1 : 0);
});

test('1,000 rooms under 50 ms', () => {
  const m = rooms(1000, [5, 500]);
  coverageOf(rooms(200, []), 'd1', 0, what('floor', 'skirting', 'wall', 'ceiling', 'soffit')); // (compiled, as in a running app)
  const t = performance.now(), c = coverageOf(m, 'd1', 0, what('floor', 'skirting', 'wall', 'ceiling', 'soffit')), ms = performance.now() - t;
  assert.deepEqual([c.covered, c.rooms, c.fill.length, c.stroke.length], [998, 1000, 2000, 2000]);
  assert.ok(ms < 50, ms.toFixed(1) + ' ms');
});

test('review 2 M3, Structure with People: what is 0 for everyone is not listed, what only has a count of theirs is', () => {
  const m = model([...SHEETS,
    ...item('ti:col', 'count', { owner: 'ahmed', sk: 'col', h: 3 }), ...shape('sh:c', 'ti:col', 'pt', [1, 1], { by: 'ahmed' }),
    ...item('ti:new', 'count', { owner: 'ahmed', sk: 'col', h: 3 })]);
  const rows = (people: string[] | null) => structSummary(m, 'struct', 'el', { show: F({ people: people && new Set(people) }) }).rows.flatMap((r) => r.items).sort();
  assert.deepEqual(rows(['ahmed']), ['ti:col'], 'no volume yet, but he put a column');
  assert.deepEqual(rows(['omar']), []);
  assert.deepEqual(rows(null), ['ti:col', 'ti:new'], 'People off: as before');
});
