// v0.26.2 which cuts come out of which tile (docs/r026/TILES-DESIGN.md 2.3a). Nabil, 25 Dec 2026: every piece is one solid piece out
// of one tile, and a side that was cut never lies in the room, only at a wall or a column. So a piece may take from a tile only a
// place where each of its sides at a joint is the tile's own side; two pieces share a tile when they do not overlap there; and as
// many pairs are made as can be made at the same time, whatever the order (a maximum matching: Edmonds' blossoms).
import type { Pt } from './geometry';

/** a cut position: its place in the grid and the floor in its cell (corners, mm, 0..W by 0..H) */
export interface CutShape { i: number; j: number; pts: Pt[] }
/** where a piece lies in the tile: as in its cell or turned half round, then moved by du, dv (mm) */
export interface CutPlace { i: number; j: number; turned: boolean; du: number; dv: number }
/** spare: what is left between the two, mm (less than nothing: they lie over each other by that) */
export interface CutPair { a: CutPlace; b: CutPlace; spare: number }

/** a corner of the shape this near the cell's side is at the joint, mm (the shape comes from the core of the cell, 0.5 mm in) */
const REACH = 0.5;
/** nothing is lost at the saw, and the drawing is rounded: two pieces may lie this much over each other, mm */
export const OVER = 1;
/** more cuts than this in one outline are paired the quick way */
export const EXACT = 1500;
const TIE = 1e-6;

interface Piece { hull: Pt[]; box: [number, number, number, number]; rect: boolean; area: number; places: Placed[] }
interface Placed { turned: boolean; du: number; dv: number; pts: Pt[]; box: [number, number, number, number] }

/** the convex hull, counter-clockwise. To a millionth of a mm, so that the corners of an upright side are in order; every corner that
 *  sticks out at all is kept (one lost made two pieces fit that do not) */
