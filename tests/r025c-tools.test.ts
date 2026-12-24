// 0.25.0, the measuring tools on the drawing: what they work out without a window. Both sides of a rectangle typed (M6), which
// cut-outs are left in (M4), which shape a click takes (S5), and the arc's words on the bar.
// run: node --import tsx --test --test-force-exit tests/r025c-tools.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, scaleAt, shapeQtyAt, type Shape } from '../src/engine/qto/model';
import { centroid, type Pt } from '../src/engine/qto/geometry';
import { holesLeftIn } from '../src/engine/qto/holeskept';
import { shapesUnder } from '../src/engine/qto/pickorder';
import { LENGTH_KEY, parseTypedSize, SIZE_KEY, sizeLabel, typedCorner } from '../src/ui/takeoff/canvasDraw';
import { ARC_WAITS, HINT_MAX } from '../src/ui/takeoff/canvasHints';

const box = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
let stamp = 0;
const model = (ops: Op[]) => { const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return buildQtoModel(s, null); };
const area = (id: string, pts: Pt[], holes: Pt[][] = [], ti = 'ti:a'): Op[] => [[id, 'ti', ti], [id, 'dwg', 'dwg:d1'], [id, 'pg', 0], [id, 'k', 'poly'], [id, 'p', JSON.stringify(pts.flat())], ...(holes.length ? [[id, 'holes', JSON.stringify(holes.map((h) => h.flat()))] as Op] : [])];
const base = (o: Op[] = []): Op[] => [['dwg:d1', 'kind', 'dwg'], ['dwg:d1', 'title', 'A'], ['dwg:d1', 'pages', 1], ['pg:dwg:d1.0', 'w', 1000], ['pg:dwg:d1.0', 'h', 700], ['pg:dwg:d1.0', 'sc', 0.05], ['pg:dwg:d1.0', 'scl', '1:100'], ['ti:a', 'kind', 'area'], ['ti:a', 'name', 'A'], ...o];

test('8x5: both sides, however they are typed', () => {
  for (const s of ['8x5', '8 x 5', '8X5', '8×5', '8*5', '8.0x5.', '8000x5000', '8mx5m', '8x5m', '800cm x 500cm', '800x500cm', '8000x5000mm', ' 8 × 5 ']) assert.deepEqual(parseTypedSize(s), { w: 8, h: 5 }, s);
  assert.deepEqual(parseTypedSize('8,25x5,5'), { w: 8.25, h: 5.5 });
  assert.deepEqual(parseTypedSize('80x50cm'), { w: 0.8, h: 0.5 }, 'a unit said once holds for both');
  assert.deepEqual(parseTypedSize('80cmx50'), { w: 0.8, h: 0.5 });
  assert.deepEqual(parseTypedSize('3.5x4200'), { w: 3.5, h: 4.2 });
  for (const s of ['', '8', '8x', 'x5', '8xx5', '8x5x2', '8x0', '0x5', '8 5', 'x']) assert.equal(parseTypedSize(s), null, JSON.stringify(s));
  assert.equal(sizeLabel('8x5'), '8.000 × 5.000 m');
  assert.equal(sizeLabel('8'), '8.000 × …');
  assert.equal(sizeLabel('8 x '), '8.000 × …');
  assert.equal(sizeLabel('4212.5x1'), '4,212.500 × 1.000 m');
  for (const k of ['x', 'X', '×', '*', ' ', '8', ',', 'm', 'c']) assert.ok(SIZE_KEY.test(k), k);
  for (const k of ['x', '*', ' ', 'Enter', 'a']) assert.ok(!LENGTH_KEY.test(k), 'a length has no ' + k);
  assert.ok(ARC_WAITS.length <= HINT_MAX);
});

test('the typed corner: towards the pointer, each side at its own scale, at the scale the box is measured at', () => {
  const near = (q: Pt | null, w: Pt) => assert.ok(q && Math.abs(q[0] - w[0]) < 1e-9 && Math.abs(q[1] - w[1]) < 1e-9, JSON.stringify(q));
  const one = () => ({ x: 0.05, y: 0.05 });
  near(typedCorner([100, 100], [300, 300], 8, 5, one), [260, 200]);
  near(typedCorner([300, 300], [100, 120], 8, 5, one), [140, 200]);
  near(typedCorner([100, 100], [300, 50], 8, 5, () => ({ x: 0.05, y: 0.025 })), [260, -100]);
  assert.equal(typedCorner([0, 0], [1, 1], 8, 5, () => null), null, 'no scale');
  // from a corner just outside a viewport, the middle inside it: the box is as big as its scale says
  const m = model(base([['sr:1', 'dwg', 'dwg:d1'], ['sr:1', 'pg', 0], ['sr:1', 'r', JSON.stringify([100, 100, 900, 600])], ['sr:1', 'sc', 0.01], ['sr:1', 'scl', '1:20']]));
  assert.equal(m.regions.length, 1);
  const a: Pt = [98, 98], at = (q: Pt) => { const h = scaleAt(m, 'dwg:d1', 0, [(a[0] + q[0]) / 2, (a[1] + q[1]) / 2]); return h.sc ? { x: h.sc, y: h.scy ?? h.sc } : null; };
  near(typedCorner(a, [500, 500], 2, 1.5, at), [298, 248]);
});

