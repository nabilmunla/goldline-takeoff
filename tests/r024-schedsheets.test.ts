// 0.24.0 (F4): a workbook with a sheet per schedule. Columns were offered from the sheet of the beams, and another sheet was
// read with the first one's headings row. Every name and number here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXlsx } from '../src/engine/xlsx';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { analyseBeamSchedule, beamRows, beamColsFor, beamSheetsIn, startBeamsAt, type MemberCat } from '../src/engine/qto/beamsched';
import { analyseDoorSchedule, doorSheetsIn, startDoorsAt } from '../src/engine/qto/doorsched';
import { firstSheet, fitOf } from '../src/engine/qto/schedsheets';

type Rows = (string | number | null)[][];
const book = (sheets: [string, Rows][]) => readXlsx(writeXlsx(sheets.map(([name, rows]) => ({ name, rows }))));
const beams: Rows = [['Mark', 'Width', 'Depth'], ['B1', 300, 600], ['B2', 300, 700], ['B3', 250, 500], ['B4', 200, 500], ['B5', 200, 400]];
const columns: Rows = [['Sample Tower'], [], ['Level', 'Nos', 'Mark', 'Width', 'Depth'], ['L1', 4, 'C1', 400, 400], ['L1', 2, 'C2', 500, 300]];
const footings: Rows = [['Mark', 'Length', 'Width', 'Depth'], ['F1', 2000, 2000, 500], ['F2', 1500, 1500, 400]];
const shear: Rows = [['Mark', 'Length', 'Thickness'], ['SW1', 3000, 250], ['SW2', 4000, 300]];
const core: Rows = [['Mark', 'Thickness'], ['W1', 300], ['W2', 250], ['W3', 200]];
const doors: Rows = [['Schedule of doors'], ['Mark', 'Width', 'Height', 'Description'], ['D01', 900, 2100, 'Timber'], ['D02', 1000, 2100, 'Steel']];
const windows: Rows = [['Mark', 'Width', 'Height', 'Description'], ['W01', 900, 1200, 'Fixed'], ['W02', 1000, 1200, 'Sliding'], ['W03', 1500, 1200, 'Sliding']];

test('the sheet of what is imported is offered first, wherever it stands and however few its rows', () => {
  const wb = book([['Beams', beams], ['Windows', windows], ['Core walls', core], ['Shear walls', shear], ['Columns', columns], ['Footings', footings], ['Sheet7', doors]]);
  const want: [MemberCat, string][] = [['beam', 'Beams'], ['col', 'Columns'], ['wall', 'Core walls'], ['swall', 'Shear walls'], ['ftg', 'Footings']];
  for (const [cat, sheet] of want) assert.equal(analyseBeamSchedule(wb, cat)!.sheet, sheet, cat);
  assert.equal(analyseDoorSchedule(wb)!.sheet, 'Sheet7', 'by its title, the sheet has no name of its own');
});

test('another sheet is read by its own headings row, not by the row of the sheet before', () => {
  const wb = book([['Beams', beams], ['Columns', columns]]);
  const at = startBeamsAt(wb, 'Columns', 'col');
  assert.equal(at.header, 3);
  assert.deepEqual(beamRows(wb, { sheet: 'Columns', header: at.header, cols: beamColsFor('col', at.mode, at.all) }, 'col').map((r) => [r.name, r.w, r.d]), [['C1', 0.4, 0.4], ['C2', 0.5, 0.3]]);
  assert.equal(startDoorsAt(book([['Windows', windows], ['Doors', doors]]), 'Doors').header, 2);
  // nothing to read there: the first row, the columns by hand
  assert.deepEqual(startBeamsAt(book([['Notes', [['All sizes in mm']]]]), 'Notes', 'col').header, 1);
});

test('which other sheets can be read too: those that say nothing against it', () => {
  const wb = book([['Level 1', columns], ['Beams', beams], ['Level 2', columns], ['Notes', [['All sizes in mm']]]]);
  assert.deepEqual(beamSheetsIn(wb, 'col').map((x) => [x.plan.sheet, x.fit]), [['Level 1', 0], ['Level 2', 0], ['Beams', -1]]);
  assert.deepEqual(doorSheetsIn(book([['Windows', windows], ['Doors L1', doors], ['Doors L2', doors]])).filter((x) => x.fit >= 0).map((x) => x.plan.sheet), ['Doors L1', 'Doors L2']);
});

test('the words of a sheet: its own name first, "walls" alone is any wall', () => {
  assert.equal(fitOf('col', 'COLUMN_SCHED L1'), 1);
  assert.equal(fitOf('col', 'Beams & Columns'), 1);
  assert.equal(fitOf('col', 'Beams', 'Column mark'), -1);
  assert.equal(fitOf('swall', 'Walls'), 1);
  assert.equal(fitOf('swall', 'Core walls'), -1);
  assert.equal(fitOf('door', 'Sheet1', 'Mark Width Height'), 0);
  assert.equal(firstSheet(book([['Cover', [['Sample Tower']]], ['Doors', [['Later']]]]), 'door'), 'Doors');
  assert.equal(firstSheet(book([['Cover', [['Sample Tower']]], ['Other', [['Later']]]]), 'door'), 'Cover');
});
