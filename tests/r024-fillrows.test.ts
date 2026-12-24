// 0.24.0, the filled copy's row check (bug hunt of 7 Dec 2026: A5-2, S4-2): a figure goes only into the row that
// still holds its line, and the difference is worked out on the consultant's quantity - whatever moved since the import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readXlsx, colName } from '../src/engine/xlsx';
import { analyseFile, planToOps } from '../src/engine/boqimport';
import { buildModel } from '../src/engine/boq';
import { Store } from '../src/engine/store';
import { writeXlsx } from '../src/engine/xlsxwrite';
import type { Op } from '../src/engine/types';
import { targetsFromBoq, fillWorkbook, pricedWorkbook } from '../src/engine/boqfill';

type Cell = string | number | null;
/** a small workbook: one sheet, these rows */
function book(rows: Cell[][]): Uint8Array {
  const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const body = rows.map((r, i) => `<row r="${i + 1}">` + r.map((v, c) => (v === null ? '' : typeof v === 'number' ? `<c r="${colName(c + 1)}${i + 1}"><v>${v}</v></c>` : `<c r="${colName(c + 1)}${i + 1}" t="inlineStr"><is><t>${x(v)}</t></is></c>`)).join('') + '</row>').join('');
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets><sheet name="Bill 08" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${ns}"><sheetData>${body}</sheetData></worksheet>`),
  });
}
let seq = 0;
const apply = (st: Store, ops: Op[]) => { st.apply({ s: String(++seq).padStart(13, '0') + '-000000-t', w: 't', u: 'T', t: 0, o: ops }); return st; };
/** the file imported, and each of these lines measured (by its description) */
function target(rows: Cell[][], measured: Record<string, number>) {
  const f = analyseFile('Bill 08.xlsx', readXlsx(book(rows)));
  const st = apply(new Store(), planToOps([f], { withRates: false, groupByFile: false, by: 't' }, { afterOrd: null, beforeOrd: null }).ops);
  const items = [...buildModel(st).byId.values()].filter((n) => n.type === 'item');
  apply(st, Object.entries(measured).map(([d, q]) => { const n = items.find((i) => i.desc === d); assert.ok(n, 'imported: ' + d); return [n!.id, 'tq', q] as Op; }));
  return targetsFromBoq(buildModel(st))[0];
}
/** no copy at all (0.24.0): rows moved since the import, this many lines no longer where they were read */
const none = (rows: Cell[][], t: ReturnType<typeof target>, n: number) =>
  assert.throws(() => fillWorkbook(book(rows), t), new RegExp(`: ${n} lines are no longer in the rows they were read from, so no copy was made`));
/** the filled copy, row by row: description -> [measured, difference] of the rows that got figures */
function filled(rows: Cell[][], t: ReturnType<typeof target>) {
  const r = fillWorkbook(book(rows), t);
  const ws = readXlsx(r.bytes).sheet('Bill 08');
  const width = Math.max(...rows.map((x) => x.length)), dc = rows[0].indexOf('Description') + 1;
  const got: Record<string, [unknown, unknown]> = {};
  rows.forEach((x, i) => {
    const c = ws.rows.get(i + 1);
    if (i && c?.[width + 1]?.v !== undefined && c[width + 1].v !== null) got[String(x[dc - 1])] = [c[width + 1].v, c[width + 2]?.v];
  });
  return { r, got };
}
const HEAD: Cell[] = ['Item', 'Description', 'Qty', 'Unit', 'Rate', 'Amount'];
const DOORS: Cell[][] = [HEAD,
  ['A', 'Single timber door 900 mm wide', 1, 'nr', null, null],
  ['B', 'Double timber door 1800 mm wide', 1, 'nr', null, null],
  ['C', 'Steel fire door 1100 mm wide', 1, 'nr', null, null],
  ['D', 'Riser access panel 600 mm wide', 1, 'nr', null, null],
  ['E', 'Roof hatch 900 x 900 mm', 4, 'nr', null, null]];
const M = { 'Single timber door 900 mm wide': 3, 'Double timber door 1800 mm wide': 5, 'Steel fire door 1100 mm wide': 7, 'Roof hatch 900 x 900 mm': 6 };

test('A5-2: a line deleted above - the same quantity in the next row does not make it the same line', () => {
  const t = target(DOORS, M);
  none(DOORS.filter((x) => x[0] !== 'A'), t, 5);
});

test('A5-2: refs that start again on each page (A, B, C...) do not make a row the same line either', () => {
  const page = (n: number): Cell[][] => ['A', 'B', 'C'].map((ref, i) => [ref, `Blockwork type ${n}${i} to walls`, 10, 'm2', null, null]);
  const rows = [HEAD, ...page(1), ...page(2), ...page(3)];
  const m: Record<string, number> = {}; rows.slice(1).forEach((x, i) => { m[String(x[1])] = 100 + i; });
  none([HEAD, ...page(2), ...page(3)], target(rows, m), 9);
});

