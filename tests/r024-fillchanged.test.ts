// The filled copy and a consultant's file that changed since it was imported (0.24.0, decided by the lead): when rows were
// put in or taken out no copy is made at all - a line that reads like its neighbour would get the neighbour's figure. A few
// odd lines, apart from each other, are left out and listed as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { colName, readXlsx } from '../src/engine/xlsx';
import { analyseFile, planToOps } from '../src/engine/boqimport';
import { buildModel } from '../src/engine/boq';
import { Store } from '../src/engine/store';
import { planReplace, replaceOps } from '../src/engine/boqwrite';
import { targetsFromBoq, fillWorkbook, type FillTarget } from '../src/engine/boqfill';
import type { Op } from '../src/engine/types';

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
const imported = (name: string, bytes: Uint8Array) => apply(new Store(), planToOps([analyseFile(name, readXlsx(bytes))], { withRates: false, groupByFile: false, by: 't' }, { afterOrd: null, beforeOrd: null }).ops);
const items = (st: Store) => [...buildModel(st).byId.values()].filter((n) => n.type === 'item');
/** line n measures 1000 + n */
function measure(st: Store): Store {
  return apply(st, items(st).map((n): Op => [n.id, 'tq', 1000 + Number(n.qty)]));
}
const target = (st: Store) => targetsFromBoq(buildModel(st))[0];

const HEAD: Cell[] = ['Item', 'Description', 'Qty', 'Unit', 'Rate', 'Amount'];
const WHAT = ['Excavation', 'Blinding', 'Reinforced concrete', 'Formwork', 'Blockwork', 'Screed', 'Plaster', 'Paint', 'Tiles', 'Skirting'];
/** 20 lines in rows 2 to 21; line n has quantity n */
const LINES: Cell[][] = Array.from({ length: 20 }, (_x, i) => [`1.${i + 1}`, `${WHAT[i % 10]} to level ${i + 1}`, i + 1, 'm2', null, null]);
const BILL = [HEAD, ...LINES];
const made = () => target(measure(imported('Bill 08.xlsx', book(BILL))));
/** the figures written, by the description in that row */
function written(rows: Cell[][], t: FillTarget) {
  const r = fillWorkbook(book(rows), t);
  const ws = readXlsx(r.bytes).sheet('Bill 08'), width = Math.max(...rows.map((x) => x.length));
  const got: Record<string, unknown> = {};
  rows.forEach((x, i) => { const v = ws.rows.get(i + 1)?.[width + 1]?.v; if (i && v !== undefined && v !== null) got[String(x[x.length - 5])] = v; });
  return { r, got };
}
/** every figure sits on the line it was measured for (line n: 1000 + n) */
const right = (got: Record<string, unknown>) => { for (const [d, q] of Object.entries(got)) assert.equal(q, 1000 + Number(/level (\d+)/.exec(d)![1]), d); };
const NEW: Cell[] = ['1.x', 'Waterproofing, a new line', 7, 'm2', null, null];
/** these lines (1-based) rewritten by the consultant: they are other lines now */
const rewritten = (at: number[]) => [HEAD, ...LINES.map((x, i) => (at.includes(i + 1) ? [`9.${i}`, `Something else altogether ${i}`, 500 + i, 'nr', null, null] : x))];
const REFUSED = (n: number) => new RegExp(`changed since it was imported: ${n} lines are no longer in the rows they were read from, so no copy was made.*“Replace with a new issue…” in BOQ ▾`);

test('a row put in the middle: no file, and the message says how many lines moved and what to do', () => {
  const rows = [HEAD, ...LINES.slice(0, 9), NEW, ...LINES.slice(9)];
  assert.throws(() => fillWorkbook(book(rows), made()), REFUSED(11));
});

test('a line taken out in the middle: no file', () => {
  assert.throws(() => fillWorkbook(book(BILL.filter((_x, i) => i !== 10)), made()), REFUSED(11));
});

test('an unchanged file, and one with a column put in, are filled as before', () => {
  for (const rows of [BILL, BILL.map((x, i) => [x[0], i ? null : 'Notes', ...x.slice(1)])]) {
    const r = fillWorkbook(book(rows), made());
    assert.equal(r.filled, 20);
    assert.equal(r.skipped.length, 0);
  }
  right(written(BILL, made()).got);
});

test('a few odd lines apart from each other still give the copy and are listed; more than a handful do not', () => {
  const { r, got } = written(rewritten([2, 5, 8, 11, 14]), made());
  assert.equal(r.filled, 15);
  assert.deepEqual(r.skipped.map((s) => s.row), [3, 6, 9, 12, 15]);
  right(got);
  assert.throws(() => fillWorkbook(book(rewritten([2, 5, 8, 11, 14, 17])), made()), REFUSED(6));
});

