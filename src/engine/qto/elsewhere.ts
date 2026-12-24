// 0.24.0 (item 1: "False ceiling to be possible to calculate on another sheet (RCP plan for example) ... still belonging to the
// same Room item"): the steps of drawing a room's ceiling, bulkheads and shadow gaps on another sheet than its outline. What the
// window (ui/takeoff/RoomElsewhere.tsx) asks and lays over; what counts is worked out in crosssheet.ts and rooms.ts.
import { bbox, pointInPoly, type Box, type Pt } from './geometry';
import { pageKey, scaleAt, type QtoModel, type Shape } from './model';
import { alignBetween, alignOps, carried, ghostsOn, guessAlign, partsElsewhere, through, xoFor, type Ghost, type Matrix, type PageRef } from './crosssheet';
import { gapOnOther } from './rooms';
import type { Op } from '../types';

export const onPage = (s: PageRef, at: PageRef) => s.dwg === at.dwg && s.pg === at.pg;
/** the outlines a room has, on whatever sheet */
export const outlinesOfRoom = (m: Pick<QtoModel, 'shapesByItem'>, room: string): Shape[] => (m.shapesByItem.get(room) ?? []).filter((s) => s.k === 'poly');

/** a room's part that may be drawn on another sheet than its outline: its ceilings and its bulkheads. (Its walls and skirting run
 *  along its outline; a miscellaneous item belongs nowhere in particular.) */
export function goesElsewhere(m: Pick<QtoModel, 'fin'>, part: string | null | undefined): boolean {
  const p = part ? m.fin.partById.get(part) : undefined;
  return !!p && p.rk !== 'link' && p.cat === 'ceiling' && (!p.ak || p.ak === 'bh');
}
/** a room's part that counts as often as its outline: those, and its additional floor areas. A miscellaneous item is counted as drawn */
export const repeatsWithRoom = (m: Pick<QtoModel, 'fin'>, part: string): boolean => {
  const p = m.fin.partById.get(part);
  return goesElsewhere(m, part) || (!!p && p.rk === 'add' && p.cat === 'floor' && !p.ak);
};

/** the room's outlines as they lie on this sheet (their own ids, edges in the same order), through a stored alignment. []: it has one
 *  of its own here, or its sheets are not put in place over this one */
export function outlinesHere(m: QtoModel, room: string, at: PageRef): Shape[] {
  const outs = outlinesOfRoom(m, room);
  if (outs.some((o) => onPage(o, at))) return [];
  return outs.flatMap((o) => { const mat = alignBetween(m, at, o); return mat ? [carried(o, mat, at)] : []; });
}

/** what has to be asked before a room is drawn in on this sheet: the sheet its outline is on, not put in place over this one yet, and
 *  a first guess (null: none, it has to be laid by hand). null: nothing to ask */
export function toPlace(m: QtoModel, room: string, at: PageRef): { from: PageRef; outline: Shape; guess: Matrix | null } | null {
  const outs = outlinesOfRoom(m, room);
  if (!outs.length || outs.some((o) => onPage(o, at) || alignBetween(m, at, o))) return null;
  return { from: { dwg: outs[0].dwg, pg: outs[0].pg }, outline: outs[0], guess: guessAlign(m, at, outs[0]) };
}

/** the outline a shape drawn here is for: of several the one it lies in (its middle, else most of its corners), else the nearest -
 *  so a room of several outlines need not ask which. One outline, or none put in place: as xoFor */
export function outlineFor(m: QtoModel, room: string, at: PageRef, pts: Pt[]): string | null {
  const here = outlinesHere(m, room, at);
  if (here.length < 2 || !pts.length) return here[0]?.id ?? xoFor(m, room, at);
  return nearestTo(here, pts).id;
}
/** how often a ceiling, bulkhead or floor area drawn here counts: as often as the outline it is in - a repeated room repeats whole (0.24.0,
 *  review A11). The room's only outline, or as outlineFor; not known which: 1 */
