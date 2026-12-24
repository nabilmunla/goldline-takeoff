// v0.25.1 the rooms their owner should look at after 0.25 (Nabil, 24 Dec 2026): each is named in a card until it is dismissed.
// `faces`: something is cut out of the room and its faces are not in the walls.
import { decodeStamp } from '../hlc';
import type { QtoModel } from './model';

/** only rooms made before 0.25.2: later ones say it in their panel, with the tick */
const UNTIL = Date.parse('2026-12-24T10:05:00Z');
export interface RoomToCheck { id: string; name: string; faces: number | null; cuts: { n: number; big: number; bigLen: number } }

export function roomsToCheck(m: Pick<QtoModel, 'fin'>, me: string): RoomToCheck[] {
  const out: RoomToCheck[] = [];
  for (const r of m.fin.rooms) {
    if (!me || r.it.owner !== me || !r.born) continue;
    const at = decodeStamp(r.born).wall, q = m.fin.qty.get(r.id);
    if (!q || !(at < UNTIL)) continue;
    const faces = q.cuts.n > 0 && !r.cfw ? q.cuts.len : null;
    if (faces !== null) out.push({ id: r.id, name: r.name || 'Room', faces, cuts: q.cuts });
  }
  return out;
}