test('the file as imported, and one with revised quantities: every measured line is filled', () => {
  const t = target(DOORS, M);
  assert.deepEqual(filled(DOORS, t).got['Roof hatch 900 x 900 mm'], [6, 2]);
  assert.equal(filled(DOORS, t).r.filled, 4);
  const rev = DOORS.map((x, i) => (i ? [x[0], x[1], (x[2] as number) + 10, ...x.slice(3)] : x));
  const f = filled(rev, t);
  assert.equal(f.r.filled, 4);
  assert.deepEqual(f.got['Roof hatch 900 x 900 mm'], [6, -8]);
});

test('lines without refs, alike and with the same quantity, in a file that did not change: filled', () => {
  const rows: Cell[][] = [HEAD, [null, 'Ditto, 100 mm thick', 5, 'm2', null, null], [null, 'Ditto, 100 mm thick', 5, 'm2', null, null], [null, 'Screed to roof', 9, 'm2', null, null]];
  const t = target(rows, { 'Ditto, 100 mm thick': 4, 'Screed to roof': 8 });
  assert.equal(filled(rows, t).r.filled, 2);
  assert.equal(filled(rows, t).r.skipped.length, 0);
});

const ins = (v: (i: number) => Cell) => DOORS.map((x, i) => [x[0], x[1], i ? v(i) : 'Notes', ...x.slice(2)]);
test('S4-2: a column put in before Qty - empty, or numbered: the difference is on the quantity, not on it', () => {
  const t = target(DOORS, M);
  for (const rows of [ins(() => null), ins((i) => i)]) {
    const { r, got } = filled(rows, t);
    assert.equal(r.filled, 4);
    assert.deepEqual(got['Roof hatch 900 x 900 mm'], [6, 2]);
    assert.deepEqual(got['Single timber door 900 mm wide'], [3, 2]);
  }
});

// ---------------------------------------------------------------- the follow-up of A5-2: lines put in or out AND renumbered
const BILL: Cell[][] = [HEAD, ...[['Excavation to reduce levels', 100, 'm3'], ['Reinforced concrete grade C40/50 in columns', 40, 'm3'], ['Reinforced concrete grade C40/50 in shear walls', 40, 'm3'], ['Formwork to columns', 320, 'm2'], ['Blockwork 200 mm thick', 950, 'm2'], ['Screed 50 mm thick', 700, 'm2']].map((x, i) => ['1.' + (i + 1), x[0], x[1], x[2], null, null] as Cell[])];
const Q6 = Object.fromEntries(BILL.slice(1).map((x, i) => [String(x[1]), 1001 + i]));
/** the same lines in another order or number, numbered 1.1, 1.2... again */
const renumber = (rows: Cell[][]) => [HEAD, ...rows.map((x, i) => ['1.' + (i + 1), ...x.slice(1)])];
const right = (got: Record<string, [unknown, unknown]>, m: Record<string, number>) => { for (const [d, [q]] of Object.entries(got)) assert.equal(q, m[d], d); };

test('A5-2: a line put in and the rest renumbered - the ref is found, the line is another one: nothing lands on it', () => {
  const t = target(BILL, Q6);
  for (const text of ['Blinding 50 mm thick', 'Reinforced concrete grade C40/50 in beams']) for (let at = 1; at <= 6; at++) {
    const rows = renumber([...BILL.slice(1, at), [null, text, 40, 'm3', null, null], ...BILL.slice(at)]);
    if (at < 6) { none(rows, t, 7 - at); continue; }
    // only the last line moved: it is named, the others are filled
    const { r, got } = filled(rows, t);
    right(got, { ...Q6, [text]: NaN });
    assert.equal(r.filled, at - 1, `${text} at ${at}: the lines above it`);
    assert.equal(r.filled + r.skipped.length, 6, 'the others are named');
  }
});

test('A5-2: a line taken out and the rest renumbered', () => {
  const t = target(BILL, Q6);
  for (let out = 1; out <= 6; out++) {
    const rows = renumber(BILL.slice(1).filter((_x, i) => i + 1 !== out));
    if (out < 6) { none(rows, t, 7 - out); continue; }
    const { r, got } = filled(rows, t);
    right(got, Q6);
    assert.equal(r.filled, out - 1, 'line ' + out);
  }
});

test('A5-2: two lines swapped, refs in order again: no copy', () => {
  const rows = [...BILL.slice(1)]; [rows[1], rows[2]] = [rows[2], rows[1]];
  none(renumber(rows), target(BILL, Q6), 2);
});

