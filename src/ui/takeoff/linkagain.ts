// "Links to lines no longer in the BOQ" (engine/boqwrite.ts lostLinks): linked again to another line, or taken off.
import type { Op } from '../../engine/types';
import type { LostLink } from '../../engine/boqwrite';
import type { MirrorRow, QtoModel } from '../../engine/qto/model';
import { alreadyLinked } from '../../engine/qto/model';
import { measureForUnit } from '../../engine/qto/units';

/** the same link, on `row`: its measure as the new line's unit asks, its factor kept; linked there already: the lost one goes */
export function againOps(m: QtoModel, l: LostLink, row: Pick<MirrorRow, 'id' | 'unit'>): Op[] {
  if (l.link.startsWith('dm:')) return [[l.link, 'map', row.id]];
  const to = 'b:' + row.id;
  if (l.link.startsWith('fl:')) return [[l.link, 'to', to]];
  const it = m.itemById.get(l.item), q = it ? measureForUnit(row.unit, it) : null;
  // (a door's subframe is not its number: one linked there leaves the other)
  if (alreadyLinked(m, l.item, to, q ?? m.links.find((x) => x.id === l.link)?.q)) return dropLinkOps(l);
  return [[l.link, 'to', to], ...(q ? [[l.link, 'q', q] as Op] : [])];
}
/** the take-off, the portion or the temporary line stays; only the link goes */
export const dropLinkOps = (l: LostLink): Op[] => (l.link.startsWith('dm:') ? [[l.link, 'map', null]] : [[l.link, 'del', true]]);
