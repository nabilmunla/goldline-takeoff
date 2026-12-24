// 0.24.0 (2F1) Finalize on the one filter: the structure / blockwork rows, what the Finishes view counts and the Excel
// show what the filter shows (with People, their share), and the Excel says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { memberTypeOps } from '../src/engine/qto/ops';
import { summarize, summarizeByType } from '../src/engine/qto/finishes';
import { structSummary } from '../src/engine/qto/structsum';
import { NO_FILTER, shownQty, type ShowFilter } from '../src/engine/qto/showfilter';
import { excelName, finishesSheets, finView } from '../src/ui/takeoff/finexport';
import type { Op } from '../src/engine/types';

let stamp = 0;
const model = (ops: Op[]): QtoModel => { const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return buildQtoModel(s, null); };
const J = JSON.stringify;
const F = (f: Partial<ShowFilter>): ShowFilter => ({ ...NO_FILTER, ...f });
const who = (...u: string[]) => F({ people: new Set(u) });
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const shape = (id: string, ti: string, k: string, p: number[], f: Record<string, string | number> = {}): Op[] => Object.entries({ ti, dwg: 'd1', pg: 0, k, p: J(p), ...f }).map(([a, v]) => [id, a, v] as Op);
const near = (a: number, b: number, msg = '') => assert.ok(Math.abs(a - b) < 1e-6, `${msg} ${a} != ${b}`);

