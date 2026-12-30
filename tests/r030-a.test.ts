// 0.30 reported defects, measuring part (names, openings, splits, schedules). Figures by hand in each test.
//   node --import tsx --test --test-force-exit tests/r030-a.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { applyDoorPlanOps, copyShapesOps, explodeLineOps, joinLinesOps, planDoorImport, shapeOverrideOps, splitLineAtOps } from '../src/engine/qto/ops';
import { planImport, sheetFromFile } from '../src/engine/qto/revisions';
import { scalesInText } from '../src/engine/qto/geometry';
import { foundBy } from '../src/engine/qto/itemsearch';
import { doorSummary } from '../src/engine/qto/doorsum';
import { NO_FILTER } from '../src/engine/qto/showfilter';
import { needsFormat25 } from '../src/engine/qto/v25';
import { roomOpeningOps, setOpeningSillOps } from '../src/engine/qto/roomops';
import { roomDoorRefusal } from '../src/engine/qto/roomdraw';
import { roomsBeside } from '../src/engine/qto/openclash';
import { exportQto } from '../src/engine/qto/export';
import { readXlsx } from '../src/engine/xlsx';

const M = 20; // sheet points for 1 m
let n = 0;
const add = (s: Store, o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o } as never);
const put = (s: Store, id: string, x: Record<string, unknown>) => add(s, Object.entries(x).map(([f, v]) => [id, f, v] as Op));
const flat = (...v: number[]) => JSON.stringify(v.map((x) => x * M));
const box = (x: number, y: number, w: number, h: number) => flat(x, y, x + w, y, x + w, y + h, x, y + h);
const shape = (s: Store, id: string, ti: string, k: string, p: string, x: Record<string, unknown> = {}) => put(s, id, { ti, dwg: 'dwg:d1', pg: 0, k, p, ...x });
function sheet(): Store {
  const s = new Store();
  put(s, 'dwg:d1', { kind: 'dwg', title: 'A-101', pages: 1 }); put(s, 'pg:dwg:d1.0', { w: 1000, h: 700, sc: 1 / M });
  return s;
}
const build = (s: Store) => buildQtoModel(s, null);
const near = (a: number | undefined, b: number, what = '') => assert.ok(a !== undefined && Math.abs(a - b) < 1e-3, `${what} ${a} is not ${b}`);
const fin = (m: QtoModel, k: string) => m.fin.qty.get('ti:r')!.byKey.get(k)?.qty;
/** a room 10 x 8, 3.00 high */
const room = (x: Record<string, unknown> = {}, sh: Record<string, unknown> = {}): Store => {
  const s = sheet();
  put(s, 'ti:r', { kind: 'room', name: 'Lobby', ord: 'a', rmh: 3, cs: true, wc: 'WF', kc: 'SK', ...x }); shape(s, 'sh:r', 'ti:r', 'poly', box(0, 0, 10, 8), sh);
  return s;
};

test('CALC-01, 12 a revision written "_Rev.03" and an issue date in front are not the sheet number', () => {
  const f = (name: string, i: number) => ({ path: 'C:\\new\\' + name, rel: name, size: 1000 + i, mtime: 1e12 + i });
  const old = { id: 'dwg:a', name: 'AR-100.pdf', path: 'C:\\old\\AR-100.pdf', sheet: 'AR-100', title: '', rev: '', size: 1, mtime: 1, pages: 1 };
  const plan = (olds: unknown[], ...files: string[]) => planImport(files.map(f), { drawings: olds, revisions: new Map() } as never).map((r) => [r.sheet, r.action, r.target]);
  assert.deepEqual(plan([old], 'AR-100_Rev.03.pdf'), [['AR-100', 'rev', 'dwg:a']]);
  assert.deepEqual(plan([], '2026-09-01-A-101 Rev A.pdf', '2026-09-02-A-101 Rev B.pdf').map((r) => r[0] + ' ' + r[1]).sort(), ['A-101 new', 'A-101 skip']);
  assert.deepEqual(sheetFromFile('2026-09-01-A-101 Ground floor.pdf'), { sheet: 'A-101', title: 'Ground floor' });
});