export function hullOf(pts: Pt[]): Pt[] {
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6, p = pts.map((c): Pt => [r6(c[0]), r6(c[1])]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (l: Pt[]) => {
    const h: Pt[] = [];
    for (const c of l) {
      while (h.length > 1) {
        const a = h[h.length - 2], b = h[h.length - 1], ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - a[0], vy = c[1] - a[1];
        if (ux * vy - uy * vx <= 0) h.pop(); else break;
      }
      h.push(c);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half(p.reverse())];
}

function pieceOf(s: CutShape, W: number, H: number): Piece {
  const us = s.pts.map((p) => p[0]), vs = s.pts.map((p) => p[1]);
  const b: Piece['box'] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  // (a side at the joint is the joint's: the drawing's rounding goes)
  const snap = (x: number, end: number) => (x <= REACH + TIE ? 0 : x >= end - REACH - TIE ? end : x);
  const hull = hullOf([...s.pts, ...s.pts.map((p): Pt => [snap(p[0], W), snap(p[1], H)])]);
  const box: Piece['box'] = [snap(b[0], W), snap(b[1], W), snap(b[2], H), snap(b[3], H)];
  const area = Math.abs(hull.reduce((t, p, i) => { const q = hull[(i + 1) % hull.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const places: Placed[] = [];
  for (const turned of [false, true]) {
    const [u0, u1, v0, v1] = turned ? [W - box[1], W - box[0], H - box[3], H - box[2]] : box;
    // at a joint on neither side it slides: flush with one side of the tile or the other
    const dus = box[0] > 0 && box[1] < W ? [-u0, W - u1] : [0], dvs = box[2] > 0 && box[3] < H ? [-v0, H - v1] : [0];
    for (const du of dus) for (const dv of dvs) places.push({ turned, du, dv, box: [u0 + du, u1 + du, v0 + dv, v1 + dv], pts: hull.map(([u, v]): Pt => [(turned ? W - u : u) + du, (turned ? H - v : v) + dv]) });
  }
  return { hull, box, area, rect: area >= (box[1] - box[0]) * (box[3] - box[2]) - 1e-6 * (W + H), places };
}

/** how far two convex shapes are from each other, seen along the side of one of them where it is most; less than 0: over each other */
function gap(p: Pt[], q: Pt[]): number {
  let most = -Infinity;
  for (const l of [p, q]) for (let i = 0; i < l.length; i++) {
    const a = l[i], b = l[(i + 1) % l.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-3) continue;
    const nx = (b[1] - a[1]) / len, ny = (a[0] - b[0]) / len;
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
    for (const c of p) { const d = c[0] * nx + c[1] * ny; if (d < p0) p0 = d; if (d > p1) p1 = d; }
    for (const c of q) { const d = c[0] * nx + c[1] * ny; if (d < q0) q0 = d; if (d > q1) q1 = d; }
    most = Math.max(most, q0 - p1, p0 - q1);
  }
  return most;
}

/** how two pieces lie in one tile, with the most room between them; null: they do not. `any`: the first way will do */
function together(p: Piece, q: Piece, W: number, H: number, turn: boolean, any = false): { a: Placed; b: Placed; spare: number } | null {
  if (p.rect && q.rect && p.box[1] - p.box[0] + q.box[1] - q.box[0] > W + OVER + TIE && p.box[3] - p.box[2] + q.box[3] - q.box[2] > H + OVER + TIE) return null;
  // (more than a tile between them, the millimetre over each other all along its diagonal left aside: no)
  if (p.area + q.area > W * H + OVER * (W + H)) return null;
  let best: { a: Placed; b: Placed; spare: number } | null = null;
  // (the tile itself can be turned: the first piece stays as it lies)
  for (const a of p.places) if (!a.turned) for (const b of q.places) {
    if (b.turned && !turn) continue;
    // (their boxes beside each other: at once)
    let spare = Math.max(b.box[0] - a.box[1], a.box[0] - b.box[1], b.box[2] - a.box[3], a.box[2] - b.box[3]);
    if (!any || spare < -OVER - TIE) spare = Math.max(spare, gap(a.pts, b.pts));
    // (as good without a turn: without)
    if (spare >= -OVER - TIE && (!best || spare > best.spare + 0.01)) { best = { a, b, spare }; if (any) return best; }
  }
  return best;
}

/** the most pairs out of n things: mate[i] = its partner or -1. `ok(i, j)`: can they be one */
export function mostPairs(n: number, ok: (i: number, j: number) => boolean, first: number[]): Int32Array {
  const mate = new Int32Array(n).fill(-1), adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (ok(i, j)) { adj[i].push(j); adj[j].push(i); }
  // most of them at once: each with the biggest that still goes with it
  const rank = new Int32Array(n);
  first.forEach((x, k) => { rank[x] = k; });
  for (const l of adj) l.sort((a, b) => rank[a] - rank[b]);
  for (const i of first) if (mate[i] < 0) { const j = adj[i].find((x) => mate[x] < 0); if (j !== undefined) { mate[i] = j; mate[j] = i; } }
  // then better by better: a way from a single one to another, over pairs that change partners
  const parent = new Int32Array(n), base = new Int32Array(n), out = new Uint8Array(n), dead = new Uint8Array(n), inB = new Uint8Array(n);
  const meet = (a: number, b: number) => {
    const seen = new Set<number>();
    for (let x = a; ;) { x = base[x]; seen.add(x); if (mate[x] < 0) break; x = parent[mate[x]]; }
    for (let x = b; ;) { x = base[x]; if (seen.has(x)) return x; x = parent[mate[x]]; }
  };
  const mark = (v: number, b: number, child: number) => { for (let x = v, c = child; base[x] !== b;) { inB[base[x]] = inB[base[mate[x]]] = 1; parent[x] = c; c = mate[x]; x = parent[mate[x]]; } };
  for (const root of first) {
    if (mate[root] >= 0 || dead[root]) continue;
    parent.fill(-1); out.fill(0);
    for (let i = 0; i < n; i++) base[i] = i;
    out[root] = 1;
    const queue = [root];
    let end = -1;
    for (let h = 0; h < queue.length && end < 0; h++) {
      const v = queue[h];
      for (const to of adj[v]) {
        if (dead[to] || base[v] === base[to] || mate[v] === to) continue;
        if (to === root || (mate[to] >= 0 && parent[mate[to]] >= 0)) {
          const b = meet(v, to);
          inB.fill(0); mark(v, b, to); mark(to, b, v);
          for (let i = 0; i < n; i++) if (inB[base[i]]) { base[i] = b; if (!out[i]) { out[i] = 1; queue.push(i); } }
        } else if (parent[to] < 0) {
          parent[to] = v;
          if (mate[to] < 0) { end = to; break; }
          out[mate[to]] = 1; queue.push(mate[to]);
        }
      }
    }
    if (end < 0) { // no way from here, now or later: nothing it reached is of use to another
      for (const v of queue) { dead[v] = 1; if (mate[v] >= 0) dead[mate[v]] = 1; }
      continue;
    }
    for (let v = end; v >= 0;) { const pv = parent[v], next = mate[pv]; mate[v] = pv; mate[pv] = v; v = next; }
  }
  return mate;
}

/** the cuts that share a tile, as many pairs as there can be. `turn` false: tiles that are not turned half round either (click planks,
 *  veined stone, laid by the arrow on their back) */
export function pairCuts(cuts: CutShape[], W: number, H: number, turn = true): CutPair[] {
  const n = cuts.length;
  if (n < 2) return [];
  const pieces = cuts.map((c) => pieceOf(c, W, H)), size = (p: Piece) => [p.box[1] - p.box[0], p.box[3] - p.box[2]];
  const first = cuts.map((_, i) => i).sort((a, b) => { const [w, h] = size(pieces[a]), [x, y] = size(pieces[b]); return x * y - w * h || x - w || y - h || a - b; });
  const mate = n <= EXACT ? mostPairs(n, (i, j) => !!together(pieces[i], pieces[j], W, H, turn, true), first) : quickPairs(pieces, first, W, H, turn);
  const out: CutPair[] = [];
  for (let i = 0; i < n; i++) {
    const j = mate[i];
    if (j < i) continue;
    const t = together(pieces[i], pieces[j], W, H, turn);
    if (t) out.push({ a: { i: cuts[i].i, j: cuts[i].j, turned: t.a.turned, du: t.a.du, dv: t.a.dv }, b: { i: cuts[j].i, j: cuts[j].j, turned: t.b.turned, du: t.b.du, dv: t.b.dv }, spare: t.spare });
  }
  return out;
}

/** by boxes, largest first, each with the smallest offcut it fits */
function quickPairs(pieces: Piece[], first: number[], W: number, H: number, turn: boolean): Int32Array {
  const mate = new Int32Array(pieces.length).fill(-1);
  let open: { of: number; w: number; h: number }[] = [];
  for (const i of first) {
    const { box } = pieces[i], w = box[1] - box[0], h = box[3] - box[2];
    let best: (typeof open)[number] | null = null;
    for (const o of open) if (o.w + OVER >= w && o.h + OVER >= h && (turn || together(pieces[i], pieces[o.of], W, H, false, true)) && (!best || o.w * o.h < best.w * best.h)) best = o;
    if (best) { const k = best.of; mate[i] = k; mate[k] = i; open = open.filter((o) => o.of !== k); continue; }
    if (W - w >= 1) open.push({ of: i, w: W - w, h: H });
    if (H - h >= 1) open.push({ of: i, w: W, h: H - h });
  }
  return mate;
}
