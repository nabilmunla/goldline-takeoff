// v0.26 tiles and slabs on a floor: how many pieces, full and cut, what is bought and what is thrown away. Pure: an outline, the
// areas taken off it, a piece, a joint (0 is a joint like any other) and where the first piece lies. The m² of the take-off is
// never touched. Rules and proof: docs/r026/TILES-DESIGN.md, section 2; checked against tests/pieces-check.mjs, written separately.
//
// Pieces that touch no edge are counted in runs. The ones along an edge are worked out one by one: the floor inside the piece is
// cut into upright strips at every corner and crossing, so each strip is a stack of trapezoids. Their sum is the area; the ones
// that touch are one part. No polygon clipping (polygon-clipping is wrong on some turned floors).
import type { Pt } from './geometry';
import { pairCuts, type CutPair, type CutShape } from './cutplan';

/** where the pieces start: from the outline's first corner, in sheet points; how the piece lies there along each side of it
 *  ('+' starts, '-' ends, 'c' its middle, 'j' the middle of a joint); the angle */
export interface Lay { dx: number; dy: number; at: string; deg: number }
export const LAY0: Lay = { dx: 0, dy: 0, at: '++', deg: 0 };
export interface PiecesInput {
  /** x, y, x, y... in sheet points, not closed */
  outline: number[];
  /** cut-outs, and what else is not this floor: they may lie over each other or stick out. One with a hole of its own (a border
   *  round a room: ringWithHoles) goes on to the hole's ring and back: the way there and back is no side */
  minus: number[][];
  /** metres for one sheet point, across and up-down */
  sx: number; sy: number;
  /** the piece and the joint, mm */
  w: number; h: number; j: number;
  lay?: Lay;
  /** v0.26.1 staggered: each row this many percent of a piece further than the one before, along its long side; 33 (33.3, 33.33) = a third */
  stagger?: number;
}
/** a cut piece: its place in the grid (for the drawing) and what is wrong with it, if anything */
export interface CutCell { i: number; j: number; flag: '' | 'short' }
export interface PieceCount {
  /** m² of the floor, and of it under pieces (the rest: joints) */
  area: number; laid: number;
  full: number;
  /** pieces that are cut, and into how many parts (a column can split one) */
  cut: number; parts: number;
  /** pieces needed: every cut a new one, and with offcuts used again */
  pieces: number; opt: number;
  /** thrown away ÷ laid (0.141 = 14.1 %), for the two */
  waste: number; wasteOpt: number;
  /** places where only a strip under 20 mm is floor: not counted, not laid. short: of the cut ones, and pieces short by 20 mm or less - the layout or
   *  the drawing may be wrong. narrow: of the cut ones, those under 150 mm wide: counted, and said */
  thin: number; short: number; narrow: number;
  cells: CutCell[];
  /** the strips left out (`thin`): where, and what the count would be with each of them a piece */
  strips: { i: number; j: number }[]; withStrips: { pieces: number; opt: number; laid: number };
  /** optimized: the cuts that come out of one tile, two and two (cutplan.ts); every other one takes a tile of its own */
  pairs: CutPair[];
  /** pieces needed (optimized) when none can be turned half round */
  optNoTurn: number;
  /** pairs with less than 3 mm between them for the saw */
  tight: number;
}
/** a saw cut, mm */
const SAW = 3;

/** the drawing's own rounding, m: no strip is that thin */
const MARGIN = 0.0005;
/** a strip thinner than this is no piece, m (or a quarter of the piece, when that is less): the outline is drawn a little past the joint, and what
 *  is there goes under the skirting. Counted, it added a whole piece for every few mm: a real room, laid as the architect drew it,
 *  had 53 pieces of 37 */
