// v0.25.0 (M1, S2) doors and openings that meet on one stretch of wall. Each opening comes off by itself: two on one spot
// come off twice, one wider than its wall takes off more than there is. The figures stay as they are; this finds the places,
// so that a second one on the same spot is refused and the rest is said (OpeningNote.tsx). And the rooms beside a wall, for
// "Also in" when a door goes on it.
import { arcCircle, type Pt } from './geometry';
import { isConcWall, nearestSeg, openingSize, pageKey, scaleAt, segLensAt, wallTypeOf, type Opening, type QtoModel, type Shape, type TItem } from './model';
import type { Op } from '../types';
import { roomOpeningOps } from './roomops';
import { arcFrac, edgeFlags } from './rooms';

const EPS = 0.001;
/** a door with no size yet: still on its spot (half of it, m) */
const NO_SIZE = 0.3;

type M = Pick<QtoModel, 'pages' | 'regions' | 'itemById' | 'openingsByShape' | 'doorById' | 'wallTypeById' | 'rwTypeById'>;

/** the straight stretches of a shape: a wall goes on past a node in its middle. Which one each segment is in, where it
 *  starts on it, and how long each is (m). null: no scale */
function stretches(m: M, s: Shape): { of: number[]; at: number[]; len: number[]; lens: number[] } | null {
  const raw = segLensAt(m, s).lens;
  if (!raw.length || raw.some((l) => l === null)) return null;
  const lens = raw as number[], n = lens.length, N = s.pts.length;
  const isOpen = (i: number) => edgeFlags(s.sg[i]).open;
  const dir = (i: number): Pt => { const a = s.pts[i], b = s.pts[(i + 1) % N], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  const goesOn = (i: number) => {
    const j = i ? i - 1 : s.k === 'poly' ? n - 1 : -1;
    if (j < 0 || s.b[i] || s.b[j] || isOpen(i) !== isOpen(j)) return false;
    const p = dir(j), q = dir(i);
    return p[0] * q[0] + p[1] * q[1] > 0.9999;
  };
  const of = new Array<number>(n).fill(-1), at = new Array<number>(n).fill(0), len: number[] = [];
  for (let i0 = 0; i0 < n; i0++) {
    if (goesOn(i0)) continue;
    let i = i0, T = 0;
    do { of[i] = len.length; at[i] = T; T += lens[i]; i = (i + 1) % n; } while (of[i] < 0 && goesOn(i));
    len.push(T);
  }
  return { of, at, len, lens };
}

interface Spot { o: Opening; run: number; a: number; b: number; w: number; z0: number; z1: number }

/** where along its stretch a point of segment `seg` is (m) */
const along = (s: Shape, r: NonNullable<ReturnType<typeof stretches>>, seg: number, t: number, p: Pt) =>
  r.at[seg] + r.lens[seg] * (s.b[seg] ? arcFrac(s.pts[seg], s.pts[(seg + 1) % s.pts.length], s.b[seg], p) : t);

function spots(m: M, s: Shape, r: NonNullable<ReturnType<typeof stretches>>): Spot[] {
  return (m.openingsByShape.get(s.id) ?? []).map((o) => {
    const { w, h } = openingSize(m, o), c = along(s, r, o.seg, o.t, [o.x, o.y]), half = w ? w / 2 : NO_SIZE, z0 = o.sill ?? 0;
    return { o, run: r.of[o.seg], a: c - half, b: c + half, w: w ?? 0, z0, z1: h ? z0 + h : Infinity };
  });
}

/** an opening by its name: the door's tag, the opening's name or its size */
export function openingName(m: Pick<QtoModel, 'doorById'>, o: Opening): string {
  if (o.k === 'door') return (o.door && m.doorById.get(o.door)?.tag) || o.tag || 'A door';
  const { w, h } = openingSize(m, o), mm = (v: number) => String(Math.round(v * 1000));
  return o.tag || (w && h ? `The opening ${mm(w)}×${mm(h)}` : 'An opening');
}

/** what is there already where a new door / opening would go (its middle inside it, at its height above the floor) */
export function openingHere(m: M & Pick<QtoModel, 'shapes'>, shapeId: string, p: Pt, z: { sill?: number | null; h?: number | null } = {}): Opening | null {
  const s = m.shapes.find((x) => x.id === shapeId);
  if (!s || !m.openingsByShape.get(shapeId)?.length) return null;
  const at = nearestSeg(s, p), r = stretches(m, s);
  // (no scale yet: the same spot is the same mark)
  if (!r) return (m.openingsByShape.get(shapeId) ?? []).find((o) => o.seg === at.seg && Math.hypot(o.x - p[0], o.y - p[1]) < 4) ?? null;
  const c = along(s, r, at.seg, at.t, p), z0 = z.sill ?? 0, z1 = z.h ? z0 + z.h : Infinity;
  return spots(m, s, r).find((x) => x.run === r.of[at.seg] && c > x.a + EPS && c < x.b - EPS && z0 < x.z1 - EPS && x.z0 < z1 - EPS)?.o ?? null;
}

/** the area under these boxes together */
function union(xs: { a: number; b: number; z0: number; z1: number }[]): number {
  const cut = [...new Set(xs.flatMap((x) => [x.a, x.b]))].sort((p, q) => p - q);
  let t = 0;
  for (let i = 0; i + 1 < cut.length; i++) {
    let top = -Infinity, h = 0;
    for (const x of xs.filter((y) => y.a < cut[i + 1] - 1e-9 && y.b > cut[i] + 1e-9).sort((p, q) => p.z0 - q.z0)) { h += Math.max(0, x.z1 - Math.max(x.z0, top)); top = Math.max(top, x.z1); }
    t += h * (cut[i + 1] - cut[i]);
  }
  return t;
}

export interface Clash {
  k: 'overlap' | 'wide';
  shape: string;
  ids: string[];
  /** what comes off twice (overlap) or beyond the wall there is (wide), in the take-off's quantity; 0: nothing */
  v: number;
  unit: 'm²' | 'm';
}

/** the doors and openings of a wall, a length or a room that come off twice, or off more than there is */
export function openingClashes(m: M & Pick<QtoModel, 'shapesByItem'> & { fin?: QtoModel['fin'] }, it: TItem): Clash[] {
  if (it.kind !== 'wall' && it.kind !== 'line' && it.kind !== 'room') return [];
  const room = it.kind === 'room' ? m.fin?.roomById.get(it.id) : undefined;
  const out: Clash[] = [];
  for (const s of m.shapesByItem.get(it.id) ?? []) {
    if (!m.openingsByShape.get(s.id)?.length) continue;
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
        out.push({ k: 'overlap', shape: s.id, ids: group.map((x) => x.o.id), v: Math.max(0, f.reduce((t, x) => t + size(x), 0) - union(f)) * times, unit });
      }
    }
    for (const x of own) {
      const over = x.w - r.len[x.run];
      if (over > 0.005) out.push({ k: 'wide', shape: s.id, ids: [x.o.id], v: off(x) ? over * (face(x).z1 - face(x).z0) * times : 0, unit });
    }
  }
  return out;
}

