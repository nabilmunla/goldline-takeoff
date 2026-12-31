// v0.24 (items 3 and 5) the one filter of an open take-off: whose (People), what (floors, false ceilings ...), one single
// thing ("Show only this") and headings. Set in one place, it holds on the drawing, in the list and in Finalize.
//
// SCREEN ONLY. It is applied on the way to the screen, to a model that counts everyone and everything. It is never
// given to, and never stored in:
// - buildQtoModel (every total, flag and warning, "Differs");
// - links: a Finishes link keeps a filter of its own (fl: `flt`, finishes.ts FinFilter). Nothing from here goes into it,
//   People least of all, or a link would count one person for ever;
// - the filled copy, the combined copy and the take-off's Export: always everyone, always all.
// An Excel made from Finalize is the one file that contains what is shown - and says so (filterWords).
// The state is the open project's: not saved, cleared when it is closed.
import { doorQty, measureOf, type Measure, type QtoModel, type Shape, type TItem } from './model';
import type { FinAtom } from './finishes';
import type { RoomFinish } from './rooms';
import { ownerOf, shownFor } from './owners';
import { lineTotals } from './additional';
import { splitAtom, splitFinish, splitItem, splitTargets, type Split } from './peoplesplit';

export type WhatKey = 'floor' | 'skirting' | 'wall' | 'ceiling' | 'soffit' | 'bulkhead' | 'gap' | 'wp' | 'block' | 'door' | 'struct' | 'other';
/** in the order of the What menu, with its words */
export const WHAT_KEYS: WhatKey[] = ['floor', 'skirting', 'wall', 'ceiling', 'soffit', 'bulkhead', 'gap', 'wp', 'block', 'door', 'struct', 'other'];
export const WHAT_LABEL: Record<WhatKey, string> = {
  floor: 'Floors', skirting: 'Skirting', wall: 'Wall finishes', ceiling: 'False ceilings', soffit: 'Soffits', bulkhead: 'Bulkheads', gap: 'Shadow gaps',
  wp: 'Waterproofing', block: 'Blockwork walls', door: 'Doors and openings', struct: 'Structure', other: 'Other take-offs',
};

/** The four parts are combined with "and"; inside one part, with "or". Never changed in place: a new object per change. */
export interface ShowFilter {
  /** usernames; null = everyone. What nobody is known to have measured ('') is shown with any choice of people */
  people: ReadonlySet<string> | null;
  /** null = everything */
  what: ReadonlySet<WhatKey> | null;
  /** "Show only this": ids of take-offs (a room: all of it), of a room's parts, or of one finish line, written as its atom
   *  id "<room id>/<RoomFinish.key>" (a floor or a skirting has no id of its own); null = all */
  only: ReadonlySet<string> | null;
  /** heading ids, each with everything under it; '' = no heading; [] = all. A room's part goes with its room */
  heads: string[];
}
export const NO_FILTER: ShowFilter = { people: null, what: null, only: null, heads: [] };
export const isOn = (f: ShowFilter): boolean => !!f.people || !!f.what || !!f.only || f.heads.length > 0;

/** a figure under the filter: what is shown of it, and the whole. They are the same number (===) when nothing is taken
 *  away, so "66.00 of 133.92 m²" is written exactly when shown !== all */
export interface Shown { shown: number; all: number }

/**
 * The sign, the same words on the drawing, over the list, in Finalize and in its Excel: "Showing only: Ahmed, Sara ·
 * False ceilings". '' when the filter is off. People, then what, then the single thing, then headings; more than three
 * of one sort: "5 people". `me`: whose screen it is - only his own is "yours".
 */
export function filterWords(m: QtoModel, f: ShowFilter, nameOf: (username: string) => string, me = ''): string {
  if (!isOn(f)) return '';
  const some = (names: string[], many: string) => (names.length > 3 ? `${names.length} ${many}` : names.join(', '));
  const parts: string[] = [];
  if (f.people) parts.push(f.people.size === 1 && me && f.people.has(me) ? 'yours' : some([...f.people].map(nameOf).sort((a, b) => a.localeCompare(b)), 'people') || 'nobody');
  if (f.what) parts.push(WHAT_KEYS.filter((k) => f.what!.has(k)).map((k) => WHAT_LABEL[k]).join(', ') || 'nothing');
  if (f.only) parts.push(some([...f.only].map((id) => onlyName(m, id)), 'things') || 'nothing');
  if (f.heads.length) parts.push(some(f.heads.map((h) => (h ? m.headingById.get(h)?.name ?? '(heading removed)' : '(no heading)')), 'headings'));
  return 'Showing only: ' + parts.join(' · ');
}
function onlyName(m: QtoModel, id: string): string {
  const it = m.itemById.get(id);
  if (it) return it.name;
  const cut = id.indexOf('/'), room = m.itemById.get(id.slice(0, cut)), fin = m.fin.qty.get(id.slice(0, cut))?.byKey.get(id.slice(cut + 1));
  return room && fin ? `${room.name} – ${fin.name}` : '(removed)';
}

