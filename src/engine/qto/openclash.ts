// v0.25.0 (M1, S2) doors and openings that meet on one stretch of wall. What two of them share comes off once (v0.25.3,
// openspots.ts); one wider than its wall takes off more than there is. This finds the places, so that a second one on the
// same spot is refused and the rest is said (OpeningNote.tsx). And the rooms beside a wall, for "Also in" when a door goes on it.
import { arcCircle, type Pt } from './geometry';
import { cutAt, cutFace, isConcWall, nearestSeg, openingSize, pageKey, scaleAt, segLensAt, tagOwn, wallTypeOf, type Opening, type QtoModel, type Shape, type TItem } from './model';
import type { Op } from '../types';
import { roomOpeningOps } from './roomops';
import { roomDoorRefusal } from './roomdraw';
import { edgeFlags } from './rooms';
import { EPS, along, spots, stretches, union, type Spot } from './openspots';

type M = Pick<QtoModel, 'pages' | 'regions' | 'itemById' | 'openingsByShape' | 'doorById' | 'wallTypeById' | 'rwTypeById'>;

/** an opening by its name: the door's tag, the opening's name or its size */
export function openingName(m: Pick<QtoModel, 'doorById'>, o: Opening): string {
  if (o.k === 'door') return (o.door && m.doorById.get(o.door)?.tag) || o.tag || 'A door';
  const { w, h } = openingSize(m, o), mm = (v: number) => String(Math.round(v * 1000));
  return o.tag || (w && h ? `The opening ${mm(w)}×${mm(h)}` : 'An opening');
}

/** what is there already where a new door / opening would go (its middle inside it, at its height above the floor) */
export function openingHere(m: M & Pick<QtoModel, 'shapes'>, shapeId: string, p: Pt, z: { sill?: number | null; h?: number | null } = {}): Opening | null {
  const s0 = m.shapes.find((x) => x.id === shapeId);
  if (!s0) return null;
  // (v0.29 on the side of a cut-out of a room)
  const s = (m.itemById.get(s0.ti)?.kind === 'room' && cutAt(s0, p)?.face) || s0;
  if (!m.openingsByShape.get(s.id)?.length) return null;
  const at = nearestSeg(s, p), r = stretches(m, s);
  // (no scale yet: the same spot is the same mark)
  if (!r) return (m.openingsByShape.get(s.id) ?? []).find((o) => o.seg === at.seg && Math.hypot(o.x - p[0], o.y - p[1]) < 4) ?? null;
  const c = along(s, r, at.seg, at.t, p), z0 = z.sill ?? 0, z1 = z.h ? z0 + z.h : Infinity;
  return spots(m, s, r).find((x) => x.run === r.of[at.seg] && c > x.a + EPS && c < x.b - EPS && z0 < x.z1 - EPS && x.z0 < z1 - EPS)?.o ?? null;
}

export interface Clash {
  k: 'overlap' | 'wide';
  shape: string;
  ids: string[];
  /** what they share, taken off once (overlap), or beyond the wall there is (wide), in the take-off's quantity; 0: nothing */
  v: number;
  unit: 'm²' | 'm';
}

