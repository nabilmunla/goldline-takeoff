// 0.24.0, review A3: our columns in the filled copy show enough decimals to add up as shown, whatever format the
// consultant's quantity cells have; everything else of their look stays, and their cells and styles stay as they are.
// And a filled copy is known as one when it is picked again: saved again by Excel, or from a sheet with no heading row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readXlsx } from '../src/engine/xlsx';
import { numStyles, twoDecimals } from '../src/engine/numstyles';
import { fillWorkbook, type FillTarget } from '../src/engine/boqfill';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', STRICT = 'http://purl.oclc.org/ooxml/spreadsheetml/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = ['Item', 'Description', 'Qty', 'Unit', 'Rate'];
type L = [string, string, number, string];
const LINES: L[] = [['1.1', 'Plaster to walls', 25, 'm2'], ['1.2', 'Doors, single leaf', 12, 'nr'], ['1.3', 'Screed to floors', 30, 'm2'], ['1.4', 'Allow for cleaning', 1, 'item']];
/** a workbook of one sheet; quantity cells have style `qs` */
function book(xfs: string, o: { numFmts?: string; ns?: string; head?: boolean; first?: number; qs?: number } = {}): Uint8Array {
  const ns = o.ns ?? NS, first = o.first ?? 2, qs = o.qs ?? 1;
  const t = (r: string, v: string) => `<c r="${r}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const rows = LINES.map(([a, b, q, u], i) => { const r = first + i; return `<row r="${r}">${t('A' + r, a)}${t('B' + r, b)}<c r="C${r}" s="${qs}"><v>${q}</v></c>${t('D' + r, u)}</row>`; });
  if (o.head !== false) rows.unshift(`<row r="1">${HEAD.map((h, i) => t('ABCDE'[i] + '1', h)).join('')}</row>`);
  const f: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    'xl/workbook.xml': `<workbook xmlns="${ns}" xmlns:r="${REL}"><sheets><sheet name="Bill 1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${ns}">${o.numFmts ?? ''}<fonts count="2"><font><sz val="11"/></font><font><b/><sz val="9"/></font></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs>${xfs}<dxfs count="0"/></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${ns}"><sheetData>${rows.join('')}</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8('<?xml version="1.0"?>' + v)])));
}
const xf = (id: number) => `<cellXfs count="2"><xf numFmtId="0" fontId="0"/><xf numFmtId="${id}" fontId="1" fillId="0" borderId="0" applyFont="1"><alignment horizontal="right"/></xf></cellXfs>`;
const target = (o: { head?: boolean; first?: number; qs?: (number | null)[]; who?: Record<string, number>[] } = {}): FillTarget => ({
  key: 'i:0', adds: [], file: { name: 'BOQ.xlsx', sheets: [{ name: 'Bill 1', ...(o.head === false ? {} : { headerRow: 1 }), cols: { ref: 1, desc: 2, qty: 3, unit: 4 } }] },
  lines: LINES.map(([ref, desc, q0, unit], i) => { const who = (o.who ?? [{ ali: 12.4, sara: 7.4 }, { ali: 8, sara: 5 }, { ali: 20, sara: 9 }, { ali: 1 }])[i]; return { si: 0, row: (o.first ?? 2) + i, ref, desc, unit, q0, qs: Object.values(who).reduce((a, b) => a + b, 0), who: new Map(Object.entries(who)) }; }),
});
/** what Excel shows in a cell of the copy: its format's code or number, and its figure */
const looks = (b: Uint8Array, ref: string) => {
  const z = unzipSync(b), st = strFromU8(z['xl/styles.xml']), sh = strFromU8(z['xl/worksheets/sheet1.xml']);
  const c = new RegExp(`<c r="${ref}"([^>]*)>`).exec(sh)?.[1] ?? '';
  const n = Number(/s="(\d+)"/.exec(c)?.[1] ?? 0);
  const all = [.../<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st)![1].matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map((m) => m[0]);
  assert.equal(Number(/<cellXfs count="(\d+)"/.exec(st)![1]), all.length, 'cellXfs count');
  const id = Number(/numFmtId="(\d+)"/.exec(all[n])![1]);
  return { xf: all[n], fmt: new RegExp(`numFmtId="${id}" formatCode="([^"]*)"`).exec(st)?.[1] ?? id };
};

test('a quantity cell of "#,##0": people, total and difference of a measured line show two decimals', () => {
  const src = book(xf(3)), b = fillWorkbook(src, target(), (u) => u).bytes;
  for (const c of ['F2', 'G2', 'H2', 'I2']) assert.equal(looks(b, c).fmt, 4, c);
  assert.match(looks(b, 'F2').xf, /fontId="1" fillId="0" borderId="0" applyFont="1"><alignment horizontal="right"\/>/);
  // measured, whole today: two decimals as well; counted (or no measured unit) and whole: as theirs
  assert.equal(looks(b, 'H4').fmt, 4);
  for (const c of ['F3', 'H3', 'I3', 'F5', 'H5']) assert.equal(looks(b, c).fmt, 3, c);
  // their own cells and styles
  assert.equal(looks(b, 'C2').fmt, 3);
  const was = strFromU8(unzipSync(src)['xl/styles.xml']), now = strFromU8(unzipSync(b)['xl/styles.xml']);
  assert.equal(now.replace('<cellXfs count="3">', '<cellXfs count="2">').replace(/<xf applyNumberFormat="1" numFmtId="4"[\s\S]*?<\/xf>/, ''), was);
  const row = (x: Uint8Array) => /<row r="2">[\s\S]*?(?=<c r="F2"|<\/row>)/.exec(strFromU8(unzipSync(x)['xl/worksheets/sheet1.xml']))![0];
  assert.equal(row(b), row(src));
});

