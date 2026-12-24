// 0.24.0, item 8: the filled copy with a column per person who measured, "Total Measured Qty" (their SUM) and the difference.
// These are tender quantities: the people add up to the total digit for digit, and the consultant's cells stay as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';
import { readXlsx, colName } from '../src/engine/xlsx';
import { analyseFile, planToOps } from '../src/engine/boqimport';
import { buildModel } from '../src/engine/boq';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { mirrorOps, takeoffPeople, takeoffTotals } from '../src/engine/qto/bridge';
import { lineTotals } from '../src/engine/qto/additional';
import { splitTargets } from '../src/engine/qto/peoplesplit';
import { ADD_SHEET, DIFF_HEAD, QS_HEAD, fillWorkbook, peopleOf, targetsFromBoq, targetsFromMirror, type FillTarget } from '../src/engine/boqfill';
import { setTotalHeadOps, totalHeadOf } from '../src/engine/accounts';

const FX = fileURLToPath(new URL('./fixtures/fill-consultant.xlsx', import.meta.url));
const bytes = new Uint8Array(readFileSync(FX));
let seq = 0;
const apply = (st: Store, ops: Op[]) => { st.apply({ s: String(++seq).padStart(13, '0') + '-000000-t', w: 't', u: 'T', t: 0, o: ops }); return st; };
const imported = () => apply(new Store(), planToOps([analyseFile('Consultant BOQ.xlsx', readXlsx(bytes))], { withRates: false, groupByFile: true, by: 'test' }, { afterOrd: null, beforeOrd: null }).ops);
const NAMES: Record<string, string> = { ahmed: 'Ahmed Ali', sara: 'Sara Khan', omar: 'Omar', omar2: 'omar' };
const nameOf = (u: string) => NAMES[u] ?? u;
const box = (x: number, w: number, h: number) => JSON.stringify([x, 0, x + w, 0, x + w, h, x, h]);

/** a take-off on that BOQ: line 2.1 by Ahmed and Sara, 2.2 by Sara, an additional item by two people named Omar */
function takeoff(): Store {
  const est = imported(), q = apply(new Store(), mirrorOps(buildModel(est), new Store()));
  const id = (ref: string) => [...buildModel(est).byId.values()].find((n) => n.ref === ref)!.id;
  const area = (n: string, by: [string, number, number][], to: string): Op[] => [['ti:' + n, 'kind', 'area'], ['ti:' + n, 'name', n], ...by.flatMap(([u, w, h], i): Op[] => { const s = `sh:${n}${i}`; return [[s, 'ti', 'ti:' + n], [s, 'dwg', 'd1'], [s, 'pg', 0], [s, 'k', 'poly'], [s, 'p', box(i * 100, w, h)], ...(u ? [[s, 'by', u] as Op] : [])]; }),
    ['lk:' + n, 'ti', 'ti:' + n], ['lk:' + n, 'to', to], ['lk:' + n, 'q', 'area']];
  return apply(q, [['pg:d1.0', 'sc', 1], ['dwg:d1', 'name', 'A-101.pdf'], ...area('a', [['ahmed', 1 / 3, 1], ['sara', 2 / 3, 1], ['ahmed', 7.7777, 3.3333]], 'b:' + id('2.1')), ...area('b', [['sara', 84, 1]], 'b:' + id('2.2')),
    ['dm:x', 'add', true], ['dm:x', 'desc', 'Upstand beams, not in the BOQ'], ['dm:x', 'unit', 'm2'], ...area('c', [['omar', 10, 1], ['omar2', 2.5, 1]], 'dm:x')]);
}
const cell = (b: Uint8Array, sheet: string, r: number, c: number) => readXlsx(b, { formulas: true }).sheet(sheet).rows.get(r)?.[c];
const S1 = 'Bill 2 - Concrete';

