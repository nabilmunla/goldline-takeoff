// 0.24.0, review findings A1, A6 and A7: a schedule's width and height are read by their headings, never by where they
// stand; a unit in a heading is for both halves of a size; a size no door has is named. Every name here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXlsx, type XWorkbook } from '../src/engine/xlsx';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { analyseDoorSchedule, doorSheet, guessDoorsAt, doorColsFor, countColumn } from '../src/engine/qto/doorsched';
import { analyseBeamSchedule, beamRows, type MemberCat } from '../src/engine/qto/beamsched';

type Cell = string | number | null;
const book = (rows: Cell[][]): XWorkbook => readXlsx(writeXlsx([{ name: 'Schedule', rows }]));
const read = (rows: Cell[][]) => {
  const wb = book(rows), p = analyseDoorSchedule(wb);
  assert.ok(p, 'a door schedule is found: ' + JSON.stringify(rows[0]));
  return { wb, p: p!, ...doorSheet(wb, p!) };
};
const D = ['D01', 'D02', 'D03'];
const W = [900, 1000, 1200], H = [2100, 2200, 2100], CW = [800, 900, 1100], CH = [2050, 2150, 2050], N = [4, 2, 3];
/** a column of values for a heading: its letter stands for what is in it */
const COL: Record<string, Cell[]> = { d: D, w: W, h: H, W: CW, H: CH, n: N, t: ['Timber', 'Metal', 'Metal'], l: ['Lobby', 'Store', 'Plant'], f: ['60', '30', '60'], s: [1, 2, 3], one: [1, 2, 1],
  p: ['900 x 2100', '1000 x 2200', '1200 x 2100'], P: ['800 x 2050', '900 x 2150', '1100 x 2050'], k: [45, 45, 54], F: [100, 100, 100], big: [1000, 1100, 1300], High: [2150, 2250, 2150] };

