// 0.24.0 task 2D: the Doors tab of Finalize - a row per door mark, its doors and their subframe, its two BOQ links, the
// marks without a size, the one filter, the Excel; and the door table's own Excel read back. Marks are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { doorLinks, doorSizeText, doorSummary, doorSummaryRows, noSizeWords, subframeWhy } from '../src/engine/qto/doorsum';
import { subframeOps } from '../src/engine/qto/subframe';
import { linkOps, planDoorImport } from '../src/engine/qto/ops';
import { NO_FILTER } from '../src/engine/qto/showfilter';
import { analyseDoorSchedule, doorSheet } from '../src/engine/qto/doorsched';
import { readXlsx } from '../src/engine/xlsx';
import { writeXlsx } from '../src/engine/xlsxwrite';

let stamp = 0;
const add = (s: Store, ops: Op[], u = 'nabil') => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u, a: u, t: 0, o: ops }); return s; };
const model = (s: Store) => buildQtoModel(s, null);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const door = (id: string, tag: string, f: Record<string, string | number>): Op[] => [['ds:' + id, 'tag', tag], ['ds:' + id, 'ord', 'a' + id], ...Object.entries(f).map(([k, v]) => ['ds:' + id, k, v] as Op)];
let n = 0;
const count = (id: string, x: number, by: string): Op[] => { const sh = 'sh:p' + ++n; return [[sh, 'ti', 'ti:dc'], [sh, 'dwg', 'dwg:a'], [sh, 'pg', 0], [sh, 'k', 'pt'], [sh, 'p', JSON.stringify([n, n])], [sh, 'door', 'ds:' + id], [sh, 'm', x], [sh, 'by', by]]; };
const project = () => {
  const s = new Store();
  add(s, [['dwg:a', 'name', 'a.pdf'], ['pg:dwg:a.0', 'sc', 1], ['ti:dc', 'kind', 'count'], ['ti:dc', 'name', 'Doors'], ['ti:dc', 'dc', true],
    ...door('1', 'X-01', { desc: 'Timber door', sw: 1, sh: 2.2 }), ...door('2', 'X-02', { desc: 'Metal door', cw: 1.1, ch: 2.3 }), ...door('3', 'X-03', { desc: 'Glass door' }), ...door('4', 'X-04', { sw: 1, sh: 2 }),
    ['b:l1', 'bt', 'item'], ['b:l1', 'desc', 'Doors'], ['b:l1', 'unit', 'nr'], ['b:l1', 'ord', 'a0'], ['b:l2', 'bt', 'item'], ['b:l2', 'desc', 'Subframe'], ['b:l2', 'unit', 'm'], ['b:l2', 'ord', 'a1']]);
  add(s, [...count('1', 3, 'nabil'), ...count('2', 2, 'nabil'), ...count('3', 5, 'nabil')]);
  add(s, count('1', 1, 'omar'), 'omar');
  return s;
};

test('a row per mark with doors: size, doors, subframe and why not; the total; marks without a size named', () => {
  const s = doorSummary(model(project()));
  assert.deepEqual(s.rows.map((r) => [r.door.tag, doorSizeText(r.door), r.n.shown, subframeWhy(r.door), r.each]), [['X-01', '1000 × 2200', 4, 'yes', 5.4], ['X-02', '1100 × 2300 clear', 2, 'no, metal door', 0], ['X-03', '', 5, 'yes', null]]);
  assert.equal(s.total.n.shown, 11);
  near(s.total.sub.shown, 21.6);
  assert.deepEqual([s.noSize.map((x) => [x.tag, x.n]), s.unused], [[['X-03', 5]], 1]);
  assert.equal(noSizeWords(s.noSize), '1 mark has no size, its subframe is not in the total: X-03 (5 doors)');
  assert.equal(noSizeWords([{ tag: 'A', n: 1 }, { tag: 'B', n: 0 }, { tag: 'C', n: 2 }], 2), '3 marks have no size, their subframe is not in the total: A (1 door), B and 1 more');
  assert.deepEqual(doorSummary(model(project()), NO_FILTER, 'timb').rows.map((r) => r.door.tag), ['X-01']);
});

