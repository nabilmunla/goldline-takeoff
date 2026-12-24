// 0.24.0 where the names on the drawing go.
import { bbox, centroid, pointInPoly, segDist, signedArea, type Pt } from '../../engine/qto/geometry';
import { label } from './canvasDraw';

/** a point well inside a ring to write its name at: its middle, or - an L, a U - the middle of its roomiest part, where a
 *  name (wider than high) has most room around it */
const middles = new WeakMap<Pt[], Pt>();
export function insidePoint(ring: Pt[]): Pt {
  let p = middles.get(ring);
  if (!p) middles.set(ring, (p = findMiddle(ring)));
  return p;
}
function findMiddle(ring: Pt[]): Pt {
  const c = centroid(ring), b = bbox(ring), w = b.x1 - b.x0, h = b.y1 - b.y0;
  if (ring.length < 5 || (pointInPoly(c, ring) && Math.abs(signedArea(ring)) > 0.75 * w * h)) return c;
  const flat = (p: Pt): Pt => [p[0] / 3, p[1]], r = ring.map(flat), n = r.length;
  let best = c, score = 0;
  for (let i = 1; i < 16; i++) for (let k = 1; k < 16; k++) {
    const p: Pt = [b.x0 + (w * i) / 16, b.y0 + (h * k) / 16];
    if (!pointInPoly(p, ring)) continue;
    const q = flat(p);
    let d = Infinity;
    for (let j = 0; j < n && d > score; j++) d = Math.min(d, segDist(q, r[j], r[(j + 1) % n]).d);
    if (d > score) { score = d; best = p; }
  }
  return best;
}

/** a name (or a number) to be put on the drawing */
export interface NameIn {
  id: string;
  /** the room / area it belongs in (page points); null: it stands at `at` or not at all */
  ring: Pt[] | null;
  at: Pt;
  /** what to write, the best first: a shorter one is taken when the longer has no place. Lines under each other */
  texts: string[][];
  color: string;
}
/** where it went: `text` the index in texts, -1: no place for any - a dot in its colour, the name under the pointer */
export interface NameAt { at: Pt; text: number }
export interface NameView {
  /** page -> screen without the shift (a, b, c, d), so a sheet that is only moved keeps its places */
  m: readonly [number, number, number, number];
  /** the size of the text (Display) */
  k: number;
  width: (text: string) => number;
}
export const LINE_H = 20, LINE_STEP = 22;
const PAD = 2, DOT = 5;

/** no name over another: each in its room - its middle, else another place in it - or, where the room is too small for it, over
 *  its middle while that is free; a shorter text; at last a dot. Small rooms choose first (they have the least choice). */