/** what a line of a room is. The room says whether its main ceiling is the soffit (`cs`): the finish type does not */
export function whatOfFinish(m: QtoModel, roomId: string, f: Pick<RoomFinish, 'key' | 'type'>): WhatKey {
  switch (f.type) {
    case 'Floor': return 'floor';
    case 'Skirting': return 'skirting';
    case 'Wall': case 'Plaster': case 'Above ceiling': return 'wall';
    case 'Ceiling': return f.key.endsWith('>above') || (f.key === 'ceiling' && !!m.fin.roomById.get(roomId)?.cs) ? 'soffit' : 'ceiling';
    case 'Bulkhead': return 'bulkhead';
    case 'Shadow gap': return 'gap';
    case 'Horizontal WP': case 'Vertical WP': return 'wp';
    default: return 'other';
  }
}

/**
 * What a take-off or a Finishes Summary atom is. A room is many things at once and has no key of its own: null (whatsOf
 * lists them). A take-off linked to a room keeps its own nature here (a blockwork wall stays 'block'), its atom is what it
 * counts as in the room ('wall').
 */
export function whatOf(m: QtoModel, x: TItem | FinAtom): WhatKey | null {
  if ('role' in x) {
    if (x.room) return whatOfFinish(m, x.room, { key: x.id.slice(x.room.length + 1), type: x.type });
    const it = m.itemById.get(x.id);
    return it ? whatOf(m, it) : 'other';
  }
  if (x.kind === 'room') return null;
  if (x.id.startsWith('ds:') || x.dc) return 'door';
  if (x.sk || x.kind === 'beam') return 'struct';
  if (x.kind === 'wall') return 'block';
  const p = m.fin.partById.get(x.id);
  if (p) return p.ak === 'bh' ? 'bulkhead' : p.ak === 'up' ? 'wp' : p.ak === 'misc' ? 'other' : p.cat;
  // (a count with the size of an opening: windows, openings deducted from walls)
  return x.kind === 'count' && x.ow ? 'door' : 'other';
}

/** everything a take-off is: a room's lines all together; a take-off linked to a room, itself and what it counts as there */
export function whatsOf(m: QtoModel, it: TItem): ReadonlySet<WhatKey> {
  const out = new Set<WhatKey>();
  const own = whatOf(m, it);
  if (own) out.add(own);
  const room = it.kind === 'room' ? it.id : it.rk === 'link' ? it.rm ?? '' : '';
  for (const f of m.fin.qty.get(room)?.finishes ?? []) if (it.kind === 'room' || f.key === it.id) out.add(whatOfFinish(m, room, f));
  return out;
}

const IN_ROOMS: WhatKey[] = ['floor', 'skirting', 'wall', 'ceiling', 'soffit', 'bulkhead', 'gap', 'wp'];
/**
 * v0.25.0 the Show menu: what this take-off has, and what can be asked for. With rooms, a finish none of them has can be too
 * (they are hatched then); anything else that is not there would only leave an empty drawing.
 */
export function whatsHere(m: QtoModel): { has: ReadonlySet<WhatKey>; offer: WhatKey[] } {
  const has = new Set<WhatKey>();
  for (const it of m.items) for (const k of whatsOf(m, it)) has.add(k);
  // (doors and openings placed on walls and in rooms are no take-offs of their own)
  for (const l of m.openingsByShape.values()) if (l.length) { has.add('door'); break; }
  const rooms = m.items.some((it) => it.kind === 'room');
  return { has, offer: WHAT_KEYS.filter((k) => has.has(k) || (rooms && IN_ROOMS.includes(k))) };
}

