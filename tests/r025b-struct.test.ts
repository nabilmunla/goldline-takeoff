// v0.25 lane B, the structural tools: figures worked out by hand (the working beside each).
// Run: node node_modules/tsx/dist/cli.mjs --test tests/r025b-struct.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type ItemQty, type QtoModel } from '../src/engine/qto/model';
import { copyShapesOps, moveShapesOps, vertexOps, duplicateItemOps, memberTypeOps, newItemOps, newStructOps, shapeOps } from '../src/engine/qto/ops';
import { segCountedAt } from '../src/engine/qto/beamends';
import { slabOver } from '../src/engine/qto/slabover';
import { continuedTags, keepTypeOps, withoutOwnType } from '../src/engine/qto/owntype';
import { countRefusal } from '../src/engine/qto/samespot';
import { inTable } from '../src/engine/qto/marktable';
import { needsStructFormat } from '../src/engine/qto/structformat';
import { sheetQty } from '../src/engine/qto/listops';
import { makeBackup, restoreOps } from '../src/engine/backups';
import { exportQto } from '../src/engine/qto/export';
import { readXlsx } from '../src/engine/xlsx';
import type { Pt } from '../src/engine/qto/geometry';

const M = 28.3464567; // 1 m on a 1:100 sheet, in sheet points
type F = Record<string, unknown>;
const near = (a: number, b: number, what = '', tol = 0.0006) => assert.ok(Math.abs(a - b) < tol, `${what}: ${a} is not ${b}`);
const flat = (f: number[]): Pt[] => { const r: Pt[] = []; for (let i = 0; i < f.length; i += 2) r.push([f[i] * M, f[i + 1] * M]); return r; };
function project(sc = 1 / M) {
  const s = new Store(); let n = 0;
  const C = (o: Op[]) => { s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o }); };
  const m = (): QtoModel => buildQtoModel(s, null);
  for (const d of ['d1', 'd2']) C([['dwg:' + d, 'path', d + '.pdf'], ['dwg:' + d, 'name', d], [`pg:dwg:${d}.0`, 'w', 1684], [`pg:dwg:${d}.0`, 'h', 1191], [`pg:dwg:${d}.0`, 'sc', sc], [`pg:dwg:${d}.0`, 'scl', '1:100']]);
  const type = (pre: 'bt' | 'ct' | 'wt' | 'rt' | 'st' | 'ft', name: string, t: F) => { const r = memberTypeOps(pre, { name, w: null, d: null, r: null, color: '#364fc7', ...t } as never); C(r.ops); return r.id; };
  const item = (sk: string, f0: F = {}) => { const f: F = sk === 'beam' ? { bcf: true, ...f0 } : f0; const r = sk === 'beam' || sk === 'count' ? newItemOps(m(), 'n', sk) : newStructOps(m(), 'n', sk as 'slab'); C([...r.ops.filter((o) => !(o[1] in f)), ...Object.entries(f).map(([k, v]) => [r.id, k, v] as Op)]); return r.id; };
  const draw = (ti: string, k: 'poly' | 'line' | 'pt', p: number[], f: F = {}, sg?: (string | null)[], b?: number[], dwg = 'dwg:d1') => { const r = shapeOps(ti, dwg, 0, k, flat(p), 'n', 1, '', b, sg); C([...r.ops, ...Object.entries(k === 'pt' ? { mk: false, ...f } : f).map(([a, v]) => [r.id, a, v] as Op)]); return r.id; };
  const q = (ti: string): ItemQty => m().qty.get(ti)!;
  return { s, C, m, type, item, draw, q };
}
/** the audit's bay: slab 8 x 5 x 0.25, beams 300 x 600 to the column centres, 31 m, 4 columns 600 x 600 at the corners */
function bay(beam: F = {}, cols: F = {}) {
  const p = project();
  const B1 = p.type('bt', 'B1', { w: 0.3, d: 0.6, r: 150 }), C1 = p.type('ct', 'C1', { w: 0.6, d: 0.6, r: 200 });
  const slab = p.item('slab', { name: 'Slab GF', d: 0.25, sr: 100 }); p.draw(slab, 'poly', [3, 3, 11, 3, 11, 8, 3, 8]);
  const beams = p.item('beam', { name: 'Beams GF', bt: B1, ...beam }); p.draw(beams, 'line', [3, 3, 11, 3, 11, 8, 3, 8, 3, 3]); p.draw(beams, 'line', [7, 3, 7, 8]);
  const col = p.item('col', { name: 'Columns GF', bt: C1, h: 4, ...cols }); for (const [x, y] of [[3, 3], [11, 3], [11, 8], [3, 8]]) p.draw(col, 'pt', [x, y]);
  return { ...p, B1, C1, slab, beams, col };
}