/** a clash in words */
export function clashText(m: Pick<QtoModel, 'doorById'>, c: Clash, all: Opening[]): string {
  const n = c.v.toFixed(2) + ' ' + c.unit;
  if (c.k === 'overlap') return `${c.ids.length} openings overlap here` + (c.v > 0.004 ? `: ${n} comes off twice` : '');
  const o = all.find((x) => x.id === c.ids[0]);
  return `${o ? openingName(m, o) : 'An opening'} is wider than its wall` + (c.v > 0.004 ? `: ${n} too much comes off` : '');
}

export interface Beside { shape: string; name: string; p: Pt }
/** a door / an opening of a wall put in the rooms beside it too: it corrects their finishes, it is counted on the wall only */
export function alsoInOps(m: QtoModel, rooms: Beside[], o: { k: 'door' | 'open'; door?: string | null; tag?: string; w?: number | null; h?: number | null; sill?: number | null }): Op[] {
  return rooms.flatMap((r) => { const x = roomOpeningOps(m, r.shape, { ...o, x: r.p[0], y: r.p[1] }); return 'error' in x ? [] : x.ops; });
}

/** the rooms whose edge runs along a wall where a door / an opening is put on it, with the spot on that edge. Not one that
 *  has a door or an opening there already */
export function roomsBeside(m: M & Pick<QtoModel, 'shapes' | 'shapesByPage'>, shapeId: string, p: Pt, z: { sill?: number | null; h?: number | null } = {}): Beside[] {
  const s = m.shapes.find((x) => x.id === shapeId), it = s && m.itemById.get(s.ti);
  if (!s || it?.kind !== 'wall') return [];
  const seg = nearestSeg(s, p).seg;
  const h = scaleAt(m, s.dwg, s.pg, p);
  if (!h.sc) return [];
  const sx = h.sc, sy = h.scy ?? h.sc;
  /** which way an edge goes at a point on it, in metres */
  const way = (x: Shape, i: number, q: Pt): Pt => {
    const a = x.pts[i], b = x.pts[(i + 1) % x.pts.length], k = x.b[i] ? arcCircle(a, b, x.b[i]) : null;
    const d: Pt = k ? [(k.c[1] - q[1]) * sx, (q[0] - k.c[0]) * sy] : [(b[0] - a[0]) * sx, (b[1] - a[1]) * sy], L = Math.hypot(d[0], d[1]) || 1;
    return [d[0] / L, d[1] / L];
  };
  const w = way(s, seg, p);
  const thick = (isConcWall(it.sk) ? wallTypeOf(m, it, s.sg[seg])?.w : null) ?? it.d ?? it.lw ?? 0.2;
  const out: Beside[] = [];
  for (const x of m.shapesByPage.get(pageKey(s.dwg, s.pg)) ?? []) {
    const room = x.k === 'poly' ? m.itemById.get(x.ti) : null;
    // (a private wall is seen by its owner alone: nothing of it goes into a room of everybody's, as in openingsBeside)
    if (room?.kind !== 'room' || (it.priv && !room.priv)) continue;
    let best: { q: Pt; d: number } | null = null;
    for (let i = 0; i < x.pts.length; i++) {
      if (edgeFlags(x.sg[i]).open) continue;
      const a = x.pts[i], b = x.pts[(i + 1) % x.pts.length];
      const n = nearestSeg({ k: 'line', pts: [a, b], b: [x.b[i] || 0] }, p);
      if (n.t <= 0 || n.t >= 1) continue;
      const k = x.b[i] ? arcCircle(a, b, x.b[i]) : null, R = k ? Math.hypot(p[0] - k.c[0], p[1] - k.c[1]) || 1 : 1;
      const q: Pt = k ? [k.c[0] + (p[0] - k.c[0]) / R * k.r, k.c[1] + (p[1] - k.c[1]) / R * k.r] : [a[0] + (b[0] - a[0]) * n.t, a[1] + (b[1] - a[1]) * n.t];
      const d = Math.hypot((q[0] - p[0]) * sx, (q[1] - p[1]) * sy), e = way(x, i, q);
      if (Math.abs(e[0] * w[0] + e[1] * w[1]) < 0.99 || d > thick / 2 + 0.15 || (best && best.d <= d)) continue;
      best = { q, d };
    }
    if (best && !openingHere(m, x.id, best.q, z)) out.push({ shape: x.id, name: room.name, p: best.q });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}
