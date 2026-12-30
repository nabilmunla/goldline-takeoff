// v0.24 (item 5) "is everything covered?": with What on, what to paint on a sheet, and which rooms have none of it.
// Floors, skirting, walls and soffits have no shapes of their own (they come from the room's outline), so showing only
// them is painting, not hiding shapes. For the screen only, like the filter it is made from: it computes no quantity.
import { arcAngle, pointInPoly, type Pt } from './geometry';
import { openingSize, scaleAt, segLensAt, type QtoModel, type Shape } from './model';
import { arcAt, arcFrac, cutWalls, edgeFlags, type Room, type RoomFinish, type RoomPart, type RoomQty } from './rooms';
import { shownFor } from './owners';
import { toOutline } from './crosssheet';
import { itemPasses, linePasses, whatOfFinish, type ShowFilter, type WhatKey } from './showfilter';

export interface CoverArea {
  what: WhatKey;
  /** the take-off whose colour it takes and which a click picks: the room or the part */
  item: string;
  ring: Pt[];
  /** cut-outs, and for a soffit the false ceilings under it: left unpainted */
  holes: Pt[][];
  /** drawn on another sheet and brought here through the sheets' stored alignment: painted lighter, not picked */
  ghost: boolean;
}
export interface CoverLine { what: WhatKey; item: string; pts: Pt[]; ghost: boolean }
export interface Coverage {
  /** areas (floor, false ceiling, soffit, horizontal waterproofing) */
  fill: CoverArea[];
  /** lengths (skirting, walls, bulkheads, shadow gaps, upstands): doors and open edges left out (a shadow gap runs on
   *  over a door, as it is measured) */
  stroke: CoverLine[];
  /** rooms that lack something ticked: hatched, with the first of `lacks` in words ("no false ceiling") */
  missing: { room: string; ring: Pt[]; lacks: WhatKey[] }[];
  /** rooms with everything ticked, and all rooms looked at: "14 of 16 rooms" */
  covered: number;
  rooms: number;
}
/** the kinds a room can lack; the others ("block", "door", "struct", "other") are never missing */
export const ROOM_WHAT: WhatKey[] = ['floor', 'skirting', 'wall', 'ceiling', 'soffit', 'bulkhead', 'gap', 'wp'];

/**
 * One sheet page under the filter, in that page's own points.
 * - Painted: what is measured (a line with nothing measured is not), and drawn by the people picked, as shapeShown. Parts
 *   drawn on this page are painted here also when their room's outline is on another sheet.
 * - Rooms looked at: those with an outline on this page that pass people (something in the room is theirs, or nobody's: who
 *   does the ceilings of a colleague's rooms sees those rooms), only and heads. A room with two outlines here is one
 *   room, with one entry in `missing` per outline; so covered + (different rooms in missing) = rooms.
 * - A room lacks a kind when it has no line of it, or only lines with nothing measured (`qty` 0). A ceiling drawn on another
 *   sheet counts, put in place or not.
 * - Not missing, on purpose: a false ceiling where a note says why there is none (Room.cnn); a soffit all under false ceilings.
 * - What off, or no kind of ROOM_WHAT ticked: nothing to check, all empty and 0.
 * Worked out once per model and filter, not per frame (1,000 rooms under 50 ms): the caller keeps the result.
 */
