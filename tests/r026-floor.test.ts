// v0.26 tiles and slabs on the take-off's floors: which ones, what is not floor, the m² never touched, kept through moves and copies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { copyShapesOps, deleteVertexOps, duplicateItemOps, moveShapesOps, vertexOps } from '../src/engine/qto/ops';
import { duplicateRoomOps } from '../src/engine/qto/roomops';
import { ownership } from '../src/engine/qto/owners';
import { floorPieces, layMoved, takesPieces, towards, wasteOf } from '../src/engine/qto/floorpieces';
import { layText } from '../src/engine/qto/pieces';
import { lineWaste } from '../src/engine/qto/boqwaste';
import { portionLinkOps } from '../src/engine/qto/finishes';
import { exportQto } from '../src/engine/qto/export';
import { readXlsx } from '../src/engine/xlsx';
import { needsFormat25, holdsFormat25 } from '../src/engine/qto/v25';

const M = 20;
let n = 0;
const add = (s: Store, o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o });
const item = (id: string, kind: string, o: Record<string, unknown> = {}): Op[] => Object.entries({ kind, name: id, ord: 'a' + id, ...o }).map(([f, v]) => ['ti:' + id, f, v] as Op);
const poly = (id: string, ti: string, p: number[], o: Record<string, unknown> = {}): Op[] => Object.entries({ ti: 'ti:' + ti, dwg: 'dwg:d1', pg: 0, k: 'poly', p: JSON.stringify(p.map((v) => v * M)), by: 'n', ...o }).map(([f, v]) => ['sh:' + id, f, v] as Op);
const R = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const T = { tl: true, tls: '600x600', tlj: 2 };
function base(...ops: Op[][]): Store {
  const s = new Store();
  add(s, [['dwg:d1', 'kind', 'dwg'], ['dwg:d1', 'title', 'A'], ['dwg:d1', 'pages', 2], ['pg:dwg:d1.0', 'w', 1000], ['pg:dwg:d1.0', 'h', 700], ['pg:dwg:d1.0', 'sc', 1 / M]]);
  for (const o of ops) add(s, o);
  return s;
}
const build = (s: Store): QtoModel => buildQtoModel(s, null);
const F = (m: QtoModel, id: string) => floorPieces(m, 'ti:' + id)!;
const room = (o: Record<string, unknown> = {}) => [...item('r', 'room', { rmh: 3, fc: 'FL-01', cs: true, ...o }), ...poly('r', 'r', R(2, 2, 5, 4))];

test('a room of 5 × 4: 48 full + 15 cut = 63, and its m² as without them', () => {
  const off = build(base(room())), on = build(base(room(T)));
  assert.equal(floorPieces(off, 'ti:r'), null);
  const f = F(on, 'r');
  assert.deepEqual([f.state, f.full, f.cut, f.pieces, f.each, f.opt, f.differs], ['ok', 48, 15, 63, 63, 60, null]);
  assert.equal(f.waste.toFixed(4), '0.1411'); assert.equal(f.buy.toFixed(2), '22.68');
  const strip = (m: QtoModel) => JSON.stringify([[...m.qty], m.fin.qty.get('ti:r')!.finishes]);
  assert.equal(strip(on), strip(off), 'no figure of the take-off changes');
  const o = F(build(base(room({ ...T, tlr: 'fit' }))), 'r');
  assert.deepEqual([o.pieces, o.each, o.waste < f.waste], [60, 63, true]);
});

test('what is missing is said: the size, the joint (0 is not missing), the outline, the scale', () => {
  const st = (o: Record<string, unknown>) => F(build(base(room(o))), 'r').state;
  assert.equal(st({ tl: true }), 'size'); assert.equal(st({ tl: true, tls: '600x600' }), 'joint'); assert.equal(st({ tl: true, tls: '600x600', tlj: 0 }), 'ok');
  assert.equal(F(build(base(item('r', 'room', T))), 'r').state, 'outline');
  assert.equal(F(build(base(room(T), [['pg:dwg:d1.0', 'sc', null]])), 'r').state, 'scale');
});

test('Times and Repeat multiply; two outlines add up, each from its own corner', () => {
  const f = F(build(base(room({ ...T, x: 3 }), [['sh:r', 'm', 2]])), 'r');
  assert.deepEqual([f.pieces, f.times, f.waste.toFixed(4)], [126, 3, '0.1411']);
  const g = F(build(base(room(T), poly('r2', 'r', R(12, 9, 6, 3)))), 'r');
  assert.deepEqual([g.full, g.cut], [48 + 36, 15 + 14]);
});

