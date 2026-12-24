// v0.25.0 (S5) which shapes lie under the pointer, and in what order a click takes them. The newest one always won before: a
// small area drawn before the big one over it could not be clicked, not even on its edge.
import { polyArea, segDist, type Pt } from './geometry';
import { hitShape, type Shape } from './model';

/** an edge of an area (its outline or a cut-out's) within tol of p */
function onEdge(s: Shape, p: Pt, tol: number): boolean {
  if (p[0] < s.box.x0 - tol || p[0] > s.box.x1 + tol || p[1] < s.box.y0 - tol || p[1] > s.box.y1 + tol) return false;
  return [s.flat, ...s.holes].some((r) => r.some((a, i) => segDist(p, a, r[(i + 1) % r.length]).d <= tol));
}

/** the shapes at p, the one a click takes first: a mark, a line or an area's edge under the pointer (the newest first),
 *  then the areas around it, the smallest first. tol: how near counts; ok: which shapes can be picked */
export function shapesUnder(shapes: readonly Shape[], p: Pt, tol: (s: Shape) => number, ok: (s: Shape) => boolean): Shape[] {
  const edges: Shape[] = [], inside: Shape[] = [];
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i], t = tol(s);
    if (s.k === 'poly' && onEdge(s, p, t)) { if (ok(s)) edges.push(s); }
    else if (hitShape(s, p, t) && ok(s)) (s.k === 'poly' ? inside : edges).push(s);
  }
  if (inside.length < 2) return [...edges, ...inside];
  const size = new Map(inside.map((s) => [s, polyArea(s.flat)]));
  return [...edges, ...inside.sort((a, b) => size.get(a)! - size.get(b)!)];
}
