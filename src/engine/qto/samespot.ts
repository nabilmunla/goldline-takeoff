// v0.25 a click on what is already counted there is not counted again: columns, footings and counted shear walls on their
// own plan size, a plain count on its mark. Another take-off's count on the same spot is not in the way.
// v0.25.3 nor is one dragged, copied or moved to another take-off onto it (onCounted).
import { doorCountRefusal } from './doorcount';
import type { Pt } from './geometry';
import { colTypeOf, isCountedStruct, pageKey, scaleAt, type QtoModel, type Shape } from './model';

type SpotModel = Pick<QtoModel, 'shapesByPage' | 'itemById' | 'pages' | 'regions' | 'colTypeById' | 'swTypeById' | 'ftgTypeById'>;
/** null: it can be counted at p; else why not. `mark`: half the size of a mark on the sheet now (sheet points) */
export function countRefusal(m: SpotModel, ti: string, dwg: string, pg: number, p: Pt, mark: number, but?: ReadonlySet<string>): string | null {
  const it = m.itemById.get(ti);
  if (!it) return null;
  for (const s of m.shapesByPage.get(pageKey(dwg, pg)) ?? []) {
    if (s.ti !== ti || s.k !== 'pt' || but?.has(s.id)) continue;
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

/** those of `shapes` that would be counted twice, put `d` away (a copy; `moved`: they leave where they are) or in the take-off `ti`. A door counted not on
 *  a wall too where the same door is on a wall or in another door counter (one it stood beside before is not in the way of moving it) */
export function onCounted(m: QtoModel, shapes: Shape[], o: { to?: { dwg: string; pg: number }; d?: Pt; ti?: string; mark: number; moved?: boolean }): Set<string> {
  const but = o.moved ? new Set(shapes.map((s) => s.id)) : undefined, [dx, dy] = o.d ?? [0, 0];
  const priv = (s: Shape) => !!m.itemById.get(s.ti)?.priv;
  const doorThere = (s: Shape, p: Pt) => !!s.door && !o.ti && !!m.itemById.get(s.ti)?.dc && !!doorCountRefusal(m, (o.to ?? s).dwg, (o.to ?? s).pg, [p[0] + dx, p[1] + dy], s.door, priv(s), but)
    && !(o.moved && doorCountRefusal(m, s.dwg, s.pg, p, s.door, priv(s), but));
  return new Set(shapes.filter((s) => s.k === 'pt' && s.pts.some((p) => doorThere(s, p) || countRefusal(m, o.ti ?? s.ti, (o.to ?? s).dwg, (o.to ?? s).pg, [p[0] + dx, p[1] + dy], o.mark, but))).map((s) => s.id));
}
