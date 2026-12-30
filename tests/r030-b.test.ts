// 0.30.0 an outside review of 0.29.0, CALC-19 to CALC-36: what was right in it. Figures by hand, every name here is made up.
//   node --import tsx --test --test-force-exit tests/r030-b.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { readXlsx } from '../src/engine/xlsx';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { analyseBeamSchedule, beamRows, type MemberCat } from '../src/engine/qto/beamsched';
import { coverageOf } from '../src/engine/qto/coverage';
import { doorCountOps, doorCountRefusal } from '../src/engine/qto/doorcount';
import { analyseDoorSchedule, colsForOff, doorSheet } from '../src/engine/qto/doorsched';
import { buildQtoModel, itemQty, type QtoModel } from '../src/engine/qto/model';
import { newFromPartOps, openingOps } from '../src/engine/qto/ops';
import { ownership } from '../src/engine/qto/owners';
import { newRoomOps } from '../src/engine/qto/roomops';
import { onCounted } from '../src/engine/qto/samespot';
import { NO_FILTER } from '../src/engine/qto/showfilter';

type Cell = string | number | null;
const book = (rows: Cell[][]) => readXlsx(writeXlsx([{ name: 'Schedule', rows }]));
const M = 20; // sheet points for 1 m
let n = 0;
const add = (s: Store, o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o } as never);
const ent = (id: string, o: Record<string, unknown>): Op[] => Object.entries(o).map(([f, v]) => [id, f, v] as Op);
const item = (id: string, kind: string, o: Record<string, unknown> = {}) => ent('ti:' + id, { kind, name: id, ord: 'a' + id, ...o });
const shape = (id: string, ti: string, k: string, pts: number[], o: Record<string, unknown> = {}) => ent('sh:' + id, { ti: 'ti:' + ti, dwg: 'dwg:d1', pg: 0, k, p: JSON.stringify(pts.map((v) => v * M)), ...o });
function base(...ops: Op[][]): Store {
  const s = new Store();
  add(s, [['dwg:d1', 'kind', 'dwg'], ['dwg:d1', 'title', 'A-101'], ['dwg:d1', 'pages', 1], ['pg:dwg:d1.0', 'w', 1000], ['pg:dwg:d1.0', 'h', 700], ['pg:dwg:d1.0', 'sc', 1 / M], ['ds:1', 'tag', 'D01'], ['ds:1', 'sw', 0.9], ['ds:1', 'sh', 2.1]]);
  for (const o of ops) add(s, o);
  return s;
}
const build = (s: Store) => buildQtoModel(s, null);
const near = (a: number | undefined, b: number, what = '') => assert.ok(a !== undefined && Math.abs(a - b) < 0.005, `${what} ${a} is not ${b}`);
const q = (m: QtoModel, k: string, r = 'ti:r') => m.fin.qty.get(r)!.byKey.get(k)?.qty;
const ROOM = [0, 0, 10, 0, 10, 8, 0, 8];
/** 10 x 8 m, 3 m high, with a cut-out whose sides are walls */
const room = (hole: number[], o: Record<string, unknown> = {}, sh: Record<string, unknown> = {}) => [...item('r', 'room', { hw: 3, wc: 'WF', cs: true, cfw: true, ...o }), ...shape('r', 'r', 'poly', ROOM, { holes: JSON.stringify([hole.map((v) => v * M)]), ...sh })];

test('CALC-19 a shadow gap picked on an edge does not run behind a column on that edge', () => {
  const sg = JSON.stringify(['~g', null, null, null]), gap = (hole: number[], o = {}) => q(build(base(room(hole, { gm: 'pick', ...o }, { sg }))), 'gap');
  near(gap([4, 0, 6, 0, 6, 1, 4, 1]), 8, '10 less the 2 m column');
  near(gap([4, 3, 6, 3, 6, 4, 4, 4]), 10, 'a column standing free');
  near(gap([4, 0, 6, 0, 6, 1, 4, 1], { cfw: null }), 10, 'a void: as it was');
});

test('CALC-20 what is painted is what is measured: the sides of cut-outs too', () => {
  const painted = (hole: number[]) => {
    const c = coverageOf(build(base(room(hole))), 'dwg:d1', 0, { ...NO_FILTER, what: new Set(['wall']) } as never);
    return c.stroke.reduce((t, x) => t + x.pts.reduce((l, p, i) => (i ? l + Math.hypot(p[0] - x.pts[i - 1][0], p[1] - x.pts[i - 1][1]) : l), 0), 0) / M;
  };
  near(painted([4, 3, 7, 3, 7, 5, 4, 5]), 46, '36 + 10');
  near(painted([4, 0, 6, 0, 6, 1, 4, 1]), 38, '36 - 2 + 4');
});

