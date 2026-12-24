// 0.24.0 task 2D (item 15): a door schedule with a row per door. One mark on many rows, some marks with several sizes, rows
// that do not line up with the headings (a table converted from PDF). Marks and numbers are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { applyDoorPlanOps, planDoorImport, type DoorIn } from '../src/engine/qto/ops';
import { applyBeamPlanOps, beamSheet, planBeamImport, type BeamIn } from '../src/engine/qto/beamsched';
import { analyseDoorSchedule, colsForOff, doorRows, doorSheet, rowsInWords } from '../src/engine/qto/doorsched';
import { SPLIT } from '../src/engine/qto/schedmarks';
import { readXlsx } from '../src/engine/xlsx';
import { writeXlsx } from '../src/engine/xlsxwrite';
import type { Op } from '../src/engine/types';

let stamp = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
const model = (s: Store) => buildQtoModel(s, null);
const door = (tag: string, w: number, h: number, more: Partial<DoorIn> = {}): DoorIn => ({ tag, sw: w, sh: h, ...more });
const many = (n: number, d: DoorIn) => Array.from({ length: n }, () => ({ ...d }));
const book = (rows: (string | number | null)[][]) => readXlsx(writeXlsx([{ name: 'Page 1', rows }]));

test('a mark that repeats with the same size says nothing', () => {
  const p = planDoorImport(model(new Store()), [...many(9, door('X-01', 1, 2.3)), ...many(4, door('X-02', 0.9, 2.1))]);
  assert.deepEqual(p.rows.map((r) => [r.tag, r.k, r.n]), [['X-01', 'new', 9], ['X-02', 'new', 4]]);
  assert.deepEqual(p.several, []);
  assert.deepEqual(p.descs, []);
});

test('several sizes: listed with their doors, the size most doors have is taken and not the first', () => {
  const file = [door('X-04', 1.8, 2.4), ...many(12, door('X-04', 1.9, 2.25)), ...many(3, door('x04', 1.9, 2.2)), { tag: 'X-04' }];
  const p = planDoorImport(model(new Store()), file);
  assert.deepEqual(p.several, [{ key: 'x04', tag: 'X-04', none: 1, pick: '1900x2250', now: null,
    sizes: [{ key: '1900x2250', label: '1900 x 2250', n: 12 }, { key: '1900x2200', label: '1900 x 2200', n: 3 }, { key: '1800x2400', label: '1800 x 2400', n: 1 }] }]);
  assert.deepEqual([p.rows.length, p.rows[0].row.sw, p.rows[0].row.sh], [1, 1.9, 2.25]);
  const q = planDoorImport(model(new Store()), file, new Map([['x04', '1900x2200']]));
  assert.deepEqual([q.rows[0].row.sh, q.several[0].pick], [2.2, '1900x2200']);
});

test('the commonest description that says something; its clear size from the doors of that size', () => {
  const p = planDoorImport(model(new Store()), [door('X-1', 1, 2.3, { desc: '', cw: 0.8, ch: 2 }), door('X-1', 1, 2.3, { desc: 'BY ID' }), door('X-1', 1, 2.3, { desc: 'Metal door', cw: 0.9, ch: 2.2 }), door('X-1', 1, 2.3, { desc: 'METAL DOOR', cw: 0.9, ch: 2.2 }), door('X-1', 1, 2.3, { desc: '' })]);
  assert.deepEqual([p.rows[0].row.desc, p.rows[0].row.cw, p.descs, p.several.length], ['Metal door', 0.9, ['X-1'], 0]);
});

test('a location is the mark’s own only when all its doors are there; one kept in the schedule is not taken away', () => {
  const s = new Store();
  const p = planDoorImport(model(s), [door('X-1', 1, 2, { loc: 'GF' }), door('X-1', 1, 2, { loc: '' }), door('X-2', 1, 2, { loc: 'GF' }), door('X-2', 1, 2, { loc: '1F' })]);
  assert.deepEqual(p.rows.map((r) => r.row.loc), ['GF', '']);
  add(s, [['ds:a', 'tag', 'X-2'], ['ds:a', 'loc', 'Lobby'], ['ds:a', 'sw', 1], ['ds:a', 'sh', 2]]);
  assert.equal(planDoorImport(model(s), [door('X-2', 1, 2, { loc: 'GF' }), door('X-2', 1, 2, { loc: '1F' })]).rows[0].k, 'same');
});