test('no figure of a project saved by 0.24.1 changes', () => {
  const f = JSON.parse(fs.readFileSync(new URL('./fixtures/r025b-old-project.json', import.meta.url), 'utf8')) as { batches: Op[][]; figs: { id: string; name: string; q: Record<string, unknown> }[] };
  const s = new Store(); let n = 0;
  for (const o of f.batches) s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o });
  const m = buildQtoModel(s, null);
  assert.equal(m.items.length, f.figs.length);
  assert.ok(f.figs.length >= 15);
  // (copies of the old take-offs stay as they are too)
  for (const x of f.figs) { const q = m.qty.get(x.id)!; assert.deepEqual(JSON.parse(JSON.stringify({ ...q, byTag: [...q.byTag] })), x.q, x.name); }
  const old = m.items.find((i) => i.kind === 'beam' && i.bt)!;
  const d = duplicateItemOps(m, old.id, 'n', { links: false, shapes: true })!;
  assert.ok(!d.ops.some((o) => o[1] === 'bcf'), 'a copy of old beams counts as they do');
});

test('beam ends: the audit bay, 31.0 m to 28.6 m', () => {
  const p = bay({ st: 0.25 });
  // 31.0 - 8 ends x 0.30 = 28.6 m; x 0.3 x (0.6 - 0.25) = 3.003 m3; x (0.3 + 2 x 0.35) = 28.6 m2; x 150 = 450.45 kg
  const q = p.q(p.beams);
  near(q.len, 28.6, 'length'); near(q.vol, 3.003, 'concrete'); near(q.form, 28.6, 'formwork'); near(q.kg, 450.45, 'steel', 0.05);
  near(q.ends!.off, 2.4, 'taken off');
  assert.deepEqual([...q.ends!.sheets.values()].map((x) => [x.columns, x.noSize]), [[4, 0]]);
  near([...q.byTag.values()][0].len, 28.6, 'by type');
  // the slab's soffit goes by the beams as drawn: 40 - (1.2 + 1.2 + 0.75 + 0.75 - 4 x 0.0225 + 0.3 x 4.7) + 26 x 0.25
  near(p.q(p.slab).form, 41.28, 'slab formwork', 0.002);
  p.C([[p.beams, 'bcf', null]]);
  near(p.q(p.beams).vol, 3.255, 'as drawn'); near(p.q(p.beams).form, 31, 'as drawn'); assert.equal(p.q(p.beams).ends, undefined);
  near(p.q(p.slab).form, 41.28, 'the same slab formwork', 0.002);
});

test('beam ends: every list of the lengths adds up to the total', () => {
  const p = bay({ st: 0.25 }), m = p.m(), it = m.itemById.get(p.beams)!;
  let sum = 0; for (const s of m.shapesByItem.get(p.beams)!) for (const L of segCountedAt(m, it, s).lens) sum += L!;
  near(sum, 28.6, 'segments');
  near(sheetQty(m, 'dwg:d1', 0).get(p.beams)!.vol, 3.003, 'by sheet');
  const seg = readXlsx(exportQto(m, { project: 'T', by: 'me', when: new Date(0) })).sheet('Segments')!;
  const head = seg.rows.get(4)!.map((c) => c?.v), total = (h: string) => [...seg.rows].filter(([r]) => r > 4).reduce((t, [, row]) => t + Number(row[head.indexOf(h)]?.v ?? 0), 0);
  near(total('Length (m)'), 28.6, 'Excel lengths'); near(total('Concrete (m³)'), 3.003, 'Excel concrete');
});

