// v0.26 the tiles / slabs of a floor on the plan: one thin line per joint and a light wash on the cut pieces, never darker than the
// drawing under them (docs/r026/TILES-DESIGN.md 1.4). The paths are made once per layout, in sheet points; pan and zoom only draw them.
import type { Pt } from '../../engine/qto/geometry';
import { frameOf, pieceAt, rowShift, tallRows } from '../../engine/qto/pieces';
import type { OutlinePieces } from '../../engine/qto/floorpieces';

interface Paths { floor: Path2D; off: Path2D[]; lines: Path2D; cut: Path2D; bad: Path2D; /** joint and module, sheet points */ j: number; mu: number; mv: number; short: number }
const made = new WeakMap<object, Paths>();
const ringPath = (p: Path2D, r: number[]) => { for (let i = 0; i + 1 < r.length; i += 2) if (i) p.lineTo(r[i], r[i + 1]); else p.moveTo(r[0], r[1]); p.closePath(); };

function pathsOf(o: OutlinePieces): Paths {
  let r = made.get(o);
  if (r) return r;
  const q = o.input, f = frameOf(q), J = q.j / 1000, k = Math.sqrt(q.sx * q.sy);
  r = { floor: new Path2D(), off: [], lines: new Path2D(), cut: new Path2D(), bad: new Path2D(), j: J / k, mu: f.mu / k, mv: f.mv / k, short: Math.min(f.W, f.H) / k };
  ringPath(r.floor, q.outline);
  // (each on its own: all but it. They may lie over each other)
  for (const h of q.minus) { const p = new Path2D(); p.rect(-1e6, -1e6, 2e6, 2e6); ringPath(p, h); r.off.push(p); }
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i + 1 < q.outline.length; i += 2) { const [u, v] = f.to(q.outline[i], q.outline[i + 1]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const line = (a: Pt, b: Pt) => { r!.lines.moveTo(...f.back(...a)); r!.lines.lineTo(...f.back(...b)); };
  if ((u1 - u0) / f.mu + (v1 - v0) / f.mv < 20000) {
    // (the middle of each joint)
    const us = (by: number, draw: (u: number) => void) => { for (let c = Math.ceil((u0 - f.u0 - by + J / 2) / f.mu); f.u0 + by + c * f.mu - J / 2 < u1; c++) draw(f.u0 + by + c * f.mu - J / 2); };
    const vs = (by: number, draw: (v: number) => void) => { for (let c = Math.ceil((v0 - f.v0 - by + J / 2) / f.mv); f.v0 + by + c * f.mv - J / 2 < v1; c++) draw(f.v0 + by + c * f.mv - J / 2); };
    const tall = tallRows(q), P = q.stagger, rows = tall ? (u1 - u0) / f.mu : (v1 - v0) / f.mv, long = tall ? (v1 - v0) / f.mv : (u1 - u0) / f.mu;
    // (staggered: the joints along the rows go through, the ones across are each row's own. A mosaic hall: the ones along alone)
    const each = !!P && rows * long < 30000;
    if (!P || tall) us(0, (u) => line([u, v0], [u, v1]));
    if (!P || !tall) vs(0, (v) => line([u0, v], [u1, v]));
    if (each && tall) for (let r = Math.floor((u0 - f.u0) / f.mu); f.u0 + r * f.mu < u1; r++) vs(rowShift(P, r) * f.mv, (v) => line([f.u0 + r * f.mu - J / 2, v], [f.u0 + (r + 1) * f.mu - J / 2, v]));
    if (each && !tall) for (let r = Math.floor((v0 - f.v0) / f.mv); f.v0 + r * f.mv < v1; r++) us(rowShift(P, r) * f.mu, (u) => line([u, f.v0 + r * f.mv - J / 2], [u, f.v0 + (r + 1) * f.mv - J / 2]));
  }
  if (o.n && o.n !== 'many') for (const c of o.n.cells) {
    const [a, b] = pieceAt(q, f, c.i, c.j);
    ringPath(c.flag ? r.bad : r.cut, [[a, b], [a + f.W, b], [a + f.W, b + f.H], [a, b + f.H]].flatMap(([u, v]) => f.back(u, v)));
  }
  made.set(o, r);
  return r;
}

const dark = (hex: string): string => { const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return hex; const n = parseInt(m[1], 16); return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(c * 0.6)).join(',')})`; };
/** shortest side of a piece on screen, px: under the first no lines, from the second on at full strength */
export const PIECE_PX = [8, 14] as const;
export const piecesShown = (o: OutlinePieces, scale: number): boolean => pathsOf(o).short * scale >= PIECE_PX[0];

/** `scale`: px for one sheet point; the context's transform is the sheet's already. `strong`: selected or being placed */
export function drawPieces(ctx: CanvasRenderingContext2D, o: OutlinePieces, scale: number, color: string, strong: boolean): void {
  const p = pathsOf(o), px = p.short * scale, on = px >= PIECE_PX[0], alpha0 = ctx.globalAlpha;
  if (!on && !strong) return;
  ctx.save();
  ctx.clip(p.floor);
  for (const h of p.off) ctx.clip(h, 'evenodd');
  if (strong) {
    ctx.globalAlpha = alpha0 * 0.14; ctx.fillStyle = color; ctx.fill(p.cut);
    ctx.fill(p.bad);
  }
  if (on) {
    const w = Math.max(0.75 / scale, p.j), covers = w / p.mu + w / p.mv;
    ctx.globalAlpha = alpha0 * Math.min(strong ? 0.8 : 0.5, 0.09 / covers) * Math.min(1, (px - PIECE_PX[0]) / (PIECE_PX[1] - PIECE_PX[0]));
    ctx.strokeStyle = dark(color); ctx.lineWidth = w; ctx.setLineDash([]); ctx.lineCap = 'butt';
    ctx.stroke(p.lines);
  }
  ctx.restore();
  // thin strips and pieces a few mm short: the layout or the drawing may be wrong. The whole piece is outlined, a strip of 4 mm is not seen
  if (strong) { ctx.save(); ctx.globalAlpha = alpha0 * 0.9; ctx.strokeStyle = '#e8790c'; ctx.lineWidth = 1.5 / scale; ctx.setLineDash([]); ctx.stroke(p.bad); ctx.restore(); }
}
