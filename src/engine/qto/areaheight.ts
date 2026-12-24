// v0.24 (item 4) an area take-off with a height: a shaft drawn on the plan, its walls = perimeter × height (ItemQty.warea).
// What it counts as (ti `aq`, model.ts countsAs) says which of its two m² figures is its main one, what a new link to an m²
// line takes, and which of the two its deducted openings come off. The changes made here never move a figure that is in the
// BOQ already without asking: countsAsChange says which figures a choice would move, from what to what (review A4).
import type { Op } from '../types';
import { countsAs, itemQty, mainMeasure, measureOf, qxId, type Link, type Measure, type QtoModel, type TItem } from './model';
import { lineTotals } from './additional';
import { CAT_NAME, roomQty } from './rooms';
import { unitFactor } from './units';

/** can it have a height: a plain area - not a slab, a raft, a stair (their own formwork), not a room's own finish */
export const canHaveHeight = (it: Pick<TItem, 'kind' | 'sk' | 'rk'>): boolean => it.kind === 'area' && !it.sk && it.rk !== 'add' && it.rk !== 'ceil';

/**
 * Where a take-off's plan area is used although it has (or is being given) a height - for the question "Linked by its plan
 * area. Use the wall area?":
 * links: its links that take the plan area; finish: a finish code's link in Finalize takes it; room: a room's wall finish does.
 * `moves`: openings come off its plan area and something in the BOQ takes that (or the volume made of it): counting as wall area
 * takes them off the walls instead, so that figure changes too.
 */
export function planLinks(m: QtoModel, ti: string): { links: Link[]; finish: boolean; room: boolean; moves: boolean } {
  const it = m.itemById.get(ti);
  const all = it ? (m.linksByItem.get(ti) ?? []).filter((l) => !l.dup) : [];
  const plan = !!it && countsAs(it) === 'area';
  const room = !!it && it.rk === 'link' && m.fin.partById.get(ti)?.cat === 'wall';
  return {
    links: all.filter((l) => l.q === 'area'),
    finish: plan && !!m.fin.atomById.get(ti)?.link,
    room: plan && room,
    moves: plan && !!it.ded.length && (it.rk === 'link' || all.some((l) => l.q === 'area' || l.q === 'vol')),
  };
}

/**
 * Give an area a height, change it, or take it off (null). A first height makes it count as wall area - unless the plan area
 * is in use where that would change a figure in the BOQ by itself (planLinks: finish, room, moves): then it goes on counting
 * as plan area, and "Use the wall area?" asks. A choice made since then stays.
 */
export function areaHeightOps(m: QtoModel, ti: string, ah: number | null): Op[] {
  const it = m.itemById.get(ti);
  if (!it || !canHaveHeight(it)) return [];
  if (!ah || !(ah > 0)) return [[ti, 'ah', null], [ti, 'aq', null]];
  if (it.ah) return [[ti, 'ah', ah]];
  const u = planLinks(m, ti);
  return [[ti, 'ah', ah], [ti, 'aq', u.finish || u.room || u.moves ? 'area' : null]];
}

/** "Counts as: Wall area / Plan area". Links stay as they were made (planLinks says which take the plan area) */
export function countsAsOps(m: QtoModel, ti: string, what: 'warea' | 'area'): Op[] {
  return m.itemById.get(ti)?.ah ? [[ti, 'aq', what === 'area' ? 'area' : null]] : [];
}

/** does "Linked by its plan area. Use the wall area?" belong here: it has a height, and something in the BOQ takes its plan
 *  area. Not when a link takes the wall area too: then somebody chose the plan area for the other line */
export function asksWallArea(m: QtoModel, it: TItem): { links: number; finish: boolean; room: boolean } | null {
  if (!it.ah) return null;
  const u = planLinks(m, it.id);
  if (!(u.links.length || u.finish || u.room) || (m.linksByItem.get(it.id) ?? []).some((l) => l.q === 'warea')) return null;
  return { links: u.links.length, finish: u.finish, room: u.room };
}

/** a figure that a change would move: a line of the BOQ (a temporary line, an additional item), or a room's finish that no BOQ
 *  line takes yet */
export interface Move { id: string; name: string; unit: string; was: number; now: number; boq: boolean }

/** what choosing "Counts as" for these take-offs does, and which figures already in use it would move: with any, it is asked
 *  first. The one way in, for one take-off and for several. Their links by the plan area go along to the wall area when "Use the
 *  wall area?" is open for them anyway - one question, not two. */
export function countsAsChange(m: QtoModel, ids: string[], what: 'warea' | 'area'): { ops: Op[]; moves: Move[] } {
  const its = ids.map((id) => m.itemById.get(id)).filter((it): it is TItem => !!it && !!it.ah && countsAs(it) !== what);
  const plain = its.flatMap((it) => countsAsOps(m, it.id, what));
  const moves = areaMoves(m, plain);
  if (!moves.length || what === 'area') return { ops: plain, moves };
  const ops = its.flatMap((it) => (asksWallArea(m, it) ? useWallAreaOps(m, it.id) : countsAsOps(m, it.id, what)));
  return { ops, moves: areaMoves(m, ops) };
}