export function coverageOf(m: QtoModel, dwg: string, pg: number, f: ShowFilter): Coverage {
  const out: Coverage = { fill: [], stroke: [], missing: [], covered: 0, rooms: 0 };
  const kinds = ROOM_WHAT.filter((k) => f.what?.has(k));
  if (!kinds.length) return out;
  const on = (s: Pick<Shape, 'dwg' | 'pg'>) => s.dwg === dwg && s.pg === pg;
  // (which rooms: "Show only this" and the headings, whatever kinds are ticked)
  const any: ShowFilter = { ...f, what: null };
  for (const room of m.fin.roomById.values()) {
    if (!itemPasses(m, room.id, any)) continue;
    const q = m.fin.qty.get(room.id);
    if (!q) continue;
    const parts = m.fin.partsByRoom.get(room.id) ?? [];
    const outs = (m.shapesByItem.get(room.id) ?? []).filter((s) => s.k === 'poly' && on(s));
    paint(m, room, parts, q.finishes.filter((x) => x.qty > 0 && linePasses(m, room.id, x, f) && kinds.includes(whatOfFinish(m, room.id, x))), outs, on, f, out);
    if (!outs.length || !(outs.some((s) => shownFor(m, s, f.people)) || parts.some((p) => (m.shapesByItem.get(p.id) ?? []).some((s) => shownFor(m, s, f.people))))) continue;
    out.rooms++;
    const has = new Set(q.finishes.filter((x) => x.qty > 0).map((x) => whatOfFinish(m, room.id, x)));
    const lacks = kinds.filter((k) => !has.has(k) && !onPurpose(room, q, k));
    if (!lacks.length) out.covered++;
    else for (const s of outs) out.missing.push({ room: room.id, ring: s.flat, lacks });
  }
  return out;
}

/** nothing of this kind in the room, and that is right */
function onPurpose(room: Room, q: RoomQty, k: WhatKey): boolean {
  if (k === 'ceiling') return !!room.cnn;
  if (k !== 'soffit' || !(q.A > 0)) return false;
  // (no soffit to see: its false ceilings, or the room's own ceiling, are all over it)
  return room.cs ? !!q.byKey.get('ceiling') : q.ceil.covered >= q.A - Math.max(0.01, q.A * 0.001) && (q.byKey.get('ceiling')?.qty ?? 0) > 0;
}