const SPLIT_FILE = [door('X-04', 1.8, 2.4, { desc: 'Glass' }), ...many(12, door('X-04', 1.9, 2.25, { desc: 'Glass' })), ...many(3, door('X-04', 1.9, 2.2, { desc: 'Glass' })), door('X-05', 1, 2)];

test('the same file again is "the same": one size, another size picked by hand, or split', () => {
  for (const pick of [undefined, '1800x2400', SPLIT]) {
    const s = new Store();
    const p = planDoorImport(model(s), SPLIT_FILE, pick ? new Map([['x04', pick]]) : undefined);
    add(s, applyDoorPlanOps(model(s), p).ops);
    const again = planDoorImport(model(s), SPLIT_FILE);
    assert.deepEqual(again.rows.map((r) => r.k), again.rows.map(() => 'same'), String(pick));
    assert.equal(again.missing.length, 0);
    assert.equal(again.several[0].pick, pick ?? '1900x2250');
    assert.equal(again.rows.length, pick === SPLIT ? 4 : 2);
  }
});

test('split: the size most doors have keeps the plain mark (the drawings say it), the others carry their size', () => {
  const s = new Store();
  add(s, applyDoorPlanOps(model(s), planDoorImport(model(s), SPLIT_FILE)).ops);
  const had = model(s).doors.find((d) => d.tag === 'X-04')!;
  // split later: the row there keeps its id, so its doors and links stay
  const p = planDoorImport(model(s), SPLIT_FILE, new Map([['x04', SPLIT]]));
  assert.deepEqual(p.rows.map((r) => [r.tag, r.k, r.n]), [['X-04', 'same', 12], ['X-04 (1900 x 2200)', 'new', 3], ['X-04 (1800 x 2400)', 'new', 1], ['X-05', 'same', 1]]);
  add(s, applyDoorPlanOps(model(s), p).ops);
  const m = model(s);
  assert.equal(m.doors.find((d) => d.tag === 'X-04')!.id, had.id);
  assert.deepEqual(m.doors.map((d) => d.tag), ['X-04', 'X-05', 'X-04 (1900 x 2200)', 'X-04 (1800 x 2400)']);
  // a file of one sheet only, with one of the smaller sizes: its own row, the plain mark is not resized
  const one = planDoorImport(m, many(5, door('X-04', 1.9, 2.2)));
  assert.deepEqual(one.rows.map((r) => [r.tag, r.k]), [['X-04 (1900 x 2200)', 'same']]);
  // the schedule's own Excel read back: a row per name, nothing changes
  const own = planDoorImport(m, m.doors.map((d) => ({ tag: d.tag, desc: d.desc, loc: d.loc, sw: d.sw, sh: d.sh, cw: d.cw, ch: d.ch })));
  assert.deepEqual([own.rows.map((r) => r.k), own.several.length], [['same', 'same', 'same', 'same'], 0]);
});

test('"D01 (2)" is a mark of its own, not a split one', () => {
  const s = new Store();
  add(s, applyDoorPlanOps(model(s), planDoorImport(model(s), [door('D01', 1, 2), door('D01 (2)', 1.2, 2)])).ops);
  const p = planDoorImport(model(s), [...many(3, door('D01', 1, 2)), door('D01', 1.1, 2)]);
  assert.equal(p.several[0].pick, '1000x2000');
});

// ---------------------------------------------------------------- rows off the headings
const HEAD = ['LEVEL', 'FROM', 'TO', 'TYPE MARK', 'DOOR MATERIAL', 'STRUCTURAL WIDTH', 'STRUCTURAL HEIGHT', 'LEAVES'];
const fits = (tag: string, w: number, h: number) => ['L1', 'LOBBY', 'STORE', tag, 'METAL', w, h, 'Single'];
const offBy1 = (tag: string, w: number, h: number) => ['L2', 'LOBBY', null, 'STORE', tag, 'METAL', w, h, 'Single'];

