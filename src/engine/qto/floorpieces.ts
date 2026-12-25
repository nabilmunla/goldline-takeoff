// v0.26 the tiles / slabs of a floor of the take-off: which floors take them, the floor less what is not this finish, the count of each
// outline and of all of them (Repeat and Times). Worked out when asked for (the panel, the drawing, Excel, the BOQ's wastage
// column), not while the model is built; kept per outline until something of it changes.
import { centroid, pointInPoly, polyInside, polysOverlap, type Pt } from './geometry';
import { scaleAt, type QtoModel, type Shape, type TItem } from './model';
import { LAY0, countPieces, frameOf, ringWithHoles, rowShift, tallRows, type Lay, type PieceCount, type PiecesInput } from './pieces';

type M = Pick<QtoModel, 'pages' | 'regions' | 'itemById' | 'shapesByItem' | 'fin' | 'qty'>;

/** a floor that can be laid in pieces: a room's floor finish, an additional floor finish that is drawn, a plain area */
export function takesPieces(m: Pick<QtoModel, 'fin'>, it: TItem): boolean {
  if (it.kind === 'room') return true;
  if (it.kind !== 'area' || it.sk) return false;
  if (!it.rk) return true;
  const p = m.fin.partById.get(it.id);
  return it.rk === 'link' || (!!p && p.rk === 'add' && p.cat === 'floor' && !p.full && !p.ak);
}

const flat = (pts: Pt[]): number[] => pts.flatMap((p) => [p[0], p[1]]);
/** the cut-outs that count (as shapeQty takes them off) */
function holesOf(s: Shape): Pt[][] {
  const good: Pt[][] = [];
  for (const h of s.holes) if (polyInside(h, s.flat) && !good.some((g) => polysOverlap(h, g))) good.push(h);
  return good;
}
/** what lies in the floor and is not it: its cut-outs, and in a room the floors deducted from it that are drawn on its sheet */
function notFloor(m: M, it: TItem, s: Shape): Pt[][] {
  const good = holesOf(s);
  if (it.kind === 'room') for (const p of m.fin.partsByRoom.get(it.id) ?? []) {
    if (!p.ded || p.cat !== 'floor' || p.ak || p.rk === 'ceil') continue;
    for (const x of m.shapesByItem.get(p.id) ?? []) if (x.k === 'poly' && x.dwg === s.dwg && x.pg === s.pg) good.push(ringWithHoles(x.flat, holesOf(x)));
  }
  return good;
}

/** the way a piece lies in a corner so that it is on the floor: '+' or '-' along each of its sides */
export function towards(corner: Pt, deg: number, outline: Pt[], minus: Pt[][]): string {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]), e = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1e-3;
  const on = (su: number, sv: number) => [[1, 1], [1, 0.3], [0.3, 1]].filter(([ku, kv]) => { const p: Pt = [corner[0] + e * (su * ku * c - sv * kv * s), corner[1] + e * (su * ku * s + sv * kv * c)]; return pointInPoly(p, outline) && !minus.some((h) => pointInPoly(p, h)); }).length;
  let best = '++', n = -1;
  for (const [su, sv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    // (in a corner that sticks into the floor three of the four are floor: the one across from the wall)
    const k = on(su, sv) * 4 - on(-su, -sv);
    if (k > n) { n = k; best = (su > 0 ? '+' : '-') + (sv > 0 ? '+' : '-'); }
  }
  return best;
}

