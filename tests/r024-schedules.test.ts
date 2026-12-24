// 0.24.0, item 13: "importing excel requires incorrect cells. for example, for doors, size for width and height is
// required in one column. which is not correct." Whether the sizes are in two columns or one is read from the cells,
// not only from the headings, for every schedule. Every name and number here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { readXlsx, type XWorkbook } from '../src/engine/xlsx';
import { analyseDoorSchedule, doorRows, columnsOf, doorColsFor, guessDoorsAt, markRows } from '../src/engine/qto/doorsched';
import { analyseBeamSchedule, beamRows, beamColsFor, guessBeamsAt, nextTypeName, type MemberCat } from '../src/engine/qto/beamsched';

type Cell = string | number | null;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (c: number) => String.fromCharCode(65 + c);

/** a workbook of one sheet; merges as "A1:B1" */
function book(rows: Cell[][], merges: string[] = [], name = 'Schedule'): XWorkbook {
  const xml = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => {
    if (v === null) return '';
    const ref = colName(c) + (i + 1);
    return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return readXlsx(zipSync({
    'xl/workbook.xml': strToU8(`<workbook xmlns:r="r"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${xml}</sheetData>${merges.length ? `<mergeCells>${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}</worksheet>`),
  }));
}
const door = (wb: XWorkbook) => {
  const p = analyseDoorSchedule(wb)!;
  assert.ok(p, 'a door schedule is found');
  return { p, rows: doorRows(wb, p) };
};
const member = (wb: XWorkbook, cat: MemberCat) => {
  const p = analyseBeamSchedule(wb, cat)!;
  assert.ok(p, `a ${cat} schedule is found`);
  return { p, rows: beamRows(wb, p, cat) };
};
const sizes = (r: { sw?: number | null; sh?: number | null; cw?: number | null; ch?: number | null }) => [r.sw, r.sh, r.cw, r.ch];

// his layout: a group row above, sizes in separate columns, a frame finish that is not a size
const HIS = ['DOOR NUMBER', 'DOOR MATERIAL', 'LEVEL', 'STRUCTURAL WIDTH', 'STRUCTURAL HEIGHT', 'CLEAR OPEN(ING) W', 'CLEAR OPEN(ING) H', 'FRAME FINISH'];
const HIS_ROWS: Cell[][] = [
  ['DR-001', 'TIMBER', 'GROUND FLOOR', 1000, 2400, 900, 2300, 'PAINTED STEEL'],
  ['DR-002', 'STEEL', 'GROUND FLOOR', 1800, 2400, 1700, 2300, 'POWDER COATED'],
  ['DR-003', 'TIMBER', 'LEVEL 01', 900, 2100, 800, 2000, 'PAINTED STEEL'],
];
for (const [what, top, merges] of [
  ['two groups side by side', [['DOOR', null, null, null, null, 'SCHEDULE_ARCH', null, null]], ['A1:E1', 'F1:H1']],
  ['two rows of titles', [['DOOR'], ['SCHEDULE_ARCH']], ['A1:H1', 'A2:H2']],
] as [string, Cell[][], string[]][]) {
  test(`his door schedule (${what}): width and height in two columns, the frame finish is no size`, () => {
    const { p, rows } = door(book([...top, HIS, ...HIS_ROWS], merges));
    assert.equal(p.header, top.length + 1);
    assert.deepEqual(p.cols, { tag: 1, desc: 2, loc: 3, sw: 4, sh: 5, cw: 6, ch: 7 });
    assert.equal(p.mode, 'two');
    assert.deepEqual(rows.map((r) => r.tag), ['DR-001', 'DR-002', 'DR-003']);
    assert.deepEqual(sizes(rows[0]), [1, 2.4, 0.9, 2.3]);
    assert.equal(rows[0].desc, 'TIMBER');
    assert.equal(rows[0].loc, 'GROUND FLOOR');
  });
}

test('doors: Width and Height, plain', () => {
  const { p, rows } = door(book([['Door No.', 'Type', 'Width', 'Height'], ['D01', 'Flush', 900, 2100], ['D02', 'Flush', 1000, 2100]]));
  assert.equal(p.mode, 'two');
  assert.deepEqual(p.cols, { tag: 1, desc: 2, sw: 3, sh: 4 });
  assert.deepEqual(sizes(rows[1]), [1, 2.1, undefined, undefined]);
});

test('doors: "SIZE (W x H)" in one column, however the cross is written', () => {
  const { p, rows } = door(book([['DOOR REF', 'SIZE (W x H)'], ['D01', '900 x 2100'], ['D02', '900X2100'], ['D03', '0.9 x 2.1']]));
  assert.equal(p.mode, 'one');
  assert.deepEqual(p.cols, { tag: 1, ssz: 2 });
  for (const r of rows) assert.deepEqual([r.sw, r.sh], [0.9, 2.1], r.tag);
});

test('doors: a heading that says width but whose cells hold both sizes', () => {
  const { p, rows } = door(book([['Tag', 'Width / Height'], ['D01', '900 x 2100'], ['D02', '1000 x 2100']]));
  assert.equal(p.mode, 'one');
  assert.deepEqual(p.cols, { tag: 1, ssz: 2 });
  assert.deepEqual([rows[1].sw, rows[1].sh], [1, 2.1]);
});

for (const [what, first, second] of [['width first', 900, 2100], ['height first', 2100, 900]] as [string, number, number][]) {
  test(`doors: "Size" merged over two number columns, ${what}`, () => {
    const { p, rows } = door(book([['Mark', 'Size', null], [null, null, null], ['D01', first, second], ['D02', first, second]], ['B1:C1', 'A1:A2']));
    assert.equal(p.mode, 'two');
    assert.deepEqual([rows[0].sw, rows[0].sh], [0.9, 2.1]);
    assert.equal(p.cols.ssz, undefined);
  });
}
test('doors: "Size" written once over the first of two number columns, not merged', () => {
  const { p, rows } = door(book([['Mark', 'Size (mm)'], ['D01', 900, 2100], ['D02', 1000, 2100]]));
  assert.equal(p.mode, 'two');
  assert.deepEqual([rows[0].sw, rows[0].sh], [0.9, 2.1]);
});

test('doors: a heading "Frame" holding text is not a size; with sizes in it, it is', () => {
  const a = door(book([['Door No.', 'Frame', 'Width', 'Height'], ['D01', 'Hardwood', 900, 2100]]));
  assert.deepEqual(a.p.cols, { tag: 1, sw: 3, sh: 4 });
  const b = door(book([['Door No.', 'Frame finish', 'Width', 'Height'], ['D01', 'PPC', 900, 2100]]));
  assert.deepEqual(b.p.cols, { tag: 1, desc: 2, sw: 3, sh: 4 });
  // a frame's own profile is not the door
  const c = door(book([['Door No.', 'Frame', 'Opening'], ['D01', '100 x 50', '900 x 2100']]));
  assert.deepEqual(c.p.cols, { tag: 1, ssz: 3 });
});

test('doors: no headings at all', () => {
  const { p, rows } = door(book([['D01', 'Single leaf timber', 900, 2100], ['D02', 'Double leaf', 1800, 2400]]));
  assert.equal(p.header, 0);
  assert.equal(p.mode, 'two');
  assert.deepEqual([p.cols.tag, p.cols.sw, p.cols.sh], [1, 3, 4]);
  assert.deepEqual(rows.map((r) => [r.tag, r.sw, r.sh]), [['D01', 0.9, 2.1], ['D02', 1.8, 2.4]]);
  const one = door(book([['D01', '900x2100'], ['D02', '1000x2100']]));
  assert.equal(one.p.mode, 'one');
  assert.equal(one.rows.length, 2);
});

test('a price list or a bill is still not a door schedule', () => {
  assert.equal(analyseDoorSchedule(book([['Item', 'Description', 'Qty', 'Rate'], ['A', 'Concrete', 10, 400], ['B', 'Blockwork', 12, 80]])), null);
  assert.equal(analyseDoorSchedule(book([['D1', 'x'], ['D2', 'y']])), null);
});

test('columns for the panel: heading and three values from the file', () => {
  const wb = book([['Door No.', 'Width', 'Height', null], ['GROUND FLOOR'], ['D01', 900, 2100, 'note'], ['D02', 1000, 2100], ['D03', 1800, 2400], ['D04', 800, 2100]]);
  const cols = columnsOf(wb, 'Schedule', 1, 1);
  assert.deepEqual(cols.map((c) => [c.c, c.letter, c.head, c.samples]), [
    [1, 'A', 'Door No.', ['D01', 'D02', 'D03']],
    [2, 'B', 'Width', ['900', '1000', '1800']],
    [3, 'C', 'Height', ['2100', '2100', '2400']],
    [4, 'D', '', ['note']],
  ]);
});

test('columns for the panel: his headings without the title over them; "Width" keeps its group', () => {
  const his = book([['SCHEDULE_ARCH'], ['DOOR NUMBER', 'STRUCTURAL WIDTH'], ['DR-001', 900]], ['A1:B1']);
  assert.deepEqual(columnsOf(his, 'Schedule', 2, 1).map((c) => c.head), ['DOOR NUMBER', 'STRUCTURAL WIDTH']);
  const two = book([['Door No.', 'Structural', null, 'Clear', null], [null, 'Width', 'Height', 'Width', 'Height'], ['D01', 900, 2100, 800, 2000]], ['B1:C1', 'D1:E1']);
  assert.deepEqual(columnsOf(two, 'Schedule', 2, 1).map((c) => c.head), ['Door No.', 'Structural Width', 'Structural Height', 'Clear Width', 'Clear Height']);
});

test('beams: "Size" merged over two columns; "Section" holding text is no size', () => {
  const { p, rows } = member(book([['Beam', 'Section', 'Size', null], ['B1', 'A-A', 300, 600], ['B2', 'B-B', 250, 500]], ['C1:D1']), 'beam');
  assert.equal(p.mode, 'two');
  assert.deepEqual(p.cols, { mark: 1, w: 3, d: 4 });
  assert.deepEqual(rows.map((r) => [r.name, r.w, r.d]), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]]);
});
test('beams: one column "300 x 600" under a heading that says width', () => {
  const { p, rows } = member(book([['Beam Mark', 'Width x Depth'], ['B1', '300X600']]), 'beam');
  assert.equal(p.mode, 'one');
  assert.deepEqual([rows[0].w, rows[0].d], [0.3, 0.6]);
});
test('beams: no headings', () => {
  const { p, rows } = member(book([['B1', 300, 600], ['B2', 250, 500]]), 'beam');
  assert.equal(p.header, 0);
  assert.deepEqual(rows.map((r) => [r.name, r.w, r.d]), [['B1', 0.3, 0.6], ['B2', 0.25, 0.5]]);
});

test('columns: round "D500", in the size column or the width column; a "Diameter" column of numbers', () => {
  const a = member(book([['Column', 'Size'], ['C1', '400 x 600'], ['C2', 'D500'], ['C3', 'D 600 mm'], ['C4', 'Ø450']]), 'col');
  assert.equal(a.p.mode, 'one');
  assert.deepEqual(a.rows.map((r) => [r.name, r.w, r.d, !!r.round]), [['C1', 0.4, 0.6, false], ['C2', 0.5, null, true], ['C3', 0.6, null, true], ['C4', 0.45, null, true]]);
  const b = member(book([['Column', 'Width', 'Depth'], ['C1', 'D500', null], ['C2', 300, 'D600']]), 'col');
  assert.deepEqual(b.rows.map((r) => [r.name, r.w, r.d, !!r.round]), [['C1', 0.5, null, true]], '"D600" under Depth is not a round column');
  const c = member(book([['Column', 'Diameter (mm)'], ['C1', 500], ['C2', 600]]), 'col');
  assert.deepEqual(c.rows.map((r) => [r.w, !!r.round]), [[0.5, true], [0.6, true]]);
  // "300 x D600" is not a 600 round column
  const d = member(book([['Column', 'Size'], ['C1', '300 x D600'], ['C2', '400x600'], ['C3', '300x300']]), 'col');
  assert.deepEqual(d.rows.map((r) => [r.name, !!r.round]), [['C2', false], ['C3', false]]);
});

test('walls: thickness, written as "250 THK" too', () => {
  const { p, rows } = member(book([['Wall', 'Thickness', 'Remarks'], ['SW1', '250 THK', 'core'], ['SW2', 300, 'core']]), 'wall');
  assert.deepEqual(p.cols, { mark: 1, w: 2 });
  assert.deepEqual(rows.map((r) => r.w), [0.25, 0.3]);
});

test('footings: one column of three sizes, or three columns under "Size"', () => {
  const a = member(book([['Footing', 'Size'], ['F1', '1500 x 1500 x 500']]), 'ftg');
  assert.equal(a.p.mode, 'one');
  assert.deepEqual([a.rows[0].w, a.rows[0].d, a.rows[0].t], [1.5, 1.5, 0.5]);
  const b = member(book([['Footing', 'Size', null, null], ['F1', 1500, 1200, 500]], ['B1:D1']), 'ftg');
  assert.equal(b.p.mode, 'two');
  assert.deepEqual([b.rows[0].w, b.rows[0].d, b.rows[0].t], [1.5, 1.2, 0.5]);
});

test('shear walls: length and thickness under "Size", the longer is the length', () => {
  const { rows } = member(book([['Wall', 'Size', null], ['SW1', 250, 3000], ['SW2', 200, 2500]], ['B1:C1']), 'swall');
  assert.deepEqual(rows.map((r) => [r.w, r.d]), [[3, 0.25], [2.5, 0.2]]);
});

test('stairs: four numbers in four columns stay four figures; "Riser x Tread" in one is read in its order', () => {
  const a = member(book([['Stair', 'Tread', 'Riser', 'Width', 'Waist'], ['ST1', 300, 150, 1200, 180]]), 'stair');
  assert.deepEqual(a.p.cols, { mark: 1, tr: 2, ri: 3, w: 4, d: 5 });
  assert.deepEqual([a.rows[0].tr, a.rows[0].ri, a.rows[0].w, a.rows[0].d], [0.3, 0.15, 1.2, 0.18]);
  const b = member(book([['Stair', 'Riser x Tread', 'Width'], ['ST1', '150 x 300', 1200]]), 'stair');
  assert.deepEqual([b.rows[0].tr, b.rows[0].ri], [0.3, 0.15]);
});

test('the panel: the other answer, another headings row, rows without a size', () => {
  // both kinds in the file: two columns is the answer, the one column is kept for the other
  const wb = book([['DOOR SCHEDULE'], ['Door No.', 'Width', 'Height', 'Size (W x H)', 'Clear size'], ['D01', 900, 2100, '900x2100', '800x2000'], ['D02', null, null, 'see detail', null], ['D03', 900, 2100, '900x2100', '800x2000'], ['GROUND FLOOR']]);
  const p = analyseDoorSchedule(wb)!;
  assert.equal(p.mode, 'two');
  assert.deepEqual(p.cols, { tag: 1, sw: 2, sh: 3, csz: 5 });
  assert.deepEqual(doorColsFor('one', p.all), { tag: 1, ssz: 4, csz: 5 });
  assert.deepEqual(guessDoorsAt(wb, 'Schedule', 2), { all: p.all, mode: 'two' });
  assert.equal(markRows(wb, 'Schedule', 2, 1), 3);
  const c = book([['Column', 'Size'], ['C1', '400x600'], ['C2', '300x300']]);
  const q = analyseBeamSchedule(c, 'col')!;
  assert.deepEqual(beamColsFor('col', 'two', q.all), { mark: 1 });
  assert.deepEqual(guessBeamsAt(c, 'Schedule', 1, 'col'), { all: { mark: 1, sz: 2 }, mode: 'one' });
});

test('B4-3: a new type after one was removed takes a name nothing has', () => {
  assert.equal(nextTypeName([], 'B'), 'B1');
  assert.equal(nextTypeName([{ name: 'B1' }, { name: 'B3' }], 'B'), 'B4');
  assert.equal(nextTypeName([{ name: 'b-2' }], 'B'), 'B3');
});

// a schedule converted from a drawing sheet's PDF: a group line under the headings, "NO" in the vision panel's
// column, the title block above the table (all made up)
const HEADS: Cell[] = ['LEVEL', 'TYPE MARK', 'DOOR NUMBER', 'DOOR MATERIAL', 'STRUCTURAL WIDTH', 'STRUCTURAL HEIGHT', 'VISION PANEL', 'FRAME FINISH'];
const doorLine = (i: number): Cell[] => ['LEVEL 01', 'DT-' + (10 + i), 'L1-0' + i, i % 2 ? 'TIMBER DOOR' : 'METAL DOOR', 900 + i, 2300, i % 3 ? 'NO' : 'YES', 'RAL 7004'];

test('converted from PDF: a door with "NO" under Vision Panel is not the headings', () => {
  const lines: Cell[][] = Array.from({ length: 100 }, (_, i) => (i === 20 ? ['LEVEL 02'] : doorLine(i)));
  const { p, rows } = door(book([['DOOR', null, null, null, 'SCHEDULE'], HEADS, ['LEVEL 01'], ...lines]));
  assert.equal(p.heads.get(p.cols.sw!), 'STRUCTURAL WIDTH');
  assert.equal(p.heads.get(p.cols.tag!), 'TYPE MARK');
  assert.equal(rows.length, 99);
  assert.deepEqual([rows[0].tag, rows[0].sw, rows[0].sh], ['DT-10', 0.9, 2.3]);
});

test('converted from PDF: headings under a title block, on row 60', () => {
  const block: Cell[][] = Array.from({ length: 59 }, (_, i) => (i % 3 ? [] : ['Date', '26-10', 'Checker ' + i]));
  const { p, rows } = door(book([...block, HEADS, doorLine(1), doorLine(2), doorLine(3)]));
  assert.equal(p.header, 60);
  assert.equal(rows.length, 3);
  const b = member(book([...block, ['Beam', 'Width', 'Depth'], ['B1', 200, 600], ['B2', 300, 700]]), 'beam');
  assert.equal(b.p.header, 60);
  assert.equal(b.rows.length, 2);
});

test('converted from PDF: a row one column off its headings gives no size rather than a wrong one', () => {
  const off: Cell[] = ['LEVEL 01', null, 'DT-90', 'L1-90', 'METAL DOOR', 1200, 1800, 'NO'];
  const wb = book([HEADS, doorLine(1), doorLine(2), doorLine(3), off]);
  const { p, rows } = door(wb);
  assert.equal(rows.length, 3, 'not a door 1.2 m high');
  // the same rows with the tag's column chosen by hand
  assert.ok(!doorRows(wb, { ...p, cols: { ...p.cols, tag: 3 } }).some((r) => r.sh === 1.2));
});
