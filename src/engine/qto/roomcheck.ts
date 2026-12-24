// v0.25.1 the rooms their owner should look at after 0.25 (Nabil, 24 Dec 2026): each is named in a card until it is dismissed.
// Nothing is changed by it. `faces`: something is cut out of the room and its faces are not in the walls. `soffit`: a room made
// between 0.25.0 and 0.25.1 (not the ones drawn after: the list would grow while people work), with a room height and no height of its own for the walls: where no false ceiling is, they go up to the soffit.
import { decodeStamp } from '../hlc';
import type { QtoModel } from './model';

const OUT = Date.parse('2026-12-24T07:41:00Z'), NEXT = Date.parse('2026-12-24T09:15:00Z'), YEAR_END = Date.parse('2026-12-31T20:00:00Z');
export interface RoomToCheck { id: string; name: string; faces: number | null; cuts: { n: number; big: number; bigLen: number }; soffit: number | null }

export function roomsToCheck(m: Pick<QtoModel, 'fin'>, me: string): RoomToCheck[] {
  const out: RoomToCheck[] = [];
  for (const r of m.fin.rooms) {
    if (!me || r.it.owner !== me || !r.born) continue;
    const at = decodeStamp(r.born).wall, q = m.fin.qty.get(r.id);
    if (!q || !(at < YEAR_END)) continue;
    const faces = q.cuts.n > 0 && !r.cfw ? q.cuts.len : null;
    const soffit = at >= OUT && at < NEXT && (r.rmh ?? 0) > 0 && !((r.hw ?? 0) > 0) && q.zones.some((z) => z.fc === null) ? r.rmh : null;
    if (faces !== null || soffit !== null) out.push({ id: r.id, name: r.name || 'Room', faces, cuts: q.cuts, soffit });
  }
  return out;
}