export const THIN = 0.02;
/** a piece short by this much is flagged, m (a quarter of a small piece) */
const SHORT = 0.02;
/** a cut narrower than this is counted and flagged, m (of a small piece: half of it). Both: Nabil, 25 Dec 2026 */
const NARROW = 0.15;
/** more pieces than this along the edges of one outline are not worked out (a count, not a time: the same on every PC) */
export const MAX_EDGE = 20000;
/** two ways to work out one figure differ by less, m: what lies on a limit is within it */
const TINY = 1e-9;
/** a part this thin all along is rounding between a cut-out and a wall, no piece of floor */
const real = (p: Part) => p.a > (MARGIN + TINY) * Math.max(MARGIN, p.u1 - p.u0, p.v1 - p.v0);

const round12 = (x: number) => Math.round(x * 1e12) / 1e12;
/** the frame of the pieces: metres from the start point, along the piece's sides */
export function frameOf(q: Pick<PiecesInput, 'outline' | 'sx' | 'sy' | 'w' | 'h' | 'j' | 'lay'>): { to: (x: number, y: number) => Pt; back: (u: number, v: number) => Pt; u0: number; v0: number; mu: number; mv: number; W: number; H: number } {
  const lay = q.lay ?? LAY0, a = (lay.deg * Math.PI) / 180, c = round12(Math.cos(a)), s = round12(Math.sin(a));
  const ox = q.outline[0] + lay.dx, oy = q.outline[1] + lay.dy, W = q.w / 1000, H = q.h / 1000, J = q.j / 1000;
  const first = (k: string | undefined, size: number) => (k === '-' ? -size : k === 'c' ? -size / 2 : k === 'j' ? J / 2 : 0);
  return {
    to: (x, y) => { const X = (x - ox) * q.sx, Y = (y - oy) * q.sy; return [X * c + Y * s, Y * c - X * s]; },
    back: (u, v) => [ox + (u * c - v * s) / q.sx, oy + (u * s + v * c) / q.sy],
    u0: first(lay.at[0], W), v0: first(lay.at[1], H), mu: W + J, mv: H + J, W, H,
  };
}

/** how far row `r` of a staggered floor is shifted, in pieces (0 to 1) */
export function rowShift(stagger: number | undefined, r: number): number {
  if (!stagger) return 0;
  const x = r * (stagger >= 33 && stagger < 34 ? 1 / 3 : stagger >= 66 && stagger <= 67 ? 2 / 3 : stagger / 100), s = x - Math.floor(x + 1e-9);
  return s < 1e-9 ? 0 : s;
}
/** the rows of a staggered floor stand upright: its pieces are longer up-down */
export const tallRows = (q: Pick<PiecesInput, 'w' | 'h'>): boolean => q.h > q.w;
/** the first corner of a piece by its place in the grid, along the piece's sides */
export function pieceAt(q: PiecesInput, f: ReturnType<typeof frameOf>, i: number, j: number): Pt {
  const tall = tallRows(q), s = rowShift(q.stagger, tall ? i : j);
  return [f.u0 + (i + (tall ? 0 : s)) * f.mu, f.v0 + (j + (tall ? s : 0)) * f.mv];
}

/** a side of a ring, left end first; k: which ring (0 = the outline); g: its slope (0 for an upright one, which bounds no strip) */
interface Edge { a: Pt; b: Pt; k: number; lo: number; hi: number; g: number }
/** a trapezoid: its width, and its low and high side on the left and on the right */
interface Trap { a: number; u0: number; u1: number; l0: number; l1: number; r0: number; r1: number; root: number }
interface Part { /** corners of its trapezoids */ pts: Pt[]; a: number; u0: number; u1: number; v0: number; v1: number }

/** the height of a side at u, kept within the side: a nearly upright one has a slope that says nothing */
const at = (e: Edge, u: number) => Math.max(e.lo, Math.min(e.hi, e.a[1] + e.g * (u - e.a[0])));