test('CALC-21 a door row with a cell missing before its sizes is named, not read with the clear opening as the structural one', () => {
  const read = (rows: Cell[][]) => { const wb = book(rows), r = doorSheet(wb, analyseDoorSchedule(wb)!); return [r.rows.map((d) => [d.tag, d.sw, d.sh, d.cw, d.ch].join(' ')), r.off]; };
  assert.deepEqual(read([['Door No.', 'Description', 'Structural opening', 'Clear opening'], ['D01', 'Timber', '900 x 2100', '800 x 2000'], ['D02', 'Timber', '900 x 2100', '800 x 2000'], ['D03', '900 x 2100', '800 x 2000', null], ['D04', 'Timber', '900 x 2100', null]]),
    [['D01 0.9 2.1 0.8 2', 'D02 0.9 2.1 0.8 2', 'D04 0.9 2.1  '], [4]]);
  assert.deepEqual(read([['Door No.', 'Description', 'Structural Width', 'Structural Height', 'Clear Width', 'Clear Height'], ['D01', 'Timber', 900, 2100, 800, 2000], ['D02', 'Timber', 900, 2100, 800, 2000], ['D03', 900, 2100, 800, 2000, null]]),
    [['D01 0.9 2.1 0.8 2', 'D02 0.9 2.1 0.8 2'], [4]]);
});

test('CALC-22, 23 rows off their headings: the units of those headings, and their location', () => {
  const rows: Cell[][] = [['Door No.', 'Location', 'Description', 'Width (cm)', 'Height', 'Leaves'], ...['A0', 'A1', 'A2', 'A3'].map((t) => [t, 'Lobby', 'Timber', 90, 210, 'Single']), ...['D0', 'D1', 'D2'].map((t) => ['L2', t, 'Lobby', 'Timber', 90, 210])];
  const wb = book(rows), plan = analyseDoorSchedule(wb)!, r = doorSheet(wb, plan);
  assert.deepEqual([r.rows.length, r.off], [4, [6, 7, 8]]);
  const cols = colsForOff(wb, plan, r.off), x = doorSheet(wb, { ...plan, cols }, new Set(r.off), plan.cols).rows;
  assert.deepEqual(x.map((d) => [d.tag, d.loc, d.sw, d.sh].join(' ')), ['D0 Lobby 0.9 2.1', 'D1 Lobby 0.9 2.1', 'D2 Lobby 0.9 2.1']);
});

const members = (rows: Cell[][], cat: MemberCat) => { const wb = book(rows), p = analyseBeamSchedule(wb, cat); return p && beamRows(wb, p, cat).map((b) => [b.name, b.w, b.d, b.t, b.round].join(' ').trim()); };
test('CALC-24 "Size (Ø)" is a round column’s diameter; a size that may be either is not taken for one', () => {
  assert.deepEqual(members([['Column', 'Size (Ø)', 'Height'], ['C1', 500, 3], ['C2', 600, 3]], 'col'), ['C1 0.5   true', 'C2 0.6   true']);
  assert.deepEqual(members([['Column', 'Size or Ø', 'Height'], ['C1', 500, 3], ['C2', 600, 3]], 'col'), null);
});

test('CALC-25 10 under "(cm)" is 100 mm; metres typed there stay metres', () => {
  assert.deepEqual(members([['Wall', 'Thickness (cm)'], ['W1', 10], ['W2', 20], ['W3', 30]], 'wall'), ['W1 0.1', 'W2 0.2', 'W3 0.3']);
  assert.deepEqual(members([['Beam', 'Width (cm)', 'Depth (cm)'], ['B1', 10, 60], ['B2', 20, 60], ['B3', 0.2, 0.6]], 'beam'), ['B1 0.1 0.6', 'B2 0.2 0.6', 'B3 0.2 0.6']);
  assert.deepEqual(members([['Wall', 'Length', 'Thickness (cm)'], ['SW1', 8, 10], ['SW2', 6, 25]], 'swall'), ['SW1 8 0.1', 'SW2 6 0.25']);
});

const dc = (id: string, o = {}) => item(id, 'count', { dc: true, ...o });
const mark = (ti: string, x: number, y: number) => doorCountOps('ti:' + ti, 'dwg:d1', 0, [x * M, y * M], 'ds:1', 'n');
const why = (m: QtoModel, x: number, y: number, priv = false) => doorCountRefusal(m, 'dwg:d1', 0, [x * M, y * M], 'ds:1', priv);
test('CALC-26, 31 only a door that is in the count is in the way of counting it', () => {
  const m = build(base(dc('p', { priv: true }), mark('p', 2, 2).ops));
  assert.equal(m.doorCount.get('ds:1') ?? 0, 0);
  assert.equal(why(m, 2, 2), null); assert.match(why(m, 2, 2, true)!, /already counted here/);
  const c = mark('d', 2, 2), s = base(dc('d'), item('c', 'count'), c.ops);
  assert.match(why(build(s), 2, 2)!, /already counted here/);
  add(s, [[c.id, 'ti', 'ti:c']]);
  assert.equal(build(s).doorCount.get('ds:1') ?? 0, 0); assert.equal(why(build(s), 2, 2), null);
});

