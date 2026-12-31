// 0.29.3: different drawings with one sheet number are not taken for revisions of each other (Nabil, 31 Dec 2026)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newRevisionOps, planImport, sheetFromFile } from '../src/engine/qto/revisions';

const f = (p: string, size = 1, mtime = 1) => ({ path: 'X:/in/' + p, rel: p, size, mtime });
const inProject = (p: string, i: number, sheet?: string) => { const name = p.split('/').pop()!; return { id: 'dwg:' + i, path: 'X:/old/' + p, unc: '', name, ...sheetFromFile(name), ...(sheet !== undefined ? { sheet } : {}) }; };
const plan = (files: string[], olds: string[] = []) => planImport(files.map((p, i) => f(p, 1 + i, 1 + i)), { drawings: olds.map((p, i) => inProject(p, i)), revisions: new Map() } as any);
const acts = (files: string[], olds: string[] = []) => plan(files, olds).map((r) => r.action + (r.target ? ' ' + r.target : '') + (r.check ? ' ?' : ''));

const PAIRS: [string, string, string][] = [
  ['a block between discipline and number', 'XX-YY-DWG-AR-R17-00001.pdf', 'XX-YY-DWG-AR-R17-00002.pdf'],
  ['six digits, each discipline from its own start', 'XX-DWG-AR-ZZ-100201.pdf', 'XX-DWG-ST-ZZ-100201.pdf'],
  ['six digits right behind the discipline', 'XX-DWG-AR-100201.pdf', 'XX-DWG-ST-100201.pdf'],
  ['parts of one number', 'AR-1001 PLAN PART A.pdf', 'AR-1001 PLAN PART B.pdf'],
  ['levels of one number', 'AR-1001 CEILING PLAN LEVEL 01.pdf', 'AR-1001 CEILING PLAN LEVEL 02.pdf'],
  ['the discipline only in the folder', 'Architectural/100201.pdf', 'Structural/100201.pdf'],
  ['the tower only in the folder', 'Tower A/A-101.pdf', 'Tower B/A-101.pdf'],
];
for (const [what, a, b] of PAIRS) test('two drawings: ' + what, () => {
  assert.deepEqual(acts([a, b]), ['new', 'new'], 'in one import');
  assert.deepEqual(acts([b], [a]), ['new'], 'one after the other');
  assert.deepEqual(acts([a, b], [a, b]).filter((x) => x.startsWith('rev')), ['rev dwg:0', 'rev dwg:1'], 'the next issue finds each its own');
});

test('real revisions are still found', () => {
  assert.deepEqual(acts(['2/AR-1001 GROUND FLOOR PLAN Rev B.pdf'], ['1/AR-1001 GROUND FLOOR PLAN Rev A.pdf']), ['rev dwg:0']);
  assert.deepEqual(acts(['1/AR-1001 GROUND FLOOR PLAN Rev A.pdf', '2/AR-1001 GROUND FLOOR PLAN Rev B.pdf']), ['skip', 'new'], 'the older of two is left out');
  assert.deepEqual(acts(['AR-1001 GENERAL ARRANGEMENT LEVEL 1_C02.pdf'], ['AR-1001 GEN ARR L01_C01.pdf']), ['rev dwg:0'], 'a title written another way');
  assert.deepEqual(acts(['AR-1001.pdf'], ['AR-1001 PLAN PART A.pdf']), ['rev dwg:0'], 'a name without a title');
});

test('a number stored before 0.29.3 without its discipline or its end is still found', () => {
  for (const [name, stored] of [['XX-DWG-AR-ZZ-100201.pdf', '100201'], ['XX-YY-DWG-AR-R17-00001.pdf', 'AR-R17']]) {
    const r = planImport([f('new/' + name)], { drawings: [inProject('old/' + name, 0, stored)], revisions: new Map() } as any);
    assert.deepEqual([r[0].action, r[0].target], ['rev', 'dwg:0'], name);
  }
});

test('when the names do not say it: a new sheet, to check, with the other named', () => {
  const r = plan(['AR-1001 STAIR DETAILS.pdf'], ['AR-1001 KITCHEN ELEVATIONS.pdf']);
  assert.deepEqual([r[0].action, r[0].check], ['new', true]);
  assert.match(r[0].why, /^check: same number as "AR-1001 KITCHEN ELEVATIONS.pdf"/);
  assert.deepEqual(acts(['AR-1001 KITCHEN PLAN.pdf', 'AR-1001 KITCHEN TILING PLAN.pdf']), ['new ?', 'new ?'], 'none is left out');
});

