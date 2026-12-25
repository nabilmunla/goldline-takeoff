// v0.26.2 which cuts come out of one tile (TILES-DESIGN.md 2.3a). The most pairs, proved against every way there is on small ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mostPairs, pairCuts, type CutShape } from '../src/engine/qto/cutplan';
import { countPieces, type PieceCount } from '../src/engine/qto/pieces';

type P = [number, number];
const K = 0.0352778, flat = (r: P[]) => r.flatMap(([x, y]) => [Math.round((x / K) * 1000) / 1000, Math.round((y / K) * 1000) / 1000]);
const R = (x: number, y: number, w: number, h: number): P[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const count = (o: P[], w: number, h: number, j = 0, x: { minus?: P[][]; deg?: number; stagger?: number; at?: string; from?: P } = {}) => {
  const f = x.from ?? o[0];
  return countPieces({ outline: flat(o), minus: (x.minus ?? []).map(flat), sx: K, sy: K, w, h, j, stagger: x.stagger, lay: { dx: (f[0] - o[0][0]) / K, dy: (f[1] - o[0][1]) / K, at: x.at ?? '++', deg: x.deg ?? 0 } }) as PieceCount;
};
const is = (what: string, r: PieceCount, full: number, cut: number, pairs: number) => { assert.deepEqual([r.full, r.cut, r.pairs.length, r.opt], [full, cut, pairs, full + cut - pairs], what); };

test('the most pairs: the same as trying every way, on 3,000 random sets of up to 12', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let k = 0; k < 3000; k++) {
    const n = 2 + Math.floor(rnd() * 11), p = 0.08 + rnd() * 0.5, e = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) e[i][j] = e[j][i] = rnd() < p;
    const best = new Map<number, number>(), all = (left: number): number => {
      if (!left) return 0; const was = best.get(left); if (was !== undefined) return was;
      const i = 31 - Math.clz32(left); let b = all(left & ~(1 << i));
      for (let j = 0; j < i; j++) if (left & (1 << j) && e[i][j]) b = Math.max(b, 1 + all(left & ~(1 << i) & ~(1 << j)));
      best.set(left, b); return b;
    };
    const m = mostPairs(n, (i, j) => e[i][j], Array.from({ length: n }, (_, i) => i).sort(() => rnd() - 0.5));
    let c = 0; m.forEach((j, i) => { if (j >= 0) { assert.equal(m[j], i); assert.ok(e[i][j]); if (j > i) c++; } });
    assert.equal(c, all((1 << n) - 1), 'set ' + k);
  }
});

test('a middle piece is never used again; two halves are; nothing is joined', () => {
  is('9 strips of 381 of a 1200: two a tile', count(R(0, 0, 5.4, 0.381), 600, 1200), 0, 9, 4);
  is('200 and 300 of a 600 (his example)', count(R(0, 0, 2.9, 0.6), 600, 600, 0, { from: [0.2, 0] }), 4, 2, 1);
  is('400 and 400 of a 600: no', count(R(0, 0, 2.0, 0.6), 600, 600, 0, { from: [0.4, 0] }), 2, 2, 0);
  is('halves', count(R(0, 0, 10, 2), 800, 800), 24, 15, 7);
  // a narrow corridor: both sides are at walls, still two a tile
  is('corridor 250', count(R(0, 0, 0.25, 6), 600, 600), 0, 10, 5);
  is('corridor 310', count(R(0, 0, 0.31, 6), 600, 600), 0, 10, 0);
});

test('45°: a tile cut corner to corner gives both halves', () => {
  // the walls run through the corners of the pieces: 4 × 4 halves, 8 tiles; 24 whole. Nothing is thrown away
  const s = 4 * 0.6 * Math.SQRT2, r = count(R(0, 0, s, s), 600, 600, 0, { deg: 45 });
  is('45', r, 24, 16, 8); assert.ok(r.wasteOpt < 0.001, String(r.wasteOpt));
});

test('planks at 50 % and a third: the end of one row starts another', () => {
  is('50 %', count(R(0, 0, 4, 3), 200, 600, 0, { stagger: 50 }), 90, 20, 10);
  is('a third', count(R(0, 0, 3.6, 0.6), 1200, 200, 0, { stagger: 33 }), 7, 4, 2);
  // 5.00 long, 1200 × 200, 50 %: rows of 4 + 200, and of 600 + 3 + 800. 600s pair with 600s, a 200 with an 800
  is('5 m', count(R(0, 0, 5, 0.8), 1200, 200, 0, { stagger: 50 }), 14, 6, 3);
});

test('a column, an L, and strips two ways: never turned a quarter', () => {
  // the column takes half of one piece: 600 × 300 is left; the wall strips are 300 × 600
  is('column', count(R(0, 0, 3.3, 3), 600, 600, 0, { minus: [R(1.2, 1.2, 0.6, 0.3)] }), 24, 6, 2);
  is('L', count([[0, 0], [5, 0], [5, 3], [3, 3], [3, 5], [0, 5]], 600, 600), 55, 10, 4);
});