test('two left out next to each other: rows have moved - no file (two lines swapped; a row put in above the last two)', () => {
  const swapped = [HEAD, ...LINES.slice(0, 3), LINES[4], LINES[3], ...LINES.slice(5)];
  assert.throws(() => fillWorkbook(book(swapped), made()), REFUSED(2));
  assert.throws(() => fillWorkbook(book([HEAD, ...LINES.slice(0, 18), NEW, ...LINES.slice(18)]), made()), REFUSED(2));
});

test('a row put in above the last line: one line left out and named, nothing lands on another line', () => {
  const { r, got } = written([HEAD, ...LINES.slice(0, 19), NEW, LINES[19]], made());
  assert.equal(r.filled, 19);
  assert.deepEqual(r.skipped.map((s) => s.row), [21]);
  right(got);
});

test('a file where no line is where it was: asked whether it is the file that was imported', () => {
  assert.throws(() => fillWorkbook(book([HEAD, NEW, ...LINES]), made()), /20 lines are no longer in the rows they were read from.*Is it the same file\?/);
});

test('after “Replace with a new issue…” with the changed file, the copy is made and every figure is on its line', () => {
  const st = measure(imported('Bill 08.xlsx', book(BILL)));
  const rows = [HEAD, ...LINES.slice(0, 9), NEW, ...LINES.slice(9)];
  assert.throws(() => fillWorkbook(book(rows), target(st)), /no copy was made/);
  const plan = planReplace(st, [], [analyseFile('Bill 08 rev 1.xlsx', readXlsx(book(rows)))]);
  apply(st, replaceOps(st, plan, 'Boss'));
  const { r, got } = written(rows, target(st));
  assert.equal(r.filled, 20);
  assert.equal(r.skipped.length, 0);
  right(got);
});

// ---------------------------------------------------------------- the real BOQs (this PC only: never in git)

const SAMPLES = process.env.GT_BOQ_SAMPLES ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'samples', 'boq');

/** one row of a sheet's XML put in at row k (values only: what the filled copy reads) */
function putRow(bytes: Uint8Array, sheet: string, k: number): Uint8Array {
  const z = unzipSync(bytes);
  const wbx = strFromU8(z['xl/workbook.xml']), relx = strFromU8(z['xl/_rels/workbook.xml.rels']);
  const rid = [...wbx.matchAll(/<sheet\b[^>]*>/g)].find((m) => /name="([^"]*)"/.exec(m[0])![1].replace(/&amp;/g, '&') === sheet)![0].match(/r:id="([^"]*)"/)![1];
  const to = [...relx.matchAll(/<Relationship\b[^>]*>/g)].find((m) => m[0].includes(`Id="${rid}"`))![0].match(/Target="([^"]*)"/)![1];
  const part = to.startsWith('/') ? to.slice(1) : 'xl/' + to;
  z[part] = strToU8(strFromU8(z[part]).replace(/(<(?:row|c)\b[^>]*?\sr="[A-Z]*)(\d+)(")/g, (_w, a: string, r: string, b: string) => a + (Number(r) >= k ? Number(r) + 1 : Number(r)) + b));
  return zipSync(z);
}

test('real BOQs: as imported every one gives its copy; with one row put in, none does', { skip: !existsSync(SAMPLES), timeout: 600000 }, () => {
  const files = readdirSync(SAMPLES, { recursive: true }).map(String).filter((f) => /\.xlsx$/i.test(f)).sort();
  let n = 0, lines = 0, left = 0;
  for (const [i, f] of files.entries()) {
    const bytes = new Uint8Array(readFileSync(join(SAMPLES, f)));
    const t = target(imported(`BOQ ${i}.xlsx`, bytes));
    if (!t) continue;
    n++; lines += t.lines.length;
    left += fillWorkbook(bytes, t).skipped.length;
    // the sheet with the most lines, a row put in a quarter, half and three quarters of the way down
    const by = new Map<number, number[]>();
    for (const l of t.lines) (by.get(l.si) ?? by.set(l.si, []).get(l.si)!).push(l.row);
    const [si, rows] = [...by].sort((a, b) => b[1].length - a[1].length)[0];
    rows.sort((a, b) => a - b);
    for (const at of [rows.length >> 2, rows.length >> 1, (rows.length * 3) >> 2]) assert.throws(() => fillWorkbook(putRow(bytes, t.file.sheets[si].name, rows[at]), t), /no copy was made/, `file ${i}, row ${rows[at]}`);
  }
  console.log(`real BOQs: ${n} files, ${lines} lines, ${left} left out as imported`);
});
