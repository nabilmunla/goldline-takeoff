// 0.24.0, bug report of 7 December (S4-3, C3-3, C3-4, A4-3, A5-3, A5-5): the Excel reader and writer, the paper
// sizes of the page estimate, the BOQ import's page check and file titles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { readXlsx, TooBigUnpacked } from '../src/engine/xlsx';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { pageBreaks } from '../src/engine/pages';
import { analyseFile, analyseSheet, tidyFileTitles } from '../src/engine/boqimport';

const WB = '<workbook xmlns:r="r"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>';
const RELS = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';
const book = (sheet: string, shared: string[] = []) => zipSync({
  'xl/workbook.xml': strToU8(WB),
  'xl/_rels/workbook.xml.rels': strToU8(RELS),
  'xl/sharedStrings.xml': strToU8(`<sst>${shared.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`),
  'xl/worksheets/sheet1.xml': strToU8(`<worksheet>${sheet}</worksheet>`),
});

test('S4-3: a formula with an empty cached value is empty, not 0', () => {
  const wb = readXlsx(book('<sheetData><row r="1">'
    + '<c r="A1"><f>B9</f><v></v></c><c r="B1"><v> </v></c><c r="C1" t="s"><v></v></c><c r="D1" t="b"><v></v></c>'
    + '<c r="E1"><v>0</v></c><c r="F1" t="str"><f>""</f><v></v></c></row></sheetData>', ['first']));
  const row = wb.sheet('S1').rows.get(1)!;
  assert.equal(row[1]?.v ?? null, null, 'number cell');
  assert.equal(row[2]?.v ?? null, null, 'blank cached value');
  assert.equal(row[3]?.v ?? null, null, 'a shared string with no index is not the first one');
  assert.equal(row[4]?.v ?? null, null, 'boolean');
  assert.equal(row[5].v, 0, 'a real 0 stays');
  assert.equal(row[6].v, '', 'a formula that gives empty text');
});

test('C3-3: text holding _xHHHH_ comes back as typed', () => {
  const texts = ['_x0041_', 'a_x000D_b', '_x0041_x0042_', 'DOOR_x12_', 'plain _x text'];
  const bytes = writeXlsx([{ name: 'P_x0041_', rows: [texts] }]);
  const wb = readXlsx(bytes);
  assert.equal(wb.sheetNames[0].name, 'P_x0041_');
  const row = wb.sheet('P_x0041_').rows.get(1)!;
  texts.forEach((t, i) => assert.equal(row[i + 1].v, t));
});

/** the zip says its sheet unpacks to `size` bytes (the central directory and the local header) */
function claim(bytes: Uint8Array, name: string, size: number): Uint8Array {
  const out = Uint8Array.from(bytes);
  const v = new DataView(out.buffer);
  for (let i = 0; i + 4 <= out.length; i++) {
    const sig = v.getUint32(i, true);
    const [nameLen, nameAt, sizeAt] = sig === 0x02014b50 ? [i + 28, i + 46, i + 24] : sig === 0x04034b50 ? [i + 26, i + 30, i + 22] : [0, 0, 0];
    if (!nameLen) continue;
    if (new TextDecoder().decode(out.subarray(nameAt, nameAt + v.getUint16(nameLen, true))) === name) v.setUint32(sizeAt, size, true);
  }
  return out;
}

test('C3-4: a workbook that unpacks to more than 500 MB a part is refused, with no option given', () => {
  const bytes = claim(writeXlsx([{ name: 'S1', rows: [['a']] }]), 'xl/worksheets/sheet1.xml', 501 * 1048576);
  assert.throws(() => readXlsx(bytes), (e: Error) => e instanceof TooBigUnpacked && /more than 500 MB/.test(e.message) && /sheet1\.xml/.test(e.message));
  // (a tighter limit asked for still holds)
  assert.throws(() => readXlsx(writeXlsx([{ name: 'S1', rows: [['a']] }]), { maxUnpacked: { total: 10, entry: 10 } }), TooBigUnpacked);
});