test('beam ends: drawn face to face already, nothing comes off', () => {
  const p = bay({}, {});
  const f = p.item('beam', { bt: p.B1 });
  p.draw(f, 'line', [3.3, 3, 10.7, 3]); p.draw(f, 'line', [3, 3.3, 3, 7.7]); // 7.4 + 4.4
  near(p.q(f).len, 11.8, 'to the faces'); near(p.q(f).ends!.off, 0, 'off', 1e-9);
  // one end at the face, the other at the centre: 7.7 - 0.3
  const g = p.item('beam', { bt: p.B1 }); p.draw(g, 'line', [3.3, 3, 11, 3]);
  near(p.q(g).len, 7.4, 'one end');
});

test('beam ends: a column in the middle, with and without a node on it', () => {
  const p = bay();
  p.draw(p.col, 'pt', [7, 20]); p.draw(p.col, 'pt', [3, 20]);
  // 3 to 11 with columns at 3 and 7: 8 - 0.3 - 0.6 = 7.1, one segment or two
  for (const pts of [[3, 20, 11, 20], [3, 20, 7, 20, 11, 20]]) { const b = p.item('beam', { bt: p.B1 }); p.draw(b, 'line', pts); near(p.q(b).len, 7.1, 'through'); }
  // two columns on one spot come off once; repeat and Times count it as often as the beam
  const up = p.item('col', { bt: p.C1, h: 3 }); p.draw(up, 'pt', [7, 20]);
  const b = p.item('beam', { bt: p.B1, x: 2 }); p.draw(b, 'line', [3, 20, 11, 20], { m: 3 });
  near(p.q(b).len, 7.1 * 6, 'x 6', 0.004); near(p.q(b).ends!.off, 0.9 * 6, 'off x 6', 0.004);
});

test('beam ends: round, turned and own-size columns; at an angle, curved or a graze: as drawn', () => {
  const p = project();
  const B = p.type('bt', 'B1', { w: 0.3, d: 0.6 }), R = p.type('ct', 'R', { w: 0.5, round: true }), A = p.type('ct', 'A', { w: 0.3, d: 0.8 }), T = p.type('ct', 'T', { w: 0.8, d: 0.3 });
  const cols = p.item('col', { bt: R, h: 3 }); p.draw(cols, 'pt', [2, 2]);
  const len = (pts: number[], f: F = {}, b?: number[]) => { const i = p.item('beam', { bt: B, ...f }); p.draw(i, 'line', pts, {}, undefined, b); return p.q(i).len; };
  near(len([2, 2, 8, 2]), 5.75, 'round, straight');
  // 0.15 beside its middle: half the chord is root(0.25² - 0.15²) = 0.20
  near(len([2, 2.15, 8, 2.15]), 5.8, 'round, beside its middle');
  // 300 x 800 on plan: 0.15 off across, 0.40 off up; the same column turned: the other way round
  p.draw(cols, 'pt', [20, 2], { mt: A }); near(len([20, 2, 24, 2]), 3.85, 'across'); near(len([20, 2, 20, 6]), 3.6, 'up');
  p.draw(cols, 'pt', [20, 10], { mt: T }); near(len([20, 10, 24, 10]), 3.6, 'turned across'); near(len([20, 10, 20, 14]), 3.85, 'turned up');
  // a size typed on the column itself, 600 x 600
  p.draw(cols, 'pt', [30, 2], { mt: A, xw: 0.6, xd: 0.6 }); near(len([30, 2, 34, 2]), 3.7, 'own size');
  // an edge beam 200 wide flush with the column's face: its line is 0.10 inside; a graze 0.03 inside, along the face, past it: as drawn
  near(len([28, 2.2, 32, 2.2]), 3.4, 'flush'); for (const y of [2.27, 2.3, 2.35]) near(len([28, y, 32, y]), 4, 'a graze');
  // at an angle, curved: as drawn, and said
  near(len([2, 2, 5, 6]), 5, 'at an angle'); near(len([2, 2, 8, 2], {}, [1]), Math.PI * 3, 'curved', 0.002);
  const i = p.item('beam', { bt: B }); p.draw(i, 'line', [2, 2, 5, 6, 9, 6]); assert.equal([...p.q(i).ends!.sheets.values()][0].skew, 1);
});

