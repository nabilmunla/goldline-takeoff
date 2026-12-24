// v0.24 (items 3 and 8) who measured what: a quantity shared out between the people who drew it. The one place that
// says so: the People filter (showfilter.ts), the filled copy's column per person and the BOQ tab all ask here.
//
// Who a quantity counts for:
// - a shape: who drew it (owners.ts ownerOf: `by`, else its take-off's owner). Someone who corrected it later is "also
//   edited by" in its history, not a measurer. A copy counts for who made the copy.
// - doors and openings on a wall: who drew the wall (no person is kept on them); a door counter's point: who put it.
// - a room's floor, skirting, walls, soffit, waterproofing: who drew the outline; several outlines: by their areas.
// - a ceiling, bulkhead or gap with shapes of its own: who drew those. "Full room", typed or miscellaneous quantities
//   with nothing drawn: the owner of that part, else of the room.
// - nobody known (a take-off from before owners): '' - shown as "Not known".
//
// How: each person's shapes are measured alone (as ownerSplit does, for the measure asked), and the REAL figure is
// shared in those proportions (shareOut). Waste, Times, deductions, overlaps and unit factors are so shared, never
// worked out again per person: the total never moves.
import { doorQty, itemQty, mainMeasure, measureOf, qxId, shapeQtyAt, type ItemQty, type Measure, type QtoModel, type Shape, type TargetQty, type TItem } from './model';
import { ownerOf } from './owners';
import { linkedQty, roomQty, type Room, type RoomFinish } from './rooms';
import type { FinAtom } from './finishes';

/** username ('' = not known) -> their share. Added up, in any order, the shares give the quantity they were made from to the
 *  last bit; no share has the other sign. */
export type Split = ReadonlyMap<string, number>;

/**
 * `total` shared in the proportions of `gross` (what each person's shapes come to alone). Whoever has nothing there gets
 * no share; nobody has anything (a typed quantity): all of it is `fallback`'s. Every share is a whole number of the figure's
 * own last bits, so adding them rounds nothing; the largest takes the rest. The same Map, in the same order, on every PC.
 */
export function shareOut(total: number, gross: ReadonlyMap<string, number>, fallback: string): Split {
  const who = [...gross].filter(([, g]) => g > 0 && Number.isFinite(g)).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  if (!who.length) return new Map([[fallback, total]]);
  const all = who.reduce((t, [, g]) => t + g, 0);
  const out = new Map<string, number>();
  const bit = lastBit(total);
  let sum = 0;
  for (const [u, g] of who.slice(0, -1)) { const v = bit ? Math.round((total * (g / all)) / bit) * bit : 0; out.set(u, v); sum += v; }
  out.set(who[who.length - 1][0], total - sum);
  return out;
}

/** the value of the last bit of a figure (0 for 0) */
function lastBit(x: number): number {
  const a = Math.abs(x);
  if (!(a > 0) || !Number.isFinite(a)) return 0;
  let p = 2 ** Math.floor(Math.log2(a));
  // (the logarithm is rounded: next to a power of two it can be one out)
  if (p > a) p /= 2; else if (p * 2 <= a) p *= 2;
  return p * 2 ** -52;
}

/**
 * The shares to 3 decimals, adding up to `total` to 3 decimals, digit for digit: what is written into a file or shown
 * side by side. Largest remainder; between equals the username decides, so two PCs write the same.
 */
export function round3(split: Split, total: number): Split {
  const sign = total < 0 ? -1 : 1;
  const want = Math.round(Math.abs(total) * 1000);
  if (!split.size) return want ? new Map([['', (sign * want) / 1000]]) : new Map();
  const rows = [...split].map(([u, v]) => { const x = Math.max(0, v * sign * 1000); const n = Math.floor(x + 1e-6); return { u, n, rest: x - n }; });
  let left = want - rows.reduce((t, r) => t + r.n, 0);
  const order = [...rows].sort((a, b) => b.rest - a.rest || (a.u < b.u ? -1 : 1));
  for (let i = 0; left > 0; i++, left--) order[i % order.length].n++;
  for (let i = order.length - 1; left < 0; i = i ? i - 1 : order.length - 1) if (order[i].n > 0) { order[i].n--; left++; }
  return new Map(rows.map((r) => [r.u, r.n ? (sign * r.n) / 1000 : 0]));
}

