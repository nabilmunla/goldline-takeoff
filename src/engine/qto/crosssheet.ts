// v0.24 (item 1) a room's ceiling, bulkhead or shadow gap drawn on another sheet (the ceiling plan) than its outline.
//
// - The shape stays where it was drawn, with `xo` = the outline SHAPE it was drawn for (an id, so it survives a split, a
//   revision and a move of the outline). It is measured there, at that sheet's own scale. Never through a matrix.
// - To compare it with the room (what is over which wall, inside or outside, the gap all round) it is looked at in the
//   outline's page, through the pair's stored alignment (model.ts OverAlign, oa:). No alignment stored: its area counts,
//   the walls keep the room's main level, the room is flagged (`ceilElsewhere`). Never from a guess.
// - A ceiling on another sheet WITHOUT `xo` was drawn before 0.24: it counts exactly as it did then, alignment or not.
//   "Put in place" writes `xo`; opening an old job changes no total.
//
// The matrix takes a point of the OVER page to THIS page; the pair's key is "this|over". Points are the page as you see it.
//
// These are called while the model is being built (rooms.ts, inside buildFinishes): they read PlaceModel only, never m.fin.
import { bbox, type Pt } from './geometry';
import { overAlignId, type OverAlign, type QtoModel, type Shape } from './model';
import type { Op } from '../types';

export type PlaceModel = Pick<QtoModel, 'itemById' | 'shapesByItem' | 'overAligns' | 'pages'>;
export interface PageRef { dwg: string; pg: number }
/** [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f (as SheetCanvas' Mat6) */
export type Matrix = OverAlign['m'];

/**
 * Where a room's part stands against its room:
 * 'here'     on a sheet with an outline of its room: nothing to do, as always;
 * 'placed'   on another sheet, and toOutline brings it into the outline's page;
 * 'unplaced' on another sheet, its outline known, no alignment stored for the two sheets: "Put in place" is offered;
 * 'old'      on another sheet, no `xo` (drawn before 0.24): counts as it did, "Put in place" is offered;
 * 'lost'     its `xo` is gone and the room has no outline or several: it must be told which one.
 */
export type Place = 'here' | 'placed' | 'unplaced' | 'old' | 'lost';
/** (anything that is not a room's own part - a linked take-off, a plain one, an outline - is 'here': it counts by itself) */
export function placeOf(m: PlaceModel, shape: Shape): Place {
  return standing(m, shape).place;
}

const samePage = (a: PageRef, b: PageRef) => a.dwg === b.dwg && a.pg === b.pg;
const outlinesOf = (m: PlaceModel, room: string) => (m.shapesByItem.get(room) ?? []).filter((o) => o.k === 'poly');

function standing(m: PlaceModel, shape: Shape): { place: Place; outline?: Shape; mat?: Matrix } {
  const it = m.itemById.get(shape.ti);
  if (!it?.rm || (it.rk !== 'add' && it.rk !== 'ceil')) return { place: 'here' };
  const outs = outlinesOf(m, it.rm);
  if (outs.some((o) => samePage(o, shape))) return { place: 'here' };
  if (!shape.xo) return { place: 'old' };
  const outline = outs.find((o) => o.id === shape.xo) ?? (outs.length === 1 ? outs[0] : undefined);
  if (!outline) return { place: 'lost' };
  const mat = alignBetween(m, outline, shape);
  return mat ? { place: 'placed', outline, mat } : { place: 'unplaced', outline };
}

/**
 * A part on another sheet, as if it had been drawn on its outline's: the outline it belongs to; `ring`, its fine polyline in
 * the outline's page; `on`, a copy of the shape with every point, cut-out and box there (same id), for coverOn, outsideRoom
 * and the rest to take as they take any shape. Compared only: a quantity taken from `on` is wrong (another scale).
 * null unless placeOf is 'placed'.
 * The outline: `xo`; when that shape is gone (or no longer this room's), the room's only outline. The alignment: the pair whose
 * THIS is the outline's sheet, else the inverse of the other pair.
 */