test('beam ends: only columns of the same sheet, with a size; scales across and up, and none', () => {
  const p = bay();
  const b2 = p.item('beam', { bt: p.B1 }); p.draw(b2, 'line', [3, 3, 11, 3], {}, undefined, undefined, 'dwg:d2');
  near(p.q(b2).len, 8, 'no columns on that sheet');
  const seen = () => [...p.q(b2).ends!.sheets].map(([k, x]) => [k, x.columns, x.noSize]);
  assert.deepEqual(seen(), [['dwg:d2.0', 0, 0]]);
  const none = p.item('col', { h: 3 }); p.draw(none, 'pt', [3, 3], {}, undefined, undefined, 'dwg:d2');
  assert.deepEqual(seen(), [['dwg:d2.0', 1, 1]]); near(p.q(b2).len, 8);
  // up-down at 1:200: a beam up the sheet is twice as long there, the column's half stays 0.30
  p.C([['pg:dwg:d1.0', 'scy', 2 / M], ['pg:dwg:d1.0', 'scyl', '1:200']]);
  const v = p.item('beam', { bt: p.B1 }); p.draw(v, 'line', [3, 3, 3, 8]);
  near(p.q(v).len, 10 - 0.6, 'two scales');
  p.C([['pg:dwg:d1.0', 'sc', null], ['pg:dwg:d1.0', 'scy', null]]);
  assert.equal(p.q(v).unscaled, 1); near(p.q(v).len, 0);
});

test('type of its own: 13.50 and 1.700, and asked before earlier ones follow', () => {
  const p = project();
  const CW1 = p.type('wt', 'CW1', { w: 0.25 }), CW2 = p.type('wt', 'CW2', { w: 0.4 }), B1 = p.type('bt', 'B1', { w: 0.3, d: 0.6 }), B2 = p.type('bt', 'B2', { w: 0.4, d: 0.4 }), R1 = p.type('rt', 'R1', { w: 0.3 }), R2 = p.type('rt', 'R2', { w: 0.5 });
  const core = p.item('shear', { bt: CW1, h: 3 }); p.draw(core, 'line', [0, 0, 10, 0]); p.draw(core, 'line', [0, 5, 5, 5], {}, [CW2]);
  near(p.q(core).vol, 13.5, 'bar'); // 10 x 3 x 0.25 + 5 x 3 x 0.4
  const beams = p.item('beam', { bt: B1 }); p.draw(beams, 'line', [0, 10, 5, 10]); p.draw(beams, 'line', [0, 12, 5, 12], {}, [B2]);
  near(p.q(beams).vol, 1.7, 'bar'); // 5 x 0.18 + 5 x 0.16
  const ret = p.item('rw', { bt: R1, h: 2 }); p.draw(ret, 'line', [0, 15, 10, 15], {}, ['#r=80']);
  for (const [ti, to, len, vol] of [[core, CW2, 10, 13.5], [beams, B2, 5, 1.7], [ret, R2, 10, 6]] as const) {
    const m = p.m(), it = m.itemById.get(ti)!, u = withoutOwnType(m, it);
    near(u.len, len, 'without a type of their own');
    p.C([...keepTypeOps(m, it), [ti, 'bt', to]]);
    near(p.q(ti).vol, vol, 'kept'); assert.equal(withoutOwnType(p.m(), p.m().itemById.get(ti)!).len, 0);
  }
  near(p.q(ret).kg, 480, 'its own steel stays with it', 0.01); // 6 m3 x 80
});

