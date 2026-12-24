// 0.24.0, 3.3 "Copy from the drawing": a boxed schedule becomes rows and columns. The words and the drawing are those
// of the app's own engine on made-up sheets (r024-copy-pdf.mjs); the table goes to Excel and into the door schedule
// import with no column touched.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startEngine, openDoc, closeDoc, docs, pageWords, renderRaw } from '../src/ui/takeoff/pdfcore';
import { wordsIn, turnWords, turnRules, textRunsUp, ruleLengths, rulesFromPixels, makeTable, tableSheet, toTsv, toHtml, cellValue, rowList, NO_RULES, type PageTable, type Rules, type TWord } from '../src/engine/qto/pagetable';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { readXlsx } from '../src/engine/xlsx';
import { analyseDoorSchedule, doorSheet } from '../src/engine/qto/doorsched';
import type { Box } from '../src/engine/qto/geometry';
// @ts-ignore (plain JavaScript, shared with the e2e)
import { pdfOf, schedule } from './r024-copy-pdf.mjs';

before(async () => {
  const wasm = readFileSync(join(process.cwd(), 'node_modules/@embedpdf/pdfium/dist/pdfium.wasm'));
  await startEngine(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer);
});

/** what the app does with a box on a sheet: the words, a drawing of the box, its lines, the table */
function read(pdf: Buffer, box: Box, rot = 0): { t: PageTable | null; words: TWord[]; rules: Rules } {
  openDoc('pt', pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer);
  try {
    const d = docs.get('pt')!;
    const words = wordsIn(pageWords(d, 0), box);
    const s = 2;
    const W = Math.ceil((box.x1 - box.x0) * s), H = Math.ceil((box.y1 - box.y0) * s);
    const px = renderRaw(d, 0, s, box.x0 * s, box.y0 * s, W, H, 1);
    const lum = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) lum[i] = (px[4 * i] * 77 + px[4 * i + 1] * 150 + px[4 * i + 2] * 29) >> 8;
    const len = ruleLengths(words);
    const rules = turnRules(rulesFromPixels(lum, W, H, s, box.x0, box.y0, len.minV, len.minH), rot);
    const turned = turnWords(words, rot);
    return { t: makeTable(turned, rules), words: turned, rules };
  } finally { closeDoc('pt'); }
}

const page = (made: any, turn: string | null = null) => pdfOf([{ w: 800, h: 600, texts: made.texts, lines: made.lines, turn }]);
const book = (t: PageTable) => readXlsx(writeXlsx([tableSheet(t)]));
/** the doors the app's own import reads from the table, with no column touched */
function doors(t: PageTable) {
  const wb = book(t);
  const plan = analyseDoorSchedule(wb);
  assert.ok(plan, 'the import finds the schedule');
  const got = doorSheet(wb, plan!);
  assert.deepEqual([got.off, got.two], [[], []], 'no row off its headings');
  return got.rows.map((r) => [r.tag, r.loc ?? '', r.desc ?? '', r.sw ?? null, r.sh ?? null]);
}

const WANT = [
  ['D01', 'Lobby', 'Timber door, one leaf', 0.9, 2.1],
  ['D02', 'Store', 'Steel door with louvre, painted both faces', 1, 2.1],
  ['D03', 'Office 1', 'Glazed door', 0.9, 2.4],
  ['D04', 'Office 2', '', 1.2, 2.4],
  ['D05', 'Pantry', 'Timber door, one leaf', 0.8, 2.1],
  ['D06', 'Plant room', 'Steel door, two leaves', 1.8, 2.2],
];

