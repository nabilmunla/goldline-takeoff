// 0.24.0, real drawings C1, C5: openings deducted from another take-off come off with all that is counted of them in the
// project (model.ts itemQty), on every sheet: the panel says how many there are and where. Marks with a size and door
// counters are what is meant by an opening: they are offered first, any other area or length after them.
import { shapeQtyAt, type QtoModel, type TItem } from '../../engine/qto/model';
import { sheetNo } from './roomui';

/** a take-off that counts openings: a count with a size, or the doors not on walls */
export const isOpening = (o: TItem) => o.kind === 'count' && (o.dc || !!o.ow);

/** "4 in the project: 3 on A-101, 1 on A-301" */
export function countedWhere(m: QtoModel, o: TItem): string {
  const on = new Map<string, number>();
  let n = 0;
  for (const s of m.shapesByItem.get(o.id) ?? []) {
    const d = o.dc && s.door ? m.doorById.get(s.door) : undefined;
    const k = o.dc ? ((d?.sw ?? d?.cw) && (d?.sh ?? d?.ch) ? s.m : 0) : (o.kind === 'count' ? shapeQtyAt(m, s, null).cnt : 1) * s.m * (o.x || 1);
    if (!k) continue;
    const at = sheetNo(m, s.dwg, s.pg);
    n += k; on.set(at, (on.get(at) ?? 0) + k);
  }
  const f = (x: number) => String(Math.round(x * 100) / 100);
  const what = o.kind === 'count' ? '' : o.kind === 'area' ? (n === 1 ? ' area' : ' areas') : n === 1 ? ' length' : ' lengths';
  const list = [...on].sort((a, b) => b[1] - a[1]);
  if (list.length < 2) return `${f(n)}${what} in the project${list.length ? ', on ' + list[0][0] : ''}`;
  const more = list.length - 3;
  return `${f(n)}${what} in the project: ${list.slice(0, 3).map(([s, k]) => `${f(k)} on ${s}`).join(', ')}${more > 0 ? `, the rest on ${more} more sheet${more === 1 ? '' : 's'}` : ''}`;
}