/** the floor inside a box: its area, and its separate parts when asked for */
function inBox(edges: Edge[], rings: number, U0: number, U1: number, V0: number, V1: number, parts: Part[] | null): number {
  if (U1 <= U0 || V1 <= V0) return 0;
  const near = edges.filter((e) => e.b[0] >= U0 && e.a[0] <= U1);
  const loc = near.filter((e) => e.hi >= V0 && e.lo <= V1);
  // where a strip ends: the box, every corner, every crossing with the box or with each other
  const xs = [U0, U1];
  const add = (x: number) => { if (x > U0 && x < U1) xs.push(x); };
  for (const e of loc) {
    add(e.a[0]); add(e.b[0]);
    if (e.g !== 0) for (const V of [V0, V1]) { const x = e.a[0] + (V - e.a[1]) / e.g; if (x >= e.a[0] && x <= e.b[0]) add(x); }
  }
  for (let i = 0; i < loc.length; i++) for (let j = i + 1; j < loc.length; j++) {
    const p = loc[i], q = loc[j];
    if (p.b[0] <= p.a[0] || q.b[0] <= q.a[0] || p.g === q.g) continue;
    const x = (q.a[1] - p.a[1] + p.g * p.a[0] - q.g * q.a[0]) / (p.g - q.g);
    if (x >= Math.max(p.a[0], q.a[0]) && x <= Math.min(p.b[0], q.b[0])) add(x);
  }
  xs.sort((a, b) => a - b);
  const traps: Trap[] = [];
  const root = (i: number) => { while (traps[i].root !== i) i = traps[i].root; return i; };
  let area = 0, prev: number[] = [];
  for (let n = 0; n + 1 < xs.length; n++) {
    const xa = xs[n], xb = xs[n + 1];
    if (xb - xa < 1e-11) continue;
    const xm = (xa + xb) / 2;
    const lines = near.filter((e) => e.a[0] <= xm && xm < e.b[0]).map((e) => ({ m: at(e, xm), l: at(e, xa), r: at(e, xb), k: e.k })).sort((p, q) => p.m - q.m);
    const inside = new Uint8Array(rings);
    const cur: number[] = [];
    let off = 0, lo = { m: V0, l: V0, r: V0 };
    const upTo = (hi: { m: number; l: number; r: number }) => {
      if (!inside[0] || off || hi.m - lo.m <= 1e-12) return;
      const a = (hi.m - lo.m) * (xb - xa);
      area += a;
      if (parts) { cur.push(traps.length); traps.push({ a, u0: xa, u1: xb, l0: lo.l, l1: hi.l, r0: lo.r, r1: hi.r, root: traps.length }); }
    };
    for (const y of lines) {
      if (y.m >= V1) break;
      if (y.m > V0) { upTo(y); lo = y; }
      if (y.k) off += inside[y.k] ? -1 : 1;
      inside[y.k] ^= 1;
    }
    upTo({ m: V1, l: V1, r: V1 });
    // the ones that touch along the line between two strips are one part (a single point does not join)
    if (parts) {
      for (const i of prev) for (const j of cur) if (Math.min(traps[i].r1, traps[j].l1) - Math.max(traps[i].r0, traps[j].l0) > 1e-9) traps[root(j)].root = root(i);
      prev = cur;
    }
  }
  if (parts) {
    const by = new Map<number, Part>();
    traps.forEach((z, i) => {
      const r = root(i), p = by.get(r) ?? { pts: [], a: 0, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity };
      p.a += z.a; p.u0 = Math.min(p.u0, z.u0); p.u1 = Math.max(p.u1, z.u1); p.v0 = Math.min(p.v0, z.l0, z.r0); p.v1 = Math.max(p.v1, z.l1, z.r1);
      p.pts.push([z.u0, z.l0], [z.u0, z.l1], [z.u1, z.r0], [z.u1, z.r1]);
      by.set(r, p);
    });
    parts.push(...by.values());
  }
  return area;
}

/** the sides of a ring, less those gone over twice (there and back to a hole) */
function sidesOf(r: Pt[]): [Pt, Pt][] {
  const all = r.map((a, i): [Pt, Pt] => [a, r[(i + 1) % r.length]]), key = ([a, b]: [Pt, Pt]) => (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a]).join();
  const n = new Map<string, number>();
  for (const s of all) n.set(key(s), (n.get(key(s)) ?? 0) + 1);
  return n.size === all.length ? all : all.filter((s) => n.get(key(s))! % 2);
}
/** an area with holes as one ring */
export const ringWithHoles = (outer: Pt[], holes: Pt[][]): Pt[] => holes.reduce<Pt[]>((r, h) => [...r, outer[0], ...h, h[0]], outer);

