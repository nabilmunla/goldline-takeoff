// 0.24.0 a rectangle stays a rectangle when one of its corners is dragged (Alt: that corner alone, as before; the shape is
// no rectangle then, and its corners go free). Areas, cut-outs, and rectangles measured as a length (a closed line).
import type { Op } from '../types';
import type { Pt } from './geometry';
import { cutId, type QtoModel, type Shape } from './model';
import { replacePointsOps, vertexOps } from './ops';
import { attachedShapes } from './roomops';

/** (sheet points) sides this close to straight are straight: coordinates are kept to a thousandth */
const TOL = 0.02;

/** the four corners of an upright rectangle: four nodes, or five with the last on the first (a closed line); no arcs */
export function isRect(pts: Pt[], b: number[] = [], closed = true): boolean {
  const n = pts.length;
  if (b.some((x) => x) || !(closed ? n === 4 : n === 5 && same(pts[0], pts[4]))) return false;
  const [p, q, r, s] = pts;
  const flat = (u: Pt, v: Pt) => Math.abs(u[1] - v[1]) <= TOL && Math.abs(u[0] - v[0]) > TOL;
  const up = (u: Pt, v: Pt) => Math.abs(u[0] - v[0]) <= TOL && Math.abs(u[1] - v[1]) > TOL;
  return (flat(p, q) && up(q, r) && flat(r, s) && up(s, p)) || (up(p, q) && flat(q, r) && up(r, s) && flat(s, p));
}
const same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01;

/** the rectangle with corner `idx` at p: the opposite corner stays, the two beside it follow */
export function rectMove(pts: Pt[], idx: number, p: Pt): Pt[] {
  const i = idx % 4, opp = pts[(i + 2) % 4];
  // (the corner before it shares its x or its y: which one is the same on every second corner)
  const byX = Math.abs(pts[(i + 3) % 4][0] - pts[i][0]) <= TOL;
  const out: Pt[] = [];
  out[i] = p;
  out[(i + 2) % 4] = opp;
  out[(i + 3) % 4] = byX ? [p[0], opp[1]] : [opp[0], p[1]];
  out[(i + 1) % 4] = byX ? [opp[0], p[1]] : [p[0], opp[1]];
  if (pts.length === 5) out[4] = out[0];
  return out;
}

/** is this ring of the shape a rectangle that stays one when a corner is dragged? */
export const rectRing = (s: Shape, ring: number): boolean => (ring === 0 ? s.k !== 'pt' && isRect(s.pts, s.b, s.k === 'poly') : !!s.holes[ring - 1] && isRect(s.holes[ring - 1]));

/**
 * The corner of a rectangle dragged to p, the others with it: one change, one undo step. The doors and openings on it, and
 * the finishes drawn along a room's outline, keep their place on its sides (roomdraw.ts does it for one node).
 */
export function rectOps(m: QtoModel, s: Shape, ring: number, idx: number, p: Pt): Op[] {
  if (!rectRing(s, ring)) return [];
  const old = ring === 0 ? s.pts : s.holes[ring - 1];
  const now = rectMove(old, idx, p);
  const ops = ring > 0 ? vertexOps({ ...s, holes: s.holes.map((h, i) => (i === ring - 1 ? now : h)) }, ring, idx, p) : vertexOps({ ...s, pts: now }, 0, idx, p);
  // (a rectangle to a rectangle: everything on its sides goes the same way, across and up-down each in proportion)
  const a = old[idx % 4], c = old[(idx + 2) % 4];
  const to = (q: Pt): Pt => [c[0] + ((q[0] - c[0]) * (p[0] - c[0])) / (a[0] - c[0]), c[1] + ((q[1] - c[1]) * (p[1] - c[1])) / (a[1] - c[1])];
  const on = (q: Pt, tol: number) => {
    const x0 = Math.min(a[0], c[0]), x1 = Math.max(a[0], c[0]), y0 = Math.min(a[1], c[1]), y1 = Math.max(a[1], c[1]);
    if (q[0] < x0 - tol || q[0] > x1 + tol || q[1] < y0 - tol || q[1] > y1 + tol) return false;
    return Math.min(Math.abs(q[0] - x0), Math.abs(q[0] - x1), Math.abs(q[1] - y0), Math.abs(q[1] - y1)) <= tol;
  };
  const r2 = (x: number) => Math.round(x * 100) / 100;
  for (const o of m.openingsByShape.get(cutId(s.id, ring)) ?? []) { const q = to([o.x, o.y]); ops.push([o.id, 'x', r2(q[0])], [o.id, 'y', r2(q[1])]); }
  if (!ring && m.itemById.get(s.ti)?.kind === 'room') for (const ln of attachedShapes(m, s)) {
    if (ln.k !== 'line' || !ln.pts.some((q) => on(q, 0.5))) continue;
    ops.push(...replacePointsOps(ln, ln.pts.map((q) => (on(q, 0.5) ? to(q) : q)), ln.b));
  }
  return ops;
}
