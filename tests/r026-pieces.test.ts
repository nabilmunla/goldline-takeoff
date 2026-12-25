// v0.26 tiles and slabs: floors counted by hand (docs/r026/TILES-DESIGN.md 4.2), a joint of 0, and the traps found in the design.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countPieces, layText, readLay, readPieceSize, type PieceCount, type PiecesInput } from '../src/engine/qto/pieces';

type P = [number, number];
const R = (x: number, y: number, w: number, h: number): P[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const turn = (r: P[], deg: number): P[] => { const a = (deg * Math.PI) / 180; return r.map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]); };
const circle = (x: number, y: number, r: number, n = 180): P[] => Array.from({ length: n }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / n), y + r * Math.sin((2 * Math.PI * i) / n)]);
/** metres on a sheet at 1:100 (0.001 points, as drawings are kept) */
const K = 0.0352778;
const flat = (r: P[], kx = K, ky = K) => r.flatMap(([x, y]) => [Math.round((x / kx) * 1000) / 1000, Math.round((y / ky) * 1000) / 1000]);
interface O { stagger?: number; minus?: P[][]; at?: string; deg?: number; from?: P; kx?: number; ky?: number }
function input(room: P[], size: string, j: number, o: O = {}): PiecesInput {
  const { w, h } = readPieceSize(size)!, kx = o.kx ?? K, ky = o.ky ?? K, p = o.from ?? room[0];
  return { outline: flat(room, kx, ky), minus: (o.minus ?? []).map((r) => flat(r, kx, ky)), sx: kx, sy: ky, w, h, j, stagger: o.stagger, lay: { dx: (p[0] - room[0][0]) / kx, dy: (p[1] - room[0][1]) / ky, at: o.at ?? '++', deg: o.deg ?? 0 } };
}
const count = (...a: Parameters<typeof input>) => countPieces(input(...a)) as PieceCount;
const is = (name: string, r: PieceCount, full: number, cut: number, pieces: number, opt: number | null, waste: number) => {
  assert.deepEqual([r.full, r.cut, r.pieces], [full, cut, pieces], name);
  if (opt !== null) assert.equal(r.opt, opt, name + ' optimized');
  assert.ok(Math.abs(r.waste * 100 - waste) < 0.02, `${name}: ${r.waste * 100} is not ${waste} %`);
};
const L: P[] = [[0, 0], [5, 0], [5, 3], [3, 3], [3, 5], [0, 5]];

test('counted by hand', () => {
  is('1', count(R(0, 0, 6, 3), '600x600', 0), 50, 0, 50, 50, 0);
  is('2', count(R(0, 0, 5, 4), '600x600', 0), 48, 15, 63, 60, 13.4);
  is('3', count(R(0, 0, 5, 4), '600x600', 2), 48, 15, 63, 60, 14.11);
  is('4', count(R(0, 0, 6.018, 3.008), '600x600', 2), 50, 0, 50, 50, 0);
  is('5', count(R(0, 0, 6, 3), '600x600', 2), 36, 14, 50, 50, 0.57);
  is('6a', count(R(0, 0, 6, 3), '600x600', 0, { minus: [R(2.4, 1.2, 0.6, 0.6)] }), 49, 0, 49, 49, 0);
  is('6b', count(R(0, 0, 6, 3), '600x600', 0, { minus: [R(2.55, 1.35, 0.3, 0.3)] }), 49, 1, 50, 50, 0.5);
  is('6c', count(R(0, 0, 6, 3), '600x600', 0, { minus: [R(2.4, 1.2, 0.7, 0.7)] }), 46, 3, 49, 49, 0.74);
  const split = count(R(0, 0, 0.6, 3), '600x600', 0, { minus: [R(0, 0.8, 0.6, 0.2)] });
  is('7', split, 4, 1, 5, 5, 7.14); assert.equal(split.parts, 2);
  is('8', count(L, '600x600', 0), 55, 10, 65, 61, 11.43);
  is('9a', count(R(0, 0, 5, 4), '600x600', 0, { from: [0.3, 0.3] }), 42, 30, 72, null, 29.6);
  is('9b', count(R(0, 0, 5, 4), '600x600', 0, { from: [2.5, 2], at: 'cc' }), 35, 28, 63, null, 13.4);
  is('9c', count(R(0, 0, 5, 4), '600x600', 0, { from: [2.5, 2], at: 'jj' }), 48, 32, 80, null, 44);
  is('10', count(turn(R(0, 0, 5, 4), 30), '600x600', 0, { deg: 30 }), 48, 15, 63, 60, 13.4);
  is('12', count(circle(3, 3, 3), '600x600', 0, { from: [3, 3], at: 'jj' }), 60, 28, 88, null, 12.07);
  is('13', count(R(0, 0, 1.5, 1), '2400x1200', 0), 0, 1, 1, 1, 92);
  is('14c', count(R(0, 0, 6.01, 3), '600x600', 0), 50, 0, 50, 50, 0);
  is('15', count(R(0, 0, 5, 3), '1200x600', 0), 20, 5, 25, 23, 20);
  is('16', count(R(0, 0, 7, 5), '1200x2400', 0), 10, 8, 18, 15, 48.11);
  is('17', count(R(0, 0, 0.9, 0.9), '100x100', 3), 64, 17, 81, null, 5.55);
});