const insideRing = (x: number, y: number, r: Pt[]): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};

/** the pieces of one outline; null: nothing to count, 'many': more along the edges than are worked out one by one */
export function countPieces(q: PiecesInput): PieceCount | 'many' | null {
  if (!(q.w > 0) || !(q.h > 0) || !(q.j >= 0) || !(q.sx > 0) || !(q.sy > 0) || q.outline.length < 6) return null;
  // (staggered pieces longer up-down: worked out lying down, u and v changed over)
  const f = frameOf(q), over = !!q.stagger && tallRows(q), t = MARGIN;
  const [u0, v0, mu, mv, W, H] = over ? [f.v0, f.u0, f.mv, f.mu, f.H, f.W] : [f.u0, f.v0, f.mu, f.mv, f.W, f.H];
  const shift = (r: number) => rowShift(q.stagger, r) * mu, crumb = t * t, core = (W - 2 * t) * (H - 2 * t);
  const rings: Pt[][] = [q.outline, ...q.minus.filter((r) => r.length >= 6)].map((r) => { const o: Pt[] = []; for (let i = 0; i + 1 < r.length; i += 2) { const p = f.to(r[i], r[i + 1]); o.push(over ? [p[1], p[0]] : p); } return o; });

  // the sides by column of pieces, and in each row the columns a side runs through (joints included: a wall inside a joint
  // touches no piece, and still ends the run of full ones beside it)
  const cols = new Map<number, Edge[]>(), rows = new Map<number, Set<number>>();
  let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity, marks = 0;
  for (let k = 0; k < rings.length; k++) for (const [p, q2] of sidesOf(rings[k])) {
    let a = p, b = q2;
    if (a[0] > b[0]) [a, b] = [b, a];
    const e: Edge = { a, b, k, lo: Math.min(a[1], b[1]), hi: Math.max(a[1], b[1]), g: b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0 };
    if (!k) { umin = Math.min(umin, a[0]); umax = Math.max(umax, b[0]); vmin = Math.min(vmin, e.lo); vmax = Math.max(vmax, e.hi); }
    for (let c = Math.floor((a[0] - u0) / mu - 1e-6); c <= Math.floor((b[0] - u0) / mu + 1e-6); c++) { const l = cols.get(c); if (l) l.push(e); else cols.set(c, [e]); }
    // (its height above u the other way round, kept within the side: a nearly level one has no such slope)
    const inv = e.hi > e.lo ? (b[0] - a[0]) / (b[1] - a[1]) : 0, uAt = (v: number) => Math.max(a[0], Math.min(b[0], a[0] + inv * (Math.max(e.lo, Math.min(e.hi, v)) - a[1])));
    for (let r = Math.floor((e.lo - v0) / mv - 1e-6); r <= Math.floor((e.hi - v0) / mv + 1e-6); r++) {
      const level = e.hi <= e.lo, x0 = level ? a[0] : uAt(v0 + r * mv - 1e-6), x1 = level ? b[0] : uAt(v0 + (r + 1) * mv + 1e-6), at0 = u0 + shift(r);
      let s = rows.get(r); if (!s) rows.set(r, (s = new Set()));
      for (let c = Math.floor((Math.min(x0, x1) - at0) / mu - 1e-6); c <= Math.floor((Math.max(x0, x1) - at0) / mu + 1e-6); c++) if (!s.has(c)) { s.add(c); if (++marks > MAX_EDGE) return 'many'; }
    }
  }

  const res: PieceCount = { area: 0, laid: 0, full: 0, cut: 0, parts: 0, pieces: 0, opt: 0, waste: 0, wasteOpt: 0, thin: 0, short: 0, narrow: 0, cells: [], strips: [], withStrips: { pieces: 0, opt: 0, laid: 0 }, pairs: [], optNoTurn: 0, tight: 0 };
  for (const [c, es] of cols) res.area += inBox(es, rings.length, u0 + c * mu, u0 + (c + 1) * mu, vmin - 1, vmax + 1, null);
  const cuts: CutShape[] = [], every: CutShape[] = [];
  let strip = 0;
  for (const r of [...rows.keys()].sort((a, b) => a - b)) {
    const b0 = v0 + r * mv, by = shift(r), cs = [...rows.get(r)!].sort((a, b) => a - b);
    for (let n = 0; n < cs.length; n++) {
      const c = cs[n], a0 = u0 + by + c * mu, one = cols.get(c) ?? [], es = by ? [...new Set([...one, ...(cols.get(c + 1) ?? [])])] : one;
      const all: Part[] = [], inCore = inBox(es, rings.length, a0 + t, a0 + W - t, b0 + t, b0 + H - t, all);
      if (inCore >= core - crumb) { res.full++; res.laid += inBox(es, rings.length, a0, a0 + W, b0, b0 + H, null); }
      else if (inCore > crumb && all.some(real)) {
        const l = all.filter(real);
        // the box a cut comes out of; a side at the piece's own edge is that edge
        let ua = Math.min(...l.map((p) => p.u0)), ub = Math.max(...l.map((p) => p.u1)), va = Math.min(...l.map((p) => p.v0)), vb = Math.max(...l.map((p) => p.v1));
        if (ua <= a0 + t + TINY) ua = a0;
        if (ub >= a0 + W - t - TINY) ub = a0 + W;
        if (va <= b0 + t + TINY) va = b0;
        if (vb >= b0 + H - t - TINY) vb = b0 + H;
        const a = ub - ua, b = vb - va, laid = inBox(es, rings.length, a0, a0 + W, b0, b0 + H, null);
        // (its shape from the core: what is in the margin can be a hair of the floor in the next row, where a wall steps)
        const shape: CutShape = { i: over ? r : c, j: over ? c : r, pts: l.flatMap((p) => p.pts).map(([u, v]): Pt => (over ? [(v - b0) * 1000, (u - a0) * 1000] : [(u - a0) * 1000, (v - b0) * 1000])) };
        if (a < Math.min(THIN, W / 4) - TINY || b < Math.min(THIN, H / 4) - TINY) {
          res.thin++; strip += laid; res.strips.push({ i: over ? r : c, j: over ? c : r }); every.push(shape);
        } else {
          res.cut++; res.parts += l.length; res.laid += laid;
          // (short: a straight strip is missing. Along a curve a box a few mm short says nothing)
          const upTo = (S: number) => Math.min(SHORT, S / 4) + 1e-5, flag = laid >= 0.98 * a * b && ((a >= W - upTo(W) && a < W - t - TINY) || (b >= H - upTo(H) && b < H - t - TINY)) ? 'short' : '';
          if (flag) res[flag]++;
          if (a < Math.min(NARROW, W / 2) - TINY || b < Math.min(NARROW, H / 2) - TINY) res.narrow++;
          res.cells.push({ i: over ? r : c, j: over ? c : r, flag });
          cuts.push(shape); every.push(shape);
        }
      }
      // the run up to the next side: all inside, or all outside
      if (n + 1 < cs.length && cs[n + 1] > c + 1) {
        const x = u0 + by + (c + 1) * mu + W / 2, y = b0 + H / 2, run = cs[n + 1] - c - 1;
        if (insideRing(x, y, rings[0]) && !rings.some((g, k) => k > 0 && insideRing(x, y, g))) { res.full += run; res.laid += run * W * H; }
      }
    }
  }
  res.pieces = res.full + res.cut;
  res.pairs = pairCuts(cuts, q.w, q.h);
  res.opt = res.pieces - res.pairs.length;
  res.withStrips = res.thin ? { pieces: res.pieces + res.thin, opt: res.pieces + res.thin - pairCuts(every, q.w, q.h).length, laid: res.laid + strip } : { pieces: res.pieces, opt: res.opt, laid: res.laid };
  res.optNoTurn = res.pieces - pairCuts(cuts, q.w, q.h, false).length;
  res.tight = res.pairs.filter((p) => p.spare < SAW).length;
  const waste = (n: number) => (res.laid > 0 ? Math.max(0, (n * W * H - res.laid) / res.laid) : 0);
  res.waste = waste(res.pieces); res.wasteOpt = waste(res.opt);
  return res;
}