test('cut-outs left in: the same ones, at the same scale and limit, as the figure keeps', () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let kept = 0, cut = 0, bad = 0;
  for (let n = 0; n < 400; n++) {
    const holes = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => box(90 + rnd() * 160, 90 + rnd() * 110, 5 + rnd() * 40, 5 + rnd() * 40));
    const vp = rnd() < 0.3;
    const m = model(base([...(rnd() < 0.4 ? [['pg:dwg:d1.0', 'scy', 0.025], ['pg:dwg:d1.0', 'scyl', '1:50']] as Op[] : []),
      ...(vp ? [['sr:1', 'dwg', 'dwg:d1'], ['sr:1', 'pg', 0], ['sr:1', 'r', JSON.stringify([150, 120, 400, 400])], ['sr:1', 'sc', 0.04], ['sr:1', 'scl', '1:80']] as Op[] : []),
      ['ti:a', 'dmin', 1], ...area('sh:1', box(100, 100, 160, 100), holes)]));
    const s = m.shapes[0], q = shapeQtyAt(m, s, 1), h = scaleAt(m, 'dwg:d1', 0, centroid(s.flat));
    const left = holesLeftIn(s, h.sc, 1, h.ry);
    const sum = holes.reduce((t, x, i) => t + (left?.[i] ? Math.abs((x[1][0] - x[0][0]) * (x[2][1] - x[1][1])) * h.sc! ** 2 * h.ry : 0), 0);
    assert.ok(Math.abs(sum - q.holesKept) < 1e-6, `${sum} is not ${q.holesKept}`);
    if (q.holesKept) kept++; if (q.holesDeducted) cut++; if (q.badHoles) bad++;
  }
  assert.ok(kept > 50 && cut > 50 && bad > 50, `every kind was met: ${kept} ${cut} ${bad}`);
  // exactly the limit is left in; no rule, no scale, no cut-outs: nothing to say
  const s = model(base(area('sh:1', box(100, 100, 160, 100), [box(120, 120, 20, 20)]))).shapes[0];
  assert.deepEqual(holesLeftIn(s, 0.05, 1), [true]);
  assert.equal(holesLeftIn(s, 0.05, 0.99), null, 'another limit is worked out again');
  assert.equal(holesLeftIn(s, 0.05, null), null);
  assert.equal(holesLeftIn(s, null, 1), null);
  assert.equal(holesLeftIn({ holes: [], flat: s.flat }, 0.05, 1), null);
});

test('what a click takes: an edge or a mark, then the smallest area', () => {
  const m = model(base([...area('sh:small', box(200, 200, 20, 20)), ...area('sh:mid', box(150, 150, 100, 100)), ...area('sh:big', box(100, 100, 200, 200), [box(260, 260, 20, 20)]),
    ['sh:pt', 'ti', 'ti:a'], ['sh:pt', 'dwg', 'dwg:d1'], ['sh:pt', 'pg', 0], ['sh:pt', 'k', 'pt'], ['sh:pt', 'p', JSON.stringify([170, 170])],
    ['sh:line', 'ti', 'ti:a'], ['sh:line', 'dwg', 'dwg:d1'], ['sh:line', 'pg', 0], ['sh:line', 'k', 'line'], ['sh:line', 'p', JSON.stringify([110, 120, 290, 120])]]));
  for (const order of [m.shapes, [...m.shapes].reverse()]) {
    const at = (p: Pt, ok: (s: Shape) => boolean = () => true) => shapesUnder(order, p, () => 3, ok).map((s) => s.id.slice(3)).join();
    assert.equal(at([210, 210]), 'small,mid,big', 'inside all three');
    assert.equal(at([210, 198]), 'small,mid,big', 'just outside the small one: its edge');
    assert.equal(at([249, 180]), 'mid,big');
    assert.equal(at([170, 170]), 'pt,mid,big');
    assert.equal(at([180, 121]), 'line,big');
    assert.equal(at([101, 180]), 'big');
    assert.equal(at([270, 270]), '', 'in the cut-out');
    assert.equal(at([259, 270]), 'big');
    assert.equal(at([210, 210], (s) => s.id !== 'sh:small'), 'mid,big', 'a hidden one is not there');
    assert.equal(at([500, 500]), '');
  }
  // two edges in one place: the newest first, as before
  const two = model(base([...area('sh:1', box(0, 0, 50, 50)), ...area('sh:2', box(50, 0, 50, 50))])).shapes;
  assert.deepEqual(shapesUnder(two, [50, 25], () => 3, () => true).map((s) => s.id), [...two].reverse().map((s) => s.id));
});