test('CALC-14 a scale with a full stop after it', () => {
  assert.deepEqual(scalesInText('SCALE 1:100. NTS'), [100]);
  assert.deepEqual(scalesInText('SCALE 1:100.5'), []);
});

test('CALC-02, 08 openings listed for a slab / a raft: off its own steel ratio, waterproofing, blinding and polythene', () => {
  const s = sheet();
  put(s, 'ti:o', { kind: 'count', name: 'Shaft', ord: 'a', ow: 2, oh: 2 }); shape(s, 'sh:o', 'ti:o', 'pt', flat(5, 5));
  put(s, 'ti:s', { kind: 'area', sk: 'slab', name: 'Slab', ord: 'b', d: 0.2, sr: 100, ded: '["ti:o"]' }); shape(s, 'sh:s', 'ti:s', 'poly', box(0, 0, 10, 10), { xr: 150 });
  put(s, 'ti:f', { kind: 'area', sk: 'raft', name: 'Raft', ord: 'c', d: 0.5, wb: true, bln: true, pe: true, ded: '["ti:o"]' }); shape(s, 'sh:f', 'ti:f', 'poly', box(0, 0, 10, 10));
  let q = build(s).qty.get('ti:s')!;
  near(q.vol, 19.2); near(q.kg, 19.2 * 150);
  // a second slab at the take-off's ratio: 196 of 200 m² are left, 39.2 × 100 + 100 × 0.2 × 50 × 196 / 200
  shape(s, 'sh:s2', 'ti:s', 'poly', box(20, 0, 10, 10));
  q = build(s).qty.get('ti:s')!; near(q.kg, 3920 + 980);
  const r = build(s).qty.get('ti:f')!;
  near(r.wph, 96); near(r.pea, 10.1 * 10.1 - 4); near(r.blv, (10.1 * 10.1 - 4) * 0.05);
});

test('CALC-03 a split, exploded or joined beam keeps its own size and steel; two of other sizes are not joined', () => {
  const s = sheet();
  put(s, 'bt:1', { name: 'B1', w: 0.3, d: 0.6, r: 150 }); put(s, 'ti:b', { kind: 'beam', name: 'Beams', ord: 'a', bt: 'bt:1' });
  shape(s, 'sh:b', 'ti:b', 'line', flat(0, 0, 4, 0, 10, 0)); add(s, shapeOverrideOps([{ id: 'sh:b' }], { xw: 0.5, xd: 0.8, xr: 200 }));
  const same = (what: string) => { const q = build(s).qty.get('ti:b')!; near(q.vol, 4, what); near(q.kg, 800, what); near(q.form, 21, what); };
  const parts = () => build(s).shapes;
  same('drawn');
  add(s, splitLineAtOps(parts()[0], 1, [6 * M, 0], 'n')!.ops); assert.equal(parts().length, 2); same('split');
  add(s, joinLinesOps(parts()[0], parts()[1])!); assert.equal(parts().length, 1); same('joined');
  add(s, explodeLineOps(parts()[0], 'n').ops); assert.equal(parts().length, 3); same('exploded');
  const [a, b] = parts(); assert.equal(joinLinesOps({ ...a, pts: [[0, 0], [M, 0]] }, { ...b, pts: [[M, 0], [2 * M, 0]], xw: 0.4 }), null);
});