// ------------------------------------------------------------------ what each person's shapes come to alone
type Gross = ReadonlyMap<string, number>;
interface Work {
  /** the model, its shapesByItem a copy of its own: some take-offs in it hold one person's shapes while they are measured */
  m: QtoModel;
  by: Map<string, Shape[]>;
  /** a take-off drawn by several people: each one's quantities alone, every measure */
  items: Map<string, Map<string, ItemQty>>;
  finishes: Map<string, Split>;
  /** the doors of each schedule row, by who drew the wall they are in or put the counter's point */
  doors: Map<string, Map<string, number>> | null;
}
const works = new WeakMap<QtoModel, Work>();
function workOf(m: QtoModel): Work {
  let w = works.get(m);
  if (!w) { const by = new Map(m.shapesByItem); w = { m: { ...m, shapesByItem: by }, by, items: new Map(), finishes: new Map(), doors: null }; works.set(m, w); }
  return w;
}
/** `measure` with these take-offs holding only this person's shapes */
function alone<T>(w: Work, ids: string[], user: string, measure: (m: QtoModel) => T): T {
  const was = ids.map((id) => [id, w.by.get(id)] as const);
  for (const [id, l] of was) if (l) w.by.set(id, l.filter((s) => ownerOf(w.m, s) === user));
  try { return measure(w.m); } finally { for (const [id, l] of was) if (l) w.by.set(id, l); }
}
const drewIn = (m: QtoModel, ids: string[], k?: Shape['k']): Set<string> => {
  const out = new Set<string>();
  for (const id of ids) for (const s of m.shapesByItem.get(id) ?? []) if (!k || s.k === k) out.add(ownerOf(m, s));
  return out;
};
const plus = (to: Map<string, number>, u: string, v: number) => to.set(u, (to.get(u) ?? 0) + v);
/** one person: all of it is his, nothing to measure */
const his = (who: ReadonlySet<string>): Gross => new Map([...who].map((u) => [u, 1]));

/** each person's shapes in a take-off, measured alone: the openings on them off, those of other take-offs not
 *  (they are shared out with the figure) */
function itemGross(m: QtoModel, it: TItem, measure: Measure): Gross {
  const who = drewIn(m, [it.id]);
  if (who.size < 2) return his(who);
  const w = workOf(m);
  let q = w.items.get(it.id);
  if (!q) { q = new Map([...who].map((u) => [u, alone(w, [it.id], u, (x) => itemQty(x, it, 2))])); w.items.set(it.id, q); }
  return new Map([...q].map(([u, x]) => [u, measureOf(x, measure)]));
}

function doorGross(m: QtoModel, id: string): Gross {
  const w = workOf(m);
  if (!w.doors) {
    const doors = (w.doors = new Map<string, Map<string, number>>());
    const add = (door: string, s: Shape) => plus(doors.get(door) ?? doors.set(door, new Map()).get(door)!, ownerOf(m, s), s.m);
    // (the same doors as m.doorCount: on walls that count, and a door counter's points)
    const on = new Map<string, Shape>();
    for (const it of m.items) {
      if (it.priv) continue;
      for (const s of m.shapesByItem.get(it.id) ?? []) { if (it.kind === 'wall') on.set(s.id, s); else if (it.dc && s.k === 'pt' && s.door) add(s.door, s); }
    }
    for (const o of m.openings) { const s = o.k === 'door' ? on.get(o.sh) : undefined; if (s && o.door) add(o.door, s); }
  }
  return w.doors.get(id) ?? new Map();
}