test('chosen on the row: metal with a subframe, timber without', () => {
  const s = project();
  add(s, [...subframeOps(['ds:2'], 'on'), ...subframeOps(['ds:1'], 'off')]);
  const r = doorSummary(model(s));
  assert.deepEqual(r.rows.map((x) => subframeWhy(x.door)), ['no', 'yes', 'yes']);
  near(r.total.sub.shown, 2 * (2 * 2.3 + 1.1));
});

test('the doors and their subframe go to the BOQ on their own links', () => {
  const s = project();
  add(s, linkOps('ds:1', 'b:l2', 'sfr').ops);
  const m = model(s);
  assert.deepEqual([doorLinks(m, 'ds:1', 'cnt').length, doorLinks(m, 'ds:1', 'sfr').map((l) => l.to)], [0, ['b:l2']]);
  assert.deepEqual([doorSummary(m).rows[0].links.cnt.length, doorSummary(m).rows[0].links.sfr.length], [0, 1]);
});

test('the one filter: a person’s doors and their share of the subframe, "of" the whole; What without doors: none', () => {
  const m = model(project());
  const mine = doorSummary(m, { ...NO_FILTER, people: new Set(['omar']) });
  assert.deepEqual(mine.rows.map((r) => [r.door.tag, r.n.shown, r.n.all]), [['X-01', 1, 4]]);
  near(mine.total.sub.shown, 5.4); near(mine.total.sub.all, 21.6);
  assert.equal(doorSummary(m, { ...NO_FILTER, what: new Set(['wall'] as const) }).rows.length, 0);
  assert.equal(doorSummary(m, { ...NO_FILTER, what: new Set(['door'] as const) }).rows.length, 3);
  assert.deepEqual(doorSummary(m, { ...NO_FILTER, only: new Set(['ds:2']) }).rows.map((r) => r.door.tag), ['X-02']);
});

test('the Excel: the figures shown, their BOQ lines, the total, the marks without a size', () => {
  const s = project();
  add(s, linkOps('ds:1', 'b:l2', 'sfr').ops);
  const wb = readXlsx(writeXlsx([{ name: 'Doors', rows: doorSummaryRows(doorSummary(model(s)), (to) => 'line ' + to) }]));
  const row = (r: number) => Array.from({ length: 9 }, (_, c) => wb.sheet('Doors').rows.get(r)?.[c + 1]?.v ?? null);
  assert.deepEqual(row(1), ['Door', 'Description', 'Size (mm)', 'Doors (nr)', 'BOQ item (doors)', 'Subframe', 'Subframe per door (m)', 'Subframe (m)', 'BOQ item (subframe)']);
  assert.deepEqual(row(2), ['X-01', 'Timber door', '1000 × 2200', 4, null, 'yes', 5.4, 21.6, 'line b:l2']);
  assert.deepEqual(row(4).slice(5, 8), ['yes', 'no size', 'no size']);
  assert.deepEqual([row(5)[0], row(5)[3], row(5)[7]], ['Total', 11, 21.6]);
  assert.match(String(row(7)[0]), /X-03 \(5 doors\)/);
});

test('the door table’s Excel with its subframe columns and total row reads back as "the same"', () => {
  const m = model(project());
  const mm = (v: number | null) => (v === null ? null : v * 1000);
  const wb = readXlsx(writeXlsx([{ name: 'Door Schedule', rows: [['Tag', 'Description', 'Location', 'Structural width (mm)', 'Structural height (mm)', 'Clear width (mm)', 'Clear height (mm)', 'Placed', 'Subframe', 'Subframe per door (m)', 'Subframe total (m)'],
    ...m.doors.map((d) => [d.tag, d.desc || null, d.loc || null, mm(d.sw), mm(d.sh), mm(d.cw), mm(d.ch), 2, subframeWhy(d), 5.4, 10.8]), ['Total', null, null, null, null, null, null, 8, null, null, 43.2]] }]));
  const plan = analyseDoorSchedule(wb)!;
  assert.deepEqual(plan.cols, { tag: 1, desc: 2, loc: 3, sw: 4, sh: 5, cw: 6, ch: 7 });
  const p = planDoorImport(m, doorSheet(wb, plan).rows);
  assert.deepEqual(p.rows.map((r) => [r.tag, r.k]), [['X-01', 'same'], ['X-02', 'same'], ['X-03', 'same'], ['X-04', 'same']]);
});