export function toOutline(m: PlaceModel, shape: Shape): { outline: Shape; ring: Pt[]; on: Shape } | null {
  const { outline, mat } = standing(m, shape);
  if (!outline || !mat) return null;
  const on = carried(shape, mat, outline);
  return { outline, ring: on.flat, on };
}

/** a shape as it lies on another sheet: every point through the matrix, the same id. Seen and compared only, never measured */
export function carried(shape: Shape, mat: Matrix, to: PageRef): Shape {
  const at = (p: Pt) => through(mat, p);
  const ring = shape.flat.map(at);
  // an arc stays the same arc when the sheet is only moved, turned and scaled (mirrored: it bends the other way)
  const [a, b, c, d] = mat, size = Math.hypot(a, b);
  const turned = a * d - b * c > 0;
  const even = Math.abs(Math.hypot(c, d) - size) <= size * 1e-3 && Math.abs(a * c + b * d) <= size * size * 1e-3;
  return {
    ...shape, dwg: to.dwg, pg: to.pg, flat: ring, box: ring.length ? bbox(ring) : shape.box, holes: shape.holes.map((h) => h.map(at)),
    ...(even || !shape.b.some((x) => x) ? { pts: shape.pts.map(at), b: turned ? shape.b : shape.b.map((x) => -x) } : { pts: ring, b: [], sg: [] }),
  };
}

