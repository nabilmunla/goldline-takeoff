// (v0.25.0) What the cut-outs of an area did to its figure, in words: those taken off, and the small ones the take-off leaves in
// (Deductions) - they were drawn as cut and nothing said they were not taken off (audit M4, S12).
import { countsAs, shapeQtyAt, type ItemQty, type QtoModel, type Shape, type TItem } from '../../engine/qto/model';
import type { Pt } from '../../engine/qto/geometry';
import { m2 } from './numfmt';

/** the plan area before the cut-outs came off (openings and waste, worked out after them, left aside as in the openings' gross) */
export const cutGross = (it: TItem, q: ItemQty): number => (countsAs(it) === 'warea' ? q.area / (1 + it.waste / 100) : q.gross) + q.cutOff;

/** a cut-out just drawn that the take-off leaves in: why its figure did not change; '' = it is taken off (or waits for a scale) */
export function cutLeftIn(m: QtoModel, s: Shape, hole: Pt[]): string {
  const dmin = m.itemById.get(s.ti)?.dmin ?? null;
  if (dmin === null || m.itemById.get(s.ti)?.kind === 'room') return ''; // (a room takes every cut-out off, rooms.ts)
  const kept = shapeQtyAt(m, { ...s, holes: [...s.holes, hole] }, dmin).holesKept - shapeQtyAt(m, s, dmin).holesKept;
  return kept > 0 ? `${m2(kept)}: left in, because openings up to ${dmin} m² are left in (Deductions)` : '';
}