/** [heading, what is under it] per column; structural sizes 900 x 2100 ..., or `clear` ones 800 x 2050 */
const HEADS: { h: [string, string][]; clear?: boolean; only?: 'clear' }[] = [
  // the review's own
  { h: [['Door Type', 'd'], ['Qty', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Type', 'd'], ['Nos', 'n'], ['Width (mm)', 'w'], ['Height (mm)', 'h']] },
  { h: [['Door Type', 'd'], ['Width', 'w'], ['Height', 'h'], ['Qty', 'n'], ['Description', 't']] },
  // the mark
  { h: [['Type', 'd'], ['W', 'w'], ['H', 'h'], ['No. off', 'n']] },
  { h: [['Door Ref', 'd'], ['Nos.', 'n'], ['W', 'w'], ['H', 'h']] },
  { h: [['Door Ref.', 'd'], ['No. of Doors', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Mark', 'd'], ['Quantity', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Door Mark', 'd'], ['Total Nos', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Door Type Ref', 'd'], ['Total', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Type No.', 'd'], ['Nr', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Type', 'd'], ['No.', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Door Type', 'd'], ['Door Nos', 'n'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Nos', 'n'], ['Door Type', 'd'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Component', 'd'], ['Nos', 'n'], ['Width', 'w'], ['Height', 'h']] },
  // leaves
  { h: [['Door No.', 'd'], ['Leaf', 'one'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Door No.', 'd'], ['No. of leaves', 'one'], ['Opening', 'w'], ['', 'h']] },
  { h: [['Door Type', 'd'], ['Leaves', 'one'], ['Qty', 'n'], ['Size', 'p']] },
  // the sizes
  { h: [['Type', 'd'], ['Qty', 'n'], ['Height', 'h'], ['Width', 'w']] },
  { h: [['Type', 'd'], ['Qty', 'n'], ['Frame width', 'w'], ['Frame height', 'h']] },
  { h: [['Door Type', 'd'], ['Frame width', 'big'], ['Frame height', 'High'], ['Structural width', 'w'], ['Structural height', 'h']] },
  { h: [['Door Type', 'd'], ['Nos', 'n'], ['Structural opening', 'p'], ['Clear opening', 'P']], clear: true },
  { h: [['Door Type', 'd'], ['Nos', 'n'], ['Clear opening width', 'W'], ['Clear opening height', 'H']], only: 'clear' },
  { h: [['Door Type', 'd'], ['Qty', 'n'], ['Clear opening W', 'W'], ['Clear opening H', 'H'], ['Structural opening W', 'w'], ['Structural opening H', 'h']], clear: true },
  { h: [['Door Type', 'd'], ['Qty', 'n'], ['Size (W x H)', 'p']] },
  { h: [['Door Type', 'd'], ['Vision panel width', 'F'], ['Vision panel height', 'F'], ['Width', 'w'], ['Height', 'h']] },
  { h: [['Door Ref', 'd'], ['Type', 't'], ['Location', 'l'], ['Fire rating', 'f'], ['Thickness', 'k'], ['Qty', 'n'], ['Opening', 'w'], ['', 'h']] },
];
for (const [title, top] of [['', []], [' under a title', [['DOOR SCHEDULE']]]] as [string, Cell[][]][]) {
  test('A1: sizes are read by their headings' + title, () => {
    for (const { h, clear, only } of HEADS) {
      const name = h.map((x) => x[0]).join(' | ');
      const { rows } = read([...top, h.map((x) => x[0] || null), ...D.map((_, i) => h.map((x) => COL[x[1]][i]))]);
      assert.deepEqual(rows.map((r) => r.tag), D, name);
      if (only !== 'clear') assert.deepEqual(rows.map((r) => [r.sw, r.sh]), W.map((w, i) => [w / 1000, H[i] / 1000]), name);
      if (clear || only) assert.deepEqual(rows.map((r) => [r.cw, r.ch]), CW.map((w, i) => [w / 1000, CH[i] / 1000]), name + ' (clear)');
      if (only) assert.ok(rows.every((r) => !r.sw && !r.sh), name);
    }
  });
}

test('A1: a quantity, a number or a leaf count is never a size, also where no heading names one', () => {
  for (const h of ['Qty', 'Nos', 'No. of leaves', 'Leaf', 'No.', 'Item count', 'Whatever', null]) {
    const r = read([['Door No.', h, 'AA', 'BB'], ['D01', 1, 900, 2100], ['D02', 2, 1800, 2100], ['D03', 2, 1800, 2400]]);
    assert.deepEqual([r.p.cols.sw, r.p.cols.sh], [3, 4], String(h));
  }
  // nothing but counts: no sizes at all
  assert.equal(analyseDoorSchedule(book([['Door Type', 'Qty', 'Leaves'], ['D01', 4, 2], ['D02', 2, 1]])), null);
  // the headings row chosen by hand gives the same
  const wb = book([['Door Type', 'Qty', 'Width', 'Height'], ['D01', 4, 900, 2100], ['D02', 2, 1000, 2200]]);
  const g = guessDoorsAt(wb, 'Schedule', 1);
  assert.deepEqual(doorColsFor(g.mode, g.all), { tag: 1, sw: 3, sh: 4 });
});

test('A1: "Type" is the mark only where there is no other and its cells are marks', () => {
  const a = read([['Door No.', 'Type', 'Width', 'Height'], ['101', 'D1', 900, 2100], ['102', 'D2', 1000, 2100]]);
  assert.deepEqual([a.p.cols.tag, a.p.cols.desc], [1, 2]);
  // (doors numbered 1, 2, 3 with a type: the doors, as before)
  const b = read([['No.', 'Type', 'Width', 'Height'], [1, 'D1', 900, 2100], [2, 'D1', 900, 2100], [3, 'D2', 1000, 2100]]);
  assert.deepEqual([b.p.cols.tag, b.p.cols.desc], [1, 2]);
  assert.equal(analyseDoorSchedule(book([['Type', 'Width', 'Height'], ['Single leaf, painted', 900, 2100], ['Double leaf, painted', 1800, 2100]])), null);
});

test('A1: headings above a group\'s name, the mark under a heading the app does not know', () => {
  const { p, rows } = read([['Component', 'Nos', 'Width', 'Height'], ['GROUND FLOOR'], ['D01', 4, 900, 2100], ['D02', 2, 1000, 2200]]);
  assert.equal(p.header, 1);
  assert.deepEqual(rows.map((r) => [r.tag, r.sw, r.sh]), [['D01', 0.9, 2.1], ['D02', 1, 2.2]]);
});

test('A1: the import can name the quantity column it does not use', () => {
  const wb = book([['Door Type', 'Qty', 'Width', 'Height'], ['D01', 4, 900, 2100], ['D02', 2, 1000, 2200]]);
  assert.deepEqual(countColumn(wb, 'Schedule', 1, [1, 3, 4]), { letter: 'B', head: 'Qty' });
  // (chosen by hand for something: it is used)
  assert.equal(countColumn(wb, 'Schedule', 1, [1, 2, 4]), null);
  assert.equal(countColumn(book([['Door Nos', 'Width', 'Height'], ['D01', 900, 2100]]), 'Schedule', 1, [1, 2, 3]), null);
});

const member = (rows: Cell[][], cat: MemberCat) => {
  const wb = book(rows), p = analyseBeamSchedule(wb, cat);
  assert.ok(p, `a ${cat} schedule is found: ` + JSON.stringify(rows[0]));
  return beamRows(wb, p!, cat).map((r) => [r.name, r.w, r.d, ...(cat === 'ftg' ? [r.t] : [])]);
};
test('A1: the members\' schedules: a quantity is never a size either', () => {
  for (const [mark, n] of [['Type', 'Nos'], ['Mark', 'Qty'], ['Element', 'Nos'], ['Pile cap mark', 'No. off'], ['Element', null]] as [string, string | null][]) {
    const say = mark + ' | ' + n;
    assert.deepEqual(member([[mark, n, 'Width', 'Depth'], ['B1', 4, 300, 600], ['B2', 2, 250, 500]], 'beam'), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]], say);
    assert.deepEqual(member([[mark, n, 'L', 'W', 'D'], ['F1', 4, 1500, 1200, 500], ['F2', 2, 2000, 1800, 600]], 'ftg'), [['F1', 1.5, 1.2, 0.5], ['F2', 2, 1.8, 0.6]], say);
  }
  assert.deepEqual(member([['Column Nos', 'Column Type', 'Width', 'Depth'], [4, 'C1', 400, 600], [2, 'C2', 400, 400]], 'col'), [['C1', 0.4, 0.6], ['C2', 0.4, 0.4]]);
});

const szs = (rows: Cell[][]) => read(rows).rows.map((r) => [r.sw ?? r.cw, r.sh ?? r.ch]);
const OK = [[0.9, 2.1], [1, 2.2]];
test('A6: a unit in the heading holds for both halves of a size in two columns', () => {
  const cm = [['D01', 90, 210], ['D02', 100, 220]], mm = [['D01', 900, 2100], ['D02', 1000, 2200]], m = [['D01', 0.9, 2.1], ['D02', 1, 2.2]];
  for (const [w, h, rows] of [
    ['Size (cm)', null, cm], ['Opening (cm)', null, cm], ['Clear opening (cm)', null, cm], ['Width (cm)', 'Height', cm], ['Width', 'Height (cm)', cm], ['Size (cm)', 'Size (cm)', cm],
    ['Size (mm)', null, mm], ['Size (m)', null, m], ['Width (m)', 'Height', m],
    // (each in its own)
    ['Width (cm)', 'Height (mm)', [['D01', 90, 2100], ['D02', 100, 2200]]],
    // (a unit that can't be right for the numbers under it is not lent, nor kept)
    ['Width (cm)', 'Height', [['D01', 90, 2100], ['D02', 100, 2200]]], ['Size (cm)', null, mm], ['Width (cm)', 'Height', mm], ['Size (mm)', null, m],
  ] as [string, string | null, Cell[][]][]) assert.deepEqual(szs([['Door No.', w, h], ...rows]), OK, w + ' | ' + h);
  // height first
  assert.deepEqual(szs([['Door No.', 'Size (cm)', null], ['D01', 210, 90], ['D02', 220, 100]]), OK);
  // the opening's unit is not the clear one's
  assert.deepEqual(read([['Door No.', 'Structural width (cm)', 'Structural height', 'Clear width', 'Clear height'], ['D01', 90, 210, 800, 2050], ['D02', 100, 220, 900, 2150]]).rows.map((r) => [r.sw, r.sh, r.cw, r.ch]),
    [[0.9, 2.1, 0.8, 2.05], [1, 2.2, 0.9, 2.15]]);
});

test('A6: a size no door has is named, with its row, not taken without a word', () => {
  const r = read([['Door No.', 'Width', 'Height'], ['D01', 900, 2100], ['D02', 90, 210], ['D03', 9000, 2100], ['D04', 900, null], ['D05', 300, 6000]]);
  assert.equal(r.rows.length, 5, 'they are read all the same: a gate may be that wide');
  assert.deepEqual(r.odd, [3, 4]);
  const one = read([['Door No.', 'Size'], ['D01', '900 x 2100'], ['D02', '90 x 210'], ['D03', '900 x 21000']]);
  assert.deepEqual(one.odd, [3, 4]);
  assert.deepEqual(read([['Door No.', 'Width', 'Height', 'Clear width', 'Clear height'], ['D01', 900, 2100, 80, 2050]]).odd, [2]);
});

test('A7: a unit in the heading holds for "90 x 210" in one cell', () => {
  for (const [h, a, b] of [
    ['Size (cm)', '90 x 210', '100 x 220'], ['Size (W x H) (cm)', '90 x 210', '100x220'], ['Size in cm (W x H)', '90 × 210', '100/220'], ['Opening (cm)', '90 x 210', '100 x 220'], ['Clear opening (cm)', '90 x 210', '100 x 220'],
    ['Size (mm)', '900 x 2100', '1000 x 2200'], ['Size (m)', '0.9 x 2.1', '1.0 x 2.2'],
    // (the cell says its own; or the heading's can't be right)
    ['Size (cm)', '900 mm x 2100 mm', '1000mm x 2200mm'], ['Size (cm)', '900 x 2100', '1000 x 2200'], ['Size (m)', '900 x 2100', '1000 x 2200'], ['Size (cm)', '0.9 x 2.1', '1.0 x 2.2'],
    // (the order the cell itself names them in, whatever the heading says)
    ['Size', '2100H x 900W', '2200H x 1000W'], ['Size (mm)', 'H2100 x W900', 'H 2200 x W 1000'], ['Size', '2100(H) x 900(W)', '2200mm H x 1000mm W'], ['Size (W x H)', '2100H x 900W', '2200H x 1000W'],
    ['Size (H x W)', '900W x 2100H', '2200H x 1000W'], ['Size', '900W x 2100H', 'W1000 x H2200'], ['Size (cm)', '210H x 90W', '220H x 100W'], ['Size', '2100 x 900W', '2200H x 1000'],
    // (the order the heading names them in)
    ['Size (H x W)', '2100 x 900', '2200 x 1000'], ['Height x Width (cm)', '210 x 90', '220 x 100'],
  ]) {
    const r = read([['Door No.', h, 'Description'], ['D01', a, 'wood'], ['D02', b, 'metal']]);
    assert.deepEqual(r.rows.map((x) => [x.sw ?? x.cw, x.sh ?? x.ch]), OK, h + ': ' + a);
    assert.deepEqual(r.odd, [], h);
  }
  // two leaves of 90, and a leaf's thickness after
  assert.deepEqual(szs([['Door No.', 'Size (cm)'], ['D01', '2 x 90 x 210'], ['D02', '90 x 210 x 4.5']]), [[1.8, 2.1], [0.9, 2.1]]);
});

test('A6, A7: the members\' schedules: the same', () => {
  assert.deepEqual(member([['Beam mark', 'Size (cm)', null], ['B1', 30, 60], ['B2', 25, 50]], 'beam'), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]]);
  assert.deepEqual(member([['Beam mark', 'Width (cm)', 'Depth'], ['B1', 30, 60], ['B2', 25, 50]], 'beam'), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]]);
  assert.deepEqual(member([['Beam mark', 'Width (cm)', 'Depth'], ['B1', 30, 600], ['B2', 25, 500]], 'beam'), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]]);
  assert.deepEqual(member([['Beam mark', 'Size (cm)'], ['B1', '30 x 60'], ['B2', '25 x 50']], 'beam'), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]]);
  assert.deepEqual(member([['Beam mark', 'Size (cm)'], ['B1', '300 x 600'], ['B2', '250 x 500']], 'beam'), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]]);
  assert.deepEqual(member([['Column', 'Size (cm)'], ['C1', '40 x 60'], ['C2', '40 x 40']], 'col'), [['C1', 0.4, 0.6], ['C2', 0.4, 0.4]]);
  assert.deepEqual(member([['Footing', 'Size (cm)', null, null], ['F1', 150, 120, 50], ['F2', 200, 180, 60]], 'ftg'), [['F1', 1.5, 1.2, 0.5], ['F2', 2, 1.8, 0.6]]);
  assert.deepEqual(member([['Footing', 'Size (cm)'], ['F1', '150 x 120 x 50'], ['F2', '200 x 180 x 60']], 'ftg'), [['F1', 1.5, 1.2, 0.5], ['F2', 2, 1.8, 0.6]]);
});
