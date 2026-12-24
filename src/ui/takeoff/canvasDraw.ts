// What the drawing area (SheetCanvas.tsx) draws with and works out without knowing its state: labels, hatching, colours,
// the matrices of a sheet put over another, typed lengths, what painting costs. (Taken out of SheetCanvas in 0.24.0.)
import { dist, type Pt } from '../../engine/qto/geometry';
import type { OpeningMark } from './SheetCanvas';
import { rectMove } from '../../engine/qto/rectedit';
import { fixed, qtoFmt } from './numfmt';

/** v0.16.4 where a door / an opening dragged to p goes: its centre on its own edge, wholly on it */
export function slideOnEdge(o: Pick<OpeningMark, 'a' | 'b' | 'ea' | 'eb'>, p: Pt): Pt | null {
  if (!o.ea || !o.eb) return null;
  const dx = o.eb[0] - o.ea[0], dy = o.eb[1] - o.ea[1];
  const L2 = dx * dx + dy * dy;
  if (L2 <= 1e-12) return null;
  const L = Math.sqrt(L2);
  const half = Math.min(0.5, Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) / 2 / L);
  let t = ((p[0] - o.ea[0]) * dx + (p[1] - o.ea[1]) * dy) / L2;
  t = Math.max(half, Math.min(1 - half, t));
  return [o.ea[0] + dx * t, o.ea[1] + dy * t];
}

