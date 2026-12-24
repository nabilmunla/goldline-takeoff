// 0.24.0 rooms whose outline is on another sheet, dashed on this one (ghostsOn, crosssheet.ts): seen, snapped to by their
// corners, picked by a click. Nothing here is a take-off: a ghost is never selected, moved or measured.
import { bbox, pointInPoly, type Box, type Pt } from '../../engine/qto/geometry';
import type { Ghost } from '../../engine/qto/crosssheet';
import { applyMat, hexA, label, type Mat6 } from './canvasDraw';
import { insidePoint, type NameIn } from './canvasLabels';

interface Drawn { g: Ghost; box: Box; corners: Pt[]; path: Path2D; at: Pt }
/** what is worked out once per list of ghosts (a new list = the model or the sheet changed) */
const layers = new WeakMap<readonly Ghost[], Drawn[]>();

/** the corners of a flattened ring: where it turns by more than the little steps of an arc */
export function cornersOf(ring: Pt[]): Pt[] {
  const n = ring.length;
  return ring.filter((q, i) => {
    const a = ring[(i + n - 1) % n], b = ring[(i + 1) % n];
    const u = [q[0] - a[0], q[1] - a[1]], v = [b[0] - q[0], b[1] - q[1]];
    const L = Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]);
    return L > 1e-9 && (u[0] * v[0] + u[1] * v[1]) / L < 0.966; // (15°)
  });
}
const pathOf = (ring: Pt[]) => { const p = new Path2D(); ring.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; };
const boxes = new WeakMap<Ghost, { box: Box; corners: Pt[] }>();
const shapeOf = (g: Ghost) => { let b = boxes.get(g); if (!b) boxes.set(g, (b = { box: bbox(g.ring), corners: cornersOf(g.ring) })); return b; };
const layer = (gs: readonly Ghost[]): Drawn[] => {
  let l = layers.get(gs);
  if (!l) layers.set(gs, (l = gs.filter((g) => g.ring.length > 2).map((g) => ({ g, ...shapeOf(g), path: pathOf(g.ring), at: insidePoint(g.ring) }))));
  return l;
};

const SURE = '#475569', GUESS = '#b45309';
/** a room put in place: grey; a guess ("Does the dashed outline sit on the room?"): amber */
export const ghostColor = (g: Ghost) => (g.sure ? SURE : GUESS);

export interface GhostView { mat: Mat6; s: number; onScreen: (b: Box) => boolean; pick?: string | null; name: (room: string) => string }
/** their names, to be placed with the others */
export const ghostNames = (gs: readonly Ghost[], name: (room: string) => string): NameIn[] =>
  layer(gs).map((d) => ({ id: '~g:' + d.g.outline, ring: d.g.ring, at: d.at, texts: [[name(d.g.room)]], color: ghostColor(d.g) }));
/** the dashed outlines */
export function drawGhosts(ctx: CanvasRenderingContext2D, gs: readonly Ghost[], v: GhostView) {
  const all: Record<string, Path2D> = {};
  for (const d of layer(gs)) {
    if (!v.onScreen(d.box)) continue;
    const c = ghostColor(d.g);
    (all[c + (d.g.room === v.pick ? '!' : '')] ??= new Path2D()).addPath(d.path);
  }
  ctx.save();
  ctx.transform(...v.mat);
  ctx.lineJoin = 'round';
  for (const [k, path] of Object.entries(all)) {
    const picked = k.endsWith('!'), c = picked ? k.slice(0, -1) : k;
    if (picked) { ctx.fillStyle = hexA(c, 0.08); ctx.fill(path); }
    ctx.strokeStyle = hexA(c, picked ? 0.95 : 0.7);
    ctx.lineWidth = (picked ? 2.2 : 1.4) / v.s;
    ctx.setLineDash([7 / v.s, 5 / v.s]);
    ctx.stroke(path);
  }
  ctx.restore();
}
/** the one under the pointer: lit, with its name */
export function drawGhostHover(ctx: CanvasRenderingContext2D, gs: readonly Ghost[], g: Ghost, v: GhostView) {
  const d = layer(gs).find((x) => x.g === g);
  if (!d) return;
  ctx.save();
  ctx.transform(...v.mat);
  ctx.fillStyle = hexA(ghostColor(g), 0.16);
  ctx.fill(d.path);
  ctx.restore();
  const [x, y] = applyMat(v.mat, d.at);
  label(ctx, v.name(g.room), x, y, ghostColor(g), 'center');
}

/** the corner of a ghost nearest to q, nearer than r */
export function ghostCorner(gs: readonly Ghost[] | null | undefined, q: Pt, r: number): { p: Pt; d: number } | null {
  let best: { p: Pt; d: number } | null = null;
  for (const g of gs ?? []) {
    const { box: b, corners } = shapeOf(g);
    if (b.x0 - r > q[0] || b.x1 + r < q[0] || b.y0 - r > q[1] || b.y1 + r < q[1]) continue;
    for (const p of corners) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < (best?.d ?? r)) best = { p, d }; }
  }
  return best;
}
/** the ghost a click at p picks: the smallest one around it (a room inside another's outline) */
export function ghostUnder(gs: readonly Ghost[] | null | undefined, p: Pt): Ghost | null {
  let best: Ghost | null = null, size = Infinity;
  for (const g of gs ?? []) {
    const { box: b } = shapeOf(g);
    if (p[0] < b.x0 || p[0] > b.x1 || p[1] < b.y0 || p[1] > b.y1) continue;
    const a = (b.x1 - b.x0) * (b.y1 - b.y0);
    if (a < size && pointInPoly(p, g.ring)) { best = g; size = a; }
  }
  return best;
}
