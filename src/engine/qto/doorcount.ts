// v0.16.1 doors that are not on a wall (concrete cores, drywall / glass partitions): counted with the Door tool (v0.29; the
// Count tool's door mode before) into a DOOR COUNTER - a count take-off with `dc` whose points each carry `door` (the schedule row).
// They count in the door schedule ("Placed") like doors on walls, so the schedule row's BOQ link takes them; the
// counter itself has no BOQ link of its own (it would count them twice). No lintel. Its doors can be deducted from
// an area / length take-off (Deduct openings from…) at each door's schedule size.
import type { Op } from '../types';
import { nearestSeg, pageKey, scaleAt, type QtoModel, type Shape, type TItem } from './model';
import { newItemOps, shapeOps } from './ops';
import { wallThick } from './openclash';
import type { Pt } from './geometry';

export const DOOR_COUNTER_NAME = 'Doors (not on walls)';

/** the door counter new doors go into: the active one, else the project's first shared one, else a new one */
export function doorCounterOps(m: QtoModel, by: string, par: string, active?: string | null): { id: string; ops: Op[] } {
  const a = active ? m.itemById.get(active) : undefined;
  if (a?.dc) return { id: a.id, ops: [] };
  const found = m.items.find((it) => it.dc && !it.priv);
  if (found) return { id: found.id, ops: [] };
  const r = newItemOps(m, by, 'count', undefined, par);
  const ops = r.ops.map((o) => (o[0] === r.id && o[1] === 'name' ? ([o[0], o[1], DOOR_COUNTER_NAME] as Op) : o));
  ops.push([r.id, 'dc', true]);
  return { id: r.id, ops };
}

/** one door counted at p on a sheet */
export function doorCountOps(ti: string, dwg: string, pg: number, p: Pt, door: string, by: string, rv = ''): { id: string; ops: Op[] } {
  const r = shapeOps(ti, dwg, pg, 'pt', [p], by, 1, rv);
  r.ops.push([r.id, 'door', door]);
  return r;
}

/** how far marks are from p, across and up-down each at its own scale; two of one door within `tol` are the same door: 0.5 m, or
 *  20 sheet points where there is no scale */
function measureAt(m: QtoModel, dwg: string, pg: number, p: Pt): { x: number; y: number; tol: number; m: boolean } {
  const h = scaleAt(m, dwg, pg, p);
  return h.sc ? { x: h.sc, y: h.scy ?? h.sc, tol: 0.5, m: true } : { x: 1, y: 1, tol: 20, m: false };
}

/**
 * null when that door can be counted at p; else why not: the same door is already there - placed on a wall,
 * or counted with a door counter (a click twice, or Count by tag run twice). What is private is in no count: only the private
 * marks are in the way of a private counter (`priv`), only the shared ones of a shared one. `but`: shapes left out (those being moved)
 */
export function doorCountRefusal(m: QtoModel, dwg: string, pg: number, p: Pt, door: string, priv = false, but?: ReadonlySet<string>): string | null {
  const tol = measureAt(m, dwg, pg, p).tol, tag = m.doorById.get(door)?.tag ?? 'That door';
  const here = marksOf(m, dwg, pg, p, door).filter((x) => x.d <= tol && isPriv(m, x) === priv && !but?.has(x.at.id));
  return here.some((x) => x.wall) ? `${tag} is already counted here, on the wall.` : here.length ? `${tag} is already counted here.` : null;
}

interface DoorMark { id: string; d: number; wall: boolean; at: Shape }
const isPriv = (m: QtoModel, x: DoorMark): boolean => !!m.itemById.get(x.at.ti)?.priv;
/** the marks of one door on a sheet, on walls and in a door counter (moved to a plain count, it is a door of the schedule no more), the nearest to p first (d: as measureAt) */
function marksOf(m: QtoModel, dwg: string, pg: number, p: Pt, door: string): DoorMark[] {
  const out: DoorMark[] = [], u = measureAt(m, dwg, pg, p), far = (q: Pt) => Math.hypot((q[0] - p[0]) * u.x, (q[1] - p[1]) * u.y);
  for (const s of m.shapesByPage.get(pageKey(dwg, pg)) ?? []) {
    if (s.k === 'pt') { if (s.door === door && m.itemById.get(s.ti)?.dc) out.push({ id: s.id, d: far(s.pts[0]), wall: false, at: s }); continue; }
    if (m.itemById.get(s.ti)?.kind !== 'wall') continue;
    for (const o of m.openingsByShape.get(s.id) ?? []) if (o.k === 'door' && o.door === door) out.push({ id: o.id, d: far([o.x, o.y]), wall: true, at: s });
  }
  return out.sort((a, b) => a.d - b.d);
}