test('a text changed in the app or by the consultant does not lose its line', () => {
  const t = target(BILL, Q6);
  t.lines[2].desc = 'RC walls, C40/50 (see addendum 2)';
  assert.equal(filled(BILL, t).r.filled, 6);
  const rev = BILL.map((x) => (x[0] === '1.4' ? [x[0], 'Fair-faced formwork to columns', ...x.slice(2)] : x));
  assert.equal(filled(rev, target(BILL, Q6)).r.filled, 6);
  // ... but beside a line that is another one now, it is not taken for right
  const ins = renumber([...BILL.slice(1, 3), [null, 'Blinding 50 mm thick', 40, 'm3', null, null], ...BILL.slice(3)]);
  none(ins, target(BILL, Q6), 4);
});

// ---------------------------------------------------------------- the priced copy, and cells without an address
const priced = (t: ReturnType<typeof target>) => ({ key: t.key, file: t.file, adds: [], lines: t.lines.map((l) => ({ ...l, qty: l.q0, p: { rate: 10, amount: 10 * l.q0!, text: null } })) });
test('S4-1: the priced copy too - a column put in before Qty: rates and amounts in their own columns, no line lost', () => {
  const t = priced(target(DOORS, M));
  for (const rows of [ins(() => null), ins((i) => i)]) {
    const r = pricedWorkbook(book(rows), t);
    assert.equal(r.priced, 5);
    assert.deepEqual(r.skipped, []);
    const c = readXlsx(r.bytes).sheet('Bill 08').rows.get(6)!;
    assert.deepEqual([c[4]?.v, c[6]?.v, c[7]?.v], [4, 10, 40]);
  }
});

/** the same workbook as another program writes it: cells and rows without their addresses */
function bare(bytes: Uint8Array): Uint8Array {
  const z = unzipSync(bytes), p = 'xl/worksheets/sheet1.xml';
  z[p] = strToU8(strFromU8(z[p]).replace(/<(c|row) r="[^"]*"/g, '<$1'));
  return zipSync(z);
}
test('S4-4: cells without an address keep their place in the priced copy, and are not written over in the filled one', () => {
  const full = DOORS.map((x, i) => (i ? [...x.slice(0, 4), 99, 98] : x));
  const t = target(full, M);
  const p = readXlsx(pricedWorkbook(bare(book(full)), priced(t)).bytes).sheet('Bill 08');
  const f = readXlsx(fillWorkbook(bare(book(full)), t).bytes).sheet('Bill 08');
  full.forEach((x, i) => {
    assert.deepEqual(p.rows.get(i + 1)!.slice(1, 5).map((c) => c?.v), x.slice(0, 4), 'priced, row ' + (i + 1));
    assert.deepEqual(f.rows.get(i + 1)!.slice(1, 7).map((c) => c?.v), x, 'filled, row ' + (i + 1));
  });
  assert.deepEqual(p.rows.get(6)!.slice(5, 7).map((c) => c?.v), [10, 40]);
  assert.deepEqual(f.rows.get(6)!.slice(7, 9).map((c) => c?.v), [6, 2]);
});

test('an amount in the row of a heading, its words in the Rate column: its row, in the file as it was imported (real drawings C3)', () => {
  const bold = (v: string) => ({ v, s: 'b' as const });
  const bill = (words: string, sum: number) => writeXlsx([{ name: 'Bill 08', rows: [HEAD, ...DOORS.slice(1, 5), [null, bold('BUILDERS WORK'), null, null, words, sum], DOORS[5], [null, bold('SUNDRIES'), null, null, null, 700]] }]);
  const bytes = bill('Attendance', 15000);
  const st = apply(new Store(), planToOps([analyseFile('Bill 08.xlsx', readXlsx(bytes))], { withRates: false, groupByFile: false, by: 't' }, { afterOrd: null, beforeOrd: null }).ops);
  const items = [...buildModel(st).byId.values()].filter((n) => n.type === 'item');
  assert.deepEqual(items.map((n) => n.desc).slice(4), ['Attendance', 'Roof hatch 900 x 900 mm', 'Lump sum']);
  apply(st, items.map((n) => [n.id, 'tq', 2] as Op));
  const t = targetsFromBoq(buildModel(st))[0], r = fillWorkbook(bytes, t);
  assert.deepEqual([r.filled, r.skipped], [7, []]);
  assert.equal(readXlsx(r.bytes).sheet('Bill 08').rows.get(6)?.[7]?.v, 2);
  // something else in that row now: left out, as before
  assert.deepEqual(fillWorkbook(bill('Profit', 900), t).skipped.map((s) => s.row), [6]);
});