test('two files that could both be one sheet: neither pushes the other out', () => {
  assert.deepEqual(acts(['AR-1001 PLAN PART A.pdf', 'AR-1001 PLAN PART B.pdf'], ['AR-1001.pdf']), ['new ?', 'new ?']);
});

test('full numbers of the sender: read whole, whatever stands around them', () => {
  assert.equal(sheetFromFile('F1-ABC-DWG-ELE-01201_Lighting Schematic.pdf').sheet, 'ELE-01201');
  for (const [a, b] of [['F1-ABC-DWG-ELE-01201_Lighting.pdf', 'F1-ABC-DWG-ELV-01201_Cabling.pdf'], ['F1- ABC- DWG- VT- 00001.pdf', 'F1- ABC- DWG- VT- 00002.pdf'], ['F1-ABC-DWG-SL-000002.pdf', 'F1-ABC-DWG-ICT-000002.pdf']]) {
    assert.deepEqual(acts([a, b]), ['new', 'new'], a); assert.deepEqual(acts([b], [a]), ['new'], b);
  }
  assert.deepEqual(acts(['2/F1-ABC-DWG-ID-20306_IFC-00.pdf'], ['1/F1-ABC-DWG-ID-20306_DD-02.pdf']), ['rev dwg:0'], 'only the stage changed');
  assert.deepEqual(acts(['MEP/F1-ABC-DWG-EL-10040-DD-01.pdf'], ['Electrical/F1-ABC-DWG-EL-10040-DD-01.pdf']), ['rev dwg:0'], 'sorted into another folder');
  assert.deepEqual(acts(['F1-ABC-DWG-AR-10040 TOWER 2.pdf'], ['F1-ABC-DWG-AR-10040-DD-01-OVERALL PODIUM PLAN.pdf']), ['new ?'], 'a number used twice');
  assert.deepEqual(acts(['2345-R-201.pdf'], ['2345-P-201.pdf']), ['new']);
  assert.deepEqual(acts(['A 610 - DOOR DETAIL 1-2.pdf'], ['A 601 - DOOR DETAIL 1-2.pdf']), ['new']);
});

test('the short name of the team against the full one of the sender: only where it is the only one', () => {
  assert.deepEqual(acts(['F1-ABC-ZZ-B1-CI-DWG-01100.pdf'], ['CI-01100 BASEMENT LAYOUT.pdf']), ['rev dwg:0']);
  assert.deepEqual(acts(['F1-ABC-4A-GF-CI-DWG-01100.pdf'], ['CI-01100 BUILDING A.pdf', 'CI-01100 BUILDING B.pdf']), ['new ?'], 'two sheets have it');
  assert.deepEqual(acts(['F1-ABC-4A-GF-CI-DWG-01100.pdf', 'F1-ABC-4B-GF-CI-DWG-01100.pdf'], ['CI-01100 LAYOUT.pdf']), ['new ?', 'new ?'], 'two files have it');
});

test('the same file sent again and superseded again: the record of the first is not written over', () => {
  const d = (added: number) => ({ id: 'dwg:1', name: 'A-101.pdf', path: 'X:/a/A-101.pdf', unc: '', hash: 'h1', size: 1, mtime: 1, pages: 1, added }) as any;
  const id = (added: number) => newRevisionOps({ shapes: [], shapesByPage: new Map() } as any, d(added), f('b/A-101.pdf'), { user: 'u', issue: '', unc: () => '', rev: '' } as any)[0][0];
  assert.notEqual(id(100), id(200));
  assert.equal(id(100), id(100), 'two people bringing in the same revision still make one record');
});