test('the slab over them: offered, 0 kept', () => {
  const p = bay({ st: null });
  const it = (id: string) => p.m().itemById.get(id)!;
  assert.deepEqual(slabOver(p.m(), it(p.beams)), { t: [{ v: 0.25, n: 5 }], name: 'Slab GF', drop: false });
  assert.deepEqual(slabOver(p.m(), it(p.col))!.t, [{ v: 0.25, n: 4 }]);
  p.C([[p.beams, 'st', 0], [p.col, 'cst', 0]]);
  assert.equal(it(p.beams).st, 0); assert.equal(it(p.col).cst, 0); assert.equal(slabOver(p.m(), it(p.beams)), null); assert.equal(slabOver(p.m(), it(p.col)), null);
  near(p.q(p.col).vol, 5.76); p.C([[p.col, 'cst', 0.25]]); near(p.q(p.col).vol, 5.4, 'columns to the soffit');
  // a drop panel over a column: both together, 0.36 x (4 - 0.45) = 1.278
  const drop = p.item('drop', { d: 0.2 }); p.draw(drop, 'poly', [6, 4, 8, 4, 8, 6, 6, 6]);
  const c2 = p.item('col', { bt: p.C1, h: 4 }); p.draw(c2, 'pt', [7, 5]);
  assert.deepEqual(slabOver(p.m(), it(c2)), { t: [{ v: 0.45, n: 1 }], name: 'Slab GF', drop: true });
  p.C([[c2, 'cst', 0.45]]); near(p.q(c2).vol, 1.278);
  // no slab on the sheet; nothing drawn yet
  const b2 = p.item('beam', { bt: p.B1 }); assert.equal(slabOver(p.m(), it(b2)), null);
  p.draw(b2, 'line', [3, 3, 11, 3], {}, undefined, undefined, 'dwg:d2'); assert.deepEqual(slabOver(p.m(), it(b2))!.t, []);
});

test('core walls: the slab off the height, and the formwork around a door', () => {
  const p = project();
  const CW = p.type('wt', 'CW1', { w: 0.25, r: 120 });
  const core = p.item('shear', { bt: CW, h: 4 }), w = p.draw(core, 'line', [20, 3, 23, 3, 23, 7, 20, 7, 20, 3]); // 14 m
  near(p.q(core).vol, 14); near(p.q(core).form, 112);
  p.C([['op:a', 'sh', w], ['op:a', 'x', 21.5 * M], ['op:a', 'y', 3 * M], ['op:a', 'k', 'open'], ['op:a', 'w', 1], ['op:a', 'h', 2.2]]);
  near(p.q(core).form, 107.6, 'both faces off'); assert.equal(p.q(core).edgeForm, undefined, 'off to begin with');
  p.C([[core, 'dfw', true]]);
  near(p.q(core).form, 108.95, '+ (1.0 + 2 x 2.2) x 0.25'); near(p.q(core).edgeForm!, 1.35); near(p.q(core).vol, 13.45);
  // up to the soffit: no top
  p.C([['op:a', 'h', 5]]); near(p.q(core).edgeForm!, 2 * 4 * 0.25, 'full height: its sides');
  p.C([['op:a', 'del', true], [core, 'cst', 0.25]]);
  near(p.q(core).vol, 13.125, '14 x 3.75 x 0.25'); near(p.q(core).form, 105); near(p.q(core).area, 52.5);
});

test('one mark is counted once', () => {
  const p = bay(), at = (ti: string, x: number, y: number, mark = 5) => countRefusal(p.m(), ti, 'dwg:d1', 0, [x * M, y * M], mark);
  assert.equal(at(p.col, 3, 3), 'C1 is counted here already.');
  assert.equal(at(p.col, 3.2, 3.2), 'C1 is counted here already.', 'on the column');
  assert.equal(at(p.col, 3.7, 3), null, 'beside it'); assert.equal(at(p.col, 7, 3), null);
  const c = p.item('count', { name: 'Lights' }); p.draw(c, 'pt', [3, 3]);
  assert.equal(at(c, 3.05, 3), 'Lights is counted here already.'); assert.equal(at(c, 3.3, 3), null, 'beside the mark');
  const d = p.item('count', { name: 'Sockets' }); assert.equal(at(d, 3, 3), null, 'another take-off');
  const F1 = p.type('ft', 'F1', { w: 2, d: 1.5, t: 0.5 }), ft = p.item('ftg', { bt: F1 }); p.draw(ft, 'pt', [20, 20]);
  assert.match(at(ft, 20.9, 20.7)!, /^F1 /); assert.equal(at(ft, 20.9, 20.8), null);
});