export function placeNames(list: readonly NameIn[], v: NameView): Map<string, NameAt> {
  const out = new Map<string, NameAt>();
  const [a, b, c, d] = v.m, to = (p: Pt): Pt => [a * p[0] + c * p[1], b * p[0] + d * p[1]];
  type R = { x0: number; y0: number; x1: number; y1: number };
  const CX = 90, CY = 44, cells = new Map<number, R[]>();
  const each = (r: R, f: (key: number) => boolean) => { for (let i = Math.floor(r.x0 / CX); i <= Math.floor(r.x1 / CX); i++) for (let j = Math.floor(r.y0 / CY); j <= Math.floor(r.y1 / CY); j++) if (f(i * 100003 + j)) return true; return false; };
  const free = (r: R) => !each(r, (key) => !!cells.get(key)?.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0));
  const take = (r: R) => { each(r, (key) => { const l = cells.get(key); if (l) l.push(r); else cells.set(key, [r]); return false; }); };
  const drop = (r: R) => { each(r, (key) => { const l = cells.get(key)!; l.splice(l.indexOf(r), 1); return false; }); };
  const box = (q: Pt, w: number, lines: number): R => ({ x0: q[0] - w / 2 - PAD, x1: q[0] + w / 2 + PAD, y0: q[1] - (LINE_H / 2) * v.k - PAD, y1: q[1] + (LINE_H / 2 + LINE_STEP * (lines - 1)) * v.k + PAD });
  const all = list.map((n) => {
    const ring = n.ring?.map(to) ?? null, bb = ring ? bbox(ring) : null;
    return { n, ring, bb, size: bb ? (bb.x1 - bb.x0) * (bb.y1 - bb.y0) : 0, sizes: n.texts.map((t) => ({ w: (t.length > 1 ? Math.max(...t.map(v.width)) : v.width(t[0])) + 10 * v.k, l: t.length })) };
  }).sort((p, q) => p.size - q.size);
  const put = (x: (typeof all)[number], q: Pt, at: Pt, t: number) => { const r = box(q, x.sizes[t].w, x.sizes[t].l); if (!free(r)) return false; take(r); out.set(x.n.id, { at, text: t }); return true; };
  const rest: typeof all = [];
  for (const x of all) {
    const { ring, bb } = x;
    let done = false;
    for (let t = 0; ring && bb && t < x.sizes.length && !done; t++) {
      const { w, l } = x.sizes[t], h = (LINE_H + LINE_STEP * (l - 1)) * v.k, W = bb.x1 - bb.x0, H = bb.y1 - bb.y0;
      if (w > W || h > H) continue;
      const inside = (q: Pt) => { const r = box(q, w, l); return [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1], [q[0], r.y0], [q[0], r.y1]].every((p) => pointInPoly(p as Pt, ring)); };
      const mid = to(x.n.at);
      if (inside(mid)) done = put(x, mid, x.n.at, t);
      // (another place in the room, the nearest to its middle first)
      const others: { q: Pt; p: Pt; d: number }[] = [];
      if (!done) {
        const o = bbox(x.n.ring!), G = 9;
        for (let i = 1; i < G; i++) for (let j = 1; j < G; j++) { const p: Pt = [o.x0 + ((o.x1 - o.x0) * i) / G, o.y0 + ((o.y1 - o.y0) * j) / G], q = to(p); others.push({ q, p, d: Math.hypot(q[0] - mid[0], q[1] - mid[1]) }); }
        others.sort((p, q) => p.d - q.d);
      }
      for (const e of others) if (inside(e.q) && put(x, e.q, e.p, t)) { done = true; break; }
    }
    if (!done) rest.push(x);
  }
  // no room for it in its own room: over its middle, the larger rooms first - not over the middle of another such room, whose
  // dot would be under it
  const dots = rest.map((x) => { const q = to(x.n.at); return { x, r: { x0: q[0] - DOT - PAD, x1: q[0] + DOT + PAD, y0: q[1] - DOT - PAD, y1: q[1] + DOT + PAD } }; });
  const mine = new Map(dots.map((e) => [e.x, e.r]));
  for (const e of dots) take(e.r);
  for (const x of rest.reverse()) {
    const q = to(x.n.at), own = mine.get(x)!;
    drop(own);
    if (x.sizes.some((_, t) => put(x, q, x.n.at, t))) continue;
    take(own);
    out.set(x.n.id, { at: x.n.at, text: -1 });
  }
  return out;
}

let ruler: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();
/** how wide `label` writes it at size 1 */
const textWidth = (text: string): number => {
  let w = widths.get(text);
  if (w === undefined) {
    if (!ruler) { ruler = new OffscreenCanvas(8, 8).getContext('2d')!; }
    ruler.font = '600 11.5px Inter Variable, Segoe UI, sans-serif';
    if (widths.size > 20000) widths.clear();
    widths.set(text, (w = ruler.measureText(text).width));
  }
  return w;
};
if (typeof document !== 'undefined') document.fonts?.addEventListener?.('loadingdone', () => widths.clear());

/** the places kept while nothing but the position of the sheet changes; `from`: what the names are made of */
export function nameKeeper() {
  let from: unknown[] = [], key = '', list: NameIn[] = [], at = new Map<string, NameAt>();
  return (now: unknown[], make: () => NameIn[], m: NameView['m'], k: number): { list: readonly NameIn[]; at: ReadonlyMap<string, NameAt> } => {
    const fresh = now.length !== from.length || now.some((x, i) => x !== from[i]);
    if (fresh) { from = now; list = make(); }
    const nk = m.map((x) => x.toFixed(5)).join() + '|' + k;
    if (fresh || nk !== key) { key = nk; at = placeNames(list, { m, k, width: (t) => textWidth(t) * k }); }
    return { list, at };
  };
}

/** the names of what has no take-off here (rooms of other sheets, rooms that lack something), at their places */
export function drawName(ctx: CanvasRenderingContext2D, n: NameIn, p: NameAt | undefined, x: number, y: number) {
  if (!p || p.text < 0) dot(ctx, x, y, n.color);
  else label(ctx, n.texts[p.text][0], x, y, n.color, 'center');
}
export function dot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(x, y, DOT, 0, Math.PI * 2);
  ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
}