/**
 * The figures that these changes (of this file: `aq` of a take-off, the measure of a link, a link taken out) would move, old
 * and new. Worked out with the app's own functions on the changed take-offs alone, not a second model: the same as after it
 * (tests/r024-countsas.test.ts compares).
 */
export function areaMoves(m: QtoModel, ops: Op[]): Move[] {
  const its = new Map<string, TItem>(), lk = new Map<string, Measure | null>();
  for (const [e, f, v] of ops) {
    const it = f === 'aq' ? m.itemById.get(e) : undefined;
    if (it) its.set(e, { ...it, aq: v === 'area' ? 'area' : undefined });
    else if (f === 'del' && v) lk.set(e, null);
    else if (f === 'q') lk.set(e, v as Measure);
  }
  if (!its.size) return [];
  const itemById = new Map(m.itemById), qty = new Map(m.qty);
  for (const [id, it] of its) itemById.set(id, it);
  const m2: QtoModel = { ...m, itemById, qty };
  for (const [id, it] of its) qty.set(id, itemQty(m2, it));
  const realOf = (to: string) => (to.startsWith('b:') ? to.slice(2) : m.dummyById.get(to)?.map ?? qxId(to));
  const unitOf = (to: string) => (to.startsWith('b:') ? m.boqById.get(to.slice(2))?.unit : m.dummyById.get(to)?.unit) ?? '';
  const by = new Map<string, { to: string; d: number }>(), rooms: Move[] = [];
  const add = (to: string, d: number) => { const k = realOf(to), x = by.get(k) ?? by.set(k, { to, d: 0 }).get(k)!; x.d += d; };
  // its own links (the same measure to one line twice counts once, as in model.ts)
  for (const [id, it] of its) {
    if (it.priv || it.rk === 'add' || it.rk === 'ceil') continue;
    const once = new Set<string>();
    for (const l of [...(m.linksByItem.get(id) ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (!l.dup) add(l.to, -measureOf(m.qty.get(id)!, l.q) * l.f * unitFactor(unitOf(l.to), l.q));
      const q = lk.has(l.id) ? lk.get(l.id)! : l.q, k = realOf(l.to) + '>' + q;
      if (!q || once.has(k)) continue;
      once.add(k);
      add(l.to, measureOf(qty.get(id)!, q) * l.f * unitFactor(unitOf(l.to), q));
    }
  }
  // the finishes: its own code, and those of the rooms it is linked to; into the BOQ by their code's link
  const atom = (id: string, d: number): boolean => {
    const l = m.fin.linkById.get(m.fin.atomById.get(id)?.link ?? '');
    if (l && d) add(l.to, d * unitFactor(unitOf(l.to), m.targets.get(l.to)?.parts.find((p) => p.fl === l.id)?.link.q ?? 'area'));
    return !!l;
  };
  for (const [id, it] of its) { const a = m.fin.atomById.get(id); if (a) atom(id, measureOf(qty.get(id)!, mainMeasure(it)) - a.qty); }
  for (const r of new Set([...its.keys()].map((id) => m.fin.partById.get(id)?.room))) {
    const room = r ? m.fin.roomById.get(r) : undefined, was = room && m.fin.qty.get(room.id);
    if (!room || !was) continue;
    const parts = (m.fin.partsByRoom.get(room.id) ?? []).map((p) => (its.has(p.id) ? { ...p, it: its.get(p.id)! } : p));
    const now = roomQty({ m: m2, room, parts });
    for (const f of was.finishes) {
      const v = now.byKey.get(f.key)?.qty ?? 0;
      if (!atom(room.id + '/' + f.key, v - f.qty)) rooms.push({ id: room.id + '/' + f.key, name: `${room.name}: ${f.role === 'main' && f.cat ? CAT_NAME[f.cat] : f.name}`, unit: f.unit, was: f.qty, now: v, boq: false });
    }
  }
  const moved = (x: { was: number; now: number }) => Math.abs(x.now - x.was) > 1e-6;
  const lines = [...by].map(([k, { to, d }]): Move => {
    const b = m.boqById.get(k), dm = m.dummyById.get(to), was = lineTotals(m).get(k) ?? 0;
    return { id: k, name: [b?.ref ?? dm?.ref, b?.desc ?? dm?.desc].filter(Boolean).join(' '), unit: b?.unit ?? dm?.unit ?? '', was, now: was + d, boq: true };
  });
  return [...lines, ...rooms].filter(moved);
}

/** "Use the wall area": it counts as its wall area, and its links by the plan area take the wall area (one to a line that takes
 *  the wall area already goes: it would count twice) */
export function useWallAreaOps(m: QtoModel, ti: string): Op[] {
  const it = m.itemById.get(ti);
  if (!it?.ah) return [];
  const real = (l: Link) => (l.to.startsWith('dm:') ? m.dummyById.get(l.to)?.map ?? l.to : l.to.slice(2));
  const all = m.linksByItem.get(ti) ?? [];
  const has = new Set(all.filter((l) => l.q === 'warea').map(real));
  const ops: Op[] = [[ti, 'aq', null]];
  for (const l of all) {
    if (l.q !== 'area') continue;
    if (has.has(real(l))) ops.push([l.id, 'del', true]);
    else { ops.push([l.id, 'q', 'warea']); has.add(real(l)); }
  }
  return ops;
}