/** the doors and openings of a wall, a length or a room that lie over each other, or take off more than there is */
export function openingClashes(m: M & Pick<QtoModel, 'shapesByItem'> & { fin?: QtoModel['fin'] }, it: TItem): Clash[] {
  if (it.kind !== 'wall' && it.kind !== 'line' && it.kind !== 'room') return [];
  const room = it.kind === 'room' ? m.fin?.roomById.get(it.id) : undefined;
  const out: Clash[] = [];
  for (const s of (m.shapesByItem.get(it.id) ?? []).flatMap((x) => (room?.cfw ? [x, ...x.holes.map((_, i) => cutFace(x, i))] : [x]))) {
    if (!m.openingsByShape.get(s.id)?.length) continue;
    const shape = s.id.split('#')[0];
    const r = stretches(m, s);
    if (!r) continue;
    const H = (room ? room.rmh || room.hw : isConcWall(it.sk) ? s.xh ?? it.h : it.h) || 0;
    const times = s.m * (it.x || 1), dmin = room ? null : it.dmin;
    // (a length with no height, a room with none: along the floor, in metres)
    const flat = !H && it.kind !== 'wall';
    const own = spots(m, s, r).filter((x) => !(room && edgeFlags(s.sg[x.o.seg]).open) && (!flat || x.z0 < EPS));
    /** what of it is on the wall, and comes off */
    const face = (x: Spot) => (flat ? { a: x.a, b: x.b, z0: 0, z1: 1 } : { a: x.a, b: x.b, z0: Math.min(x.z0, H), z1: Math.min(Number.isFinite(x.z1) ? x.z1 : x.z0, H) });
    const size = (f: ReturnType<typeof face>) => (f.b - f.a) * (f.z1 - f.z0);
    const off = (x: Spot) => x.w > 0 && size(face(x)) > 1e-9 && (flat || dmin === null || size(face(x)) > dmin + 1e-9);
    const unit = flat ? 'm' : 'm²';
    const left = new Set(own);
    for (const x0 of own) {
      if (!left.delete(x0)) continue;
      const group = [x0];
      for (let i = 0; i < group.length; i++) for (const y of left) {
        const x = group[i];
        if (x.run === y.run && Math.min(x.b, y.b) - Math.max(x.a, y.a) > EPS && Math.min(x.z1, y.z1) - Math.max(x.z0, y.z0) > EPS) { group.push(y); left.delete(y); }
      }
      if (group.length > 1) {
        const f = group.filter(off).map(face);
        out.push({ k: 'overlap', shape, ids: group.map((x) => x.o.id), v: Math.max(0, f.reduce((t, x) => t + size(x), 0) - union(f)) * times, unit });
      }
    }
    for (const x of own) {
      const over = x.w - r.len[x.run];
      if (over > 0.005) out.push({ k: 'wide', shape, ids: [x.o.id], v: off(x) ? over * (face(x).z1 - face(x).z0) * times : 0, unit });
    }
  }
  return out;
}

/** a clash in words */
export function clashText(m: Pick<QtoModel, 'doorById'>, c: Clash, all: Opening[]): string {
  const n = c.v.toFixed(2) + ' ' + c.unit;
  if (c.k === 'overlap') return `${c.ids.length} openings overlap here` + (c.v > 0.004 ? `: the ${n} they share comes off once` : '');
  const o = all.find((x) => x.id === c.ids[0]);
  return `${o ? openingName(m, o) : 'An opening'} is wider than its wall` + (c.v > 0.004 ? `: ${n} too much comes off` : '');
}

/** `cut`: the edge is a side of that cut-out of the room (1 = the first) */
export interface Beside { shape: string; seg: number; name: string; p: Pt; cut?: number }
/** a door / an opening of a wall put in the rooms beside it too: it corrects their finishes, it is counted once, where it was put */
export function alsoInOps(m: QtoModel, rooms: Beside[], o: { k: 'door' | 'open'; door?: string | null; tag?: string; w?: number | null; h?: number | null; sill?: number | null; wo?: string }): Op[] {
  return rooms.flatMap((r) => { const x = roomOpeningOps(m, r.shape, { ...o, x: r.p[0], y: r.p[1] }); return 'error' in x ? [] : x.ops; });
}

/** how thick a wall is, m (0.2 where nothing says) */
export const wallThick = (m: Pick<QtoModel, 'wallTypeById' | 'rwTypeById'>, it: TItem, s: Shape, seg: number): number => (isConcWall(it.sk) ? tagOwn(s.sg[seg]).w ?? s.xw ?? wallTypeOf(m, it, s.sg[seg])?.w : null) ?? it.d ?? it.lw ?? 0.2;