export type Mat6 = [number, number, number, number, number, number];
export const invMat = (m: Mat6): Mat6 => {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
};
export const applyMat = (m: Mat6, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
/** the similarity (move, turn, scale - no skew) that takes a1 -> b1 and a2 -> b2; null when the points coincide */
export function alignMat(a1: Pt, a2: Pt, b1: Pt, b2: Pt): Mat6 | null {
  const ux = a2[0] - a1[0], uy = a2[1] - a1[1], vx = b2[0] - b1[0], vy = b2[1] - b1[1];
  const n = ux * ux + uy * uy;
  if (n < 1e-9 || vx * vx + vy * vy < 1e-9) return null;
  // (complex division v / u)
  const re = (vx * ux + vy * uy) / n, im = (vy * ux - vx * uy) / n;
  return [re, im, -im, re, b1[0] - (re * a1[0] - im * a1[1]), b1[1] - (im * a1[0] + re * a1[1])];
}

/** "4.2" -> 4.2 m, "4200mm" -> 4.2 m, "420cm" -> 4.2 m */
/**
 * A length typed while drawing, in metres. "4.2" / "4.2m" = 4.2 m, "4200mm" = 4.2 m,
 * "420cm" = 4.2 m. A whole number of 100 or more with no unit is read as millimetres
 * (that is how most drawings here are dimensioned): "4200" = 4.2 m.
 */
export function parseTypedLength(s: string): number | null {
  const t = s.trim().toLowerCase().replace(',', '.');
  const m = t.match(/^(\d+(?:\.\d*)?|\.\d+)\s*(mm|cm|m)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (m[2] === 'mm') return n / 1000;
  if (m[2] === 'cm') return n / 100;
  if (!m[2] && !m[1].includes('.') && n >= 100) return n / 1000;
  return n;
}

/**
 * What the typed text will be taken as, for the tooltip: "4200" -> "4.200 m (4,200 mm)". Never
 * rounded away: "4212.5" shows 4.2125 m even with 3 decimals set.
 */
export function typedLabel(s: string): string {
  const L = parseTypedLength(s);
  if (L === null) return s;
  let dm = qtoFmt().dmm;
  while (dm < 3 && Number((L * 1000).toFixed(dm)) !== Number((L * 1000).toPrecision(12))) dm++;
  return `${metres(L)} m (${fixed(L * 1000, dm)} mm)`;
}
const metres = (L: number): string => {
  let d = qtoFmt().dm;
  while (d < 6 && Number(L.toFixed(d)) !== Number(L.toPrecision(12))) d++;
  return fixed(L, d);
};

/**
 * v0.25.0 both sides of a rectangle, typed: "8x5" = 8 m across by 5 m up-down (also "8 x 5", "8×5", "8*5", "8,2x5"). Each side
 * is read as a typed length; mm or cm said once holds for both ("80x50cm").
 */
export function parseTypedSize(s: string): { w: number; h: number } | null {
  const t = s.trim().split(/\s*[x×*]\s*/i);
  if (t.length !== 2) return null;
  const unit = t.map((x) => x.match(/(mm|cm)$/i)?.[0] ?? '');
  const [w, h] = t.map((x, i) => parseTypedLength(/[a-z]$/i.test(x) ? x : x + unit[1 - i]));
  return w && h ? { w, h } : null;
}
/** the keys that go into a typed length; into the typed sides of a rectangle */
export const LENGTH_KEY = /^[0-9.,mc]$/i;
export const SIZE_KEY = /^[0-9.,mcx×* ]$/i;
/** what the typed sides will be taken as: "8x5" -> "8.000 × 5.000 m"; the second not there yet: "8.000 × …" */
export function sizeLabel(s: string): string {
  const z = parseTypedSize(s);
  if (z) return `${metres(z.w)} × ${metres(z.h)} m`;
  const w = parseTypedLength(s.replace(/\s*[x×*]\s*$/i, ''));
  return w ? `${metres(w)} × …` : s;
}
/**
 * The opposite corner of a rectangle with these sides (metres along the sheet's x and y) from a, towards `to`. scaleTo: the
 * scale a rectangle from a to that point is measured at (its middle can lie in a viewport that a is not in).
 */
export function typedCorner(a: Pt, to: Pt, w: number, h: number, scaleTo: (b: Pt) => { x: number; y: number } | null): Pt | null {
  const at = (sc: { x: number; y: number }): Pt => [a[0] + ((to[0] < a[0] ? -1 : 1) * w) / sc.x, a[1] + ((to[1] < a[1] ? -1 : 1) * h) / sc.y];
  const s0 = scaleTo(a);
  if (!s0) return null;
  const s1 = scaleTo(at(s0));
  const s2 = s1 && scaleTo(at(s1));
  return s1 && s2 && s1.x === s2.x && s1.y === s2.y ? at(s1) : at(s0);
}

/** the ants' dash moves along at a steady speed (screen px per second), whatever the frame rate */
export const antPhase = () => ((performance.now() / 1000) * 14) % 11;

/**
 * v0.16: what painting costs, for the record (and the tests): scene = the take-offs drawn again,
 * frame = everything (scene when needed + the top layer + the magnifier). Times in ms.
 */
export const PAINT = { frames: 0, frameMs: 0, frameMax: 0, scenes: 0, sceneMs: 0, sceneMax: 0, reset() { this.frames = this.frameMs = this.frameMax = this.scenes = this.sceneMs = this.sceneMax = 0; } };
(globalThis as unknown as { __qtoPaint?: typeof PAINT }).__qtoPaint = PAINT;
export function paintStat(sceneMs: number, frameMs: number) {
  PAINT.frames++; PAINT.frameMs += frameMs; PAINT.frameMax = Math.max(PAINT.frameMax, frameMs);
  if (sceneMs >= 0) { PAINT.scenes++; PAINT.sceneMs += sceneMs; PAINT.sceneMax = Math.max(PAINT.sceneMax, sceneMs); }
}

export const rectOf = (a: Pt, b: Pt): Pt[] => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
/** a circle round centre c through e: two half circles */
export const circleOf = (c: Pt, e: Pt): [Pt[], number[]] => [[e, [2 * c[0] - e[0], 2 * c[1] - e[1]]], [1, 1]];

export const hatches = new Map<string, CanvasPattern | null>();
/** diagonal hatching in a take-off's colour (Area fill: hatched) */
export function hatch(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | null {
  let pt = hatches.get(color);
  if (pt !== undefined) return pt;
  const c = document.createElement('canvas');
  c.width = c.height = 10;
  const x = c.getContext('2d')!;
  x.strokeStyle = hexA(color, 0.8);
  x.lineWidth = 1.2;
  x.beginPath();
  x.moveTo(0, 10); x.lineTo(10, 0);
  x.moveTo(-5, 5); x.lineTo(5, -5);
  x.moveTo(5, 15); x.lineTo(15, 5);
  x.stroke();
  pt = ctx.createPattern(c, 'repeat');
  hatches.set(color, pt);
  return pt;
}

export function hexA(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Size of the numbers on the drawing (Decimals > Number size). They are drawn at a fixed size on
 * the SCREEN, not on the sheet: zoomed out over a big sheet or zoomed right in on a detail, a
 * label is the same readable size - never a giant number across half the screen.
 */
export const fsz = () => qtoFmt().size;

export function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: 'left' | 'center') {
  if (!text) return;
  const k = fsz();
  ctx.save();
  ctx.font = `600 ${11.5 * k}px Inter Variable, Segoe UI, sans-serif`;
  const w = ctx.measureText(text).width + 10 * k;
  const bx = align === 'center' ? x - w / 2 : x;
  const by = align === 'center' ? y - 10 * k : y;
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, 20 * k, 5 * k);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#10201f';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 5 * k, by + 10.5 * k);
  ctx.restore();
}

export function segDistTo(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

export function smallLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  const k = fsz();
  ctx.save();
  ctx.font = `600 ${10.5 * k}px Inter Variable, Segoe UI, sans-serif`;
  const w = ctx.measureText(text).width + 8 * k;
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 8 * k, w, 16 * k, 4 * k);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#10201f';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

/** a direction on the page as it is on screen, the page shown turned by r quarter turns (clockwise) */
export const turnVec = (r: number, x: number, y: number): Pt => (r === 1 ? [-y, x] : r === 2 ? [-x, -y] : r === 3 ? [y, -x] : [x, y]);

/** a ring with the node being dragged where it is now: put in after idx, moved, or - a rectangle - the other corners with it */
export const withNode = (arr: Pt[], d: { idx: number; p: Pt; insert: boolean; sq?: boolean; free?: boolean }): Pt[] =>
  d.insert ? [...arr.slice(0, d.idx + 1), d.p, ...arr.slice(d.idx + 1)] : d.sq && !d.free ? rectMove(arr, d.idx, d.p) : arr.map((q, i) => (i === d.idx ? d.p : q));

/** has a picture of a sheet lost its content (the graphics memory was reset)? A sheet's picture is never see-through */
export function bitmapLost(b: ImageBitmap | null): boolean {
  if (!b) return false;
  try {
    const x = new OffscreenCanvas(4, 4).getContext('2d', { willReadFrequently: true })!;
    x.drawImage(b, 0, 0, 4, 4);
    return !x.getImageData(1, 1, 1, 1).data[3];
  } catch { return true; }
}
