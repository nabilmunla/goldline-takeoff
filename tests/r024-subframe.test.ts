// 0.24.0, item 14: the subframe of the doors - two sides and the top, times the doors counted; none for a metal door unless the
// row says so; to the BOQ beside the doors' number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { alreadyLinked, buildQtoModel, doorItem, doorQty, measureOf, measuresFor } from '../src/engine/qto/model';
import { doorsWithoutSubframeSize, hasSubframe, isMetalDoor, subframeOf, subframeOps, subframeTotal } from '../src/engine/qto/subframe';
import { applyDoorPlanOps, deleteDoorOps, linkOps, planDoorImport } from '../src/engine/qto/ops';
import { measureForUnit, unitMismatch } from '../src/engine/qto/units';
import { exportQto } from '../src/engine/qto/export';
import { readXlsx } from '../src/engine/xlsx';
import { needsFormat24 } from '../src/engine/qto/v24';

let stamp = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
const model = (s: Store) => buildQtoModel(s, null);
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} is not ${b}`);
const door = (id: string, tag: string, f: Record<string, string | number> = {}): Op[] => [['ds:' + id, 'tag', tag], ['ds:' + id, 'ord', 'a' + id], ...Object.entries(f).map(([k, v]) => ['ds:' + id, k, v] as Op)];
let n = 0;
/** x doors of that row, counted with the door counter */
const count = (id: string, x = 1): Op[] => { const sh = 'sh:p' + ++n; return [[sh, 'ti', 'ti:dc'], [sh, 'dwg', 'dwg:a'], [sh, 'pg', 0], [sh, 'k', 'pt'], [sh, 'p', JSON.stringify([n, n])], [sh, 'door', 'ds:' + id], [sh, 'm', x]]; };
const line = (id: string, unit: string): Op[] => [['b:' + id, 'bt', 'item'], ['b:' + id, 'desc', id], ['b:' + id, 'unit', unit], ['b:' + id, 'ord', 'a0'], ['b:' + id, 'qty', 1]];
const base = (): Op[] => [['dwg:a', 'name', 'a.pdf'], ['pg:dwg:a.0', 'sc', 1], ['ti:dc', 'kind', 'count'], ['ti:dc', 'name', 'Doors'], ['ti:dc', 'dc', true],
  ...door('1', 'D-01', { desc: 'TIMBER DOOR', sw: 1, sh: 2.2, cw: 0.9, ch: 2.1 }), ...count('1', 3), ...count('1'),
  ...door('2', 'D-02', { desc: 'ATR_AR_DOR_Metal_Single', cw: 1.1, ch: 2.3 }), ...count('2', 2),
  ...door('3', 'D-03', { desc: 'GLASS DOOR', sw: 1.5 }), ...count('3', 5),
  ...door('4', 'D-04', { cw: 0.8, ch: 2 })];

test('metal or not: whole words and name parts, any case', () => {
  for (const d of ['METAL DOOR', 'ATR_AR_DOR_Metal_Single', 'steel', 'Hollow metal, double', 'HM', 'HM-01', 'hm door', 'HM02', 'Aluminium/glazed', 'ALUMINUM', 'DoorSteel90', 'Fire-rated STEEL_door']) assert.equal(isMetalDoor(d), true, d);
  for (const d of ['TIMBER DOOR', '', 'GLASS DOOR', 'Theme door', 'ALGHMDI', 'Gunmetalic', 'ATR_AR_DOR_Timber_Single', 'Steele Hall']) assert.equal(isMetalDoor(d), false, d);
});

test('one door: 2 x height + width, structural else clear; no size is not 0; the row decides over the description', () => {
  const m = model(add(new Store(), base())), d = (id: string) => m.doorById.get('ds:' + id)!;
  near(subframeOf(d('1'))!, 5.4); assert.equal(subframeOf(d('2')), 0); assert.equal(subframeOf(d('3')), null); near(subframeOf(d('4'))!, 4.8);
  near(subframeTotal(m, 'ds:1'), 21.6, 'four doors'); assert.equal(subframeTotal(m, 'ds:4'), 0, 'none counted');
  assert.deepEqual(doorsWithoutSubframeSize(m), [{ id: 'ds:3', tag: 'D-03', n: 5 }]);
  const s = add(new Store(), [...base(), ...subframeOps(['ds:2'], 'on'), ...subframeOps(['ds:1', 'ds:3'], 'off')]);
  let k = model(s);
  near(subframeTotal(k, 'ds:2'), 2 * (2 * 2.3 + 1.1)); assert.equal(subframeTotal(k, 'ds:1'), 0); assert.deepEqual(doorsWithoutSubframeSize(k), []);
  add(s, subframeOps(['ds:1', 'ds:2', 'ds:3'], 'auto'));
  k = model(s);
  assert.deepEqual(k.doors.map((x) => [x.sf, hasSubframe(x)]), [[undefined, true], [undefined, false], [undefined, true], [undefined, true]]);
  assert.equal(model(add(s, [['ds:1', 'sf', 'perhaps']])).doorById.get('ds:1')!.sf, undefined, 'a value not known: by itself');
});

test('to the BOQ: metres of subframe beside the number, neither counts twice; feet converted; nothing without a link', () => {
  const s = add(new Store(), [...base(), ...line('nr', 'nr'), ...line('m', 'm'), ...line('ft', 'ft')]);
  assert.equal(model(s).boqQty.size, 0);
  add(s, linkOps('ds:1', 'b:nr', 'cnt').ops);
  let m = model(s);
  assert.equal(m.boqQty.get('nr')!.total, 4);
  assert.equal(alreadyLinked(m, 'ds:1', 'b:nr'), true); assert.equal(alreadyLinked(m, 'ds:1', 'b:nr', 'cnt'), true); assert.equal(alreadyLinked(m, 'ds:1', 'b:nr', 'sfr'), false);
  add(s, [...linkOps('ds:1', 'b:m', 'sfr').ops, ...linkOps('ds:1', 'b:ft', 'sfr', 2).ops, ...linkOps('ds:3', 'b:m', 'sfr').ops, ...linkOps('ds:2', 'b:m', 'sfr').ops]);
  m = model(s);
  assert.equal(m.boqQty.get('nr')!.total, 4, 'as it was');
  near(m.boqQty.get('m')!.total, 21.6); near(m.boqQty.get('ft')!.total, 21.6 * 2 / 0.3048);
  assert.equal(alreadyLinked(m, 'ds:1', 'b:m', 'sfr'), true);
  // both on one line are two figures; the same one again is not
  add(s, [...linkOps('ds:1', 'b:nr', 'sfr').ops, ...linkOps('ds:1', 'b:m', 'sfr').ops]);
  m = model(s);
  near(m.boqQty.get('nr')!.total, 25.6); near(m.boqQty.get('m')!.total, 21.6);
  assert.equal(m.links.filter((l) => l.dup).length, 1);
  // what a door gives: its number, its subframe
  const it = doorItem(m, 'ds:1')!, q = doorQty(m, 'ds:1');
  assert.deepEqual(measuresFor(it), ['cnt', 'sfr']);
  assert.equal(measureOf(q, 'cnt'), 4); near(measureOf(q, 'sfr'), 21.6); assert.equal(measureOf(q, 'len'), 0);
  assert.equal(measureForUnit('m', it), 'sfr'); assert.equal(measureForUnit('nr', it), 'cnt'); assert.equal(measureForUnit('m'), 'len');
  assert.equal(unitMismatch('m', 'sfr'), false); assert.equal(unitMismatch('nr', 'sfr'), true);
  // a subframe asked of something that is not a door
  assert.equal(measureOf(m.qty.get('ti:dc')!, 'sfr'), 0);
});

test('a schedule imported again, a row that comes back: the choice stays', () => {
  const s = add(new Store(), [...base(), ...subframeOps(['ds:1'], 'off'), ...line('m', 'm'), ...linkOps('ds:2', 'b:m', 'sfr').ops, ...subframeOps(['ds:2'], 'on')]);
  const rows = [{ tag: 'D-01', desc: 'TIMBER DOOR 1HR', sw: 1.2, sh: 2.2 }, { tag: 'd-02', desc: 'STEEL DOOR', sw: 1.2, sh: 2.4 }];
  let m = model(s);
  add(s, applyDoorPlanOps(m, planDoorImport(m, rows)).ops);
  m = model(s);
  assert.deepEqual([m.doorById.get('ds:1')!.sf, m.doorById.get('ds:2')!.sf], ['off', 'on']);
  near(m.boqQty.get('m')!.total, 2 * (2 * 2.4 + 1.2));
  add(s, [...deleteDoorOps(m, 'ds:1'), ...deleteDoorOps(m, 'ds:2')]);
  m = model(s);
  assert.equal(m.boqQty.get('m'), undefined);
  add(s, applyDoorPlanOps(m, planDoorImport(m, rows)).ops);
  m = model(s);
  assert.deepEqual([m.doorById.get('ds:1')!.sf, m.doorById.get('ds:2')!.sf], ['off', 'on']);
  near(m.boqQty.get('m')!.total, 2 * (2 * 2.4 + 1.2), 'its link too');
});

test('the Excel file: a column at the end of the door schedule; a door without a size says so', () => {
  const s = add(new Store(), base());
  const rows = [...readXlsx(exportQto(model(s), { project: 'P', by: 'nabil' })).sheet('Doors').rows.values()].map((r) => ({ tag: r[1]?.v, sub: r[10]?.v }));
  const of = (tag: string) => rows.find((r) => r.tag === tag)?.sub;
  assert.equal(of('Tag'), 'Subframe (m)');
  assert.deepEqual(['D-01', 'D-02', 'D-03', 'D-04'].map(of), [21.6, 0, 'no size', 0]);
});

test('format 15 is marked by the link, not by the choice on the row', () => {
  assert.equal(needsFormat24(linkOps('ds:1', 'b:m', 'sfr').ops), true);
  assert.equal(needsFormat24(subframeOps(['ds:1'], 'on')), false);
});

test('a door that says it is timber gets a subframe, whatever metal is on it', () => {
  for (const d of ['Timber door with steel frame', 'TIMBER DOOR, STAINLESS STEEL IRONMONGERY', 'Wooden door / aluminium trim']) assert.equal(isMetalDoor(d), false, d);
  for (const d of ['METAL DOOR', 'ATR_AR_DOR_Metal_Single', 'Steel door']) assert.equal(isMetalDoor(d), true, d);
});