test('CALC-29 a counted door is not moved or copied onto the same door on a wall', () => {
  const door = (x: number) => openingOps({ sh: 'sh:w', x: x * M, y: 3 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }).ops;
  const c = mark('d', 6, 6), s = base(dc('d'), item('w', 'wall', { h: 3 }), shape('w', 'w', 'line', [3, 3, 11, 3]), door(5), c.ops), m = build(s), it = m.shapes.filter((x) => x.id === c.id);
  const on = (dx: number, dy: number, moved: boolean, list = it) => onCounted(m, list, { d: [dx * M, dy * M], mark: 4, moved }).size;
  assert.deepEqual([on(-1, -3, true), on(-1, -3, false), on(1, -3, true), on(0.1, 0, true)], [1, 1, 0, 0]);
  assert.equal(on(-1, -3, true, m.shapes), 0, 'the wall goes too');
  // (0.4 m from it already: a nudge is no second count)
  const near4 = mark('d', 5, 3.4), m2 = build(base(dc('d'), item('w', 'wall', { h: 3 }), shape('w', 'w', 'line', [3, 3, 11, 3]), door(5), near4.ops));
  assert.equal(onCounted(m2, m2.shapes.filter((x) => x.id === near4.id), { d: [1, 0], mark: 4, moved: true }).size, 0);
});

test('CALC-34 a part moved to a new take-off is measured as it was; the openings of others come off once', () => {
  const s = base(item('s', 'area', { sk: 'slab', sr: 100, d: 0.25, fcode: 'F1', ded: '["ti:w"]' }), shape('s', 's', 'poly', [0, 0, 4, 0, 4, 3, 0, 3]), item('w', 'wall', { h: 3 }));
  const was = build(s), r = newFromPartOps(was, was.itemById.get('ti:s')!, 'n', 'Slab 2');
  const fig = (m: QtoModel, id: string) => { const x = itemQty(m, m.itemById.get(id)!) as unknown as Record<string, number>; return [x.area, x.vol, x.form, x.kg].map((v) => +v.toFixed(3)); };
  assert.deepEqual(fig(was, 'ti:s'), [12, 3, 15.5, 300], '4 x 3 x 0.25; soffit 12 + edges 14 x 0.25; 100 kg/m³');
  add(s, [...r.ops, ['sh:s', 'ti', r.id]]);
  const m = build(s), it = m.itemById.get(r.id)!;
  assert.deepEqual(fig(m, r.id), [12, 3, 15.5, 300]);
  assert.deepEqual([it.name, it.fcode, it.ded.length], ['Slab 2', 'F1', 0]);
});

test('CALC-35 an outline moved to a new room keeps its room’s finishes, unless a room of that name says others', () => {
  const s = base(item('r', 'room', { fc: 'FL-1', wc: 'WF-1', hw: 3, cs: true, x: 2 }), shape('r', 'r', 'poly', ROOM), item('o', 'room', { name: 'Store', wc: 'WF-9', hw: 2, cs: true }));
  near(q(build(s), 'wall'), 36 * 3 * 2);
  const made = (name: string) => { const m = build(s), r = newRoomOps(m, 'n', { name, times: 2, like: m.fin.roomById.get('ti:r') }); add(s, [...r.ops, ['sh:r', 'ti', r.id]]); return [build(s), r.id] as const; };
  const [m, id] = made('Room B'), b = m.fin.roomById.get(id)!;
  assert.deepEqual([b.name, b.fc, b.wc, b.hw], ['Room B', 'FL-1', 'WF-1', 3]); near(q(m, 'wall', id), 36 * 3 * 2);
  const [m2, id2] = made('Store'); assert.equal(m2.fin.roomById.get(id2)!.wc, 'WF-9');
});

test('CALC-36 an item’s typed quantity and unit, and an area standing for wall, are the room’s measurement', () => {
  const m = build(base(item('r', 'room', { hw: 3, cs: true }), shape('r', 'r', 'poly', ROOM, { by: 'ana' }), item('i', 'count', { rm: 'ti:r', rk: 'add', rcat: 'floor', ak: 'misc', mq: 4 }), item('e', 'area', { rm: 'ti:r', rk: 'add', rcat: 'wall', wa: true })));
  const locked = (e: string, f: string, v: unknown) => ownership(m, [[e, f, v]] as Op[], 'ben', false).locked.length;
  assert.deepEqual([locked('ti:i', 'mq', 9), locked('ti:i', 'mu', 'm'), locked('ti:e', 'wr', true), locked('ti:i', 'mf', 'oak')], [1, 1, 1, 0]);
});
