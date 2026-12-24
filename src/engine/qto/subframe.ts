// v0.24 (item 14) the subframe of the doors in the door schedule: two sides and the top of the structural opening, times the
// doors counted. By itself for every door whose description does not say it is metal; a row can say yes or no itself (`sf`).
// The screens, the export and the BOQ links (lk: q = sfr on ds:) all read it from here.
import type { Op } from '../types';
import type { DoorRow, QtoModel } from './model';

/** ds: `sf` - absent: decided by the description; 'on' / 'off': chosen on the row */
export type SubframeSet = 'auto' | 'on' | 'off';

const METAL = new Set(['metal', 'steel', 'aluminium', 'aluminum', 'hm']);
// a door that says it is timber is timber, whatever metal is on it ("Timber door, stainless steel kick plate")
const WOOD = new Set(['timber', 'wood', 'wooden', 'plywood', 'mdf', 'veneer']);

/** does the description say the door is metal: "METAL DOOR", "ATR_AR_DOR_Metal_Single", "HM-01". Whole words and parts of a
 *  name only ("Theme" has no HM in it); any case; a part may also start with a capital or a number (DoorSteel90) */
export function isMetalDoor(desc: string): boolean {
  const words = desc.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{L})(\p{N})|(\p{N})(\p{L})/gu, '$1$3 $2$4').toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return words.some((w) => METAL.has(w)) && !words.some((w) => WOOD.has(w));
}

/** does this door get a subframe */
export const hasSubframe = (d: Pick<DoorRow, 'desc' | 'sf'>): boolean => (d.sf ? d.sf === 'on' : !isMetalDoor(d.desc));

/** the subframe of ONE door, m: 2 x height + width, the structural size, else the clear one (as deducted from a wall). 0: it gets
 *  none. null: it should have one and has no size - never taken as 0 without a word (doorsWithoutSubframeSize) */
export function subframeOf(d: Pick<DoorRow, 'desc' | 'sf' | 'sw' | 'sh' | 'cw' | 'ch'>): number | null {
  if (!hasSubframe(d)) return 0;
  const w = d.sw ?? d.cw, h = d.sh ?? d.ch;
  return w && h ? 2 * h + w : null;
}

/** the subframe of all the doors counted with a schedule row, m (0 for the ones without a size) */
export function subframeTotal(m: Pick<QtoModel, 'doorById' | 'doorCount'>, id: string): number {
  const d = m.doorById.get(id);
  return d ? (subframeOf(d) ?? 0) * (m.doorCount.get(id) ?? 0) : 0;
}

/** rows that should have a subframe and have no size, in the schedule's order. n: the doors counted with them (0: none yet) */
export const doorsWithoutSubframeSize = (m: Pick<QtoModel, 'doors' | 'doorCount'>): { id: string; tag: string; n: number }[] =>
  m.doors.filter((d) => subframeOf(d) === null).map((d) => ({ id: d.id, tag: d.tag, n: m.doorCount.get(d.id) ?? 0 }));

/** the switch of a row (or of several picked) */
export const subframeOps = (ids: string[], set: SubframeSet): Op[] => ids.map((id) => [id, 'sf', set === 'auto' ? null : set]);