/** Excel's part: our formulas (SUM, a difference) worked out again from the cells of the copy */
function recalc(b: Uint8Array): number {
  const wb = readXlsx(b, { formulas: true });
  let n = 0;
  for (const s of wb.sheetNames) {
    const rows = wb.sheet(s.name).rows;
    const at = (ref: string): number => { const m = /^([A-Z]+)(\d+)$/.exec(ref)!; let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; const x = rows.get(Number(m[2]))?.[c]; return x?.f && /^SUM\(/.test(x.f) ? sum(x.f) : Number(x?.v ?? 0); };
    const sum = (f: string) => { const [a, z] = f.slice(4, -1).split(':'), r = /\d+$/.exec(a)![0], num = (x: string) => [...x.replace(/\d+$/, '')].reduce((k, ch) => k * 26 + ch.charCodeAt(0) - 64, 0); let t = 0; for (let c = num(a); c <= num(z ?? a); c++) t += at(colName(c) + r); return t; };
    for (const [r, cells] of rows) cells.forEach((x, c) => {
      const f = x?.f ?? '';
      if (/^SUM\(/.test(f) && c >= 7) { assert.ok(Math.abs(sum(f) - (x!.v as number)) < 1e-9, `${s.name} r${r} ${f}`); n++; }
      const d = /^([A-Z]+\d+)-([A-Z]+\d+)$/.exec(f);
      if (d) { assert.ok(Math.abs(at(d[1]) - at(d[2]) - (x!.v as number)) < 1e-9, `${s.name} r${r} ${f}`); n++; }
    });
  }
  return n;
}

test('a take-off of its own: a column per person, the total as their SUM, the difference from the total', () => {
  const m = buildQtoModel(takeoff(), null), who = splitTargets(m);
  const t = targetsFromMirror(m.boqById.values(), m.boqImports, lineTotals(m), who)[0];
  assert.deepEqual(peopleOf(t, nameOf), [{ username: 'ahmed', head: 'Ahmed Ali Qty', lines: 1 }, { username: 'sara', head: 'Sara Khan Qty', lines: 2 }]);
  const r = fillWorkbook(bytes, t, nameOf);
  assert.equal(r.filled, 2);
  // sheet 1 used A..F
  assert.deepEqual([7, 8, 9, 10].map((c) => cell(r.bytes, S1, 3, c)?.v), ['Ahmed Ali Qty', 'Sara Khan Qty', QS_HEAD, DIFF_HEAD]);
  // 26.2587 for Ahmed and 0.6667 for Sara are 26.9254: the odd thousandth is his
  assert.deepEqual([7, 8, 9, 10].map((c) => cell(r.bytes, S1, 5, c)?.v), [26.259, 0.666, 26.925, -93.575]);
  assert.equal(cell(r.bytes, S1, 5, 9)?.f, 'SUM(G5:H5)');
  assert.equal(cell(r.bytes, S1, 5, 10)?.f, 'I5-C5');
  // who measured nothing on a line has no figure there; a line nobody measured has none at all
  assert.deepEqual([7, 8, 9].map((c) => cell(r.bytes, S1, 6, c)?.v ?? null), [null, 84, 84]);
  assert.deepEqual([7, 8, 9, 10].map((c) => cell(r.bytes, S1, 7, c)?.v ?? null), [null, null, null, null]);
  assert.equal(recalc(r.bytes), 4);
});

test('the consultant\'s cells and parts are what they were, byte for byte', () => {
  const m = buildQtoModel(takeoff(), null);
  const r = fillWorkbook(bytes, targetsFromMirror(m.boqById.values(), m.boqImports, lineTotals(m), splitTargets(m))[0], nameOf);
  const a = unzipSync(bytes), b = unzipSync(r.bytes);
  for (const k of Object.keys(a)) if (!/worksheets\/sheet\d+\.xml$/.test(k)) assert.deepEqual(b[k], a[k], k);
  const cells = (x: Uint8Array) => [...strFromU8(x).matchAll(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)].map((c) => c[0]);
  for (const k of Object.keys(a).filter((x) => /worksheets\/sheet\d+\.xml$/.test(x))) {
    const had = cells(a[k]), has = new Set(cells(b[k]));
    assert.ok(had.length > 5);
    for (const c of had) assert.ok(has.has(c), k + ' ' + c);
  }
});

test('the combined copy: every take-off added up per person; "Added lines" the same way; one name twice says the username', () => {
  const hub = imported(), a = takeoff();
  const id = [...buildModel(hub).byId.values()].find((n) => n.ref === '2.1')!.id, id2 = [...buildModel(hub).byId.values()].find((n) => n.ref === '2.2')!.id;
  // (each import has ids of its own: the take-off's links go to this one's)
  for (const [e, ent] of [...a.ents]) if (e.startsWith('lk:')) { const to = String(ent.get('to')!.v); if (to.startsWith('b:')) apply(a, [[e, 'to', 'b:' + (e === 'lk:a' ? id : id2)]]); }
  const b = apply(takeoff(), [['lk:a', 'to', 'b:' + id], ['lk:b', 'del', true], ['lk:c', 'del', true], ['sh:a1', 'by', 'ziad']]);
  const side = [{ id: 'Q2', model: buildQtoModel(b, null) }, { id: 'Q1', model: buildQtoModel(a, null) }];
  const totals = takeoffTotals(side);
  apply(hub, [['qx_x', 'type', 'item'], ['qx_x', 'qa', 'a'], ['qx_x', 'desc', 'Upstand beams'], ['qx_x', 'unit', 'm2'], ['qx_x', 'ord', 'zz'], ['qx_x', 'qby', 'Omar']]);
  const t = targetsFromBoq(buildModel(hub, undefined, { tq: totals }), takeoffPeople(side))[0];
  const heads = ['Ahmed Ali Qty', 'Omar (omar) Qty', 'omar (omar2) Qty', 'Sara Khan Qty', 'ziad Qty', QS_HEAD];
  const r = fillWorkbook(bytes, t, nameOf);
  assert.deepEqual([7, 8, 9, 10, 11, 12].map((c) => cell(r.bytes, S1, 3, c)?.v).sort(), [...heads].sort());
  const row = Object.fromEntries([7, 8, 9, 10, 11, 12].map((c) => [cell(r.bytes, S1, 3, c)?.v, cell(r.bytes, S1, 5, c)?.v]));
  assert.deepEqual(row, { 'Ahmed Ali Qty': 52.517, 'Omar (omar) Qty': undefined, 'omar (omar2) Qty': undefined, 'Sara Khan Qty': 0.667, 'ziad Qty': 0.667, [QS_HEAD]: 53.851 });
  // the extra sheet: Kind, Bill, Location, Item, Description, Unit, the people, the total, Added by
  const ex = readXlsx(r.bytes, { formulas: true }).sheet(ADD_SHEET), hr = ex.rows.get(3)!, line = ex.rows.get(4)!;
  const at = (h: string) => line[hr.findIndex((c) => c?.v === h)];
  assert.deepEqual([at('Omar (omar) Qty')?.v, at('omar (omar2) Qty')?.v, at('Ahmed Ali Qty')?.v ?? null, at(QS_HEAD)?.v], [10, 2.5, null, 12.5]);
  assert.match(at(QS_HEAD)!.f!, /^SUM\(G4:K4\)$/);
  assert.equal(hr[13]?.v, 'Added by');
  assert.ok(recalc(r.bytes) >= 5);
});

const plain = (who?: ReadonlyMap<string, number>): FillTarget => {
  const t = targetsFromBoq(buildModel(imported()))[0];
  t.lines.forEach((l, i) => { l.qs = i ? 10 / 3 : null; if (who && l.qs !== null) l.who = new Map([...who].map(([u, v]) => [u, v * l.qs!])); });
  return t;
};
test('one person: his column and the total; nobody known: "Not known Qty", after the names', () => {
  const one = fillWorkbook(bytes, plain(new Map([['sara', 1]])), nameOf).bytes;
  assert.deepEqual([7, 8, 9].map((c) => cell(one, S1, 3, c)?.v), ['Sara Khan Qty', QS_HEAD, DIFF_HEAD]);
  assert.equal(cell(one, S1, 6, 8)?.f, 'SUM(G6)');
  const two = plain(new Map([['', 0.75], ['sara', 0.25]]));
  two.lines[2].who = undefined; // (a line whose people were not worked out: not known, never lost)
  const b = fillWorkbook(bytes, two, nameOf).bytes;
  assert.deepEqual([7, 8, 9].map((c) => cell(b, S1, 3, c)?.v), ['Sara Khan Qty', 'Not known Qty', QS_HEAD]);
  recalc(b);
});

test('worked out without the people (an estimate): the total and the difference alone, as before', () => {
  const r = fillWorkbook(bytes, plain());
  assert.deepEqual([7, 8, 9].map((c) => cell(r.bytes, S1, 3, c)?.v ?? null), [QS_HEAD, DIFF_HEAD, null]);
  assert.equal(cell(r.bytes, S1, 6, 7)?.f, undefined);
});

test('an earlier filled copy is refused as the consultant\'s file - one made by an older version too', () => {
  const t = plain(new Map([['sara', 1]])), again = fillWorkbook(bytes, t, nameOf).bytes;
  assert.throws(() => fillWorkbook(again, t, nameOf), /filled copy made earlier.*consultant's own file/);
  assert.throws(() => fillWorkbook(fillWorkbook(bytes, plain()).bytes, t), /filled copy made earlier/);
  const old = new Uint8Array(readFileSync(fileURLToPath(new URL('./fixtures/fill-old-copy.xlsx', import.meta.url))));
  assert.throws(() => fillWorkbook(old, t), /filled copy made earlier/);
});

test('C3-3: a name or a text that looks like Excel\'s own escape reads as it was typed', () => {
  const t = plain(new Map([['x', 1]]));
  t.adds.push({ kind: 'app', bill: '', loc: 'Zone_x0041_1', ref: 'a_b_', desc: 'Type _x000D_ & <b>', unit: 'nr', qs: 2, by: 'x' });
  const z = unzipSync(fillWorkbook(bytes, t, () => 'M_x0042_').bytes);
  const xml = Object.entries(z).filter(([k]) => /worksheets\/sheet/.test(k)).map(([, v]) => strFromU8(v)).join('');
  for (const s of ['M_x005F_x0042_ Qty', 'Zone_x005F_x0041_1', '>a_b_<', 'Type _x005F_x000D_ &amp; &lt;b&gt;']) assert.ok(xml.includes(s), s);
  assert.ok(!/[^F]_x0042_|Zone_x0041_|Type _x000D_/.test(xml));
});

test('the team\'s own name for the total: in the copy, which is still known as ours; a consultant\'s column of the app\'s name is not', () => {
  const t = plain(new Map([['sara', 1]])), own = fillWorkbook(bytes, t, nameOf, 'Total ACME Qty').bytes;
  assert.deepEqual([7, 8, 9].map((c) => cell(own, S1, 3, c)?.v), ['Sara Khan Qty', 'Total ACME Qty', DIFF_HEAD]);
  assert.throws(() => fillWorkbook(own, t, nameOf), /filled copy made earlier/);
  assert.throws(() => fillWorkbook(own, t, nameOf, 'Another name'), /filled copy made earlier/);
});

test('the name is the team\'s: an administrator\'s counts, anyone else\'s does not; empty is the app\'s own', () => {
  const s = new Store();
  let k = 0;
  const by = (a: string, o: Op[]) => s.apply({ s: String(++k).padStart(13, '0') + '-000000-t', w: 't', u: a, a, t: 0, o });
  by('nora', [['user:nora', 'role', 'admin'], ['user:nora', 'active', true], ['user:omar', 'role', 'qs'], ['user:omar', 'active', true]]);
  assert.equal(totalHeadOf(s), null);
  by('nora', setTotalHeadOps('  Total  ACME\nQty '));
  assert.equal(totalHeadOf(s), 'Total ACME Qty');
  by('omar', setTotalHeadOps('Mine'));
  assert.equal(totalHeadOf(s), 'Total ACME Qty');
  by('nora', setTotalHeadOps(' '));
  assert.equal(totalHeadOf(s), null);
});