export function repeatOf(m: QtoModel, part: string, at: PageRef, pts: Pt[]): number {
  const room = m.fin.partById.get(part)?.room;
  if (!room || !repeatsWithRoom(m, part)) return 1;
  const outs = outlinesOfRoom(m, room), here = outs.filter((o) => onPage(o, at));
  if (outs.length < 2 || !pts.length) return outs[0]?.m ?? 1;
  const xo = here.length ? nearestTo(here, pts).id : outlineFor(m, room, at, pts);
  return outs.find((o) => o.id === xo)?.m ?? 1;
}
function nearestTo(here: Shape[], pts: Pt[]): Shape {
  const n = pts.length, mid: Pt = [pts.reduce((t, p) => t + p[0], 0) / n, pts.reduce((t, p) => t + p[1], 0) / n];
  const rate = (o: Shape) => (pointInPoly(mid, o.flat) ? n : 0) + pts.filter((p) => pointInPoly(p, o.flat)).length;
  const far = (o: Shape) => Math.hypot((o.box.x0 + o.box.x1) / 2 - mid[0], (o.box.y0 + o.box.y1) / 2 - mid[1]);
  return [...here].sort((a, b) => rate(b) - rate(a) || far(a) - far(b))[0];
}

/** the other sheet laid here to start with: at the size the two scales give (a sheet with no scale: as it is), `ring` in the middle of `box` */
export function firstLay(m: QtoModel, at: PageRef, from: PageRef, ring: Pt[], box: Box): Matrix {
  const b = bbox(ring), mid: Pt = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const here = scaleAt(m, at.dwg, at.pg, undefined), there = scaleAt(m, from.dwg, from.pg, mid);
  const sx = here.sc && there.sc ? there.sc / here.sc : 1, sy = here.sc && there.sc ? (there.scy ?? there.sc) / (here.scy ?? here.sc) : 1;
  return [sx, 0, 0, sy, (box.x0 + box.x1) / 2 - sx * mid[0], (box.y0 + box.y1) / 2 - sy * mid[1]];
}
/** moved by a distance on this sheet */
export const movedLay = (m: Matrix, dx: number, dy: number): Matrix => [m[0], m[1], m[2], m[3], m[4] + dx, m[5] + dy];
/** turned a quarter to the right about a point of this sheet (y goes down) */
export const turnedLay = ([a, b, c, d, x, y]: Matrix, p: Pt): Matrix => [-b, a, -d, c, p[0] + p[1] - y, p[1] - p[0] + x];
/** laid so that `f` of the other sheet comes on `t` here; with a second pair also turned and sized by the two (null: two points on one spot) */
export function pointLay(m: Matrix, one: { f: Pt; t: Pt }, two?: { f: Pt; t: Pt }): Matrix | null {
  const p = through(m, one.f);
  if (!two) return movedLay(m, one.t[0] - p[0], one.t[1] - p[1]);
  // (turned and sized as a whole from how it lies: a separate up-down scale stays)
  const q = through(m, two.f);
  const ux = q[0] - p[0], uy = q[1] - p[1], vx = two.t[0] - one.t[0], vy = two.t[1] - one.t[1], n = ux * ux + uy * uy;
  if (n < 1 || vx * vx + vy * vy < 1) return null;
  const re = (vx * ux + vy * uy) / n, im = (vy * ux - vx * uy) / n;
  const spin = (x: number, y: number): Pt => [re * x - im * y, im * x + re * y];
  const e = spin(m[4] - p[0], m[5] - p[1]);
  return [...spin(m[0], m[1]), ...spin(m[2], m[3]), e[0] + one.t[0], e[1] + one.t[1]];
}
/** how much larger it lies here than the two scales say (0.04 = 4 %); null: one of them has no scale */
export function layOff(m: QtoModel, at: PageRef, from: PageRef, mat: Matrix, p: Pt): number | null {
  const here = scaleAt(m, at.dwg, at.pg, through(mat, p)), there = scaleAt(m, from.dwg, from.pg, p);
  if (!here.sc || !there.sc) return null;
  return Math.sqrt((Math.abs(mat[0] * mat[3] - mat[1] * mat[2]) * here.sc * (here.scy ?? here.sc)) / (there.sc * (there.scy ?? there.sc))) - 1;
}
/** the rooms of the other sheet as they lie with this matrix, while it is being laid (none of them sure) */
export function layGhosts(m: QtoModel, at: PageRef, from: PageRef, mat: Matrix, hidden?: ReadonlySet<string>): Ghost[] {
  return (m.shapesByPage.get(pageKey(from.dwg, from.pg)) ?? [])
    .filter((s) => s.k === 'poly' && m.itemById.get(s.ti)?.kind === 'room' && !hidden?.has(s.ti) && !outlinesOfRoom(m, s.ti).some((o) => onPage(o, at)))
    .map((s) => ({ room: s.ti, outline: s.id, ring: s.flat.map((p) => through(mat, p)), sure: false }));
}