// ------------------------------------------------------------------ what passes
interface Pass { items: Map<string, boolean>; lines: Map<string, boolean> }
const passes = new WeakMap<QtoModel, WeakMap<ShowFilter, Pass>>();
/** (kept per model and filter: neither is ever changed, a new one is made) */
function passOf(m: QtoModel, f: ShowFilter): Pass {
  let by = passes.get(m);
  if (!by) passes.set(m, (by = new WeakMap()));
  let p = by.get(f);
  if (!p) by.set(f, (p = { items: new Map(), lines: new Map() }));
  return p;
}
const kept = (at: Map<string, boolean>, id: string, f: () => boolean): boolean => { let v = at.get(id); if (v === undefined) at.set(id, (v = f())); return v; };

/** under one of these headings, at any depth ('' = under none) */
function underHeads(m: QtoModel, par: string, heads: string[]): boolean {
  if (!heads.length) return true;
  let h = par ? m.headingById.get(par) : undefined;
  if (!h) return heads.includes('');
  for (let guard = 0; h && guard < 50; guard++) { if (heads.includes(h.id)) return true; h = h.par ? m.headingById.get(h.par) : undefined; }
  return false;
}
/** is this line of a room picked by "Show only this": the line, the room, or the part it is made from */
const lineOnly = (roomId: string, f: Pick<RoomFinish, 'key' | 'src'>, only: ReadonlySet<string> | null): boolean =>
  !only || only.has(roomId) || only.has(roomId + '/' + f.key) || only.has(f.key.split('>')[0]) || f.src.some((id) => only.has(id));

/** a line of a room under what, only and heads (people decide how much of it is shown, not whether) */
export function linePasses(m: QtoModel, roomId: string, fin: Pick<RoomFinish, 'key' | 'type' | 'src'>, f: ShowFilter): boolean {
  if (!f.what && !f.only && !f.heads.length) return true;
  return kept(passOf(m, f).lines, roomId + '/' + fin.key, () => (!f.what || f.what.has(whatOfFinish(m, roomId, fin)))
    && lineOnly(roomId, fin, f.only) && underHeads(m, m.fin.roomById.get(roomId)?.par ?? '', f.heads));
}

/** a door mark's doors on the door counters picked with "Show only this" (its row not picked itself) */
function onCounters(m: QtoModel, door: string, f: ShowFilter): number {
  let n = 0;
  for (const id of f.only ?? []) {
    const it = m.itemById.get(id);
    if (it?.dc && !it.priv) for (const s of m.shapesByItem.get(id) ?? []) if (s.k === 'pt' && s.door === door && (!f.people || f.people.has(ownerOf(m, s)))) n += s.m;
  }
  return n;
}

/** a take-off, or a door schedule row (a door, under no heading), under what, only and heads. A room: one of its lines is. */
export function itemPasses(m: QtoModel, id: string, f: ShowFilter): boolean {
  if (!f.what && !f.only && !f.heads.length) return true;
  return kept(passOf(m, f).items, id, () => {
    if (id.startsWith('ds:')) return (!f.what || f.what.has('door')) && (!f.only || f.only.has(id) || onCounters(m, id, f) > 0) && underHeads(m, '', f.heads);
    const it = m.itemById.get(id);
    if (!it) return false;
    if (it.kind === 'room') {
      if (!underHeads(m, it.par, f.heads)) return false;
      if (!f.what && (!f.only || f.only.has(id))) return true;
      return !!m.fin.qty.get(id)?.finishes.some((x) => linePasses(m, id, x, f));
    }
    const room = it.rm ? m.itemById.get(it.rm) : undefined;
    // (a room's part goes with its room; a take-off linked to one is in the list under its own heading too)
    if (!((!room || it.rk === 'link') && underHeads(m, it.par, f.heads)) && !(room && underHeads(m, room.par, f.heads))) return false;
    if (f.what && ![...whatsOf(m, it)].some((k) => f.what!.has(k))) return false;
    if (!f.only || f.only.has(id)) return true;
    // (its room, or a line of its room it is measured for)
    return !!room && (f.only.has(room.id) || !!m.fin.qty.get(room.id)?.finishes.some((x) => x.src.includes(id) && f.only!.has(room.id + '/' + x.key)));
  });
}

/** what of a figure is shown for these people: their shares and nobody's; the figure itself when nothing is taken off it */
function shareShown(all: number, split: () => Split, people: ReadonlySet<string> | null): Shown {
  if (!people || !all) return { shown: all, all };
  let shown = 0, off = false;
  for (const [u, v] of split()) if (!u || people.has(u)) shown += v; else if (v) off = true;
  return { shown: off ? shown : all, all };
}

