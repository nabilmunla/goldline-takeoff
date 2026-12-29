// Where the doors and openings of a wall, a length or a room's edge lie on it, and what each takes off by itself. Two that lie
// over each other share a part of the wall: v0.25.3 it comes off once (it came off twice).
import { nearestSeg, openingSize, scaleAt, segLensAt, type Opening, type QtoModel, type Shape } from './model';
import type { Pt } from './geometry';
import { arcFrac, edgeFlags } from './rooms';

export const EPS = 0.001;
/** a door with no size yet: still on its spot (half of it, m) */
const NO_SIZE = 0.3;

export type M = Pick<QtoModel, 'pages' | 'regions' | 'openingsByShape' | 'doorById'>;

/** the straight stretches of a shape: a wall goes on past a node in its middle. Which one each segment is in, where it
 *  starts on it, and how long each is (m). null: no scale */
export function stretches(m: M, s: Shape): { of: number[]; at: number[]; len: number[]; lens: number[] } | null {
  const raw = segLensAt(m, s).lens;
  if (!raw.length || raw.some((l) => l === null)) return null;
  const lens = raw as number[], n = lens.length, N = s.pts.length;
  const isOpen = (i: number) => edgeFlags(s.sg[i]).open;
  const dir = (i: number): Pt => { const a = s.pts[i], b = s.pts[(i + 1) % N], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  // (v0.29 a round cut-out is kept as short sides: a door goes on past their corners)
  const straight = s.id.includes('#') ? 0.94 : 0.9999;
  const goesOn = (i: number) => {
    const j = i ? i - 1 : s.k === 'poly' ? n - 1 : -1;
    if (j < 0 || s.b[i] || s.b[j] || isOpen(i) !== isOpen(j)) return false;
    const p = dir(j), q = dir(i);
    return p[0] * q[0] + p[1] * q[1] > straight;
  };
  const of = new Array<number>(n).fill(-1), at = new Array<number>(n).fill(0), len: number[] = [];
  // (round all the way: from its first corner)
  const round = lens.every((_, i) => goesOn(i));
  for (let i0 = 0; i0 < n; i0++) {
    if (round ? i0 > 0 : goesOn(i0)) continue;
    let i = i0, T = 0;
    do { of[i] = len.length; at[i] = T; T += lens[i]; i = (i + 1) % n; } while (of[i] < 0 && goesOn(i));
    len.push(T);
  }
  return { of, at, len, lens };
}

export interface Spot { o: Opening; run: number; a: number; b: number; w: number; z0: number; z1: number }

/** where along its stretch a point of segment `seg` is (m) */
export const along = (s: Shape, r: NonNullable<ReturnType<typeof stretches>>, seg: number, t: number, p: Pt) =>
  r.at[seg] + r.lens[seg] * (s.b[seg] ? arcFrac(s.pts[seg], s.pts[(seg + 1) % s.pts.length], s.b[seg], p) : t);

export function spots(m: M, s: Shape, r: NonNullable<ReturnType<typeof stretches>>): Spot[] {
  return (m.openingsByShape.get(s.id) ?? []).map((o) => {
    const { w, h } = openingSize(m, o), c = along(s, r, o.seg, o.t, [o.x, o.y]), half = w ? w / 2 : NO_SIZE, z0 = o.sill ?? 0;
    return { o, run: r.of[o.seg], a: c - half, b: c + half, w: w ?? 0, z0, z1: h ? z0 + h : Infinity };
  });
}

/** the area under these boxes together */
export function union(xs: { a: number; b: number; z0: number; z1: number }[]): number {
  const cut = [...new Set(xs.flatMap((x) => [x.a, x.b]))].sort((p, q) => p - q);
  let t = 0;
  for (let i = 0; i + 1 < cut.length; i++) {
    let top = -Infinity, h = 0;
    for (const x of xs.filter((y) => y.a < cut[i + 1] - 1e-9 && y.b > cut[i] + 1e-9).sort((p, q) => p.z0 - q.z0)) { h += Math.max(0, x.z1 - Math.max(x.z0, top)); top = Math.max(top, x.z1); }
    t += h * (cut[i + 1] - cut[i]);
  }
  return t;
}

/** what each opening of a wall or a length takes off that no other took off already, from the floor up to `top` (m²; top null: along the
 *  floor, m). null: none lies over another, each takes off its own. `off`: those that come off at all; in the order given */
export function ownParts(m: M, s: Shape, off: (o: Opening) => boolean): ((o: Opening, top: number | null) => number) | null {
  const list = (m.openingsByShape.get(s.id) ?? []).filter(off);
  if (list.length < 2) return null;
  const r = stretches(m, s);
  if (!r) return null;
  const all = spots(m, s, r).filter((x) => x.w > 0 && list.includes(x.o));
  const meet = (x: Spot, y: Spot) => x !== y && x.run === y.run && Math.min(x.b, y.b) - Math.max(x.a, y.a) > EPS;
  if (!all.some((x) => all.some((y) => meet(x, y)))) return null;
  return (o, top) => {
    const i = all.findIndex((x) => x.o === o);
    if (i < 0) return 0;
    const box = (x: Spot) => (top === null ? { a: x.a, b: x.b, z0: 0, z1: 1 } : { a: x.a, b: x.b, z0: Math.min(x.z0, top), z1: Math.min(x.z1, top) });
    const had = all.slice(0, i).filter((x) => meet(x, all[i])).map(box);
    return Math.max(0, union([...had, box(all[i])]) - union(had));
  };
}