test('marks printed in a table', () => {
  const w = (t: string, x: number, y: number) => ({ t, x0: x, y0: y, x1: x + t.length * 6, y1: y + 10 });
  const plan = [w('C1', 100, 100), w('C1', 300, 100), w('C2', 100, 400), w('C2', 300, 400)];
  const table = [w('C1', 800, 130), w('C2', 800, 158)];
  const run = (found: ReturnType<typeof w>[], more: ReturnType<typeof w>[]) => inTable(found, [...found, ...more]).map(Number).join('');
  assert.equal(run([...plan, ...table], [w('COLUMN SCHEDULE', 800, 100), w('400x600', 850, 130), w('500 DIA', 850, 158)]), '000011');
  assert.equal(run([...plan, ...table], [w('COLUMN SCHEDULE', 800, 100)]), '000011', 'no sizes');
  assert.equal(run([...plan, ...table], [w('400', 850, 130), w('x', 870, 130), w('600', 880, 130), w('500 DIA', 850, 158)]), '000011', 'no heading');
  // each column of the plan with its size beside it: all of them are columns
  assert.equal(run(plan, plan.map((x) => w('400x600', x.x1 + 6, x.y0))), '0000');
  // a dimension beside one is no size
  assert.equal(run(plan, [w('8000', 130, 100)]), '0000');
});

test('older apps open it view only where they would count it wrong', () => {
  const sk = (id: string) => (id === 'ti:core' ? 'shear' : id === 'ti:col' ? 'col' : undefined);
  const yes = (o: Op[]) => needsStructFormat(o, sk);
  assert.ok(yes([['ti:b', 'bcf', true]])); assert.ok(yes([['ti:core', 'dfw', true]])); assert.ok(yes([['ti:core', 'cst', 0.25]]));
  assert.ok(!yes([['ti:b', 'bcf', null]])); assert.ok(!yes([['ti:col', 'cst', 0.25]])); assert.ok(!yes([['ti:core', 'cst', 0]])); assert.ok(!yes([['ti:b', 'st', 0]]));
});

test('a line continued with a type picked: only what is new takes it', () => {
  const p = project(), it = p.item('beam', {}), id = p.draw(it, 'line', [0, 0, 5, 0, 9, 0], {}, ['bt:a', null]);
  const s = p.m().shapes.find((x) => x.id === id)!, at = (...f: number[]) => flat(f);
  const mid = s.pts[2], first = s.pts[0];
  assert.deepEqual(continuedTags(s, [...s.pts, ...at(9, 4, 12, 4)], undefined, 'bt:b'), ['bt:a', null, 'bt:b', 'bt:b']);
  assert.deepEqual(continuedTags(s, [...at(0, 4), first, s.pts[1], mid], [null, 'bt:a', null], 'bt:b'), ['bt:b', 'bt:a', null], 'from its first node');
  assert.deepEqual(continuedTags(s, [first, s.pts[1], ...at(6, 1), mid], ['bt:a', null, null], 'bt:b'), ['bt:a', 'bt:b', 'bt:b'], 'in the middle');
});

