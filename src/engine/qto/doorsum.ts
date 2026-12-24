// v0.24 (task 2D) the Doors tab of Finalize: a row per door mark of the schedule with doors counted - its size, the doors,
// their subframe - under the one filter (showfilter.ts), its total, and the marks that should have a subframe but no size.
// The doors come from the model (doorCount), the subframe from subframe.ts: nothing is worked out a second time here.
import type { DoorRow, Link, QtoModel } from './model';
import { shownQty, NO_FILTER, type Shown, type ShowFilter } from './showfilter';
import { hasSubframe, isMetalDoor, subframeOf } from './subframe';
import type { XCell } from '../xlsxwrite';

/** the two things a door mark gives to the BOQ */
export type DoorMeasure = 'cnt' | 'sfr';
/** a door row's links of its number, or of its subframe */
export const doorLinks = (m: Pick<QtoModel, 'linksByItem'>, id: string, ms: DoorMeasure): Link[] => (m.linksByItem.get(id) ?? []).filter((l) => (l.q === 'sfr') === (ms === 'sfr'));

/** why a door gets a subframe or not, in words ("no, metal door") */
export const subframeWhy = (d: Pick<DoorRow, 'desc' | 'sf'>): string => (hasSubframe(d) ? 'yes' : d.sf ? 'no' : isMetalDoor(d.desc) ? 'no, metal door' : 'no');

/** the size a door goes by: the structural one, else the clear one (as subframeOf) */
export function doorSizeText(d: Pick<DoorRow, 'sw' | 'sh' | 'cw' | 'ch'>): string {
  const w = d.sw ?? d.cw, h = d.sh ?? d.ch, mm = (v: number | null) => (v ? String(Math.round(v * 1e4) / 10) : '?');
  return w || h ? mm(w) + ' × ' + mm(h) + (d.sw || d.sh ? '' : ' clear') : '';
}

export interface DoorSumRow { door: DoorRow; n: Shown; /** m for one door; 0 = gets none, null = no size */ each: number | null; sub: Shown; links: Record<DoorMeasure, Link[]> }
export interface DoorSum {
  rows: DoorSumRow[];
  total: { n: Shown; sub: Shown };
  /** marks among the rows that should have a subframe and have no size: in no total */
  noSize: { id: string; tag: string; n: number }[];
  /** marks of the schedule with no doors counted: not listed */
  unused: number;
}
export function doorSummary(m: QtoModel, f: ShowFilter = NO_FILTER, q = ''): DoorSum {
  const t = q.trim().toLowerCase();
  const rows: DoorSumRow[] = [];
  let unused = 0;
  for (const door of m.doors) {
    if (!m.doorCount.get(door.id)) { unused++; continue; }
    if (t && ![door.tag, door.desc, door.loc].some((x) => x.toLowerCase().includes(t))) continue;
    const n = shownQty(m, door.id, 'cnt', f);
    if (!n.shown) continue;
    rows.push({ door, n, each: subframeOf(door), sub: shownQty(m, door.id, 'sfr', f), links: { cnt: doorLinks(m, door.id, 'cnt'), sfr: doorLinks(m, door.id, 'sfr') } });
  }
  const sum = (k: 'n' | 'sub'): Shown => rows.reduce((a, r) => ({ shown: a.shown + r[k].shown, all: a.all + r[k].all }), { shown: 0, all: 0 });
  return { rows, total: { n: sum('n'), sub: sum('sub') }, noSize: rows.filter((r) => r.each === null).map((r) => ({ id: r.door.id, tag: r.door.tag, n: r.n.shown })), unused };
}

/** the tab as rows for Excel. `line`: a BOQ line in words */
export function doorSummaryRows(s: DoorSum, line: (to: string) => string): XCell[][] {
  const head = ['Door', 'Description', 'Size (mm)', 'Doors (nr)', 'BOQ item (doors)', 'Subframe', 'Subframe per door (m)', 'Subframe (m)', 'BOQ item (subframe)'];
  const to = (l: Link[]) => l.map((x) => line(x.to)).join('; ') || null;
  return [head.map((v) => ({ v, s: 'h' as const })),
    ...s.rows.map((r): XCell[] => [r.door.tag, r.door.desc || null, doorSizeText(r.door) || 'no size', r.n.shown, to(r.links.cnt), subframeWhy(r.door),
      r.each === null ? 'no size' : { v: r.each, s: 'n3' }, r.each === null ? 'no size' : { v: r.sub.shown, s: 'n3' }, to(r.links.sfr)]),
    [{ v: 'Total', s: 'b' }, null, null, { v: s.total.n.shown, s: 'b' }, null, null, null, { v: s.total.sub.shown, s: 'b2' }, null],
    ...(s.noSize.length ? [[], [{ v: noSizeWords(s.noSize), s: 'i' as const }]] : [])];
}

/** "2 marks have no size, their subframe is not in the total: X-1 (3 doors), X-7" */
export function noSizeWords(x: { tag: string; n: number }[], max = Infinity): string {
  const names = x.slice(0, max).map((d) => d.tag + (d.n ? ` (${d.n} door${d.n === 1 ? '' : 's'})` : ''));
  return `${x.length} mark${x.length === 1 ? ' has' : 's have'} no size, ${x.length === 1 ? 'its' : 'their'} subframe is not in the total: ${names.join(', ')}${x.length > names.length ? ` and ${x.length - names.length} more` : ''}`;
}