/** a take-off's (or a door schedule row's, ds:) quantity in one measure: adds up to measureOf(m.qty.get(itemId), measure),
 *  for a door row to doorQty's (its count, its subframe: by the doors of each). A take-off that isn't there: empty. Nothing drawn: its owner's. */
export function splitItem(m: QtoModel, itemId: string, measure: Measure): Split {
  if (itemId.startsWith('ds:')) return m.doorCount.has(itemId) ? shareOut(measureOf(doorQty(m, itemId), measure), doorGross(m, itemId), '') : new Map();
  const it = m.itemById.get(itemId), q = m.qty.get(itemId);
  if (!it || !q) return new Map();
  return shareOut(measureOf(q, measure), itemGross(m, it, measure), it.owner);
}

/** one line of a room (RoomFinish.key: 'floor', 'wall', a part's id ...), private rooms and lines without a code too:
 *  adds up to its `qty`. A line that isn't there: empty. */
export function splitFinish(m: QtoModel, roomId: string, key: string): Split {
  const room = m.fin.roomById.get(roomId), f = m.fin.qty.get(roomId)?.byKey.get(key);
  if (!room || !f) return new Map();
  const w = workOf(m), at = roomId + '/' + key;
  let s = w.finishes.get(at);
  if (!s) { const g = finishGross(m, w, room, f); s = shareOut(f.qty, g.by, g.or); w.finishes.set(at, s); }
  return s;
}

/** by whom a room's line was measured, and whose it is when nothing drawn says so */
function finishGross(m: QtoModel, w: Work, room: Room, f: RoomFinish): { by: Gross; or: string } {
  const all = m.fin.partsByRoom.get(room.id) ?? [];
  const owner = room.it.owner;
  /** each of these people's shapes in these take-offs alone, everything else of the room as it is */
  const each = (who: Set<string>, ids: string[], parts = all): Gross => (who.size < 2 ? his(who)
    : new Map([...who].map((u) => [u, alone(w, ids, u, (x) => roomQty({ m: x, room, parts }).byKey.get(f.key)?.raw ?? 0)])));
  /** what comes from the outline: by the floor area each one outlined */
  const outline = (): { by: Gross; or: string } => {
    const by = new Map<string, number>();
    for (const s of m.shapesByItem.get(room.id) ?? []) if (s.k === 'poly') plus(by, ownerOf(m, s), shapeQtyAt(m, s, null).area * s.m);
    return { by, or: owner };
  };
  if (f.role !== 'main') {
    // (">above", ">area": measured from the same shapes as their part)
    const p = m.fin.partById.get(f.key.split('>')[0]);
    if (!p) return outline();
    const or = p.it.owner || owner;
    // (what the room takes of it, of each one's shapes: the walls of an area with a height, a length × the linked height)
    if (p.rk === 'link') {
      const who = drewIn(m, [p.id]);
      return { by: who.size < 2 ? his(who) : new Map([...who].map((u) => [u, alone(w, [p.id], u, (x) => linkedQty(x, p, itemQty(x, p.it, 2)).v)])), or };
    }
    // (typed, or the full room: nothing of its own is measured - whoever made it)
    if (p.ak === 'misc') return { by: p.mq !== null ? new Map() : itemGross(m, p.it, p.mu === 'nr' ? 'cnt' : p.mu === 'm' ? 'len' : 'area'), or };
    if (p.full && !p.ak && (p.cat === 'floor' || p.cat === 'ceiling')) return { by: new Map(), or };
    // (only the shapes it is measured by: a bulkhead's lengths, a ceiling's areas)
    const k = p.cat === 'floor' || (p.cat === 'ceiling' && !p.ak) || p.wa ? 'poly' : 'line';
    return { by: each(drewIn(m, [p.id], k), [p.id]), or };
  }
  if (f.key === 'ceiling' && !room.cs && room.cm === 'manual') {
    // drawn by hand: by the areas drawn, before what other ceilings take off
    const parts = all.filter((p) => p.rk === 'ceil'), ids = parts.map((p) => p.id);
    return { by: each(drewIn(m, ids, 'poly'), ids, parts), or: owner };
  }
  if (f.key === 'gap' && room.gm === 'pick') {
    // edges picked: whose shape the edge is on
    const ids = [room.id, ...all.filter((p) => p.rk === 'ceil' || (p.rk === 'add' && p.cat === 'ceiling' && !p.ak)).map((p) => p.id)];
    return { by: each(drewIn(m, ids, 'poly'), ids), or: owner };
  }
  if (f.key === 'gap' && (room.cs || room.cm === 'manual')) {
    // all round the ceilings drawn: who drew the ceilings (one over the full room: the outline, as an auto ceiling)
    const drawn = all.filter((p) => (p.rk === 'ceil' && !room.cs) || (p.rk === 'add' && p.cat === 'ceiling' && !p.ak));
    if (!drawn.some((p) => p.full)) { const ids = drawn.map((p) => p.id); return { by: each(drewIn(m, ids, 'poly'), ids), or: owner }; }
  }
  return outline();
}