test('a ruled door schedule: merged cells, a two-line heading, a wrapped description, empty cells, headings again half way', () => {
  const m = schedule();
  const { t } = read(page(m), m.box);
  assert.ok(t!.ruled);
  assert.deepEqual(t!.off, []);
  assert.equal(t!.repeated, 1, 'the headings written again are left out, and said');
  assert.equal(t!.head, 4, 'the title and two lines of headings, not the floor under them');
  assert.equal(t!.tables, 1);
  assert.deepEqual(t!.rows.map((r) => r.join('|')), [
    'DOOR SCHEDULE - BLOCK T|||||',
    '|||||',
    'DOOR NO.|LOCATION|DESCRIPTION|OPENING (mm)||REMARKS',
    '|||WIDTH|HEIGHT|',
    'GROUND FLOOR|||||',
    'D01|Lobby|Timber door, one leaf|900|2100|FD30',
    'D02|Store|Steel door with louvre, painted both faces|1000|2100|',
    'D03|Office 1|Glazed door|900|2400|',
    'D04|Office 2||1200|2400|Pair',
    'FIRST FLOOR|||||',
    'D05|Pantry|Timber door, one leaf|800|2100|',
    'D06|Plant room|Steel door, two leaves|1800|2200|FD60',
  ]);
  const has = (r1: number, c1: number, r2: number, c2: number) => assert.ok(t!.merges.some((x) => x.r1 === r1 && x.c1 === c1 && x.r2 === r2 && x.c2 === c2), `merge ${r1},${c1} - ${r2},${c2}: ${JSON.stringify(t!.merges)}`);
  has(0, 0, 0, 5);
  has(2, 3, 2, 4);
  has(2, 0, 3, 0);
  has(4, 0, 4, 5);
  assert.deepEqual(doors(t!), WANT);
});

test('the Excel file: merged cells, headings bold, numbers as numbers, marks as text', () => {
  const m = schedule();
  const { t } = read(page(m), m.box);
  const sh = book(t!).sheet('Table');
  assert.equal(sh.merges.length, t!.merges.length);
  assert.ok(sh.merges.some((x) => x.r1 === 3 && x.r2 === 3 && x.c1 === 4 && x.c2 === 5), 'D3:E3');
  assert.equal(typeof sh.rows.get(6)![4].v, 'number');
  assert.equal(sh.rows.get(6)![1].v, 'D01');
});

test('the same schedule without ruled lines, with upright lines only, and with level lines only', () => {
  for (const rules of ['none', 'cols', 'rows'] as const) {
    const m = schedule({ rules, again: false, note: true });
    const { t } = read(page(m), m.box);
    assert.equal(t!.ruled, rules === 'cols', rules);
    assert.deepEqual(t!.off, [], rules + ': ' + t!.rows.map((r) => r.join('|')).join('\n'));
    assert.deepEqual(doors(t!), WANT, rules + ':\n' + t!.rows.map((r) => r.join('|')).join('\n'));
  }
});

test('a sheet the PDF says is turned, and one drawn sideways that the user turns', () => {
  const m = schedule();
  const said = read(page(m, 'rotate'), m.box);
  assert.deepEqual(doors(said.t!), WANT);
  // drawn sideways and not said: on the unturned sheet the box is the schedule's box turned back
  const b = m.box, box = { x0: b.y0, y0: 800 - b.x1, x1: b.y1, y1: 800 - b.x0 };
  const flat = read(page(m, 'sideways'), box);
  assert.ok(textRunsUp(flat.words), 'as it stands, the writing runs up the page');
  const turned = read(page(m, 'sideways'), box, 1);
  assert.ok(!textRunsUp(turned.words));
  assert.deepEqual(turned.t!.off, []);
  assert.deepEqual(doors(turned.t!), WANT);
});

// ---- words and lines given directly
const w = (t: string, x0: number, y0: number, size = 8): TWord => ({ t, x0, y0, x1: x0 + t.length * size * 0.55, y1: y0 + size * 0.75 });
const grid = (xs: number[], ys: number[]): Rules => ({ v: xs.map((at) => ({ at, from: ys[0], to: ys[ys.length - 1] })), h: ys.map((at) => ({ at, from: xs[0], to: xs[xs.length - 1] })) });

test('words over a column line are said, not moved in silence; a long name running on stays in its column', () => {
  const rules = grid([0, 60, 120, 180], [0, 20, 40, 60]);
  const words = [w('MARK', 4, 6), w('NAME', 64, 6), w('SIZE', 124, 6), w('D1', 4, 26), w('A_very_long_name', 63, 26), w('900', 150, 26), w('D2', 4, 46), w('astride', 45, 46), w('800', 130, 46)];
  const t = makeTable(words, rules)!;
  assert.equal(t.rows[1][1], 'A_very_long_name', 'starts where its column starts');
  assert.deepEqual(t.off, [2]);
});