/** a beam 8 m long from the true centre (10, 10) of a 600 x 600 column whose mark stands (dx, dy) m off it */
function byMark(dx: number, dy: number, f: F) {
  const p = project(), B = p.type('bt', 'B', { w: 0.3, d: 0.6 }), T = p.type('ct', 'C1', { w: 0.6, d: 0.6 });
  const col = p.item('col', { bt: T, h: 3 }); p.draw(col, 'pt', [10 + dx, 10 + dy], f);
  const b = p.item('beam', { bt: B }); p.draw(b, 'line', [10, 10, 18, 10]);
  const named = (m = p.m()) => [...m.qty.get(b)!.ends!.sheets.values()].flatMap((s) => [...s.near]);
  return { ...p, b, col, named, shape: () => p.m().shapesByItem.get(col)! };
}
const OFF: F[] = [{ mk: true }, { mk: undefined }]; // from its mark; from before 0.25, nothing stored
test('a column that may not be at its centre does not shorten beams; it is said, and one press settles it', () => {
  for (const f of OFF) for (const d of [0, 0.2, 0.5, 1]) for (const [x, y] of [[d, 0], [-d, 0], [0, d]]) { const p = byMark(x, y, f); near(p.q(p.b).len, 8, 'as drawn'); assert.equal(p.named().length, 1, `said, ${x} ${y} off`); }
  assert.equal(byMark(0, 3, { mk: true }).named().length, 0, 'one that is not by the beam is not named');
  const p = byMark(0, 0, { mk: undefined }); p.C(p.named().map((id) => [id, 'mk', false])); near(p.q(p.b).len, 7.7, 'said to be at its centre'); assert.equal(p.named().length, 0);
});
test('dragged by hand it counts, undone it does not; a copy and a move with others keep it', () => {
  for (const f of OFF) {
    const p = byMark(0.5, 0.2, f), s = p.shape()[0], was: Op[] = [[s.id, 'p', JSON.stringify(s.pts[0])], [s.id, 'mk', (f.mk as boolean) ?? null]];
    p.C(moveShapesOps([s], -0.5 * M, -0.2 * M)); near(p.q(p.b).len, 7.7, 'dragged'); assert.equal(p.named().length, 0);
    p.C(was); near(p.q(p.b).len, 8, 'undone'); assert.equal(p.named().length, 1);
    p.C(vertexOps(p.shape()[0], 0, 0, flat([10, 10])[0])); near(p.q(p.b).len, 7.7, 'its node dragged');
    p.C(was); p.C(copyShapesOps(p.shape(), { dwg: 'dwg:d2', pg: 0 }, 'n').ops); assert.deepEqual(p.shape().map((x) => x.mk), [true, true], 'a copy');
    p.C(moveShapesOps(p.shape(), -0.5 * M, -0.2 * M)); assert.deepEqual(p.shape().map((x) => x.mk), [true, true], 'moved together');
  }
  const h = byMark(0, 0, {}); h.C(copyShapesOps(h.shape(), { dwg: 'dwg:d2', pg: 0 }, 'n').ops); assert.deepEqual(h.shape().map((x) => x.mk), [false, false], 'a copy of one clicked');
});
test('restored from a backup, copied as a project, for everyone: the same figures', () => {
  for (const f of [{}, ...OFF] as F[]) {
    const p = byMark(0.2, 0, f), a = p.m();
    const b = makeBackup(p.s, { kind: 'qto', projectId: 'x', projectName: 'P', at: 0 } as never), c = new Store();
    c.apply({ s: '0000000001~r', w: 'r', u: 'other', a: 'other', t: 0, o: [['project', 'name', 'Copy'], ...restoreOps(b)], m: 'Created project' });
    for (const m of [buildQtoModel(c, null), buildQtoModel(c, 'other' as never), buildQtoModel(p.s, 'other' as never)]) {
      assert.deepEqual(JSON.parse(JSON.stringify(m.qty.get(p.b))), JSON.parse(JSON.stringify(a.qty.get(p.b)))); assert.deepEqual(p.named(m), p.named(a));
    }
  }
});
test('private beams and columns: each take-off sees its own', () => {
  const p = byMark(0, 0, {}); p.C([[p.col, 'priv', true], [p.col, 'owner', 'n']]);
  const mine = p.item('beam', { bt: p.m().beamTypes[0].id, priv: true, owner: 'n' }); p.draw(mine, 'line', [10, 10, 18, 10]);
  const m = buildQtoModel(p.s, null); near(m.qty.get(p.b)!.len, 8, 'shared beams'); near(m.qty.get(mine)!.len, 7.7, 'his own');
});
test('Excel: no lintels on core walls, as counted; the sill of a window in one is formwork', () => {
  const p = project(), core = p.item('shear', { bt: p.type('wt', 'CW1', { w: 0.25 }), h: 4, dfw: true }), w = p.draw(core, 'line', [0, 0, 5, 0]);
  p.C([['op:a', 'sh', w], ['op:a', 'x', 2 * M], ['op:a', 'y', 0], ['op:a', 'k', 'open'], ['op:a', 'w', 1], ['op:a', 'h', 1.2], ['op:a', 'sill', 1]]);
  const row = [...readXlsx(exportQto(p.m(), { project: 'T', by: 'me', when: new Date(0) })).sheet('Openings')!.rows].slice(-1)[0][1];
  assert.deepEqual([row[6]?.v, row[10]?.v ?? null, row[11]?.v ?? null], [1, null, null]);
  near(p.q(core).edgeForm!, 2 * (1 + 1.2) * 0.25);
});