/** the ceiling of the room that has its shadow gap along this edge of the outline already, on whatever sheet, or the other way round:
 *  the same gap counts once (rooms.ts gapOnOther). null: none */
export function gapAlong(m: QtoModel, s: Shape, seg: number): Shape | null {
  const it = m.itemById.get(s.ti), room = it?.kind === 'room' ? it.id : it?.rm ?? '';
  if (!m.fin.roomById.has(room) || !s.pts[seg]) return null;
  return gapOnOther(m, { id: room, parts: m.fin.partsByRoom.get(room) ?? [] }, s, s.pts[seg], s.pts[(seg + 1) % s.pts.length]);
}

/** the ghosts to show: of the room in hand, or of every room (`all`: the Room tool, What: ceilings, bulkheads, gaps). `ask`: the room whose
 *  guessed place is being asked about */
export function ghostsToShow(m: QtoModel, at: PageRef, o: { room: string | null; all: boolean; ask: string | null; hidden: ReadonlySet<string> }): Ghost[] {
  if (!o.all && !o.room && !o.ask) return [];
  return ghostsOn(m, at.dwg, at.pg, o.ask ?? undefined).filter((g) => g.room === o.room || g.room === o.ask || (o.all && !o.hidden.has(g.room)));
}

/** the ceilings and bulkheads of a room drawn on this sheet with no outline named (before 0.24), or one that is gone: named now, each the
 *  outline it lies in. []: there are none, or the two sheets are not put in place */
export function settleOps(m: QtoModel, room: string, at: PageRef): Op[] {
  if (!outlinesHere(m, room, at).length) return [];
  return partsElsewhere(m, room).filter((x) => onPage(x.shape, at) && (x.place === 'old' || x.place === 'lost') && goesElsewhere(m, x.part))
    .flatMap((x) => { const o = outlineFor(m, room, at, x.shape.flat); return o ? [[x.shape.id, 'xo', o] as Op] : []; });
}
/** the same for every other room with such ceilings here: what "Put them in place too" does */
export function settleAllOps(m: QtoModel, at: PageRef): { rooms: number; ops: Op[] } {
  const rooms = new Set<string>();
  for (const s of m.shapesByPage.get(pageKey(at.dwg, at.pg)) ?? []) { const rm = m.itemById.get(s.ti)?.rm; if (rm && goesElsewhere(m, s.ti)) rooms.add(rm); }
  const l = [...rooms].map((r) => settleOps(m, r, at)).filter((x) => x.length);
  return { rooms: l.length, ops: l.flat() };
}
/** the model as it is once the two sheets are laid over each other so (to ask it what follows; nothing is stored) */
export function laidOver(m: QtoModel, at: PageRef, from: PageRef, mat: Matrix): QtoModel {
  const pair = pageKey(at.dwg, at.pg) + '|' + pageKey(from.dwg, from.pg);
  return { ...m, overAligns: new Map(m.overAligns).set(pair, { id: '', pair, m: mat, lk: false, cr: null, tn: '' }) };
}
/** "Put in place": the two sheets laid over each other, for the whole team, and with them the ceilings this room has here already. One step */
export function putInPlaceOps(m: QtoModel, at: PageRef, from: PageRef, mat: Matrix, room: string): Op[] {
  const ops = alignOps(m, at, from, mat);
  return ops.length ? [...ops, ...settleOps(laidOver(m, at, from, mat), room, at)] : [];
}