// (my own: worked out on paper before the engine was run on them)
test('the lead’s five rooms, and halves', () => {
  is('A', count(R(0, 0, 4.2, 3.3), '300x600', 3), 65, 19, 84, 77, 10.62);
  is('B', count(R(0, 0, 5, 5), '1000x1000', 0, { minus: [R(1.3, 1.3, 0.4, 0.4)] }), 24, 1, 25, 25, 0.64);
  is('C halves', count(R(0, 0, 10, 2), '800x800', 0), 24, 15, 39, 32, 24.8);
  // (drawn a tenth of a mm out: still halves)
  is('C drawn', count(R(0, 0, 10.0001, 2.0003), '800x800', 0), 24, 15, 39, 32, 24.78);
  is('D', count([[0, 0], [6, 0], [6, 2], [4, 2], [4, 5], [2, 5], [2, 2], [0, 2]], '500x500', 0), 72, 0, 72, 72, 0);
  is('E', count(R(0, 0, 3.7, 2.5), '1200x600', 0), 12, 8, 20, 16, 55.68);
});

test('staggered, counted by hand: planks at 50 % (his picture), squares at 50 %, long tiles at a third', () => {
  is('S1', count(R(0, 0, 4, 3), '200x600', 0, { stagger: 50 }), 90, 20, 110, 100, 10);
  is('S2', count(R(0, 0, 6, 3), '600x600', 0, { stagger: 50 }), 48, 4, 52, 50, 4);
  for (const st of [33, 33.3, 33.33]) is('S3 ' + st, count(R(0, 0, 3.6, 0.6), '1200x200', 0, { stagger: st }), 7, 4, 11, 9, 22.22);
  is('0 = straight', count(R(0, 0, 5, 4), '600x600', 2, { stagger: 0 }), 48, 15, 63, 60, 14.11);
  // lying or standing, turned, moved by two rows: the same floor
  is('S1 lying', count(R(0, 0, 3, 4), '600x200', 0, { stagger: 50 }), 90, 20, 110, 100, 10);
  is('S1 turned', count(turn(R(0, 0, 4, 3), 30), '200x600', 0, { stagger: 50, deg: 30 }), 90, 20, 110, 100, 10);
  is('S1 two rows on', count(R(0, 0, 4, 3), '200x600', 0, { stagger: 50, from: [0.4, 0] }), 90, 20, 110, 100, 10);
  // one row on: the same again here, half the rows either way
  is('S1 one row on', count(R(0, 0, 4, 3), '200x600', 0, { stagger: 50, from: [0.2, 0] }), 90, 20, 110, 100, 10);
  // with a joint: 5 × 602 − 2 long, 7 rows of 202 − 2: four of 5 full; three of 299, 4 full, 299
  is('joint 2', count(R(0, 0, 3.008, 1.412), '600x200', 2, { stagger: 50 }), 32, 6, 38, 35, 8.6);
});