/** v0.29 a door put on a wall where it was counted already, not on a wall: it would count twice. The mark it was counted with;
 *  null: none, or one of the two is private (in no count) */
export function countedByWall(m: QtoModel, wall: Shape, p: Pt, door: string): Shape | null {
  return m.itemById.get(wall.ti)?.priv ? null : countedHere(m, wall.dwg, wall.pg, p, door);
}
/** …the same for a wall still being drawn: there is no shape of it yet */
export function countedHere(m: QtoModel, dwg: string, pg: number, p: Pt, door: string): Shape | null {
  const tol = measureAt(m, dwg, pg, p).tol;
  return marksOf(m, dwg, pg, p, door).find((x) => !x.wall && x.d <= tol && !isPriv(m, x))?.at ?? null;
}
/** the door `id` is the one at p (within "the same spot") */
export const isDoorAt = (m: QtoModel, dwg: string, pg: number, p: Pt, door: string, id: string): boolean => marksOf(m, dwg, pg, p, door).some((x) => x.id === id && x.d <= measureAt(m, dwg, pg, p).tol);
/** …that mark goes, and the door just put on the wall (`to`) stands for it: in the rooms beside it too */
export const ontoWallOps = (m: QtoModel, mark: Shape, to: string): Op[] => [[mark.id, 'del', true], ...m.roomOpenings.filter((o) => o.wo === mark.id).map((o): Op => [o.id, 'wo', to])];

/** v0.29 the same door a little further off (up to 1.5 m, or three times "the same spot" without a scale): perhaps the same one
 *  counted twice - a mark of Count by tag stands on the text, not on the door. Said, not refused. Along a wall doors of
 *  one type do stand side by side: for one put on a wall (`onWall`), another on a wall only within "the same spot" - the other leaf of a cavity wall */
export function sameDoorNear(m: QtoModel, dwg: string, pg: number, p: Pt, door: string, onWall: boolean, priv = false): { wall: boolean; m: number | null } | null {
  const { tol, m: inM } = measureAt(m, dwg, pg, p);
  const x = marksOf(m, dwg, pg, p, door).find((y) => isPriv(m, y) === priv && (onWall && y.wall ? y.d <= tol : y.d > tol && y.d <= 3 * tol));
  return x ? { wall: x.wall, m: inM ? x.d : null } : null;
}

/** v0.29 the measured wall nearest p, within half a metre of its face: how far it is (0: p is on it) */
export function wallNear(m: QtoModel, dwg: string, pg: number, p: Pt): { shape: Shape; name: string; m: number } | null {
  let best: { shape: Shape; name: string; m: number } | null = null;
  const u = measureAt(m, dwg, pg, p), at = (q: Pt): Pt => [q[0] * u.x, q[1] * u.y];
  if (u.m) for (const s of m.shapesByPage.get(pageKey(dwg, pg)) ?? []) {
    const it = m.itemById.get(s.ti);
    if (it?.kind !== 'wall' || s.k === 'pt') continue;
    const n = nearestSeg({ k: s.k, pts: s.pts.map(at), b: s.b }, at(p)), d = Math.max(0, n.d - wallThick(m, it, s, n.seg) / 2);
    if (d <= 0.5 && (!best || d < best.m)) best = { shape: s, name: it.name, m: d };
  }
  return best;
}

/**
 * What a wall's Times means for its doors (0.24.0): the door schedule counts a door by its shape's repeat, not by Times, which also
 * stands for both faces of a wall (one door). `doors`: how many of the schedule's doors are on it, as the schedule counts them.
 * `repeat`: the one change that turns Times into the repeat of its shapes (typical floors), every figure of the wall as it was; null
 * where it can't be the same: a Times that is no whole number, or openings of another take-off coming off, once for each of the Times.
 * null: Times makes no difference to the schedule.
 */
export function wallTimes(m: QtoModel, it: TItem): { doors: number; repeat: Op[] | null } | null {
  if (it.kind !== 'wall' || it.priv || it.x === 1) return null;
  const shapes = m.shapesByItem.get(it.id) ?? [];
  let doors = 0;
  for (const s of shapes) for (const o of m.openingsByShape.get(s.id) ?? []) if (o.k === 'door' && o.door) doors += s.m;
  if (!doors) return null;
  if (!Number.isInteger(it.x) || it.ded.some((id) => m.itemById.has(id))) return { doors, repeat: null };
  // (rounded: a repeat of 0.1 × 3 is 0.3 on the screen)
  return { doors, repeat: [...shapes.map((s): Op => [s.id, 'm', repeatOp(s.m * it.x)]), [it.id, 'x', null]] };
}
const repeatOp = (n: number): number | null => (Math.round(n * 1e6) === 1e6 ? null : Math.round(n * 1e6) / 1e6);