/** "600x1200", "60x60cm", "0.6 x 1.2 m", "600" (= 600x600), in mm; null: not a size of 10 mm to 5 m a side */
export function readPieceSize(text: string): { w: number; h: number } | null {
  const m = text.trim().toLowerCase().replace(/,/g, '.').match(/^(\d*\.?\d+)\s*(mm|cm|m)?(?:\s*[x×*]\s*(\d*\.?\d+)\s*(mm|cm|m)?)?$/);
  if (!m) return null;
  const unit = m[4] ?? m[2] ?? 'mm', k: Record<string, number> = { mm: 1, cm: 10, m: 1000 };
  const w = Math.round(Number(m[1]) * k[m[2] ?? unit] * 100) / 100, h = m[3] === undefined ? w : Math.round(Number(m[3]) * k[unit] * 100) / 100;
  return w >= 10 && h >= 10 && w <= 5000 && h <= 5000 ? { w, h } : null;
}
export const pieceSizeText = (s: { w: number; h: number }): string => `${s.w}x${s.h}`;

/** `tlp` of an outline: [dx, dy, "++", angle]; null: none, or not one */
export function readLay(v: unknown): Lay | null {
  if (typeof v !== 'string') return null;
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) && [a[0], a[1], a[3]].every((x) => typeof x === 'number' && Number.isFinite(x)) && /^[-+cj]{2}$/.test(a[2]) ? { dx: a[0], dy: a[1], at: a[2], deg: a[3] } : null;
  } catch { return null; }
}
export const layText = (l: Lay): string => JSON.stringify([Math.round(l.dx * 1000) / 1000, Math.round(l.dy * 1000) / 1000, l.at, Math.round(((l.deg % 360) + 360) % 360 * 1e6) / 1e6]);