function paint(m: QtoModel, room: Room, parts: RoomPart[], lines: RoomFinish[], outs: Shape[], on: (s: Pick<Shape, 'dwg' | 'pg'>) => boolean, f: ShowFilter, out: Coverage): void {
  if (!lines.length) return;
  const mine = outs.filter((s) => shownFor(m, s, f.people));
  /** a part's shapes as they lie on this page: drawn here, or on another sheet and put in place */
  const drawn = (id: string, k: Shape['k']) => (m.shapesByItem.get(id) ?? []).flatMap((s): { s: Shape; ghost: boolean }[] => {
    if (s.k !== k) return [];
    if (on(s)) return [{ s, ghost: false }];
    const o = s.xo ? toOutline(m, s)?.on : undefined;
    return o && on(o) ? [{ s: o, ghost: true }] : [];
  });
  const areas = (what: WhatKey, id: string) => { for (const { s, ghost } of drawn(id, 'poly')) if (shownFor(m, s, f.people)) out.fill.push({ what, item: id, ring: s.flat, holes: s.holes, ghost }); };
  const lengths = (what: WhatKey, id: string) => { for (const { s, ghost } of drawn(id, 'line')) if (shownFor(m, s, f.people)) out.stroke.push({ what, item: id, pts: s.flat, ghost }); };
  const whole = (what: WhatKey, item: string, holes: Pt[][] = []) => { for (const s of mine) out.fill.push({ what, item, ring: s.flat, holes: [...s.holes, ...holes], ghost: false }); };
  // (the sides of the cut-outs too where they count as wall, and not what is behind them: as rooms.ts measures)
  const rounds = mine.flatMap((s): { g: Edges; off: Iv[]; face: boolean }[] => {
    const c = room.cfw && s.holes.length ? cutWalls(m, s) : null;
    return [{ g: edgesOf(m, s), off: c?.on ?? [], face: false }, ...(c?.faces ?? []).map((f) => ({ g: edgesOf(m, f), off: [], face: true }))];
  });
  const walls = (what: WhatKey, item: string, cut: (g: Edges, face: boolean) => Iv[]) => { for (const { g, off, face } of rounds) for (const iv of less(cut(g, face), off)) out.stroke.push({ what, item, pts: along(g, iv), ghost: false }); };
  const noDoors = (g: Edges) => less(g.walls, g.doors);
  /** (wall finish, plaster, the wall above a ceiling: the same walls, painted once) */
  const did = new Set<WhatKey>();
  const once = (what: WhatKey) => { if (!did.has(what)) walls(what, room.id, noDoors); did.add(what); };
  const isCeil = (p: RoomPart) => p.rk === 'add' && p.cat === 'ceiling' && !p.ak;
  const q = m.fin.qty.get(room.id)!;
  /** the false ceilings drawn under the soffit (one above the room's height hides nothing) */
  const under = (skip: (p: RoomPart) => boolean) => parts.filter((p) => isCeil(p) && !p.full && !(room.rmh && p.lv !== null && p.lv > room.rmh + 1e-9) && !skip(p)).flatMap((p) => drawn(p.id, 'poly').map((x) => x.s.flat));

  for (const x of lines) {
    const what = whatOfFinish(m, room.id, x);
    if (x.role === 'main') {
      if (x.key === 'ceiling') {
        if (!room.cs && room.cm === 'manual') { for (const p of parts) if (p.rk === 'ceil') areas(what, p.id); }
        // (a soffit finished above its false ceiling too is painted there by its own line)
        else whole(what, room.id, room.cs ? under(() => false) : []);
      } else if (x.key === 'gap') {
        const own = !room.cs && room.cm === 'auto';
        const over = parts.filter((p) => (own ? false : (p.rk === 'ceil' && !room.cs) || isCeil(p)));
        if (room.gm === 'pick') {
          walls(what, room.id, (g) => g.gaps);
          for (const p of parts) if (p.rk === 'ceil' || isCeil(p)) for (const { s, ghost } of drawn(p.id, 'poly')) {
            if (!shownFor(m, s, f.people) || !s.sg.some((t) => edgeFlags(t).gap)) continue;
            const g = edgesOf(m, s);
            for (const iv of g.gaps) out.stroke.push({ what, item: p.id, pts: along(g, iv), ghost });
          }
        } else if (own || over.some((p) => p.full)) walls(what, room.id, (g) => g.walls);
        else { const rings = over.flatMap((p) => drawn(p.id, 'poly').map((r) => r.s)); walls(what, room.id, (g, face) => beside(m, g, rings, face)); }
      } else if (what === 'floor' || x.type === 'Horizontal WP') whole(what, room.id);
      else once(what);
      continue;
    }
    const id = x.key.split('>')[0], p = m.fin.partById.get(id);
    if (!p) { once(what); continue; }
    if (p.rk === 'link') { areas(what, id); lengths(what, id); }
    else if (p.full && !p.ak && (p.cat === 'floor' || p.cat === 'ceiling')) whole(what, id, room.cs && p.cat === 'ceiling' ? under((o) => o === p) : []);
    else if (p.cat === 'floor' || (p.cat === 'ceiling' && !p.ak) || p.wa) areas(what, id);
    else lengths(what, id);
  }
}