test('CALC-04, 06, 09 doors counted where there is no wall: kept by an import, a width alone off a length, shown with their counter', () => {
  const s = sheet();
  put(s, 'ds:1', { tag: 'D01', sw: 0.9 }); put(s, 'ds:2', { tag: 'D02', sw: 1, sh: 2 });
  put(s, 'ti:c', { kind: 'count', dc: true, name: 'Doors (not on walls)', ord: 'a' }); shape(s, 'sh:c', 'ti:c', 'pt', flat(1, 1), { door: 'ds:1' });
  put(s, 'ti:w', { kind: 'wall', name: 'Block', ord: 'b', h: 3 }); shape(s, 'sh:w', 'ti:w', 'line', flat(0, 5, 10, 5));
  for (const [i, d] of [['1', 'ds:1'], ['2', 'ds:2']]) put(s, 'op:' + i, { sh: 'sh:w', x: +i * 3 * M, y: 5 * M, k: 'door', door: d });
  put(s, 'ti:k', { kind: 'line', name: 'Skirting', ord: 'c', ded: '["ti:c"]' }); shape(s, 'sh:k', 'ti:k', 'line', flat(0, 9, 10, 9));
  const m = build(s);
  near(m.qty.get('ti:k')!.len, 9.1);
  // the counter alone: its one D01, not the one on the wall
  assert.deepEqual(doorSummary(m, { ...NO_FILTER, only: new Set(['ti:c']) }).rows.map((r) => [r.door.tag, r.n.shown, r.n.all]), [['D01', 1, 2]]);
  assert.equal(doorSummary(m, { ...NO_FILTER, only: new Set(['ti:w']) }).rows.length, 0);
  add(s, [['op:1', 'del', true]]);
  const left = build(s), plan = planDoorImport(left, [{ tag: 'D02', sw: 1, sh: 2 }]);
  assert.deepEqual(plan.missing.map((x) => [x.tag, x.placed]), [['D01', 1]]);
  assert.equal(applyDoorPlanOps(left, plan, undefined, ['ds:1']).removed, 0);
});

test('CALC-07 a wall copied with its window at a sill holds what 0.25 brought; a room copied so does not', () => {
  for (const kind of ['wall', 'room']) {
    const s = sheet();
    put(s, 'ti:a', { kind, name: 'A', ord: 'a', h: 3 }); shape(s, 'sh:a', 'ti:a', 'poly', box(0, 0, 10, 8)); put(s, 'op:1', { sh: 'sh:a', x: 5 * M, y: 0, k: 'open', w: 1.5, h: 1.5, sill: 0.9 });
    const m = build(s), copy = copyShapesOps(m.shapes, { dwg: 'dwg:d1', pg: 0 }, 'n', 300, 0, 'ti:new', m.openingsByShape).ops;
    assert.ok(copy.some((o) => o[1] === 'sill'));
    assert.equal(needsFormat25(m, [['ti:new', 'kind', kind], ...copy]), kind === 'wall');
  }
});

test('CALC-10 a take-off is found by the type of a segment with figures of its own', () => {
  const s = sheet();
  put(s, 'bt:1', { name: 'B1', w: 0.3, d: 0.6 }); put(s, 'bt:2', { name: 'TB2', w: 0.3, d: 0.6 }); put(s, 'ti:b', { kind: 'beam', name: 'Beams', ord: 'a', bt: 'bt:1' });
  shape(s, 'sh:b', 'ti:b', 'line', flat(0, 0, 4, 0), { sg: '["bt:2#w=0.45;d=0.9"]' });
  const m = build(s); assert.equal(foundBy(m, m.itemById.get('ti:b')!, 'tb2'), true);
});

test('CALC-05 the sill of a wall’s window taken off: off the room’s copy too; one never given on the wall stays the room’s', () => {
  const s = room();
  put(s, 'ti:w', { kind: 'wall', name: 'Block', ord: 'b', h: 3 }); shape(s, 'sh:w', 'ti:w', 'line', flat(0, 0, 10, 0));
  put(s, 'op:w', { sh: 'sh:w', x: 5 * M, y: 0, k: 'open', w: 1.5, h: 1.5 }); put(s, 'op:r', { sh: 'sh:r', x: 5 * M, y: 0, k: 'open', wo: 'op:w', sill: 0.9 });
  near(fin(build(s), 'skirting'), 36);
  add(s, setOpeningSillOps('op:w', 1)); near(fin(build(s), 'skirting'), 36);
  add(s, setOpeningSillOps('op:w', null)); near(fin(build(s), 'skirting'), 34.5);
});