export interface OutlinePieces { shape: Shape; input: PiecesInput; n: PieceCount | 'many' | null }
const kept = new WeakMap<Pt[], { key: string; out: OutlinePieces }>();
/** an outline's floor, scale and first piece, and its count; null: no scale here, or nothing to lay */
export function outlinePieces(m: M, it: TItem, s: Shape, lay?: Lay): OutlinePieces | null {
  const set = it.tl;
  if (s.k !== 'poly' || !set?.size || set.j === null) return null;
  const at = scaleAt(m, s.dwg, s.pg, centroid(s.flat));
  if (!at.sc) return null;
  const minus = notFloor(m, it, s), l = lay ?? s.tlp ?? { ...LAY0, at: towards(s.flat[0], 0, s.flat, minus) };
  const input: PiecesInput = { outline: flat(s.flat), minus: minus.map(flat), sx: at.sc, sy: at.sc * at.ry, w: set.size.w, h: set.size.h, j: set.j, stagger: set.stagger, lay: l };
  const key = JSON.stringify([input.minus, input.sx, input.sy, input.w, input.h, input.j, input.stagger, l]), old = kept.get(s.flat);
  if (old && old.key === key && old.out.shape === s) return old.out;
  const out = { shape: s, input, n: old && old.key === key ? old.out.n : countPieces(input) };
  if (!lay) kept.set(s.flat, { key, out });
  return out;
}

export interface FloorPieces {
  /** 'ok', or what is missing: the size, the joint, an outline, the sheet's scale; 'many': too many to work out */
  state: 'ok' | 'size' | 'joint' | 'outline' | 'scale' | 'many';
  outlines: OutlinePieces[];
  /** one of it (its outlines, each with its Repeat): what Times multiplies */
  full: number; cut: number; parts: number; pieces: number;
  /** pieces if every cut takes a new one, and with offcuts used again: `pieces` is the one chosen */
  each: number; opt: number;
  area: number; laid: number; buy: number;
  /** thrown away ÷ laid, of the one chosen */
  waste: number;
  thin: number; short: number; narrow: number;
  /** optimized and no piece turned half round; pairs with less than 3 mm for the saw */
  noTurn: number; tight: number;
  /** with every strip under 20 mm a piece, of the way chosen: said, not counted */
  withStrips: { pieces: number; waste: number };
  times: number;
  /** the m² of the finish the take-off shows (before Times), when it is not the floor counted over */
  differs: number | null;
}

/** the pieces of a floor; null: it does not count them. `lay`: an outline's pieces put elsewhere, not saved yet */
export function floorPieces(m: M, ti: string, lay?: { shape: string; lay: Lay }): FloorPieces | null {
  const it = m.itemById.get(ti);
  if (!it?.tl?.on || !takesPieces(m, it)) return null;
  const r: FloorPieces = { state: 'ok', outlines: [], full: 0, cut: 0, parts: 0, pieces: 0, each: 0, opt: 0, area: 0, laid: 0, buy: 0, waste: 0, thin: 0, short: 0, narrow: 0, noTurn: 0, tight: 0, withStrips: { pieces: 0, waste: 0 }, times: timesOf(m, it), differs: null };
  if (!it.tl.size) return { ...r, state: 'size' };
  if (it.tl.j === null) return { ...r, state: 'joint' };
  const polys = (m.shapesByItem.get(ti) ?? []).filter((s) => s.k === 'poly');
  if (!polys.length) return { ...r, state: 'outline' };
  let laidAll = 0;
  for (const s of polys) {
    const o = outlinePieces(m, it, s, lay?.shape === s.id ? lay.lay : undefined);
    if (!o) { r.state = 'scale'; continue; }
    r.outlines.push(o);
    if (o.n === 'many') { r.state = 'many'; continue; }
    if (!o.n) continue;
    const n = o.n, k = s.m;
    r.full += n.full * k; r.cut += n.cut * k; r.parts += n.parts * k; r.each += n.pieces * k; r.opt += n.opt * k;
    r.area += n.area * k; r.laid += n.laid * k; r.thin += n.thin * k; r.short += n.short * k; r.narrow += n.narrow * k; r.noTurn += n.optNoTurn * k; r.tight += n.tight * k; r.withStrips.pieces += (it.tl.opt ? n.withStrips.opt : n.withStrips.pieces) * k; laidAll += n.withStrips.laid * k;
  }
  if (r.state !== 'ok') return r;
  r.pieces = it.tl.opt ? r.opt : r.each;
  r.buy = (r.pieces * it.tl.size.w * it.tl.size.h) / 1e6;
  r.waste = r.laid > 0 ? Math.max(0, (r.buy - r.laid) / r.laid) : 0;
  r.withStrips.waste = laidAll > 0 ? Math.max(0, (r.withStrips.pieces * it.tl.size.w * it.tl.size.h) / 1e6 / laidAll - 1) : 0;
  const shown = finishArea(m, it);
  if (shown !== null && Math.abs(shown - r.area) > Math.max(0.01, shown * 0.001)) r.differs = shown;
  return r;
}
function timesOf(m: M, it: TItem): number {
  if (it.kind === 'room') return m.fin.roomById.get(it.id)?.times ?? 1;
  const p = m.fin.partById.get(it.id);
  return p && p.rk === 'add' ? m.fin.roomById.get(p.room)?.times ?? 1 : it.x;
}
/** the m² of the finish, before Times */
function finishArea(m: M, it: TItem): number | null {
  const n = timesOf(m, it) || 1;
  if (it.kind === 'room') { const f = m.fin.qty.get(it.id)?.byKey.get('floor'); return f ? f.raw / n : null; }
  const p = m.fin.partById.get(it.id);
  if (p && p.rk === 'add') { const f = m.fin.qty.get(p.room)?.byKey.get(it.id); return f ? f.raw / n : null; }
  const q = m.qty.get(it.id);
  return q && !q.unscaled ? q.area / n / (1 + it.waste / 100) : null;
}

