// v0.26 the wastage of the tiles / slabs on a BOQ line (Nabil: the BOQ stays in m², with a column for the wastage beside the tiles).
// Of all the floors that count pieces and are in the line's m²: what is thrown away over what is laid. It changes no quantity.
import { floorPieces, wasteOf } from './floorpieces';
import type { QtoModel, TargetQty } from './model';

const kept = new WeakMap<object, Map<string, number>>();
/** by BOQ line (its id in the take-off's copy) and by target ("b:..." / an additional item's id); empty: no floor counts pieces */
export function lineWaste(m: QtoModel): Map<string, number> {
  let r = kept.get(m);
  if (r) return r;
  r = new Map();
  kept.set(m, r);
  if (!m.items.some((it) => it.tl?.on)) return r;
  const floorsOf = (t: TargetQty): string[] => {
    const ids = new Set<string>();
    for (const p of t.parts) {
      if (!p.fl) { if (p.link.q === 'area') ids.add(p.link.ti); continue; }
      // (a Finishes Summary link: the finishes it covers - a room's floor is the room's)
      for (const a of m.fin.linkById.get(p.fl)?.atoms ?? []) { const f = floorOfAtom(m, a); if (f) ids.add(f); }
    }
    return [...ids];
  };
  for (const [id, t] of [...m.targets, ...m.boqQty]) { const w = wasteOf(m, floorsOf(t)); if (w !== null) r.set(id, w); }
  return r;
}
/** the take-off a finish of the summary is measured by, when it is a floor that counts pieces */
export function floorOfAtom(m: QtoModel, atom: string): string | null {
  const a = m.fin.atomById.get(atom);
  if (!a || a.unit !== 'm²') return null;
  const ti = a.role === 'main' ? (a.id === a.room + '/floor' ? a.room : null) : a.role === 'takeoff' ? a.id : a.src[a.src.length - 1];
  return ti && floorPieces(m, ti) ? ti : null;
}
