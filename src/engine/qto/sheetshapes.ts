// 0.24.0, review finding A10: the shapes of an area take-off as "Quantities on this sheet" lists them under its row. Each shows
// what the row counts (countsAs: the wall area of one with a height, else the plan area); what is worked out on the whole -
// openings taken off, Times, waste - is one line after them, so that they add up to the row.
import { countsAs, mainMeasure, measureOf, shapeQtyAt, type ItemQty, type QtoModel, type Shape, type TItem } from './model';

export interface AreaShapes {
  ms: 'area' | 'warea';
  /** each shape's own figure, its repeat included; null: no scale there */
  by: Map<string, number | null>;
  /** what makes them the row's figure, in words; null: they are it */
  rest: { v: number; why: string } | null;
}
/** `q`: the row's quantity, of these same shapes. Null for a take-off that is not counted in area */
export function areaShapes(m: Pick<QtoModel, 'pages' | 'regions'>, it: TItem, shapes: readonly Shape[], q: ItemQty): AreaShapes | null {
  const ms = countsAs(it);
  if (it.kind !== 'area' || mainMeasure(it) !== ms) return null;
  const by = new Map<string, number | null>();
  let sum = 0;
  for (const s of shapes) {
    if (s.k !== 'poly') continue;
    const sq = shapeQtyAt(m, s, it.dmin);
    const v = sq.scaled ? (ms === 'warea' ? sq.perim * it.ah! : sq.area) * s.m : null;
    by.set(s.id, v);
    sum += v ?? 0;
  }
  const v = measureOf(q, ms) - sum;
  const why = [q.dedArea > 0 && 'openings taken off', it.x && it.x !== 1 && `× ${it.x}`, it.waste && `+ ${it.waste} % waste`].filter(Boolean).join(', ');
  return { ms, by, rest: why && Math.abs(v) > 1e-9 ? { v, why } : null };
}