// (the review of 31 Dec 2026: whole issues of these were missed)
const REAL: [string, string, string][] = [
  ['a tower folder with issue folders in it', 'Tower/01 Tender/A-101 PLAN.pdf', 'Tower/02 Addendum/A-101 PLAN.pdf'],
  ['sorted into another discipline folder', 'MEP/E-101 LIGHTING.pdf', 'Electrical/E-101 LIGHTING.pdf'],
  ['a date with dashes behind', 'A-101 PLAN 2026-01-05.pdf', 'A-101 PLAN 2026-02-10.pdf'],
  ['a date of six figures behind', 'A-101 PLAN 260105.pdf', 'A-101 PLAN 260210.pdf'],
  ['…and a revision after it', 'A-101 PLAN_260105 Rev A.pdf', 'A-101 PLAN_260210 Rev B.pdf'],
  ['the revision right behind the number', 'A-101_R1_PLAN.pdf', 'A-101_R2_PLAN.pdf'],
  ['the status right behind a full number', 'F1-ABC-DWG-AR-10040-P03-PLAN.pdf', 'F1-ABC-DWG-AR-10040-P04-PLAN.pdf'],
  ['revisions with a point', 'A-101 PLAN Rev 1.0.pdf', 'A-101 PLAN Rev 1.1.pdf'],
  ['a stage without a count', 'F1-ABC-DWG-AR-10040-DD-PLAN.pdf', 'F1-ABC-DWG-AR-10040-IFC-PLAN.pdf'],
  ['signed', 'A102 - GROUND FLOOR.pdf', 'A102 - GROUND FLOOR-signed.pdf'],
];
for (const [what, a, b] of REAL) test('one drawing: ' + what, () => assert.deepEqual(acts([b], [a]), ['rev dwg:0']));

test('six figures of a number are no date', () => {
  assert.deepEqual(acts(['XX-DWG-AR-ZZ-210101.pdf'], ['XX-DWG-AR-ZZ-210102.pdf']), ['new']);
  assert.equal(sheetFromFile('XX-DWG-AR-ZZ-210101.pdf').sheet, 'AR-ZZ-210101');
});

test('words that every title has say nothing', () => {
  assert.deepEqual(acts(['AR-1001 STAIR DETAILS.pdf'], ['AR-1001 KITCHEN DETAILS.pdf']), ['new ?']);
  assert.deepEqual(acts(['AR-1001 STAIR DETAILS Rev A.pdf', 'AR-1001 KITCHEN DETAILS Rev B.pdf']), ['new ?', 'new ?']);
});

test('a short name that names its building is not taken for a full number of maybe another one', () => {
  assert.deepEqual(acts(['F1-ABC-4A-GF-CI-DWG-01100.pdf'], ['CI-01100 BUILDING B LAYOUT.pdf']), ['new ?']);
  assert.deepEqual(acts(['F1-ABC-4B-GF-CI-DWG-01100.pdf'], ['CI-01100 BUILDING B LAYOUT.pdf']), ['rev dwg:0'], 'its own building');
  assert.deepEqual(acts(['Building B/CI-01100 LAYOUT.pdf'], ['F1-ABC-4A-GF-CI-DWG-01100.pdf']), ['new ?']);
});

test('a page of a bound set goes to neither of two sheets with its number', () => {
  const olds = ['AR-1001 PLAN PART A.pdf', 'AR-1001 PLAN PART B.pdf'].map((n, i) => inProject(n, i));
  const file = f('Set.pdf');
  const r = planImport([file], { drawings: olds, revisions: new Map() } as any, undefined, new Map([[file.path, { n: 2, pages: [{ sheet: 'AR-1001', title: 'PLAN', pre: '' }, { sheet: 'AR-1002', title: 'PLAN', pre: '' }] }]]));
  assert.deepEqual(r.map((x) => x.action), ['new', 'new']);
});

test('two drawings: six figures behind a code, a sub-sheet with a point (the last check, 31 Dec 2026)', () => {
  assert.deepEqual(acts(['P101_ST_210302.pdf'], ['P101_ST_210301.pdf']), ['new']);
  assert.equal(sheetFromFile('P101_ST_210302.pdf').sheet, 'ST-210302');
  assert.deepEqual(acts(['B1_AR_200202.pdf', 'B1_AR_200201.pdf']), ['new', 'new']);
  assert.equal(acts(['A-101.1 ENLARGED PLAN.pdf'], ['A-101 PLAN.pdf'])[0].slice(0, 3), 'new');
  assert.equal(acts(['AR-1001.1.pdf'], ['AR-1001.pdf'])[0].slice(0, 3), 'new');
});
test('…and behind a longer code', () => assert.deepEqual(acts(['P101_HVAC_210302.pdf'], ['P101_HVAC_210301.pdf']), ['new']));