test('a column cut out, and an additional floor deducted on the same sheet, are not this floor; elsewhere it is said', () => {
  const col = F(build(base(room({ ...T, tlj: 0 }), [['sh:r', 'holes', JSON.stringify([R(2.6, 2.6, 0.6, 0.6).map((v) => v * M)])]])), 'r');
  assert.deepEqual([col.full, col.cut, col.differs], [47, 15, null]);
  const part = item('w', 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor', ...T, tls: '300x300', tlj: 0 });
  const m = build(base(room({ ...T, tlj: 0 }), part, poly('w', 'w', R(2, 2, 1.2, 1.2))));
  assert.deepEqual([F(m, 'r').full, F(m, 'r').differs], [44, null]); assert.deepEqual([F(m, 'w').full, F(m, 'w').cut], [16, 0]);
  const other = build(base(room({ ...T, tlj: 0 }), part, [['pg:dwg:d1.1', 'sc', 1 / M]], poly('w', 'w', R(2, 2, 1.2, 1.2), { pg: 1 })));
  assert.equal(F(other, 'r').differs?.toFixed(2), '18.56');
  // (left in the floor's m² below a size, the pieces are cut round it all the same)
  const kept = build(base(item('a', 'area', { ...T, tlj: 0, dmin: 1 }), poly('a', 'a', R(2, 2, 5, 4), { holes: JSON.stringify([R(2.6, 2.6, 0.6, 0.6).map((v) => v * M)]) })));
  assert.equal(F(kept, 'a').full, 47);
});

test('staggered: 50 % of a room, kept as a figure, copied, and the m² as before', () => {
  const o = { ...T, tls: '200x600', tlj: 0 }, a = F(build(base(room(o))), 'r'), m = build(base(room({ ...o, tlg: 50 }))), b = F(m, 'r');
  // 5 × 4 m: 25 upright rows of 200; 13 of 6 full + 400, 12 of 300, 6 full, 100
  assert.deepEqual([a.full, a.cut], [150, 25]); assert.deepEqual([b.full, b.cut, b.pieces], [13 * 6 + 12 * 6, 13 + 24, 187]);
  assert.equal(b.area.toFixed(3), a.area.toFixed(3)); assert.equal(m.fin.qty.get('ti:r')!.byKey.get('floor')!.raw.toFixed(6), '20.000000');
  const c = duplicateRoomOps(m, 'ti:r', 'n', { shapes: true })!, s = base(room({ ...o, tlg: 50 })); add(s, c.ops); assert.equal(build(s).itemById.get(c.id)!.tl!.stagger, 50);
  for (const bad of [0, 100, -5, 'x', null]) assert.equal(build(base(room({ ...o, tlg: bad }))).itemById.get('ti:r')!.tl!.stagger, 0);
});

test('a border round the room, drawn as an area with a cut-out: the floor inside it is counted', () => {
  // 6 × 6 with a border of 300: 5.4 × 5.4 = 9 × 9 pieces of 600
  const hole = (x: number, y: number, w: number, h: number) => JSON.stringify([R(x, y, w, h).map((v) => v * M)]);
  const rm = [...item('r', 'room', { rmh: 3, fc: 'F', cs: true, ...T, tlj: 0 }), ...poly('r', 'r', R(2, 2, 6, 6)), ['sh:r', 'tlp', layText({ dx: 0.3 * M, dy: 0.3 * M, at: '++', deg: 0 })] as Op];
  const b = [...item('w', 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor', ...T, tls: '300x300', tlj: 0 }), ...poly('w', 'w', R(2, 2, 6, 6), { holes: hole(2.3, 2.3, 5.4, 5.4) })];
  const m = build(base(rm, b)), f = F(m, 'r');
  assert.deepEqual([f.full, f.cut, f.area.toFixed(2), f.differs], [81, 0, '29.16', null]);
  assert.deepEqual([F(m, 'w').full, F(m, 'w').cut], [20 * 4 - 4, 0], 'and the border itself');
  // turned, and with two holes: the area is still right, and no piece is split by the way to the hole
  const two = [...item('w', 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor' }), ...poly('w', 'w', R(2, 2, 6, 6), { holes: JSON.stringify([R(3, 3, 1, 1), R(5, 5, 2, 1)].map((h) => h.map((v) => v * M))) })];
  const g = F(build(base(rm, [['sh:r', 'tlp', layText({ dx: 0, dy: 0, at: '++', deg: 30 })]], two)), 'r');
  assert.deepEqual([g.area.toFixed(3), g.laid.toFixed(3), g.differs], ['3.000', '3.000', null]);
});

test('dragged near a corner they stick with a full piece in it, not a joint off', () => {
  const m = build(base(item('r', 'room', { rmh: 3, ...T }), poly('r', 'r', R(2, 2, 3.008, 3.008)))), o = F(m, 'r').outlines[0].input;
  const lay = layMoved(o, { dx: 7, dy: 5, at: '++', deg: 0 }, [-6.95, -5.04], 2), n = floorPieces(m, 'ti:r', { shape: 'sh:r', lay })!;
  assert.deepEqual([n.full, n.cut, n.short], [25, 0, 0]);
  const far = layMoved(o, { dx: 0, dy: 0, at: '++', deg: 0 }, [0.3 * M + 0.05, 0], 0); assert.equal(far.dx.toFixed(2), '6.05', 'free: where it is put');
});

test('staggered and dragged: at a wall they stick with a full piece in the row that is there', () => {
  // 4 × 3 m, 200 × 600 at 50 %: dragged sideways by about a plank, half the rows start full at the wall either way
  const m = build(base(item('r', 'room', { rmh: 3, ...T, tls: '200x600', tlj: 0, tlg: 50 }), poly('r', 'r', R(2, 2, 4, 3)))), o = F(m, 'r').outlines[0].input;
  for (const d of [[0.03, 0.04], [4.03, -0.05], [-3.96, 6.03], [0.02, 12.04]] as [number, number][]) {
    const lay = layMoved(o, { dx: 0, dy: 0, at: '++', deg: 0 }, d, 2), n = floorPieces(m, 'ti:r', { shape: 'sh:r', lay })!;
    assert.deepEqual([n.full, n.cut, n.opt, n.thin, n.short], [90, 20, 100, 0, 0], d.join());
  }
});

test('a plain area: a small cut-out left in its m² is said', () => {
  const m = build(base(item('a', 'area', { ...T, tlj: 0, dmin: 1, x: 2, waste: 10 }), poly('a', 'a', R(2, 2, 5, 4), { holes: JSON.stringify([R(2.6, 2.6, 0.9, 0.9).map((v) => v * M)]) })));
  assert.deepEqual([F(m, 'a').area.toFixed(2), F(m, 'a').differs?.toFixed(2)], ['19.19', '20.00']);
  assert.equal(F(build(base(item('a', 'area', { ...T, x: 2, waste: 10 }), poly('a', 'a', R(2, 2, 5, 4)))), 'a').differs, null);
});

test('which floors take them', () => {
  const m = build(base(room(), item('a', 'area'), item('s', 'area', { sk: 'slab' }), item('l', 'line'), item('w', 'area', { rm: 'ti:r', rk: 'add', rcat: 'wall' }), item('f', 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor', full: true }), item('p', 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor' })));
  assert.deepEqual(m.items.filter((i) => takesPieces(m, i)).map((i) => i.id).sort(), ['ti:a', 'ti:p', 'ti:r']);
});

test('they stay where they lie: the outline moved, its first corner dragged or deleted; not typed = its first corner', () => {
  const lay = { dx: 6, dy: 4, at: '++', deg: 0 };
  const s = base(room(T), [['sh:r', 'tlp', layText(lay)]]), sh = () => build(s).shapes[0];
  const start = () => { const x = sh(); return [x.pts[0][0] + x.tlp!.dx, x.pts[0][1] + x.tlp!.dy]; };
  const was = start();
  add(s, vertexOps(sh(), 0, 0, [30, 30])); assert.deepEqual(start(), was, 'the first corner dragged');
  add(s, vertexOps(sh(), 0, 2, [150, 130])); assert.deepEqual(start(), was);
  add(s, deleteVertexOps(sh(), 0, 0)); assert.deepEqual(start(), was, 'deleted');
  add(s, moveShapesOps([sh()], 100, 50)); assert.deepEqual(start(), [was[0] + 100, was[1] + 50], 'all of it moved: they go with it');
  assert.ok(!vertexOps(build(base(room(T))).shapes[0], 0, 0, [30, 30]).some((o) => o[1] === 'tlp'), 'nothing written when none is kept');
});

test('copies keep it: a room, a take-off, a shape on another sheet', () => {
  const part = item('w', 'area', { rm: 'ti:r', rk: 'add', rcat: 'floor', ...T, tls: '300x300', tlj: 0 }), lay = layText({ dx: 6, dy: 4, at: '-c', deg: 30 });
  const s = base(room({ ...T, tlr: 'fit' }), [['sh:r', 'tlp', lay]], part, poly('w', 'w', R(2, 2, 1.2, 1.2)), item('a', 'area', { ...T, tlj: 0 }), poly('a', 'a', R(9, 2, 5, 4)));
  const r = duplicateRoomOps(build(s), 'ti:r', 'n', { shapes: true })!, a = duplicateItemOps(build(s), 'ti:a', 'n', { links: false, shapes: true })!;
  const x = copyShapesOps([build(s).shapesByItem.get('ti:r')![0]], { dwg: 'dwg:d1', pg: 1 }, 'n');
  add(s, [...r.ops, ...a.ops, ...x.ops]);
  const m = build(s);
  assert.deepEqual(m.itemById.get(r.id)!.tl, m.itemById.get('ti:r')!.tl); assert.deepEqual(m.itemById.get(a.id)!.tl, { on: true, size: { w: 600, h: 600 }, j: 0, opt: false, stagger: 0 });
  assert.deepEqual(m.fin.partsByRoom.get(r.id)!.map((p) => p.it.tl?.size?.w), [300]);
  assert.equal(layText(m.shapesByItem.get(r.id)![0].tlp!), lay); assert.equal(m.shapes.filter((q) => q.tlp).length, 3);
});

test('somebody else’s room: changing its tiles is a change of the measurement; no version is shut out', () => {
  const m = build(base(room(T))), who = (o: Op[]) => ownership(m, o, 'other', false, { boq: true }).locked.length;
  for (const f of ['tl', 'tls', 'tlj', 'tlr']) assert.equal(who([['ti:r', f, null]]), 1, f);
  assert.equal(who([['sh:r', 'tlp', null]]), 1);
  assert.ok(!needsFormat25(m, [['ti:r', 'tl', true], ['ti:r', 'tlj', 0], ['sh:r', 'tlp', '[0,0,"++",0]']])); assert.ok(!holdsFormat25(base(room(T))));
});

test('a piece in a corner lies on the floor, in each corner and where a wall sticks in', () => {
  const o: [number, number][] = [[0, 0], [5, 0], [5, 3], [3, 3], [3, 5], [0, 5]];
  assert.deepEqual(o.map((c) => towards(c, 0, o, [])), ['++', '-+', '--', '--', '--', '+-']);
  const h: [number, number][] = [[1, 1], [2, 1], [2, 2], [1, 2]];
  assert.deepEqual(h.map((c) => towards(c, 0, o, [h])), ['--', '+-', '++', '-+'], 'a column: away from it');
});

test('the wastage of several floors together: all thrown away over all laid', () => {
  const m = build(base(room(T), item('a', 'area', { ...T, tlj: 0, x: 2 }), poly('a', 'a', R(9, 2, 6, 3)), item('b', 'area'), poly('b', 'b', R(9, 9, 6, 3))));
  assert.equal(wasteOf(m, ['ti:b']), null); assert.equal(wasteOf(m, ['ti:a'])!.toFixed(4), '0.0000');
  const r = F(m, 'r'); assert.equal(wasteOf(m, ['ti:r', 'ti:a', 'ti:b'])!.toFixed(4), ((22.68 + 36 - r.laid - 36) / (r.laid + 36)).toFixed(4));
});

// ---- the wastage column (Nabil: the BOQ takes the m², with a column for the wastage beside the tiles)
const line = (id: string, unit = 'm²'): Op[] => [['b:' + id, 'bt', 'item'], ['b:' + id, 'desc', 'Tiles ' + id], ['b:' + id, 'unit', unit], ['b:' + id, 'qty', 50], ['b:' + id, 'ord', id]];
function linked(tiles: Record<string, unknown>) {
  const s = base(room(tiles), item('a', 'area', { ...(tiles.tl ? { ...T, tlj: 0 } : {}) }), poly('a', 'a', R(9, 2, 5, 4)), item('p', 'area'), poly('p', 'p', R(9, 9, 5, 4)), line('l1'), line('l2'), line('l3', 'm'));
  const fl = portionLinkOps(build(s), { code: 'FL-01', unit: 'm²', g: [], flt: {} } as never, 'b:l1');
  assert.ok(fl.ok); if (fl.ok) add(s, fl.ops);
  for (const [ti, to, q] of [['ti:a', 'b:l1', 'area'], ['ti:p', 'b:l2', 'area'], ['ti:a', 'b:l3', 'perim']] as const) add(s, linkOps('lk:' + ti + to, ti, to, q, 1));
  return build(s);
}
const linkOps = (id: string, ti: string, to: string, q: string, f: number): Op[] => [[id, 'ti', ti], [id, 'to', to], [id, 'q', q], [id, 'f', f === 1 ? null : f]];

test('a BOQ line of a room’s floor and an area: the wastage of both together, the m² as before; perimeter and plain floors have none', () => {
  const on = linked(T), off = linked({}), w = lineWaste(on);
  assert.equal(lineWaste(off).size, 0);
  assert.equal(on.boqQty.get('l1')!.total.toFixed(2), '40.00'); assert.deepEqual([...on.boqQty].map(([k, t]) => [k, t.total]), [...off.boqQty].map(([k, t]) => [k, t.total]), 'no quantity changes');
  const r = floorPieces(on, 'ti:r')!, a = floorPieces(on, 'ti:a')!;
  assert.equal(w.get('l1')!.toFixed(6), ((r.buy + a.buy - r.laid - a.laid) / (r.laid + a.laid)).toFixed(6));
  assert.deepEqual([w.has('l2'), w.has('l3')], [false, false]);
});

test('Excel: a ticked floor that is not counted is listed, and said, and in no total', () => {
  const m = build(base(room(T), item('q', 'room', { rmh: 3, tl: true }), poly('q', 'q', R(9, 2, 5, 4)))), wb = readXlsx(exportQto(m, { project: 'P', by: 'n', when: new Date(0) }));
  const all = JSON.stringify([...wb.sheet('Tiles and slabs').rows]);
  assert.match(all, /NOT COUNTED: no size typed/); assert.match(all, /1 floor is not counted and not in these totals/); assert.match(all, /22\.68/);
});

test('Excel: every column under its heading, the notes too', () => {
  const m = build(base(room({ ...T, tlj: 0 }), [['sh:r', 'p', JSON.stringify(R(2, 2, 6.01, 3).map((v) => v * M))]], item('q', 'room', { rmh: 3, tl: true }), poly('q', 'q', R(9, 9, 5, 4)))), rows = [...readXlsx(exportQto(m, { project: 'P', by: 'n', when: new Date(0) })).sheet('Tiles and slabs').rows].map(([, r]) => r as Record<number, { v?: unknown }>);
  const head = rows.find((r) => Object.values(r).some((c) => c?.v === 'Pieces each'))!, col = (h: string) => Number(Object.keys(head).find((k) => String(head[Number(k)]?.v).startsWith(h)));
  const at = (name: string, h: string) => rows.find((r) => Object.values(r).some((c) => c?.v === name))![col(h)]?.v;
  assert.deepEqual([at('r', 'Pieces each'), at('r', 'Thin strips'), at('r', 'Pieces without')], [55, 5, 50]);
  assert.match(String(at('q', 'Note')), /NOT COUNTED/);
});

test('Excel: a Wastage column and a sheet of their own, only when a floor counts pieces', () => {
  const read = (m: QtoModel) => { const wb = readXlsx(exportQto(m, { project: 'P', by: 'n', when: new Date(0) })); return Object.fromEntries(wb.sheetNames.map((s) => [s.name, [...wb.sheet(s.name).rows].map(([, r]) => Object.values(r).map((c) => (c as { v?: unknown })?.v))])); };
  const off = read(linked({})), on = read(linked(T));
  assert.ok(!('Tiles and slabs' in off) && !JSON.stringify(off).includes('wastage'));
  const p = on['Tiles and slabs'].filter((r) => r.includes('600x600'));
  assert.ok(p.some((r) => r.includes(48) && r.includes(15) && r.includes(63) && r.includes(22.68) && r.includes(0.141)), JSON.stringify(p));
  assert.equal(on.BOQ.find((r) => r.includes('Tiles l1'))!.at(-1), 0.138); assert.notEqual(typeof on.BOQ.find((r) => r.includes('Tiles l2'))!.at(-1), 'number');
  assert.equal(on.Finishes.find((r) => r.includes('Floor finish'))!.at(-1), 0.141);
  // the rest of the file: the same but for that column
  for (const k of Object.keys(off)) assert.deepEqual(on[k].map((r, i) => r.slice(0, off[k][i].length)), off[k], k);
});