/** (1 point = 1 m) columns of two types put by two people, a core wall Sara drew alone, block walls of both, a room of both */
const job = () => model([['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1],
  ['hd:a', 'name', 'Ground'],
  ...memberTypeOps('ct', { name: 'C1', w: 0.4, d: 0.5, r: 200, color: '#111' }, 'ct:1').ops,
  ...memberTypeOps('ct', { name: 'C2', w: 0.3, d: 0.3, r: 150, color: '#222' }, 'ct:2').ops,
  ...item('ti:col', 'count', { owner: 'ahmed', sk: 'col', h: 3, bt: 'ct:1', par: 'hd:a' }),
  ...shape('sh:c1', 'ti:col', 'pt', [1, 1], { by: 'ahmed' }), ...shape('sh:c2', 'ti:col', 'pt', [3, 1], { by: 'sara' }),
  ...shape('sh:c3', 'ti:col', 'pt', [5, 1], { by: 'sara' }), ...shape('sh:c4', 'ti:col', 'pt', [7, 1], { by: 'sara', mt: 'ct:2' }),
  ...item('ti:core', 'area', { owner: 'sara', sk: 'slab', d: 0.2, sr: 100 }), ...shape('sh:s', 'ti:core', 'poly', box(20, 0, 5, 4), { by: 'sara' }),
  ...item('ti:wall', 'wall', { owner: 'ahmed', h: 3 }), ...shape('sh:w1', 'ti:wall', 'line', [0, 9, 10, 9], { by: 'ahmed' }), ...shape('sh:w2', 'ti:wall', 'line', [0, 12, 5, 12], { by: 'sara' }),
  ...item('ti:room', 'room', { owner: 'sara', rmh: 3, fc: 'FT-01', kc: 'SK-01', par: 'hd:a' }),
  ...shape('sh:r1', 'ti:room', 'poly', box(0, 20, 6, 4), { by: 'sara' }), ...shape('sh:r2', 'ti:room', 'poly', box(10, 20, 3, 4), { by: 'ahmed' }),
  ...item('ti:pt', 'area', { owner: 'ahmed', fcode: 'PT-09' }), ...shape('sh:p', 'ti:pt', 'poly', box(30, 0, 2, 2), { by: 'ahmed' }),
]);

const row = (m: QtoModel, f: ShowFilter | undefined, mode: 'struct' | 'block', g: 'el' | 'type', label: string) => {
  const s = structSummary(m, mode, g, { show: f });
  return { s, r: [...s.rows.flatMap((x) => [x, ...x.children])].find((x) => x.label === label) };
};

test('Structure with People: each figure is their share (the list\'s own), take-offs with nothing of theirs are not listed', () => {
  const m = job(), all = structSummary(m, 'struct', 'el');
  const sara = structSummary(m, 'struct', 'el', { show: who('sara') }), ahmed = structSummary(m, 'struct', 'el', { show: who('ahmed') });
  for (const ms of ['vol', 'form', 'kg'] as const) near((sara.total.qty[ms] ?? 0) + (ahmed.total.qty[ms] ?? 0), all.total.qty[ms] ?? 0, ms);
  near(sara.rows.find((r) => r.label === 'Columns')!.meas!.qty, 3, 'Sara put 3 columns');
  near(ahmed.rows.find((r) => r.label === 'Columns')!.meas!.qty, 1);
  near(sara.total.qty.vol ?? 0, shownQty(m, 'ti:col', 'vol', who('sara')).shown + shownQty(m, 'ti:core', 'vol', who('sara')).shown);
  assert.deepEqual(ahmed.rows.map((r) => r.label), ['Columns'], 'the slab is Sara\'s alone');
  // a filter that takes nothing away changes nothing
  assert.deepEqual(structSummary(m, 'struct', 'el', { show: who('ahmed', 'sara') }).total.qty, all.total.qty);
});

test('Structure by type with People: a type\'s share is that of the columns they put of it', () => {
  const m = job(), col = m.itemById.get('ti:col')!.name;
  assert.ok(col);
  const c1 = row(m, who('ahmed'), 'struct', 'type', 'C1'), c2 = row(m, who('ahmed'), 'struct', 'type', 'C2');
  near(c1.r?.meas?.qty ?? 0, 1, 'Ahmed: one C1');
  assert.equal(c2.r, undefined, 'no C2 of his: not listed');
  near(row(m, who('sara'), 'struct', 'type', 'C1').r?.meas?.qty ?? 0, 2);
  near(row(m, who('sara'), 'struct', 'type', 'C2').r?.meas?.qty ?? 0, 1);
  near(row(m, who('sara'), 'struct', 'type', 'C1').r!.qty.vol! + c1.r!.qty.vol!, row(m, undefined, 'struct', 'type', 'C1').r!.qty.vol!);
});

test('Blockwork with People, and What and headings on both tabs', () => {
  const m = job();
  near(structSummary(m, 'block', 'el', { show: who('sara') }).total.qty.area ?? 0, 15);
  near(structSummary(m, 'block', 'el', { show: who('ahmed') }).total.qty.area ?? 0, 30);
  assert.equal(structSummary(m, 'block', 'el', { show: F({ what: new Set(['floor']) }) }).rows.length, 0, 'only floors: no walls');
  assert.equal(structSummary(m, 'struct', 'el', { show: F({ what: new Set(['floor']) }) }).rows.length, 0);
  assert.deepEqual(structSummary(m, 'struct', 'el', { show: F({ heads: ['hd:a'] }) }).rows.map((r) => r.label), ['Columns']);
});

test('the Finishes view: what is shown, with the people\'s share; filter off: the model\'s own', () => {
  const m = job();
  const off = finView(m, NO_FILTER);
  assert.equal(off.atoms, m.fin.atoms);
  assert.equal(off.atomById, m.fin.atomById);
  const sara = finView(m, who('sara')), ahmed = finView(m, who('ahmed'));
  const tot = (v: typeof sara, code: string) => summarize(m, [], {}, v.atoms).rows.filter((r) => r.code === code).reduce((t, r) => t + r.qty, 0);
  near(tot(sara, 'FT-01'), 24); near(tot(ahmed, 'FT-01'), 12);
  near(tot(sara, 'PT-09'), 0); near(tot(ahmed, 'PT-09'), 4);
  for (const a of sara.atoms) assert.equal(sara.atomById.get(a.id), a, 'the parts under a row are the shown ones');
  // the parts without a code are filtered the same way (the room's walls have none here)
  const all = m.fin.uncoded.reduce((t, a) => t + a.qty, 0);
  assert.ok(all > 0);
  near(sara.uncoded.reduce((t, a) => t + a.qty, 0) + ahmed.uncoded.reduce((t, a) => t + a.qty, 0), all);
  const walls = finView(m, F({ what: new Set(['floor']) }));
  assert.deepEqual([...new Set(walls.atoms.map((a) => a.type))], ['Floor']);
  assert.equal(walls.uncoded.length, 0);
});

test('the Excel says what it shows: second row, file name, and only the shown figures in every sheet', () => {
  const m = job(), words = 'Showing only: Sara';
  const sheets = finishesSheets(m, [], {}, { project: 'Tower', breakdown: null, byType: true, words, view: finView(m, who('sara')) });
  const text = (c: unknown) => (c && typeof c === 'object' ? (c as { v: unknown }).v : c);
  for (const s of sheets.filter((x) => x.name !== 'No code')) assert.equal(text(s.rows[1][0]), words, s.name);
  const sum = sheets.find((s) => s.name === 'Summary')!;
  const ft = sum.rows.find((r) => text(r[0]) === 'FT-01')!;
  near(text(ft[3]) as number, 24);
  assert.ok(!sum.rows.some((r) => text(r[0]) === 'PT-09'), 'nothing of Ahmed\'s');
  const det = sheets.find((s) => s.name === 'Detail')!;
  near(det.rows.slice(det.header!).filter((r) => r[0] === 'FT-01').reduce((t, r) => t + (text(r[6]) as number), 0), 24);
  const types = sheets.find((s) => s.name === 'By finish type')!;
  near(summarizeByType(m, {}, finView(m, who('sara')).atoms).find((c) => c.type === 'Floor')!.totals[0].qty, 24);
  assert.ok(types.rows.some((r) => r.some((c) => text(c) === 24)));
  // filter off: as before, no such row
  assert.equal(String(text(finishesSheets(m, [], {}, { project: 'Tower', breakdown: null })[0].rows[1][0])).startsWith('Breakdown:'), true);

  assert.equal(excelName('Tower - finishes summary', ''), 'Tower - finishes summary.xlsx');
  assert.equal(excelName('Tower - finishes summary', words), 'Tower - finishes summary - Showing only Sara.xlsx');
  assert.ok(excelName('T', 'Showing only: ' + 'a long heading, '.repeat(30)).length < 110);
});