test('a counted line with a part of a number in it: two decimals', () => {
  const b = fillWorkbook(book(xf(1)), target({ who: [{ ali: 1 }, { ali: 2.5, sara: 3 }, { ali: 1 }, { ali: 1 }] }), (u) => u).bytes;
  assert.equal(looks(b, 'H3').fmt, 2);
});

test('formats of their own: with and without numFmts, strict files, ids not used twice', () => {
  const own = (code: string, ns?: string) => looks(fillWorkbook(book(xf(166), { ns, numFmts: `<numFmts count="2"><numFmt numFmtId="166" formatCode="${code}"/><numFmt numFmtId="170" formatCode="dd/mm"/></numFmts>` }), target(), (u) => u).bytes, 'H2').fmt;
  assert.equal(own('_-* #,##0_-;-* #,##0_-;_-* &quot;-&quot;??_-;_-@_-'), '_-* #,##0.00_-;-* #,##0.00_-;_-* &quot;-&quot;??_-;_-@_-');
  assert.equal(own('#,##0.0', STRICT), 4);
  assert.equal(own('#,##0.000'), '#,##0.000');
  const none = fillWorkbook(book(xf(3), { ns: STRICT }), target(), (u) => u).bytes;
  assert.equal(looks(none, 'H2').fmt, 4);
  // General shows every decimal: nothing is added
  const src = book(xf(0)), same = fillWorkbook(src, target(), (u) => u).bytes;
  assert.deepEqual(unzipSync(same)['xl/styles.xml'], unzipSync(src)['xl/styles.xml']);
  // a file without numFmts that needs one: before the fonts, where Excel wants it
  const st = `<x:styleSheet xmlns:x="${NS}"><x:fonts count="1"/><x:cellXfs count="1"><x:xf numFmtId="3"/></x:cellXfs></x:styleSheet>`;
  const n = numStyles(st); assert.equal(n.two(0), 1); assert.equal(n.two(0), 1);
  assert.equal(n.xml(), st.replace('<x:cellXfs count="1"><x:xf numFmtId="3"/>', '<x:cellXfs count="2"><x:xf numFmtId="3"/><x:xf applyNumberFormat="1" numFmtId="4"/>'));
});

test('twoDecimals', () => {
  for (const [a, b] of [['0', '0.00'], ['#,##0', '#,##0.00'], ['#,##0_);[Red]\\(#,##0\\)', '#,##0.00_);[Red]\\(#,##0.00\\)'], ['0.0', '0.00'], ['0" m2"', '0.00" m2"'], ['#,###', '#,##0.00'],
    ['#,##0;-#,##0;"-"', '#,##0.00;-#,##0.00;"-"'], ['0%', '#,##0.00'], ['dd/mm/yyyy', '#,##0.00'], ['@', '#,##0.00'], ['#,##0,', '#,##0.00'], ['0.0,,"M"', '#,##0.00'], ['[>=100]0;0.0', '[>=100]0.00;0.00'],
    ['0.00', null], ['#,##0.000', null], ['General', null], ['0.##', null], ['General;-General', null]] as [string, string | null][]) assert.equal(twoDecimals(a), b, a);
});

/** as Excel saves it: every text in the shared strings */
function savedByExcel(b: Uint8Array): Uint8Array {
  const z = unzipSync(b), list: string[] = [];
  z['xl/worksheets/sheet1.xml'] = strToU8(strFromU8(z['xl/worksheets/sheet1.xml']).replace(/ t="inlineStr"><is>(<t[^>]*>[\s\S]*?<\/t>)<\/is>/g, (_w, t: string) => ` t="s"><v>${list.push(t) - 1}</v>`));
  z['xl/sharedStrings.xml'] = strToU8(`<sst xmlns="${NS}" count="${list.length}" uniqueCount="${list.length}">${list.map((t) => `<si>${t}</si>`).join('')}</sst>`);
  z['xl/_rels/workbook.xml.rels'] = strToU8(strFromU8(z['xl/_rels/workbook.xml.rels']).replace('</Relationships>', `<Relationship Id="rId9" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`));
  return zipSync(z);
}

test('a filled copy picked again is refused: saved by Excel, from a sheet with no heading row known, from a line on the first row', () => {
  const cases: [string, Uint8Array, FillTarget][] = [
    ['headings', book(xf(3)), target()],
    ['no heading row in the file, a row above', book(xf(3), { head: false, first: 3 }), target({ head: false, first: 3 })],
    ['the first line on row 1', book(xf(3), { head: false, first: 1 }), target({ head: false, first: 1 })],
  ];
  for (const [name, src, t] of cases) {
    const r = fillWorkbook(src, t, (u) => u);
    assert.equal(r.filled, 4, name);
    for (const again of [r.bytes, savedByExcel(r.bytes)]) assert.throws(() => fillWorkbook(again, t, (u) => u), /filled copy made earlier/, name);
    // (rows in their order, none twice)
    const rows = [...strFromU8(unzipSync(r.bytes)['xl/worksheets/sheet1.xml']).matchAll(/<row r="(\d+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(rows, [...new Set(rows)].sort((a, b) => a - b), name);
  }
  const b = fillWorkbook(cases[1][1], cases[1][2], (u) => u).bytes;
  assert.deepEqual([5, 6, 7, 8].map((c) => readXlsx(b).sheet('Bill 1').rows.get(2)?.[c]?.v), ['ali Qty', 'sara Qty', 'Total Measured Qty', 'Difference (QS - BOQ)']);
});