test('CALC-16 no door where a cut-out is against the room’s edge; one there already takes nothing off', () => {
  // 36 − 2 on the edge + 4 round the cut-out = 38 m, × 3 = 114 m²
  const s = room({ cfw: true }, { holes: `[${box(4, 0, 2, 1)}]` }), at = (x: number) => ({ k: 'door' as const, door: null, tag: 'D', w: 1, h: 2, x: x * M, y: 0 });
  near(fin(build(s), 'wall'), 114);
  assert.match(roomDoorRefusal(build(s), 'sh:r', [5 * M, 0])!, /no wall there/); assert.ok('error' in roomOpeningOps(build(s), 'sh:r', at(5)));
  put(s, 'op:1', { sh: 'sh:r', ...at(5) });
  near(fin(build(s), 'wall'), 114); near(fin(build(s), 'skirting'), 38); assert.ok(build(s).fin.qty.get('ti:r')!.openings[0].onOpen);
  const r = roomOpeningOps(build(s), 'sh:r', at(2)); assert.ok('ops' in r); add(s, r.ops);
  near(fin(build(s), 'wall'), 112); near(fin(build(s), 'skirting'), 37);
});

test('CALC-17 the rooms beside a concrete wall are looked for at the wall’s own thickness', () => {
  const s = sheet();
  put(s, 'wt:1', { name: 'W1', w: 0.2 }); put(s, 'ti:w', { kind: 'wall', sk: 'shear', name: 'Core', ord: 'a', h: 3, bt: 'wt:1' });
  shape(s, 'sh:w', 'ti:w', 'line', flat(0, 10, 10, 10), { xw: 1 });
  put(s, 'ti:r', { kind: 'room', name: 'Lobby', ord: 'b', rmh: 3 }); shape(s, 'sh:r', 'ti:r', 'poly', box(0, 10.5, 10, 8));
  assert.deepEqual(roomsBeside(build(s), 'sh:w', [5 * M, 10 * M]).map((r) => r.shape), ['sh:r']);
});

test('CALC-18 a door with no height over a window: the window still comes off, the door’s width off the skirting', () => {
  const s = room();
  put(s, 'op:1', { sh: 'sh:r', x: 5 * M, y: 0, k: 'open', w: 1.5, h: 1.5, sill: 0.9 });
  near(fin(build(s), 'wall'), 108 - 2.25); near(fin(build(s), 'skirting'), 36);
  put(s, 'op:2', { sh: 'sh:r', x: 5 * M, y: 0, k: 'door', w: 0.9 });
  near(fin(build(s), 'wall'), 108 - 2.25); near(fin(build(s), 'skirting'), 35.1);
  // over an arch from the floor, 1.5 wide: the width they share off the skirting once
  add(s, [['op:1', 'sill', null]]);
  near(fin(build(s), 'wall'), 108 - 2.25); near(fin(build(s), 'skirting'), 34.5);
});

test('CALC-15 the Excel says which footings, shear walls and stairs have no type', () => {
  const s = sheet();
  for (const [i, sk] of ['col', 'ftg', 'sw'].entries()) { put(s, 'ti:' + sk, { kind: 'count', sk, name: sk, ord: 'a' + i, h: 3 }); shape(s, 'sh:' + sk, 'ti:' + sk, 'pt', flat(i, 1)); }
  put(s, 'ti:st', { kind: 'area', sk: 'stair', name: 'st', ord: 'b' }); shape(s, 'sh:st', 'ti:st', 'poly', box(5, 5, 3, 1.2));
  const said = [...readXlsx(exportQto(build(s), { project: 'P', by: 'n' })).sheet('Take-offs').rows.values()].flatMap((r) => Object.values(r).map((c) => (c as { v?: unknown } | undefined)?.v)).filter((v) => /^1 .*(type|sizes)$/.test(String(v)));
  assert.deepEqual(said, ['1 column(s) without a type', '1 footing(s) without a type', '1 wall(s) without a type', '1 waiting for the stair’s sizes']);
});