/** a Finishes Summary atom, coded or not: adds up to atom.qty. By what the atom comes from (`src`), not by the whole
 *  room: a room's line is splitFinish, a take-off with a code splitItem in its main measure. */
export function splitAtom(m: QtoModel, atom: FinAtom): Split {
  if (atom.room) return splitFinish(m, atom.room, atom.id.slice(atom.room.length + 1));
  const it = m.itemById.get(atom.id);
  return it ? splitItem(m, it.id, mainMeasure(it)) : new Map();
}

/** shares of several figures added up, made to give `total` to the last bit. Whoever comes to the other sign (a link with
 *  a factor below 0) gets none. Nothing measured (0): everyone who has a part in it, at 0. */
export function splitOf(total: number, shares: ReadonlyMap<string, number>): Split {
  if (total === 0) return new Map(shares.size ? [...shares.keys()].sort().map((u) => [u, 0]) : [['', 0]]);
  return shareOut(total, total < 0 ? new Map([...shares].map(([u, v]) => [u, -v])) : shares, '');
}

/**
 * What each BOQ line gets from this take-off, per person. Keys are the BOQ's line ids, as in bridge.ts takeoffTotals:
 * a line of the BOQ, or qx_<id> for a temporary line / additional item not matched to one. Each split adds up to that
 * line's total there (m.boqQty / m.targets), factors and unit conversions in. ALWAYS everyone: it takes no filter, and
 * the filled and combined copies are made from it.
 */
export function splitTargets(m: QtoModel): Map<string, Split> {
  const out = new Map<string, Split>();
  const line = (t: TargetQty): Split => {
    const by = new Map<string, number>();
    for (const p of t.parts) {
      let g: Split;
      if (p.fl) {
        const sum = new Map<string, number>();
        for (const id of m.fin.linkById.get(p.fl)?.atoms ?? []) for (const [u, v] of splitAtom(m, m.fin.atomById.get(id)!)) plus(sum, u, v);
        g = sum;
      } else g = splitItem(m, p.item.id, p.link.q);
      for (const [u, v] of p.v ? shareOut(p.v, g, '') : [...g].map(([x]) => [x, 0] as const)) plus(by, u, v);
    }
    return splitOf(t.total, by);
  };
  for (const [id, t] of m.boqQty) out.set(id, line(t));
  for (const d of m.dummies) {
    const t = d.map ? undefined : m.targets.get(d.id), id = qxId(d.id);
    // (its line in the BOQ copy can have links of its own too: one figure there)
    const b = t && m.boqQty.get(id);
    if (t) out.set(id, line(b ? { total: b.total + t.total, parts: [...b.parts, ...t.parts] } : t));
  }
  return out;
}