test('most rows a column off the headings: the others are read, the ones off are counted and named, and can be read with their own columns', () => {
  const rows = [HEAD, ...Array.from({ length: 70 }, (_, i) => offBy1('P-' + (i % 5), 0.6 * 1000, 1500)), ...Array.from({ length: 20 }, () => fits('P-1', 700, 1500))];
  const wb = book(rows), plan = analyseDoorSchedule(wb)!;
  assert.ok(plan, 'found');
  assert.deepEqual([plan.header, plan.cols.tag, plan.cols.sw, plan.cols.sh], [1, 4, 6, 7]);
  const r = doorSheet(wb, plan);
  assert.equal(r.rows.length, 20);
  assert.equal(r.off.length, 70);
  assert.equal(rowsInWords(r.off), 'rows 2 to 71');
  const own = colsForOff(wb, plan, r.off);
  assert.deepEqual([own.tag, own.sw, own.sh, own.desc, own.loc], [5, 7, 8, 6, plan.cols.loc]);
  const x = doorSheet(wb, { ...plan, cols: own }, new Set(r.off));
  assert.deepEqual([x.rows.length, x.off.length, x.rows[0].tag, x.rows[0].sw, x.rows[0].sh], [70, 0, 'P-0', 0.6, 1.5]);
  assert.equal(doorRows(wb, plan).length, 20);
});

test('two rows run into one are not a door without a size: they are named', () => {
  const wb = book([HEAD, ...Array.from({ length: 6 }, () => fits('P-1', 700, 1500)), ['L2 L3', 'LOBBY LOBBY', 'STORE STORE', 'P-1 P-1', 'METAL METAL', '700 700', '1500 1500', 'Single Single']]);
  const r = doorSheet(wb, analyseDoorSchedule(wb)!);
  assert.deepEqual([r.rows.length, r.off, r.two], [6, [], [8]]);
});

test('row numbers in plain words', () => {
  assert.equal(rowsInWords([12]), 'row 12');
  assert.equal(rowsInWords([12, 40, 41, 42, 60, 61]), 'rows 12, 40 to 42 and 60, 61');
  assert.equal(rowsInWords([1, 3, 5, 7], 2), 'rows 1, 3 and 2 more places');
  assert.equal(rowsInWords([1, 3, 5], 2), 'rows 1, 3 and 1 more place');
});

// ---------------------------------------------------------------- the members' schedules
test('beams, columns: the same mark again says nothing; several sizes as for doors; the same file again is "the same"', () => {
  const file: BeamIn[] = [{ name: 'B1', w: 0.3, d: 0.6, r: null }, { name: 'B-1', w: 0.3, d: 0.6, r: 150 }, { name: 'B2', w: 0.2, d: 0.4 }, { name: 'B2', w: 0.2, d: 0.5 }, { name: 'B2', w: 0.2, d: 0.5 }];
  for (const picks of [undefined, new Map([['B2', SPLIT]])]) {
    const s = new Store();
    const p = planBeamImport(model(s), file, 'beam', picks);
    assert.deepEqual(p.several.map((x) => [x.tag, x.sizes.map((z) => [z.label, z.n])]), [['B2', [['200 x 500', 2], ['200 x 400', 1]]]]);
    assert.deepEqual(p.rows.map((r) => [r.row.name, r.row.d, r.row.r ?? null]), [['B1', 0.6, 150], ['B2', 0.5, null], ...(picks ? [['B2 (200 x 400)', 0.4, null]] : [])]);
    add(s, applyBeamPlanOps(p, new Map(p.rows.map((r) => [r.key, true as const])), ['#111'], 0).ops);
    const again = planBeamImport(model(s), file);
    assert.deepEqual(again.rows.map((r) => r.k), again.rows.map(() => 'same'));
    assert.equal(again.rows.length, p.rows.length);
  }
  const c = planBeamImport({ beamTypes: [] }, [{ name: 'C1', w: 0.5, d: null, round: true }, { name: 'C1', w: 0.4, d: 0.6 }, { name: 'C1', w: 0.4, d: 0.6 }], 'col', new Map([['C1', SPLIT]]));
  assert.deepEqual(c.rows.map((r) => r.row.name), ['C1', 'C1 (Ø500)']);
});

test('a beam row off its headings is named too', () => {
  const wb = book([['Beam mark', 'Width', 'Depth'], ['B1', 300, 600], ['GF', 'B2', 300], ['B3', 200, 400], ['FIRST FLOOR', null, null]]);
  const r = beamSheet(wb, { sheet: 'Page 1', header: 1, cols: { mark: 1, w: 2, d: 3 } });
  assert.deepEqual([r.rows.length, r.off], [2, [3]]);
});