/** a floor's setting (`tl`, `tls`, `tlj`, `tlr` of its take-off) */
export interface PieceSet { on: boolean; size: { w: number; h: number } | null; /** null = not typed; 0 = no joint */ j: number | null; /** offcuts used again */ opt: boolean; /** percent of a piece each row is further than the one before; 0 = straight */ stagger: number }
export const PIECE_FIELDS = ['tl', 'tls', 'tlj', 'tlr', 'tlg'] as const;
export function readPieceSet(g: (f: string) => unknown): PieceSet | undefined {
  const size = typeof g('tls') === 'string' ? readPieceSize(g('tls') as string) : null, j = g('tlj'), st = g('tlg');
  const set: PieceSet = { on: g('tl') === true, size, j: typeof j === 'number' && j >= 0 && j <= 50 ? j : null, opt: g('tlr') === 'fit', stagger: typeof st === 'number' && st > 0 && st < 100 ? st : 0 };
  return set.on || set.size || set.j !== null || set.opt || set.stagger ? set : undefined;
}
/** the same setting on another take-off (a copy) */
export function pieceSetOps(id: string, s: PieceSet | undefined): [string, string, string | number | boolean][] {
  if (!s) return [];
  return [...(s.on ? [[id, 'tl', true]] : []), ...(s.size ? [[id, 'tls', pieceSizeText(s.size)]] : []), ...(s.j !== null ? [[id, 'tlj', s.j]] : []), ...(s.opt ? [[id, 'tlr', 'fit']] : []), ...(s.stagger ? [[id, 'tlg', s.stagger]] : [])] as [string, string, string | number | boolean][];
}