test('his example: 200 on one side and 300 on the other come out of one piece of 600, the rest is waste', () => {
  const r = count(R(0, 0, 2.9, 0.6), '600x600', 0, { from: [0.2, 0] });
  is('18', r, 4, 2, 6, 5, 24.14);
  assert.ok(Math.abs(r.wasteOpt - (5 * 0.36 - 1.74) / 1.74) < 1e-4);
});

test('a cut side never lies in the room: a tile gives two cuts at most (his room, 25 Dec 2026)', () => {
  // 9 strips of 381 along a wall: three would fit in 1200, the middle one with a cut side to the room. Two and two: 5 tiles
  is('strips', count(R(0, 0, 5.4, 0.381), '600x1200', 0), 0, 9, 9, 5, 214.96);
  // four quarters: each has two factory sides, but two a tile is the rule
  is('two', count(R(0, 0, 0.9, 1.2), '600x1200', 0), 1, 1, 2, 2, 33.33);
});

test('strips under 20 mm are no pieces; cuts under 150 mm and pieces short by 20 mm or less are counted; all said', () => {
  const r = (x: number) => { const c = count(R(0, 0, x, 3), '600x600', 0); return [c.full, c.cut, c.pieces, c.thin, c.short]; };
  assert.deepEqual(r(6.004), [50, 0, 50, 5, 0]);
  assert.deepEqual(r(6.0055), [50, 0, 50, 5, 0]);
  assert.deepEqual(r(6.0195), [50, 0, 50, 5, 0]);
  assert.deepEqual([r(6.02), r(6.021)], [[50, 5, 55, 0, 0], [50, 5, 55, 0, 0]], '20 mm is a piece');
  const nar = (x: number, size = '600x600') => { const c = count(R(0, 0, x, 3), size, 0); return [c.cut, c.narrow]; };
  assert.deepEqual([nar(6.019), nar(6.02), nar(6.149), nar(6.15), nar(6.3)], [[0, 0], [5, 5], [5, 5], [5, 0], [5, 0]], 'from 20 up to 150 mm');
  assert.deepEqual([nar(6.09, '200x600'), nar(6.12, '200x600')], [[5, 5], [5, 0]], 'of a small piece: under half of it');
  assert.equal(count(R(0, 0, 6.1, 3.1), '600x600', 0).narrow, 16, 'a corner piece once');
  const small = count(R(0, 0, 0.415, 0.05), '50x50', 0); assert.deepEqual([small.cut, small.thin], [1, 0], 'of a small piece: a quarter of it'); assert.equal(count(R(0, 0, 0.412, 0.05), '50x50', 0).thin, 1);
  // a strip on the left, on both sides, all round: the full pieces beside it are all there
  const st = (x: number, y: number, fx: number, fy: number) => { const c = count(R(0, 0, x, y), '600x600', 0, { from: [fx, fy] }); return [c.full, c.cut, c.pieces]; };
  assert.deepEqual([st(3.01, 1.8, 0.01, 0), st(3.038, 1.8, 0.019, 0), st(3.02, 1.82, 0.01, 0.01)], [[15, 0, 15], [15, 0, 15], [15, 0, 15]]);
  assert.ok(count(R(0, 0, 6.01, 3), '600x600', 0).waste < 1e-4, 'not laid either: nothing is wasted');
  assert.deepEqual(r(5.996), [45, 5, 50, 0, 5]);
  assert.deepEqual([r(5.992), r(5.98), r(5.979)], [[45, 5, 50, 0, 5], [45, 5, 50, 0, 5], [45, 5, 50, 0, 0]]);
  assert.deepEqual(r(6.0004), [50, 0, 50, 0, 0], 'the drawing’s own rounding is nothing');
  assert.deepEqual(r(5.9996), [50, 0, 50, 0, 0]);
});

