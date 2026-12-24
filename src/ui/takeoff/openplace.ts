// v0.25.0 (S1) the sizes an opening was given, for the next one: the ones used last, then those of the project. And the name
// of a room made by its outline.
import { openingSize, type QtoModel } from '../../engine/qto/model';

export interface OpenSize { w: number; h: number; tag: string; sill: number }
const mm = (v: number) => String(Math.round(v * 1000));
const same = (a: OpenSize, b: OpenSize) => mm(a.w) === mm(b.w) && mm(a.h) === mm(b.h) && mm(a.sill) === mm(b.sill) && a.tag === b.tag;

/** "W1 · 1500×1500 · sill 900" */
export const openSizeText = (o: OpenSize) => [o.tag, mm(o.w) + '×' + mm(o.h), o.sill ? 'sill ' + mm(o.sill) : ''].filter(Boolean).join(' · ');

/** `used`: the sizes of this session, the last one first */
export function lastSizes(m: Pick<QtoModel, 'openings' | 'roomOpenings' | 'doorById'>, used: OpenSize[], max = 8): OpenSize[] {
  const out = [...used], seen: { o: OpenSize; n: number }[] = [];
  for (const x of [...m.openings, ...m.roomOpenings]) {
    if (x.k !== 'open') continue;
    const { w, h } = openingSize(m, x);
    if (!w || !h) continue;
    const o = { w, h, tag: x.tag, sill: x.sill ?? 0 }, e = seen.find((y) => same(y.o, o));
    if (e) e.n++; else seen.push({ o, n: 1 });
  }
  for (const { o } of seen.sort((a, b) => b.n - a.n)) if (!out.some((x) => same(x, o))) out.push(o);
  return out.slice(0, max);
}
export const withLast = (used: OpenSize[], o: OpenSize): OpenSize[] => [o, ...used.filter((x) => !same(x, o))].slice(0, 8);

/** "Room 4": the next number no room has (one room deleted: the name after it was given twice) */
export function nextRoomName(m: Pick<QtoModel, 'fin'>): string {
  const has = new Set(m.fin.rooms.map((r) => r.name.trim().toLowerCase()));
  let n = m.fin.rooms.length + 1;
  while (has.has('room ' + n)) n++;
  return 'Room ' + n;
}
