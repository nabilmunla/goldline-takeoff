// v0.27 a tile code remembers its tiles (Nabil, 25 Dec 2026): a floor ticked with TL-100 starts with the size, joint and stagger last
// typed for TL-100 in this project, by anybody; typed anew on one floor, that is what the next one starts with. Nothing is kept for it:
// it is read from the floors themselves. A floor that has its size keeps it. Offcuts start as Optimized on a floor ticked anew.
import type { Op } from '../types';
import { codeKey } from './finishes';
import type { QtoModel, TItem } from './model';
import { pieceSizeText, type PieceSet } from './pieces';

type M = Pick<QtoModel, 'items' | 'fin' | 'tileAt'>;
/** the finish code a floor is laid with */
const codeOf = (m: M, it: TItem): string => (it.kind === 'room' ? m.fin.roomById.get(it.id)?.fc : m.fin.partById.get(it.id)?.code ?? it.fcode) ?? '';

/** the tiles last typed for this code; null: none yet */
export function tilesOf(m: M, code: string, but?: string): PieceSet | null {
  const k = codeKey(code);
  if (!k) return null;
  let best: PieceSet | null = null, at = '';
  for (const it of m.items) {
    const s = m.tileAt.get(it.id);
    if (s === undefined || it.id === but || !it.tl?.size || codeKey(codeOf(m, it)) !== k) continue;
    if (!best || s > at) { best = it.tl; at = s; }
  }
  return best;
}
/** a floor without a size of its own takes the code's */
export function codeOps(m: M, it: TItem, code = codeOf(m, it)): Op[] {
  if (!it.tl?.on || it.tl.size) return [];
  return fill(it, tilesOf(m, code, it.id));
}
const fill = (it: TItem, t: PieceSet | null): Op[] => (!t?.size ? [] : [[it.id, 'tls', pieceSizeText(t.size)],
  // (a joint or a stagger typed here already stays)
  ...(it.tl?.j == null && t.j !== null ? [[it.id, 'tlj', t.j] as Op] : []), ...(!it.tl?.stagger && t.stagger ? [[it.id, 'tlg', t.stagger] as Op] : [])]);
/** "Count tiles / slabs" ticked: as the code was last laid; one never ticked before is optimized */
export function tickOps(m: M, it: TItem): Op[] {
  return [[it.id, 'tl', true], ...(it.tl ? [] : [[it.id, 'tlr', 'fit'] as Op]), ...(it.tl?.size ? [] : fill(it, tilesOf(m, codeOf(m, it), it.id)))];
}
