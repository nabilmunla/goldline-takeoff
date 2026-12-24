// v0.24 (items 3 and 5) what the take-off list shows under the filter (People, What, "Show only this", headings), "This sheet" and
// Find: which rows, how much of each, and what a heading adds up - never a part of a figure that looks like the whole.
import { mainMeasure, MEASURE_UNIT, type QtoModel, type Measure } from '../../engine/qto/model';
import { itemPasses, isOn, linePasses, shownFinish, shownQty, type ShowFilter, type Shown } from '../../engine/qto/showfilter';
import { ownerOf } from '../../engine/qto/owners';
import { floorArea, roomLines, type FinLine } from './roomui';

export interface ListQty extends Shown { ms: Measure }
/** a take-off's figure in the list */
export function rowQty(m: QtoModel, id: string, f: ShowFilter): ListQty {
  const it = m.itemById.get(id)!, ms = mainMeasure(it);
  return { ...shownQty(m, id, ms, f), ms };
}
/** something of it is of the people picked, or it is 0 for everyone */
const theirs = (q: Shown) => !!q.shown || !q.all;

/** with People, what has no figure at all is listed while nothing is drawn (one just made), or something drawn is theirs
 *  (a sheet without a scale) */
function unfigured(m: QtoModel, ids: string[], people: ReadonlySet<string>): boolean {
  const drawn = ids.flatMap((id) => m.shapesByItem.get(id) ?? []);
  return !drawn.length || drawn.some((s) => { const u = ownerOf(m, s); return !u || people.has(u); });
}

/** a room's lines, with the share shown of each */
export function shownLines(m: QtoModel, roomId: string, f: ShowFilter): (FinLine & { shown: number | null })[] {
  const lines = roomLines(m, roomId), q = m.fin.qty.get(roomId);
  if (!isOn(f)) return lines.map((l) => ({ ...l, shown: l.qty }));
  const part = !!f.what || !!f.only || f.heads.length > 0;
  // (review 2 M3: with People, once the room has an outline its 0 lines are left out too; one that only rounds to 0.00 is not 0)
  const own = !!f.people && !!m.shapesByItem.get(roomId)?.length;
  const keep = lines.map((l) => {
    const fin = q?.byKey.get(l.key);
    if (!fin) return part || own ? null : { ...l, shown: l.qty };
    const s = shownFinish(m, roomId, l.key, f);
    return linePasses(m, roomId, fin, f) && (own ? !!s.shown : theirs(s)) ? { ...l, shown: l.qty === null ? null : s.shown } : null;
  });
  // (a line that only gathers others - Waterproofing - goes with them)
  return lines.flatMap((l, i) => {
    if (l.qty === null && !q?.byKey.has(l.key)) {
      let kid = false, any = false;
      for (let k = i + 1; k < lines.length && lines[k].depth > l.depth; k++) { any = true; if (keep[k]) kid = true; }
      if (any) return kid ? [{ ...l, shown: null }] : [];
    }
    return keep[i] ? [keep[i]!] : [];
  });
}

/** is a take-off in the list under the filter? People: only one with a share of theirs, or with nothing figured yet (unfigured) */
export function rowShown(m: QtoModel, id: string, f: ShowFilter): boolean {
  if (!isOn(f)) return true;
  if (!itemPasses(m, id, f)) return false;
  if (!f.people) return true;
  if (m.itemById.get(id)?.kind === 'room') {
    return shownLines(m, id, f).some((l) => l.shown)
      || (!m.fin.qty.get(id)?.finishes.some((x) => x.qty) && unfigured(m, [id, ...(m.fin.partsByRoom.get(id) ?? []).map((p) => p.id)], f.people));
  }
  const v = rowQty(m, id, f);
  return !!v.shown || (!v.all && unfigured(m, [id], f.people));
}

export interface HeadSum { n: number; of: number; units: Map<string, Shown>; /** the rooms listed under it and their floor area */ rooms: number; floor: Shown }

/** a room's floor area under the filter: nothing when it is not listed; with People, the share of who outlined it */
function floorShown(m: QtoModel, id: string, f: ShowFilter, listed: boolean): Shown {
  const all = floorArea(m, id).all;
  if (!listed) return { shown: 0, all };
  const by = shownQty(m, id, 'area', f);
  return { shown: by.shown === by.all ? all : (all * by.shown) / by.all, all };
}

/** what every heading adds up: the take-offs shown under it (at any depth) and their figures, next to all of them. Rooms' finishes
 *  are m² and m and are not added to those: their floor area is kept apart (review 2 M6). Private take-offs and rooms and door
 *  counters are not added */
export function headSums(m: QtoModel, f: ShowFilter, shown: (id: string) => boolean): Map<string, HeadSum> {
  const out = new Map<string, HeadSum>();
  for (const it of m.items) {
    const on = shown(it.id);
    const add = it.priv || it.kind === 'room' || it.dc ? null : rowQty(m, it.id, f);
    const floor = it.kind === 'room' && !it.priv ? floorShown(m, it.id, f, on) : null;
    for (let h = it.par, guard = 0; h && guard < 50; h = m.headingById.get(h)?.par ?? '', guard++) {
      const s = out.get(h) ?? out.set(h, { n: 0, of: 0, units: new Map(), rooms: 0, floor: { shown: 0, all: 0 } }).get(h)!;
      s.of++;
      if (on) s.n++;
      if (floor) {
        s.floor.all += floor.all;
        if (on) { s.rooms++; s.floor.shown += floor.shown; }
      }
      if (!add) continue;
      const u = MEASURE_UNIT[add.ms], t = s.units.get(u) ?? s.units.set(u, { shown: 0, all: 0 }).get(u)!;
      t.all += add.all;
      if (on) t.shown += add.shown;
    }
  }
  return out;
}

/** the figure on a heading's row and its tooltip: with rooms listed under it their floor area (the other take-offs in the
 *  tooltip), without, the take-offs' figures by unit */
export function headFigure(s: HeadSum, fmt: (v: number, unit: string) => string): { text: string; title: string } {
  const rest = [...s.units].filter(([, v]) => v.shown > 0).map(([u, v]) => `${ofText(v, (x) => fmt(x, u))} ${u}`).join(' · ');
  if (!s.rooms) return { text: rest, title: rest };
  const n = s.rooms + (s.rooms === 1 ? ' room' : ' rooms'), floor = `${ofText(s.floor, (x) => fmt(x, 'm²'))} m²`;
  return { text: `${n} ${floor}`, title: `${n}: ${floor} of floor` + (rest ? ` · other take-offs: ${rest}` : '') };
}

/** "66.00 of 133.92 m²" - or the figure alone when nothing is left out of it */
export function ofText(s: Shown, fmt: (v: number) => string): string {
  const a = fmt(s.shown), b = fmt(s.all);
  return s.shown === s.all || (a === b && Math.abs(s.shown - s.all) < 1e-9 * Math.max(1, Math.abs(s.all))) ? b : `${a} of ${b}`;
}
