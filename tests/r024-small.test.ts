// 0.24.0 small fixes (task 1E1): the same concave cut-out twice, "Starting with" a full tag, decimals
// of the waterproofing / blinding / polythene amounts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polyInside, polysOverlap, type Pt } from '../src/engine/qto/geometry';
import { shapeQty, type Shape } from '../src/engine/qto/model';
import { findTags, type Word } from '../src/engine/qto/autocount';
import { decimalsFor, q, FMT_DEFAULTS } from '../src/ui/takeoff/numfmt';

// ---- A3-1
/** a U, open downwards in the list's y: its centroid lies in the notch, outside it */
const U: Pt[] = [[2, 2], [8, 2], [8, 8], [6.5, 8], [6.5, 3], [3.5, 3], [3.5, 8], [2, 8]];
/** the notch of that U: side by side with it on three sides */
const NOTCH: Pt[] = [[3.5, 3], [6.5, 3], [6.5, 8], [3.5, 8]];
const shift = (p: Pt[], x: number, y: number): Pt[] => p.map(([a, b]) => [a + x, b + y]);
const flat = (p: Pt[]) => p;

test('A3-1: the same concave outline twice overlaps, and lies inside itself', () => {
  assert.equal(polysOverlap(U, U), true);
  assert.equal(polysOverlap(U, [...U].reverse()), true);
  assert.equal(polyInside(U, U), true);
  // a C on its side, and one with its arms upwards
  const C: Pt[] = U.map(([x, y]) => [y, x]);
  assert.equal(polysOverlap(C, C), true);
  assert.equal(polyInside(C, C), true);
});

test('A3-1: side by side stays not overlapping (the notch of a U, rooms next to each other)', () => {
  assert.equal(polysOverlap(U, NOTCH), false);
  assert.equal(polysOverlap(NOTCH, U), false);
  assert.equal(polyInside(NOTCH, U), false);
  assert.equal(polysOverlap(U, shift(U, 6, 0)), false); // touching along a side
  assert.equal(polysOverlap(U, shift(U, 60, 0)), false);
});

test('A3-1: the same U cut out twice is deducted once', () => {
  const area: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const s = { id: 's', ti: 'i', dwg: 'd', pg: 0, k: 'poly', pts: area, b: undefined, flat: flat(area), holes: [U, U] } as unknown as Shape;
  const one = shapeQty({ ...s, holes: [U] } as Shape, 1, null);
  const two = shapeQty(s, 1, null);
  assert.equal(two.badHoles, 1);
  assert.equal(two.area, one.area);
  assert.equal(two.holesDeducted, one.holesDeducted);
});

// ---- A4-1
const W = (t: string, x: number, y: number, w = 10, h = 4): Word => ({ t, x0: x, y0: y, x1: x + w, y1: y + h });
const found = (words: Word[], q_: string) => findTags(words, q_, 'starts').map((f) => f.text);

test('A4-1: "Starting with" finds the tag typed in full, and the longer ones', () => {
  const words = [W('D01', 10, 10), W('D01A', 50, 10), W('D02', 90, 10)];
  assert.deepEqual(found(words, 'D01'), ['D01', 'D01A']);
  assert.deepEqual(found(words, 'd-02'), ['D02']);
  // written in two pieces that touch
  assert.deepEqual(found([W('D', 50, 10, 3), W('01', 53.5, 10, 6)], 'D01'), ['D01']);
});

test('A4-1: letters alone are still not a tag; a full tag with a touching suffix reads as one', () => {
  const words = [W('D', 10, 10, 3), W('DOOR', 50, 10, 16), W('D01', 90, 10)];
  assert.deepEqual(found(words, 'D'), ['D01']);
  assert.deepEqual(found(words, 'DOOR'), []);
  assert.deepEqual(found([W('D01', 10, 10), W('A1', 20.5, 10, 5)], 'D01'), ['D01A1']);
  // two full tags drawn close together stay two
  assert.deepEqual(found([W('D01', 10, 10), W('D01', 22, 10)], 'D01'), ['D01', 'D01']);
});

// ---- C5-1
test('C5-1: waterproofing, blinding and polythene keep the decimals of their unit', () => {
  for (const m of ['wph', 'wpv', 'pea'] as const) assert.equal(decimalsFor(m, FMT_DEFAULTS), FMT_DEFAULTS.da, m);
  assert.equal(decimalsFor('blv', FMT_DEFAULTS), FMT_DEFAULTS.dv);
  assert.equal(q(12.3456, 'wph', FMT_DEFAULTS), '12.35');
  assert.equal(q(12.3456, 'blv', FMT_DEFAULTS), '12.346');
});