/** thrown away ÷ laid of all these floors together (a BOQ line of several); null: none of them counts pieces */
export function wasteOf(m: M, tis: Iterable<string>): number | null {
  let buy = 0, laid = 0;
  for (const ti of tis) { const f = floorPieces(m, ti); if (f?.state === 'ok') { buy += f.buy * f.times; laid += f.laid * f.times; } }
  return laid > 0 ? Math.max(0, (buy - laid) / laid) : null;
}
export const wasteText = (w: number): string => (w * 100).toFixed(1) + ' %';

// ---- where they lie (sheet points, like the outline)
const metres = (p: Pt, q: Pick<PiecesInput, 'sx' | 'sy'>): Pt => [p[0] * q.sx, p[1] * q.sy];
const ringOf = (a: number[]): Pt[] => { const o: Pt[] = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i], a[i + 1]]); return o; };
const into = (c: Pt, deg: number, q: PiecesInput) => towards(metres(c, q), deg, ringOf(q.outline).map((p) => metres(p, q)), q.minus.map((h) => ringOf(h).map((p) => metres(p, q))));
/** a full piece starts in this corner (null = the outline's first), towards the floor */
export function layAtCorner(q: PiecesInput, corner: Pt | null, deg: number): Lay {
  const c: Pt = corner ?? [q.outline[0], q.outline[1]];
  return { dx: c[0] - q.outline[0], dy: c[1] - q.outline[1], at: into(c, deg, q), deg };
}
/** the middle of a piece ('c') or of a joint ('j') in the middle of the floor, measured along the piece's sides */
export function layInMiddle(q: PiecesInput, k: 'c' | 'j', deg: number): Lay {
  const f = frameOf({ ...q, lay: { dx: 0, dy: 0, at: '++', deg } }), l = ringOf(q.outline).map((p) => f.to(p[0], p[1])), us = l.map((p) => p[0]), vs = l.map((p) => p[1]);
  const m = f.back((Math.min(...us) + Math.max(...us)) / 2, (Math.min(...vs) + Math.max(...vs)) / 2);
  return { dx: m[0] - q.outline[0], dy: m[1] - q.outline[1], at: k + k, deg };
}
/** the first side of the piece runs along this edge, a full one at the end nearer to `near`; along it already: a quarter turn */
export function layAlongEdge(q: PiecesInput, a: Pt, b: Pt, near: Pt, now: Lay | undefined): Lay {
  const A = metres(a, q), B = metres(b, q), round = (d: number) => Math.round(d * 1e6) / 1e6;
  const deg = round(((Math.atan2(B[1] - A[1], B[0] - A[0]) * 180) / Math.PI + 360) % 180), was = now ? round((now.deg + 360) % 180) : null;
  const d2 = (p: Pt) => (p[0] - near[0]) ** 2 + (p[1] - near[1]) ** 2;
  return layAtCorner(q, d2(a) <= d2(b) ? a : b, was !== null && Math.abs(was - deg) < 1e-4 ? round((deg + 90) % 180) : deg);
}
const corners = new WeakMap<PiecesInput, { deg: number; l: [Pt, string][] }>();
/** the corners of a floor and which way it lies from each; once per drag */
function cornersOf(q: PiecesInput, deg: number): [Pt, string][] {
  let c = corners.get(q);
  if (!c || c.deg !== deg) corners.set(q, (c = { deg, l: [q.outline, ...q.minus].flatMap(ringOf).slice(0, 400).map((p): [Pt, string] => [p, into(p, deg, q)]) }));
  return c.l;
}
/** dragged by `d`; `stick` (sheet points): a side of a piece within it of a corner of the floor goes there, each direction by itself */
export function layMoved(q: PiecesInput, from: Lay, d: Pt, stick: number): Lay {
  const lay = { ...from, dx: from.dx + d[0], dy: from.dy + d[1] };
  if (!stick) return lay;
  const f = frameOf({ ...q, lay }), lim = stick * Math.sqrt(q.sx * q.sy);
  const best: [number, number] = [Infinity, Infinity];
  // (the side of the piece that is on the floor there: it starts at a wall before the floor, ends at one behind it)
  for (const [p, way] of cornersOf(q, from.deg)) {
    const l = f.to(p[0], p[1]);
    // (staggered: where the pieces of the row at this corner start)
    const tall = tallRows(q), row = tall ? Math.floor((l[0] - f.u0) / f.mu + (way[0] === '-' ? -0.5 : 0.5)) : Math.floor((l[1] - f.v0) / f.mv + (way[1] === '-' ? -0.5 : 0.5)), by = rowShift(q.stagger, row);
    for (const [k, x, first, mod, size] of [[0, l[0], f.u0 + (tall ? 0 : by * f.mu), f.mu, f.W], [1, l[1], f.v0 + (tall ? by * f.mv : 0), f.mv, f.H]] as const) {
      const off = x - first - (way[k] === '-' ? size : 0), e = off - Math.round(off / mod) * mod;
      if (Math.abs(e) < Math.abs(best[k])) best[k] = e;
    }
  }
  // (never more than a sixth of the piece: zoomed out it would stick wherever it goes)
  const e = best.map((x, k) => (Math.abs(x) <= Math.min(lim, (k ? f.H : f.W) / 6) ? x : 0)), o = f.back(0, 0), t = f.back(e[0], e[1]);
  return { ...lay, dx: lay.dx + t[0] - o[0], dy: lay.dy + t[1] - o[1] };
}
/** how an outline's pieces were placed, for the panel */
export function layKind(q: PiecesInput, lay: Lay | undefined): 'first' | 'c' | 'j' | 'hand' {
  if (!lay) return 'first';
  const same = (l: Lay) => Math.abs(l.dx - lay.dx) < 0.01 && Math.abs(l.dy - lay.dy) < 0.01 && l.at === lay.at;
  return same(layAtCorner(q, null, lay.deg)) ? 'first' : same(layInMiddle(q, 'c', lay.deg)) ? 'c' : same(layInMiddle(q, 'j', lay.deg)) ? 'j' : 'hand';
}
