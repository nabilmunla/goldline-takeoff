// v0.27.2 "Find a take-off" finds what a take-off carries, not only its name (Nabil, 25 Dec 2026: "if i search for a tag i placed, it does
// not filter"): the finish codes of a room and of its additional finishes, the description, the beam / column type, the door numbers on it.
import { ROOM_CODE_FIELDS } from './finishes';
import { tagBase, type QtoModel, type TItem } from './model';

type M = Pick<QtoModel, 'fin' | 'headingById' | 'shapesByItem' | 'openings' | 'roomOpenings' | 'doorById' | 'beamTypeById' | 'colTypeById' | 'wallTypeById' | 'swTypeById' | 'rwTypeById' | 'stairTypeById' | 'ftgTypeById'>;

/** the door numbers standing on each shape (as the schedule has them now), worked out once per model */
const doorTags = new WeakMap<object, Map<string, string>>();
function doorsOn(m: M): Map<string, string> {
  let r = doorTags.get(m);
  if (!r) { r = new Map(); for (const o of [...m.openings, ...m.roomOpenings]) { const t = (o.door && m.doorById.get(o.door)?.tag) || o.tag; if (t) r.set(o.sh, (r.get(o.sh) ?? '') + t + '\n'); } doorTags.set(m, r); }
  return r;
}
/** a type's name, a tag as it is typed; marks of the app itself ("~o") are none */
function typeName(m: M, tag: string | null | undefined): string {
  // (a segment's tag may carry figures of its own after its type)
  const t = tagBase(tag);
  if (!t || t.startsWith('~')) return '';
  for (const by of [m.beamTypeById, m.colTypeById, m.wallTypeById, m.swTypeById, m.rwTypeById, m.stairTypeById, m.ftgTypeById]) { const x = by.get(t); if (x) return x.name; }
  return /^[a-z]{2}:/.test(t) ? '' : t;
}
function tagsOf(m: M, it: TItem): string {
  const on = doorsOn(m), tags = new Set<string>([typeName(m, it.bt)]);
  for (const s of m.shapesByItem.get(it.id) ?? []) { tags.add(on.get(s.id) ?? ''); if (s.door) tags.add(m.doorById.get(s.door)?.tag ?? ''); if (s.mt) tags.add(typeName(m, s.mt)); for (const g of s.sg) if (g) tags.add(typeName(m, g)); }
  return [...tags].join('\n');
}
/** everything a take-off can be found by */
export function searchText(m: M, it: TItem): string {
  const room = it.kind === 'room' ? m.fin.roomById.get(it.id) : undefined;
  return [it.name, room?.desc, ...(room ? ROOM_CODE_FIELDS.map((f) => room[f]) : []),
    ...(room ? (m.fin.partsByRoom.get(it.id) ?? []).flatMap((p) => [p.code, p.it.name]) : []),
    m.fin.partById.get(it.id)?.code, it.fcode, tagsOf(m, it)].filter(Boolean).join('\n').toLowerCase();
}
/** `f`: what was typed, trimmed and in small letters. Under a heading of that name: all of it, as before */
export function foundBy(m: M, it: TItem, f: string): boolean {
  if (searchText(m, it).includes(f)) return true;
  for (let x = it.par; x; x = m.headingById.get(x)?.par ?? '') if (m.headingById.get(x)?.name.toLowerCase().includes(f)) return true;
  return false;
}
