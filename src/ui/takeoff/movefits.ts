// (v0.25.0) "Move to another take-off": what is offered is what is accepted. The list and the refusal had a rule each: a length was
// offered only the room (then refused), an area was not offered it, a room's outline only areas, all refused (audit S1).
import { isRoomOutline } from '../../engine/qto/roomdraw';
import type { QtoModel, Shape, TItem } from '../../engine/qto/model';

/** what a take-off's shapes are: outlines, points, or lines (a line can go to a length, a wall or a beam) */
const shapeOf = (it: TItem): Shape['k'] => (it.kind === 'area' || it.kind === 'room' ? 'poly' : it.kind === 'count' ? 'pt' : 'line');

/** v0.16 shapes moved to another take-off: a room's outline only to a room, a room takes areas only */
export function moveRefusal(m: QtoModel, shapes: readonly Shape[], to: TItem | undefined): string | null {
  if (to?.kind === 'room' && shapes.some((s) => s.k !== 'poly')) return 'A room’s outline is an area: only areas can go into a room.';
  if (to?.kind !== 'room' && shapes.some((s) => isRoomOutline(m, s))) return 'A room’s outline can only go into another room (its doors and edges go with it).';
  // (v0.30 a finish on the lines of a length has none of its own)
  if (to?.lf) return `It measures the lines of ${m.itemById.get(to.lf)!.name}: move them there.`;
  return null;
}

/** the take-offs these shapes can go to, in the list's order (not the one they are all in) */
export function moveTargets(m: QtoModel, shapes: readonly Shape[]): TItem[] {
  const k = shapes[0]?.k;
  if (!k || shapes.some((s) => s.k !== k)) return [];
  return m.items.filter((it) => shapeOf(it) === k && !moveRefusal(m, shapes, it) && !shapes.every((s) => s.ti === it.id));
}