test('A4-3: A2, Tabloid and other sheets are their own size, not A4', () => {
  const rows = Array.from({ length: 200 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join('');
  const pages = (paper: number) => {
    const wb = readXlsx(book(`<sheetData>${rows}</sheetData><pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><pageSetup paperSize="${paper}"/>`));
    return pageBreaks(wb.sheet('S1')).starts.length;
  };
  const a4 = pages(9), a3 = pages(8);
  assert.ok(a3 < a4);
  assert.ok(pages(66) < a3, 'A2');
  assert.equal(pages(67), a3, '67 is A3 transverse');
  assert.ok(pages(3) < a4, 'Tabloid');
  assert.ok(pages(12) < a4, 'B4');
  assert.ok(pages(70) > a4, 'A6');
});

/** rows of text and numbers; rows listed in `bold` are bold and underlined */
function grid(rows: (string | number | null)[][], bold: number[] = [], sheet = 'Bill 02') {
  const cell = (v: string | number, r: number, c: number, s: number) => {
    const ref = String.fromCharCode(65 + c) + r;
    return typeof v === 'number' ? `<c r="${ref}" s="${s}"><v>${v}</v></c>` : `<c r="${ref}" s="${s}" t="inlineStr"><is><t>${v}</t></is></c>`;
  };
  const xml = rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => (v === null ? '' : cell(v, i + 1, c, bold.includes(i) ? 1 : 0))).join('')}</row>`).join('');
  return readXlsx(zipSync({
    'xl/workbook.xml': strToU8(`<workbook xmlns:r="r"><sheets><sheet name="${sheet}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(RELS),
    'xl/styles.xml': strToU8('<styleSheet><fonts><font><sz val="9"/></font><font><b/><u/></font></fonts><cellXfs><xf fontId="0"/><xf fontId="1"/></cellXfs></styleSheet>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${xml}</sheetData></worksheet>`),
  }));
}
const HEAD = ['Item', 'Description', 'Quantity', 'Unit', 'Rate', 'Amount'];

test('A5-3: the collection page is checked on a sheet whose pages are numbered in cells too', () => {
  const page = (n: number) => [['CLIENT LLC', null, null, null, 'BILL 02', `B/${n}`], ['BILL OF QUANTITIES'], ['BILL 02 - PODIUM'], HEAD];
  const rows: (string | number | null)[][] = [
    ...page(1), ['A', 'To pile caps', 10, 'm3', 1, 10], ['To Collection AED', null, null, null, null, 10],
    ...page(2), ['B', 'To raft', 20, 'm3', 1, 20], ['To Collection AED', null, null, null, null, 20],
    // (a second series on the same sheet: the highest number on the collection page is then not the count)
    ['CLIENT LLC', null, null, null, 'BILL 02', 'R/1'], ['BILL OF QUANTITIES'], ['BILL 02 - PODIUM'], HEAD,
    ['C', 'To slab', 30, 'm3', 1, 30], ['To Collection AED', null, null, null, null, 30],
    ...page(3), [null, 'COLLECTION'], [null, 'Page : B/1', null, null, null, 10], [null, 'Page : B/2', null, null, null, 20], [null, 'Page : R/1', null, null, null, 30],
  ];
  const sp = analyseSheet(grid(rows), 'Bill 02');
  assert.equal(sp.pages.method, 'labels');
  assert.equal(sp.pages.count, 3);
  assert.equal(sp.pages.listed, 3);
});

test('A5-5: one file with words before "Bill" keeps its ref and title', () => {
  const wb = () => grid([HEAD, ['A', 'To pile caps', 10, 'm3', 1, 10]], [], 'Works');
  const f = analyseFile('1-2026.07.13-NEW TOWER- Bill 02- Pod.xlsx', wb());
  assert.deepEqual([f.ref, f.title], ['Bill 02', 'Pod']);
  tidyFileTitles([f]);
  assert.deepEqual([f.ref, f.title], ['Bill 02', 'Pod']);
});