export const through = (m: Matrix, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
/** the way back; null: not a matrix one can go back through */
export function inverse(m: Matrix): Matrix | null {
  const [a, b, c, d, e, f] = m, det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** the stored alignment from one page to another, whichever way round the pair was saved (this pair first, else the inverse of
 *  the other); null = none stored */
export function alignBetween(m: Pick<QtoModel, 'overAligns'>, to: PageRef, from: PageRef): Matrix | null {
  const own = m.overAligns.get(pairOf(to, from))?.m;
  if (own && inverse(own)) return own;
  const other = m.overAligns.get(pairOf(from, to))?.m;
  return other ? inverse(other) : null;
}
/** the pair of two sheets as it is kept: "this|over" */
export const pairOf = (to: PageRef, from: PageRef) => `${to.dwg}.${to.pg}|${from.dwg}.${from.pg}`;

/** store where the sheet `from` lies on the sheet `to` (from's points -> to's). When the pair is kept the other way round as
 *  well, that one is written too: two answers for one pair of sheets would put a ceiling in two places. */
export function alignOps(m: Pick<QtoModel, 'overAligns'>, to: PageRef, from: PageRef, mat: Matrix): Op[] {
  const back = inverse(mat);
  if (!back) return [];
  const write = (pair: string, x: Matrix): Op[] => {
    const id = overAlignId(pair);
    return [[id, 'p', pair], [id, 'm', JSON.stringify(x.map((v) => Math.round(v * 1e6) / 1e6))], [id, 'del', null]];
  };
  return [...write(pairOf(to, from), mat), ...(m.overAligns.has(pairOf(from, to)) ? write(pairOf(from, to), back) : [])];
}

/** does a ceiling drawn on another sheet count as the whole room: within 2 % of it or 0.1 m², larger or smaller (m², one
 *  room). For shapes with `xo` only: on one sheet the drawn area is taken as it is, as before. */
export function nearlyWhole(area: number, room: number): boolean {
  return room > 0 && Math.abs(area - room) <= Math.max(room * 0.02, 0.1) + 1e-9;
}

/** the outline of a room from another sheet, to be drawn dashed on this page. sure: through a stored alignment; false: from
 *  guessAlign, so ask "Does the dashed outline sit on the room?" before anything is drawn on it */
export interface Ghost { room: string; outline: string; ring: Pt[]; sure: boolean }
/**
 * The ghosts on a page: every outline on the sheets with a stored alignment to it (all sure). `pick`: the room being worked on;
 * its outlines come too when their sheet has no alignment yet but guessAlign has an answer (sure: false). No answer: no ghost,
 * it has to be put in place first. Rooms with an outline on this page have no ghost here.
 */
export function ghostsOn(m: PlaceModel, dwg: string, pg: number, pick?: string): Ghost[] {
  const here: PageRef = { dwg, pg };
  const out: Ghost[] = [];
  const mats = new Map<string, Matrix | null>();
  const cached = (key: string, f: () => Matrix | null) => { if (!mats.has(key)) mats.set(key, f()); return mats.get(key)!; };
  for (const it of m.itemById.values()) {
    if (it.kind !== 'room') continue;
    const outs = outlinesOf(m, it.id);
    if (outs.some((o) => samePage(o, here))) continue;
    for (const o of outs) {
      const key = pairOf(here, o);
      const stored = cached(key, () => alignBetween(m, here, o));
      const mat = stored ?? (pick === it.id ? cached('?' + key, () => guessAlign(m, here, o)) : null);
      if (mat) out.push({ room: it.id, outline: o.id, ring: o.flat.map((p) => through(mat, p)), sure: !!stored });
    }
  }
  return out;
}

/** what a part of this room drawn on this page gets as `xo`: the outline picked (a ghost's), else the room's only one. null:
 *  nothing to write - the room has an outline on this page, or none at all, or several and none picked (ask which) */
export function xoFor(m: PlaceModel, roomId: string, at: PageRef, outline?: string): string | null {
  const outs = outlinesOf(m, roomId);
  if (outs.some((o) => samePage(o, at))) return null;
  return (outline ? outs.find((o) => o.id === outline) : outs.length === 1 ? outs[0] : undefined)?.id ?? null;
}

/** a room's own parts drawn on other sheets than its outline, with where each stands - for "on A-201", "Put in place", and
 *  the question before a room or a sheet is deleted */
export function partsElsewhere(m: PlaceModel & Pick<QtoModel, 'roomParts'>, roomId: string): { part: string; shape: Shape; place: Exclude<Place, 'here'> }[] {
  const out: { part: string; shape: Shape; place: Exclude<Place, 'here'> }[] = [];
  for (const part of m.roomParts.get(roomId) ?? []) for (const shape of m.shapesByItem.get(part) ?? []) {
    const place = placeOf(m, shape);
    if (place !== 'here') out.push({ part, shape, place });
  }
  return out;
}

/**
 * "Put in place" for a room's parts drawn on other sheets: `xo` on those that have none, or one that is lost. Which outline:
 * `outline` when given (a room with several must be asked), else the room's only one; no answer: nothing is written.
 */
export function placeOps(m: PlaceModel & Pick<QtoModel, 'roomParts'>, roomId: string, outline?: string): Op[] {
  const outs = outlinesOf(m, roomId);
  const o = outline ? outs.find((x) => x.id === outline) : outs.length === 1 ? outs[0] : undefined;
  if (!o) return [];
  return partsElsewhere(m, roomId).filter((x) => x.place === 'old' || x.place === 'lost').map((x) => [x.shape.id, 'xo', o.id] as Op);
}

/** a first guess for two sheets of the same paper size and the same scale (both known): one lies on the other as it is. null: not
 *  the same, or not known. Shown to a person to say yes to (the yes stores it, oa:); never used for a quantity. (The paper
 *  is known from the day the sheet's scale was set.) */
export function guessAlign(m: Pick<QtoModel, 'pages'>, to: PageRef, from: PageRef): Matrix | null {
  const a = m.pages.get(`${to.dwg}.${to.pg}`), b = m.pages.get(`${from.dwg}.${from.pg}`);
  if (!a?.sc || !b?.sc || !a.w || !a.h || !b.w || !b.h) return null;
  const like = (x: number, y: number) => Math.abs(x - y) <= Math.max(x, y) * 1e-3;
  return like(a.sc, b.sc) && like(a.scy ?? a.sc, b.scy ?? b.sc) && Math.abs(a.w - b.w) <= 1 && Math.abs(a.h - b.h) <= 1 ? [1, 0, 0, 1, 0, 0] : null;
}
