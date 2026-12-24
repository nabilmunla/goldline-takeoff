// v0.25 a click on what is already counted there is not counted again: columns, footings and counted shear walls on their
// own plan size, a plain count on its mark. Another take-off's count on the same spot is not in the way.
import type { Pt } from './geometry';
import { colTypeOf, isCountedStruct, pageKey, scaleAt, type QtoModel } from './model';

type SpotModel = Pick<QtoModel, 'shapesByPage' | 'itemById' | 'pages' | 'regions' | 'colTypeById' | 'swTypeById' | 'ftgTypeById'>;
/** null: it can be counted at p; else why not. `mark`: half the size of a mark on the sheet now (sheet points) */
export function countRefusal(m: SpotModel, ti: string, dwg: string, pg: number, p: Pt, mark: number): string | null {
  const it = m.itemById.get(ti);
  if (!it) return null;
  for (const s of m.shapesByPage.get(pageKey(dwg, pg)) ?? []) {
    if (s.ti !== ti || s.k !== 'pt') continue;
    const t = isCountedStruct(it.sk) ? colTypeOf(m, it, s.mt) : null, round = !!t?.round && s.xd === undefined;
    const w = s.xw ?? t?.w ?? 0, d = round ? w : s.xd ?? t?.d ?? 0;
    for (const c of s.pts) {
      const h = scaleAt(m, dwg, pg, c);
      const hw = Math.max(mark, isCountedStruct(it.sk) && h.sc ? w / 2 / h.sc : 0), hd = Math.max(mark, isCountedStruct(it.sk) && h.sc ? d / 2 / (h.sc * h.ry) : 0);
      const x = Math.abs(p[0] - c[0]) / hw, y = Math.abs(p[1] - c[1]) / hd;
      if (round || hw === mark && hd === mark ? Math.hypot(x, y) < 1 : x < 1 && y < 1) return `${t?.name ?? it.name} is counted here already.`;
    }
  }
  return null;
}