// ------------------------------------------------------------------ the walls of an outline, in metres along it
type Iv = [number, number];
interface Edges { s: Shape; lens: number[]; cum: number[]; walls: Iv[]; gaps: Iv[]; doors: Iv[] }
const edgesKept = new WeakMap<QtoModel, Map<string, Edges>>();
function edgesOf(m: QtoModel, s: Shape): Edges {
  let by = edgesKept.get(m);
  if (!by) edgesKept.set(m, (by = new Map()));
  // (a shape brought from another sheet has the same id there: kept apart)
  const id = s.id + '@' + s.dwg + '.' + s.pg;
  let g = by.get(id);
  if (g) return g;
  const lens = segLensAt(m, s).lens.map((x) => x ?? 0), cum: number[] = [];
  let T = 0;
  for (const l of lens) { cum.push(T); T += l; }
  const ivs = (ok: (i: number) => boolean) => join(lens.map((l, i) => [cum[i], cum[i] + l] as Iv).filter((v, i) => v[1] > v[0] && ok(i)));
  g = { s, lens, cum, walls: ivs((i) => !edgeFlags(s.sg[i]).open), gaps: ivs((i) => edgeFlags(s.sg[i]).gap), doors: [] };
  const doors: Iv[] = [];
  for (const o of m.openingsByShape.get(s.id) ?? []) {
    // (what reaches the floor: a window with a sill is a wall below)
    const w = o.room && (o.k === 'door' || !o.sill) ? openingSize(m, o).w : null;
    if (!w || !lens[o.seg]) continue;
    const c = cum[o.seg] + lens[o.seg] * (s.b[o.seg] ? arcFrac(s.pts[o.seg], s.pts[(o.seg + 1) % s.pts.length], s.b[o.seg], [o.x, o.y]) : o.t);
    if (w >= T) { doors.push([0, T]); continue; }
    const a = c - w / 2, b = c + w / 2;
    if (a < 0) doors.push([a + T, T], [0, b]); else if (b > T) doors.push([a, T], [0, b - T]); else doors.push([a, b]);
  }
  g.doors = join(doors);
  by.set(id, g);
  return g;
}
function join(l: Iv[]): Iv[] {
  const out: Iv[] = [];
  for (const [a, b] of [...l].sort((x, y) => x[0] - y[0])) { const z = out[out.length - 1]; if (z && a <= z[1] + 1e-9) z[1] = Math.max(z[1], b); else out.push([a, b]); }
  return out;
}
function less(from: Iv[], off: Iv[]): Iv[] {
  let left = from;
  for (const [a, b] of off) left = left.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y] as Iv] : [[x, a] as Iv, [b, y] as Iv].filter(([p, q]) => q - p > 1e-6)));
  return left;
}
const at = (g: Edges, i: number, d: number): Pt => arcAt(g.s.pts[i], g.s.pts[(i + 1) % g.s.pts.length], g.s.b[i] ?? 0, g.lens[i] ? Math.min(1, Math.max(0, (d - g.cum[i]) / g.lens[i])) : 0);
/** a stretch of it as a polyline, round its corners and arcs */
function along(g: Edges, [a, b]: Iv): Pt[] {
  const pts: Pt[] = [];
  g.lens.forEach((l, i) => {
    const x = Math.max(a, g.cum[i]), y = Math.min(b, g.cum[i] + l);
    if (y - x <= 1e-9) return;
    if (!pts.length) pts.push(at(g, i, x));
    const n = g.s.b[i] ? Math.max(1, Math.ceil((Math.abs(arcAngle(g.s.b[i])) * (y - x)) / l / (Math.PI / 24))) : 1;
    for (let k = 1; k <= n; k++) pts.push(at(g, i, x + ((y - x) * k) / n));
  });
  return pts;
}
/** the walls these ceilings meet, for painting: every 0.1 m, is there ceiling 0.12 m in from the wall (as rooms.ts coverOn; `face`: a cut-out's, the room is outside it) */
function beside(m: QtoModel, g: Edges, rings: Shape[], face: boolean): Iv[] {
  const sc = scaleAt(m, g.s.dwg, g.s.pg, g.s.pts[0]).sc;
  if (!sc || !rings.length) return [];
  const off = 0.12 / sc, got: Iv[] = [];
  g.lens.forEach((l, i) => {
    if (!(l > 0) || edgeFlags(g.s.sg[i]).open) return;
    const n = Math.max(1, Math.min(400, Math.ceil(l / 0.1)));
    for (let k = 0; k < n; k++) {
      const a = g.cum[i] + (l * k) / n, b = g.cum[i] + (l * (k + 1)) / n, p = at(g, i, a), q = at(g, i, b), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (!d) continue;
      const mid: Pt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], nx = (-(q[1] - p[1]) / d) * off, ny = ((q[0] - p[0]) / d) * off;
      const inn = [[mid[0] + nx, mid[1] + ny], [mid[0] - nx, mid[1] - ny]].find((z) => pointInPoly(z as Pt, g.s.flat) !== face) as Pt | undefined;
      if (inn && rings.some((r) => pointInPoly(inn, r.flat) && !r.holes.some((h) => pointInPoly(inn, h)))) got.push([a, b]);
    }
  });
  return join(got);
}
