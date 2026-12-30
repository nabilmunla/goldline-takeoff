// v0.25 (tools part 2, M3): the doors and windows of the walls beside a room that the room does not have. A door is placed on
// its wall; the room next to it needs the same door for its finishes, and nothing said so. Found here, taken over with one
// click. What is taken over is an opening of the room: it corrects the room's finishes and counts nowhere (model.ts keeps it in
// `roomOpenings`: no door count, no lintel, no subframe). Pure; every change is the caller's one commit.
import type { Op } from '../types';
import { cutFace, doorTagKey, isConcWall, nearestSeg, openingSize, openingsOf, pageKey, scaleAt, tagOwn, wallTypeOf, type Opening, type QtoModel, type Shape, type TItem } from './model';
import { dist, segDist, type Pt } from './geometry';
import { edgeFlags } from './rooms';
import { roomOpeningOps } from './roomops';
import { roomDoorRefusal } from './roomdraw';

export interface BesideOpening {
  /** the door / opening on the wall */
  o: Opening;
  /** the room's outline it goes on, and where */
  shape: string;
  at: Pt;
  w: number | null;
  h: number | null;
  /** an opening's sill (m); null: not known, to be asked. Doors 0 */
  sill: number | null;
}

/** how much further than half its width a wall may lie from the room's edge and still be beside it (m) */
const BESIDE = 0.15;
/** two edges are along each other up to this angle (its sine) */
const ALONG = 0.17;
/** a door's middle may lie this far past the end of an edge (m): the joints of an arc */
const PAST = 0.05;

const r3 = (x: number | null) => (x === null ? '?' : x.toFixed(3));
/** the size of an opening as its sill is asked for: once per size */
export const sizeKey = (x: { w: number | null; h: number | null }) => r3(x.w) + 'x' + r3(x.h);

function widthOf(m: QtoModel, it: TItem, s: Shape, seg: number): number {
  return (isConcWall(it.sk) ? tagOwn(s.sg[seg]).w ?? s.xw ?? wallTypeOf(m, it, s.sg[seg])?.w : null) ?? it.d ?? 0;
}

/** where on the room's outline a point of a wall lies: on the nearest wall edge along the wall's own direction, within tol */
function onEdge(room: Shape, p: Pt, dir: Pt | null, tol: number, past: number): { at: Pt; d: number } | null {
  let best: { at: Pt; d: number } | null = null;
  const f = room.flat;
  for (let i = 0; i < f.length; i++) {
    const a = f[i], b = f[(i + 1) % f.length], L = dist(a, b);
    if (!L) continue;
    const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    if (dir) {
      if (Math.abs(u[0] * dir[1] - u[1] * dir[0]) > ALONG) continue;
      const t = (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
      if (t < -past || t > L + past) continue;
    }
    const h = segDist(p, a, b);
    if (h.d > tol || (best && h.d >= best.d)) continue;
    if (edgeFlags(room.sg[nearestSeg(room, h.q).seg]).open) continue;
    best = { at: h.q, d: h.d };
  }
  return best;
}

/** where an opening stands on its wall, and which way the wall runs there */
function onWall(s: Shape, o: Opening): { p: Pt; dir: Pt } | null {
  let best: { p: Pt; dir: Pt; d: number } | null = null;
  for (let i = 0; i + 1 < s.flat.length; i++) {
    const a = s.flat[i], b = s.flat[i + 1], L = dist(a, b);
    if (!L) continue;
    const h = segDist([o.x, o.y], a, b);
    if (!best || h.d < best.d) best = { p: h.q, dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], d: h.d };
  }
  return best;
}

/** the sills given to openings of each size so far, where they all agree (0 says nothing: from the floor, or not given) */
function knownSills(m: QtoModel): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const o of m.roomOpenings) {
    if (o.k !== 'open' || !o.sill) continue;
    const k = sizeKey(o), had = out.get(k);
    out.set(k, had === undefined || had === o.sill ? o.sill : null);
  }
  return out;
}

/**
 * The doors and openings on the walls beside a room (their line along one of its edges, no further from it than half their width
 * + 15 cm) and on the walls and lengths linked to it, that the room does not have. One it has: at the same place, or the same
 * door / size anywhere on its edges (put there by hand, not to the centimetre), one for one. The same door on two walls along
 * one edge (blockwork and its cladding) is one door.
 */