test('a joint of 0 is a joint like any other: no error, at any size, place and angle', () => {
  let n = 0;
  for (const j of [0, 0.1, 2, 50]) for (const size of ['600x600', '300x600', '100x100', '1200x2400', '10x10', '333.3x333.3', '1600x3200'])
    for (const at of ['++', '--', 'cc', 'jj', '+c']) for (const deg of [0, 30, 45, 90, 17.3]) {
      const r = countPieces({ ...input(R(0, 0, 2.4, 1.8), size, j, { at, deg, minus: [R(1, 0.5, 0.4, 0.4)] }) });
      if (r === 'many') continue;
      assert.ok(r); n++;
      for (const k of ['area', 'laid', 'full', 'cut', 'parts', 'pieces', 'opt', 'waste', 'wasteOpt', 'thin', 'short', 'narrow'] as const) assert.ok(Number.isFinite(r[k]) && r[k] >= 0, `${k} ${r[k]} (${size}, joint ${j}, ${at}, ${deg}°)`);
      assert.ok(Math.abs(r.area - (2.4 * 1.8 - 0.16)) < 1e-4); assert.ok(r.laid <= r.area + 1e-9); assert.ok(r.opt <= r.pieces);
      if (j === 0) assert.ok(r.area - r.laid < 0.002 * r.area, 'no joint: all of it is laid');
    }
  assert.ok(n > 600, String(n));
});

test('traps: a wall inside a joint, a nearly upright side, 45° through a corner, a piece bigger than the floor all round', () => {
  // the last joint only: 1204 = 2 pieces and 2 joints; the run of full ones beside it stays
  is('wall in a joint', count(R(0, 0, 3.009, 1.203), '600x600', 2), 10, 0, 10, 10, 0);
  const a = count(turn(R(0, 0, 5, 4), 0.0001), '600x600', 0, { deg: 0 });
  assert.deepEqual([a.full, a.cut], [48, 15]);
  const d = count(R(0, 0, 3, 3), '600x600', 0, { from: [1.5, 1.5], at: 'jj', deg: 45 });
  assert.deepEqual([d.full + d.cut, d.pieces], [d.pieces, d.pieces]); assert.ok(Math.abs(d.laid - 9) < 1e-3);
  is('inside one piece', count(R(1, 1, 0.5, 0.5), '3000x3000', 0, { from: [0, 0] }), 0, 1, 1, 1, 3499.6);
});

test('two scales, three times, moved by whole pieces', () => {
  const base = count(R(0, 0, 5, 4), '600x600', 2);
  const xy = count(R(0, 0, 5, 4), '600x600', 2, { ky: K / 2 });
  assert.deepEqual([xy.full, xy.cut, xy.opt], [base.full, base.cut, base.opt]);
  const moved = count(R(0, 0, 5, 4), '600x600', 2, { from: [0.602 * 3, -0.602 * 2] });
  assert.deepEqual([moved.full, moved.cut, moved.opt], [base.full, base.cut, base.opt]);
});

test('a size as it is typed', () => {
  const r = (t: string) => { const s = readPieceSize(t); return s && `${s.w}x${s.h}`; };
  assert.deepEqual(['600x600', '600 X 1200', '60x60cm', '0.6x1.2m', '600', '1200×2400', '60 x 60 cm', '333.3x333.3', '0,6 x 1,2 m'].map(r), ['600x600', '600x1200', '600x600', '600x1200', '600x600', '1200x2400', '600x600', '333.3x333.3', '600x1200']);
  assert.deepEqual(['', 'abc', '5x5', '600x', '6000x600', '0x600', '-600'].map(r), [null, null, null, null, null, null, null]);
});

test('too many pieces along the edges: said, not worked out', () => {
  assert.equal(countPieces(input(R(0, 0, 200, 200), '10x10', 0)), 'many');
  assert.notEqual(countPieces(input(R(0, 0, 100, 50), '100x100', 2)), 'many');
});

test('where it lies is kept as one field', () => {
  assert.deepEqual(readLay(layText({ dx: 1.23456, dy: -2, at: 'cj', deg: -30 })), { dx: 1.235, dy: -2, at: 'cj', deg: 330 });
  for (const bad of [null, '', 'x', '[1,2]', '[1,2,"zz",0]', '[1,2,"++","a"]', 5]) assert.equal(readLay(bad), null);
});