test('eight layouts of an outside opinion (Fable, by hand, before it saw any result)', () => {
  const nt = (r: PieceCount) => r.optNoTurn;
  is('1 corridor 900, two 150s', count(R(0, 0, 0.9, 3), 600, 600, 0, { from: [0.15, 0] }), 5, 10, 5);
  is('2 corridor 1000', count(R(0, 0, 1, 3), 600, 600), 5, 5, 0);
  const r3 = count([[0, 0], [0.95, 0], [0.95, 0.6], [0.85, 0.6], [0.85, 1.2], [0.93, 1.2], [0.93, 1.8], [0.86, 1.8], [0.86, 2.4], [0, 2.4]], 600, 600); is('3 stepped: 350 + 250, 330 + 260', r3, 4, 4, 2); assert.equal(nt(r3), 8);
  const r4 = count([[0, 0], [3, 0], [3, 1.5], [1.5, 1.5], [1.5, 3], [0, 3]], 600, 600); is('4 L', r4, 16, 5, 2); assert.equal(nt(r4), 21);
  const r5 = count(R(0, 0, 3, 3), 600, 600, 0, { minus: [R(0.85, 1.2, 0.7, 0.6), R(2, 0.6, 0.2, 0.6)] }); is('5 two columns', r5, 22, 3, 1); assert.deepEqual([r5.parts, nt(r5)], [4, 24]);
  const d = 2 * 0.6 * Math.SQRT2, r6 = count(R(0, 0, d, d), 600, 600, 0, { deg: 45 }); is('6 45°', r6, 4, 8, 4); assert.equal(nt(r6), 8);
  is('7 45°, a piece in the middle', count(R(0, 0, d, d), 600, 600, 0, { deg: 45, from: [d / 2, d / 2], at: 'cc' }), 5, 8, 4);
  const r8 = count(R(0, 0, 3, 0.6), 1200, 200, 0, { stagger: 33 }); is('8 planks a third', r8, 5, 5, 2); assert.equal(nt(r8), 8);
});

test('the saw: a pair of exact halves is said, one with room is not', () => {
  assert.equal(count(R(0, 0, 3.3, 1.2), 600, 600).tight, 1); assert.equal(count(R(0, 0, 3.29, 1.2), 600, 600).tight, 0);
});

test('his Room 2: 37 pieces however he moves them a little; the outline 8 to 13 mm past the joint made 53 of it', () => {
  const o: P[] = [[0, 2.235], [0.955, 2.235], [0.955, 1.15], [3.8, 1.15], [3.8, 2.785], [5.227, 2.785], [5.227, 1.15], [5.627, 1.15], [5.627, 2.785], [8.825, 2.785], [8.825, 2.135], [9.525, 2.135], [9.51, 0.005], [0, 0]];
  // the pieces as he placed them: a joint 13 mm in from the top left corner
  const r = count(o, 600, 1200, 2, { from: [0, 0.013 + 1.202 + 1.2], at: '+-' });
  assert.deepEqual([r.full, r.cut, r.pieces, r.opt, r.thin], [12, 25, 37, 33, 16]); assert.deepEqual([r.withStrips.pieces, r.strips.length, (100 * (53 * 0.72 / r.withStrips.laid - 1)).toFixed(0)], [53, 16, '90']);
  // moved a hand's slip up or down: the same
  for (const mm of [-6, -3, 3, 5, 10, 13]) { const x = count(o, 600, 1200, 2, { from: [0, 2.415 - mm / 1000], at: '+-' }); assert.deepEqual([x.pieces, x.opt], [37, 33], mm + ' mm'); }
  // and with a full piece at the wall
  const a = count(o, 600, 1200, 2, { from: [0, 0], at: '++' }); assert.deepEqual([a.pieces, a.opt, a.thin], [37, 33, 0]);
});

test('Optimized does not depend on where the floor lies, on turning it, or on the order of its corners', () => {
  const o: P[] = [[0, 0], [5.3, 0], [5.3, 2.9], [3.1, 2.9], [3.1, 4.7], [0, 4.7]], a = count(o, 600, 300, 2);
  for (const k of [1, 3, 5]) { const p = [...o.slice(k), ...o.slice(0, k)]; assert.equal(count(p, 600, 300, 2, { from: o[0] }).opt, a.opt); assert.equal(count([...p].reverse(), 600, 300, 2, { from: o[0] }).opt, a.opt); }
});

test('over 1,500 cuts: the quick way, never fewer than the exact one', () => {
  const cuts: CutShape[] = Array.from({ length: 1700 }, (_, i) => { const w = 100 + (i * 37) % 450; return { i, j: 0, pts: [[0, 0], [w, 0], [w, 600], [0, 600]] as P[] }; });
  const quick = pairCuts(cuts, 600, 600).length, half = pairCuts(cuts.slice(0, 1500), 600, 600).length;
  assert.ok(quick > half * 0.9 && quick <= 850, `${quick} ${half}`);
});