type Edge = Beside & { d: number; way: Pt; open: boolean; priv: boolean };
type Rooms = M & Pick<QtoModel, 'shapes' | 'shapesByPage' | 'fin'>;
/** which way an edge of x goes at a point on it (1 long, in metres), and the point of it nearest p; null: p is past its ends */
function onEdge(x: Shape, i: number, p: Pt, sx: number, sy: number): { q: Pt; d: number; way: Pt } | null {
  const a = x.pts[i], b = x.pts[(i + 1) % x.pts.length], n = nearestSeg({ k: 'line', pts: [a, b], b: [x.b[i] || 0] }, p);
  if (n.t <= 0 || n.t >= 1) return null;
  const k = x.b[i] ? arcCircle(a, b, x.b[i]) : null, R = k ? Math.hypot(p[0] - k.c[0], p[1] - k.c[1]) || 1 : 1;
  const q: Pt = k ? [k.c[0] + (p[0] - k.c[0]) / R * k.r, k.c[1] + (p[1] - k.c[1]) / R * k.r] : [a[0] + (b[0] - a[0]) * n.t, a[1] + (b[1] - a[1]) * n.t];
  return { q, d: Math.hypot((q[0] - p[0]) * sx, (q[1] - p[1]) * sy), way: wayAt(x, i, q, sx, sy) };
}
function wayAt(x: Shape, i: number, q: Pt, sx: number, sy: number): Pt {
  const a = x.pts[i], b = x.pts[(i + 1) % x.pts.length], k = x.b[i] ? arcCircle(a, b, x.b[i]) : null;
  const d: Pt = k ? [(k.c[1] - q[1]) * sx, (q[0] - k.c[0]) * sy] : [(b[0] - a[0]) * sx, (b[1] - a[1]) * sy], L = Math.hypot(d[0], d[1]) || 1;
  return [d[0] / L, d[1] / L];
}
/** each room's edge nearest p within `max` m, along `way` when given; those with no wall (open) only when asked for */
function roomEdges(m: Rooms, dwg: string, pg: number, p: Pt, max: number, way: Pt | null, open = false): Edge[] {
  const h = scaleAt(m, dwg, pg, p);
  if (!h.sc) return [];
  const out: Edge[] = [];
  for (const x of m.shapesByPage.get(pageKey(dwg, pg)) ?? []) {
    const room = x.k === 'poly' ? m.itemById.get(x.ti) : null;
    if (room?.kind !== 'room') continue;
    let best: Edge | null = null;
    const look = (f: Shape, cut?: number) => {
      for (let i = 0; i < f.pts.length; i++) {
        const no = edgeFlags(f.sg[i]).open;
        if (no && !open) continue;
        const e = onEdge(f, i, p, h.sc!, h.scy ?? h.sc!);
        if (!e || e.d > max || (best && best.d <= e.d) || (way && Math.abs(e.way[0] * way[0] + e.way[1] * way[1]) < 0.99)) continue;
        if ((cut || (!no && x.holes.length)) && roomDoorRefusal(m as QtoModel, x.id, e.q)) continue;
        best = { shape: x.id, seg: i, name: room.name, p: e.q, d: e.d, way: e.way, open: no, priv: room.priv, ...(cut ? { cut } : {}) };
      }
    };
    look(x);
    // (v0.29 the sides of its cut-outs are walls too)
    if (m.fin.roomById.get(room.id)?.cfw) x.holes.forEach((_, i) => look(cutFace(x, i), i + 1));
    if (best) out.push(best);
  }
  return out;
}
const byName = (a: Beside, b: Beside) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** the rooms whose edge runs along a wall where a door / an opening is put on it, with the spot on that edge. Not one that
 *  has a door or an opening there already */
export function roomsBeside(m: Rooms, shapeId: string, p: Pt, z: { sill?: number | null; h?: number | null } = {}): Beside[] {
  const s = m.shapes.find((x) => x.id === shapeId), it = s && m.itemById.get(s.ti);
  if (!s || it?.kind !== 'wall') return [];
  const seg = nearestSeg(s, p).seg, h = scaleAt(m, s.dwg, s.pg, p);
  if (!h.sc) return [];
  // (a private wall is seen by its owner alone: nothing of it goes into a room of everybody's, as in openingsBeside)
  return roomEdges(m, s.dwg, s.pg, p, wallThick(m, it, s, seg) / 2 + 0.15, wayAt(s, seg, p, h.sc, h.scy ?? h.sc))
    .filter((r) => (!it.priv || r.priv) && !openingHere(m, r.shape, r.p, z)).sort(byName);
}

/** how far from a room's edge a door that is on no measured wall may be clicked, and how far apart the two sides of a wall are, m */
const BY_EDGE = 0.4;
/** v0.29 the rooms beside a door that is on no measured wall: the edge nearest the click, and the edges facing it across the
 *  wall. `open`: those whose edge there is open (no wall): nothing comes off them */
export function roomsNear(m: Rooms, dwg: string, pg: number, p: Pt, z: { sill?: number | null; h?: number | null } = {}): { beside: Beside[]; open: Beside[] } {
  const first = roomEdges(m, dwg, pg, p, BY_EDGE, null, true).sort((a, b) => a.d - b.d)[0];
  if (!first) return { beside: [], open: [] };
  const all = [first, ...roomEdges(m, dwg, pg, first.p, BY_EDGE, first.way, true).filter((r) => r.shape !== first.shape)].sort(byName);
  return { beside: all.filter((r) => !r.open && !openingHere(m, r.shape, r.p, z)), open: all.filter((r) => r.open) };
}