/**
 * Is this shape on the drawing (and so: can it be picked, is it counted by a window select)?
 * People: as owners.ts shownFor - one person drew it or changed it since, or nobody is known to own it. Mind the
 * difference: the FIGURE of a shape counts for who drew it only (peoplesplit.ts).
 * What: one of whatsOf its take-off. With What on a room's outline is not shown: its floor, walls... are painted, and the
 * room is picked, through coverage.ts. Only, heads: as for its take-off (a room's outline: with any line of the room;
 * v0.30 the lines of a length: with any finish on them).
 */
export function shapeShown(m: QtoModel, s: Shape, f: ShowFilter): boolean {
  if (!shownFor(m, s, f.people)) return false;
  if (f.what && m.itemById.get(s.ti)?.kind === 'room') return false;
  return itemPasses(m, s.ti, f) || !!m.finsByLine.get(s.ti)?.some((x) => itemPasses(m, x, f));
}

/** a take-off's quantity in one measure, as the list shows it: the shares (splitItem) of the people picked and of nobody
 *  known; 0 when what / only / heads leave the take-off out. A room: shown when one of its lines is.
 *  `all` is measureOf(m.qty) itself. */
export function shownQty(m: QtoModel, itemId: string, measure: Measure, f: ShowFilter): Shown {
  const q = itemId.startsWith('ds:') ? doorQty(m, itemId) : m.qty.get(itemId);
  const all = q ? measureOf(q, measure) : 0;
  // (a door counter picked: the doors on it, not those of the same mark on walls)
  const doors = m.doorCount.get(itemId);
  if (doors && f.only && !f.only.has(itemId)) return { shown: itemPasses(m, itemId, f) ? (all / doors) * onCounters(m, itemId, f) : 0, all };
  return itemPasses(m, itemId, f) ? shareShown(all, () => splitItem(m, itemId, measure), f.people) : { shown: 0, all };
}

/** the same for one line of a room, with or without a code, private rooms too (atoms are not made for those) */
export function shownFinish(m: QtoModel, roomId: string, key: string, f: ShowFilter): Shown {
  const fin = m.fin.qty.get(roomId)?.byKey.get(key);
  if (!fin) return { shown: 0, all: 0 };
  return linePasses(m, roomId, fin, f) ? shareShown(fin.qty, () => splitFinish(m, roomId, key), f.people) : { shown: 0, all: fin.qty };
}

/**
 * The Finishes Summary under the filter, in the order of m.fin.atoms: each atom that passes, with its shown share as
 * `qty`. An atom of which nothing is shown is left out; one that is 0 for everyone stays, but not with People (review 2
 * M3: a filter by person lists what is theirs). Finalize's tabs and the list's
 * finish lines take their figures from here and from shownFinish only: give the result to finishes.ts summarize /
 * summarizeByType / miscSummary as `shown` ({ ...atom, qty }). Links are still made and checked on the real
 * model: `atom` is m.fin's own object, never a changed one.
 */
export function shownAtoms(m: QtoModel, f: ShowFilter): { atom: FinAtom; qty: number }[] {
  const out: { atom: FinAtom; qty: number }[] = [];
  for (const atom of m.fin.atoms) {
    const fin = atom.room ? m.fin.qty.get(atom.room)?.byKey.get(atom.id.slice(atom.room.length + 1)) : undefined;
    if (!(fin ? linePasses(m, atom.room, fin, f) : itemPasses(m, atom.id, f))) continue;
    const { shown } = shareShown(atom.qty, () => splitAtom(m, atom), f.people);
    if (shown || (!atom.qty && !f.people)) out.push({ atom, qty: shown });
  }
  return out;
}

/** the BOQ tab's Take-off column: a BOQ line's total (`line` as in peoplesplit.ts splitTargets) and what the people picked
 *  gave it. PEOPLE ONLY: what, only and heads change nothing here. "Differs", links and warnings use `all`. */
export function shownTarget(m: QtoModel, line: string, f: Pick<ShowFilter, 'people'>): Shown {
  const who = () => { let t = targets.get(m); if (!t) targets.set(m, (t = splitTargets(m))); return t; };
  return shareShown(lineTotals(m).get(line) ?? 0, () => who().get(line) ?? new Map(), f.people);
}
const targets = new WeakMap<QtoModel, Map<string, Split>>();