export function openingsBeside(m: QtoModel, roomId: string): BesideOpening[] {
  if (!m.fin.roomById.has(roomId)) return [];
  const priv = !!m.itemById.get(roomId)?.priv;
  const outlines = (m.shapesByItem.get(roomId) ?? []).filter((s) => s.k === 'poly');
  if (!outlines.length) return [];
  /** v0.29 the side of a cut-out it is beside, where those are walls */
  const cutEdge = (s: Shape, p: Pt, dir: Pt, tol: number, past: number) => {
    if (!m.fin.roomById.get(roomId)!.cfw) return null;
    const l = s.holes.flatMap((_, i) => onEdge(cutFace(s, i), p, dir, tol, past) ?? []).filter((e) => !roomDoorRefusal(m, s.id, e.at));
    return l.sort((a, b) => a.d - b.d)[0] ?? null;
  };
  const linked = new Set((m.fin.partsByRoom.get(roomId) ?? []).filter((p) => p.rk === 'link').map((p) => p.id));
  const found: (BesideOpening & { sc: number })[] = [];
  const add = (o: Opening, s: Shape, at: Pt, sc: number) => {
    const z = openingSize(m, o);
    found.push({ o, shape: s.id, at, w: z.w, h: z.h, sill: o.k === 'door' ? 0 : o.sill || null, sc });
  };
  const pages = new Map<string, Shape[]>();
  for (const s of outlines) { const k = pageKey(s.dwg, s.pg); (pages.get(k) ?? pages.set(k, []).get(k)!).push(s); }
  for (const [page, rooms] of pages) for (const w of m.shapesByPage.get(page) ?? []) {
    if (w.k !== 'line') continue;
    const it = m.itemById.get(w.ti), isLinked = linked.has(w.ti);
    // (a private wall is seen by its owner alone: nothing of it goes into a room of everybody's)
    if (!it || !(isLinked || it.kind === 'wall') || (it.priv && !priv)) continue;
    for (const o of m.openingsByShape.get(w.id) ?? []) {
      const p = onWall(w, o);
      const sc = p && scaleAt(m, w.dwg, w.pg, p.p).sc;
      if (!p || !sc) continue;
      const tol = (widthOf(m, it, w, o.seg) / 2 + BESIDE) / sc;
      let beside = false;
      for (const s of rooms) {
        const e = onEdge(s, p.p, p.dir, tol, PAST / sc) ?? cutEdge(s, p.p, p.dir, tol, PAST / sc);
        if (e) { beside = true; add(o, s, e.at, sc); }
      }
      // (linked to the room but drawn away from its edges: its door is the room's all the same, on the nearest edge)
      if (!beside && isLinked) {
        const near = rooms.map((s) => ({ s, e: onEdge(s, p.p, null, Infinity, 0) })).filter((x) => x.e).sort((a, b) => a.e!.d - b.e!.d)[0];
        if (near) add(o, near.s, near.e!.at, sc);
      }
    }
  }
  // the same spot: closer to each other than half the wider one
  const same = (a: { at: Pt; w: number | null }, b: { at: Pt; w: number | null }, sc: number) => dist(a.at, b.at) * sc < Math.max(a.w ?? 0, b.w ?? 0, 0.2) / 2;
  // (a door of the schedule before a plain opening at its place; then as they were placed)
  found.sort((a, b) => Number(b.o.k === 'door') - Number(a.o.k === 'door') || Number(!!b.o.door) - Number(!!a.o.door) || (a.o.id < b.o.id ? -1 : 1));
  const has = outlines.flatMap((s) => openingsOf(m.openingsByShape, s).filter((o) => o.room).map((o) => ({ o, shape: s.id, at: [o.x, o.y] as Pt, ...openingSize(m, o),
    // (v0.29 it stands for a door counted beside the room, not for one of a wall)
    used: !!o.wo?.startsWith('sh:') })));
  const one: typeof found = [];
  for (const x of found) {
    if (one.some((y) => y.shape === x.shape && same(x, y, x.sc))) continue;
    one.push(x);
  }
  const left = one.filter((x) => {
    const at = has.find((h) => h.shape === x.shape && same(x, h, x.sc));
    if (at) at.used = true;
    return !at;
  });
  const key = (o: Opening, z: { w: number | null; h: number | null }) => (o.k === 'door' ? 'd:' + (o.door ?? doorTagKey(o.tag)) : 'o:' + sizeKey(z));
  const sills = knownSills(m);
  return left.filter((x) => {
    const h = has.find((y) => !y.used && key(y.o, y) === key(x.o, x));
    if (h) h.used = true;
    return !h;
  }).map(({ sc: _sc, ...x }) => ({ ...x, sill: x.sill ?? sills.get(sizeKey(x)) ?? null }));
}

const nr = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** "2 doors and 1 window on the walls beside it are not in this room." */
export function besideText(l: BesideOpening[]): string {
  const d = l.filter((x) => x.o.k === 'door').length, w = l.length - d;
  return `${[d ? nr(d, 'door') : '', w ? nr(w, 'window') : ''].filter(Boolean).join(' and ')} on the walls beside it ${l.length === 1 ? 'is' : 'are'} not in this room.`;
}

/** the window sizes whose sill has to be asked, each once */
export function sillsToAsk(l: BesideOpening[]): { key: string; w: number | null; h: number | null }[] {
  const out = new Map<string, { key: string; w: number | null; h: number | null }>();
  for (const x of l) if (x.o.k === 'open' && x.sill === null) out.set(sizeKey(x), { key: sizeKey(x), w: x.w, h: x.h });
  return [...out.values()];
}

/** them in the room, with tag and size; `sills`: what was answered, by size (0 = from the floor) */
export function takeOverOps(m: QtoModel, l: BesideOpening[], sills: ReadonlyMap<string, number> = new Map()): Op[] {
  const ops: Op[] = [];
  for (const x of l) {
    const r = roomOpeningOps(m, x.shape, { k: x.o.k, x: x.at[0], y: x.at[1], door: x.o.door, tag: x.o.tag, w: x.o.w, h: x.o.h, sill: x.sill ?? sills.get(sizeKey(x)) ?? null, wo: x.o.id });
    if (!('error' in r)) ops.push(...r.ops);
  }
  return ops;
}