test('no words: no table; a table ruled only round its outside and under its headings has a row a line', () => {
  assert.equal(makeTable([], NO_RULES), null);
  const rules: Rules = { v: [0, 60, 120].map((at) => ({ at, from: 0, to: 80 })), h: [0, 20, 80].map((at) => ({ at, from: 0, to: 120 })) };
  const words = [w('ROOM', 4, 6), w('FLOOR', 64, 6), w('Lobby', 4, 26), w('Stone', 64, 26), w('Office', 4, 38), w('Carpet', 64, 38), w('Store', 4, 50), w('Screed', 64, 50)];
  const t = makeTable(words, rules)!;
  assert.deepEqual(t.rows, [['ROOM', 'FLOOR'], ['Lobby', 'Stone'], ['Office', 'Carpet'], ['Store', 'Screed']]);
});

test('two tables one under the other are not mixed into one set of columns', () => {
  const a = grid([0, 60, 120], [0, 20, 40, 60]), b = grid([0, 30, 90, 160], [100, 120, 140]);
  const words = [w('MARK', 4, 6), w('WIDTH', 64, 6), w('D1', 4, 26), w('900', 64, 26), w('D2', 4, 46), w('800', 64, 46), w('REF', 4, 106), w('TYPE', 34, 106), w('AREA', 94, 106), w('W1', 4, 126), w('Fixed', 34, 126), w('2.5', 94, 126)];
  const t = makeTable(words, { v: [...a.v, ...b.v], h: [...a.h, ...b.h] })!;
  assert.equal(t.tables, 2);
  assert.deepEqual(t.rows[1], ['D1', '900', '']);
  assert.deepEqual(t.rows[t.rows.length - 1], ['W1', 'Fixed', '2.5']);
});

test('copied for Excel: tabs and lines, a text that looks like a formula stays text, numbers read as numbers', () => {
  const t = makeTable([w('=1+1', 4, 6), w('-1,200', 80, 6), w('007', 4, 26), w('900', 80, 26)])!;
  assert.equal(toTsv(t.rows), "'=1+1\t-1,200\r\n007\t900");
  assert.match(toHtml(t), /<td style="mso-number-format:'\\@'">=1\+1<\/td>/);
  assert.match(toHtml(t), /<td style="mso-number-format:'\\@'">007<\/td>/);
  assert.equal(cellValue('1,234.50'), 1234.5);
  assert.equal(cellValue('007'), '007');
  assert.equal(cellValue('900 x 2100'), '900 x 2100');
  assert.equal(rowList([3]), 'row 4');
  assert.equal(rowList([3, 8, 11]), 'rows 4, 9 and 12');
});

test('pasted into Excel: what is text on the drawing stays text (1-2 is no date, 2E05 no number), by the rule of the saved file', () => {
  const texts = ['1-2', '3/4', 'MAR1', '2E05', '(15)', '15%', '1:50', 'TRUE', '1.', '.5', '+5', '12 3/4', '10 May', '1234567890123456', '007', 'D01', '#N/A', '=1+1'];
  const nums = ['1,250.5', '900', '-3.2'];
  const t: PageTable = { rows: [['MARK', '2024'], ...[...texts, ...nums, ''].map((c) => [c, 'x'])], merges: [], ruled: true, head: 1, off: [], joined: 0, repeated: 0, tables: 1 };
  const html = toHtml(t).split('<tr>').slice(1).map((r) => r.split('<td').slice(1));
  const asText = (r: number, c: number) => html[r][c].startsWith(" style=\"mso-number-format:'\\@'\">");
  const saved = tableSheet(t).rows;
  const savedText = (r: number, c: number) => { const v = saved[r][c]; return typeof (v && typeof v === 'object' && 'v' in v ? v.v : v) === 'string'; };
  for (const [r, row] of t.rows.entries()) for (const [c, s] of row.entries()) if (s) assert.equal(asText(r, c), savedText(r, c), s);
  assert.deepEqual(t.rows.filter((_, r) => asText(r, 0)).map((r) => r[0]), ['MARK', ...texts]);
  assert.ok(asText(0, 1), 'a heading 2024 is a word');
  assert.ok(!asText(t.rows.length - 1, 0), 'an empty cell carries nothing');
});
