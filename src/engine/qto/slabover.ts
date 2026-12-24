// v0.25 the slab over beams, columns and walls whose "Slab" box is empty: how thick it is where they are, offered in the
// panel in one press. Nothing is taken off until it is pressed or typed.
import { centroid, segMid, whereIn, type Pt } from './geometry';
import { pageKey, scaleAt, type QtoModel, type TItem } from './model';

type SlabModel = Pick<QtoModel, 'pages' | 'regions' | 'itemById' | 'shapesByItem' | 'shapesByPage'>;
export interface SlabOver {
  /** the thicknesses found over them (m, a drop panel with the slab over it), how many of them each, most first */
  t: { v: number; n: number }[];
  /** the slab's name, when it is one slab only */
  name: string;
  /** a drop panel is in it */
  drop: boolean;
}
/** which box a take-off's slab thickness is in: beams `st`; columns, counted shear walls and core walls `cst` */
export const slabField = (it: Pick<TItem, 'kind' | 'sk'>): 'st' | 'cst' | null => (it.kind === 'beam' ? 'st' : it.sk === 'col' || it.sk === 'sw' || it.sk === 'shear' ? 'cst' : null);

/** nearer than this (m) to a slab's edge is under it: columns and beams stand on its edge line */
const EDGE = 0.5;

/** null: nothing to say (its box is filled, or it has nothing drawn yet); no `t`: no slab with a thickness on its sheets */
export function slabOver(m: SlabModel, it: TItem): SlabOver | null {
  const f = slabField(it);
  if (!f || (it[f] !== null && it[f] !== undefined)) return null;
  const mine = m.shapesByItem.get(it.id) ?? [];
  if (!mine.length) return null;
  const n = new Map<number, number>(), names = new Set<string>(), sheet = new Map<number, Set<string>>();
  let drop = false;
  for (const s of mine) {
    const near = (p: Pt, sk: 'slab' | 'drop', tol: number) => {
      const hit: { d: number; name: string }[] = [];
      for (const o of m.shapesByPage.get(pageKey(s.dwg, s.pg)) ?? []) {
        const oi = m.itemById.get(o.ti);
        if (oi?.sk !== sk || o.k !== 'poly' || !oi.d) continue;
        if (sk === 'slab') (sheet.get(oi.d) ?? sheet.set(oi.d, new Set()).get(oi.d)!).add(oi.name);
        // (in a cut-out: nothing over it)
        if (whereIn(p, o.flat, tol) !== 'out' && !o.holes.some((h) => whereIn(p, h, tol) === 'in')) hit.push({ d: oi.d, name: oi.name });
      }
      return hit.sort((a, b) => b.d - a.d)[0];
    };
    const at: Pt[] = s.k === 'pt' ? s.pts : s.k === 'line' ? s.pts.slice(1).map((p, i) => segMid(s.pts[i], p, s.b[i] || 0)) : [centroid(s.flat)];
    for (const p of at) {
      const sc = scaleAt(m, s.dwg, s.pg, p).sc, over = near(p, 'slab', sc ? EDGE / sc : 1);
      if (!over) continue;
      const dp = it.sk === 'col' ? near(p, 'drop', 0.02) : undefined;
      if (dp) drop = true;
      const v = Math.round((over.d + (dp?.d ?? 0)) * 1e6) / 1e6;
      names.add(over.name);
      n.set(v, (n.get(v) ?? 0) + 1);
    }
  }
  // (none of them under a slab, but the sheet has one: the plan of the walls beside the slab's)
  if (!n.size) for (const [d, l] of sheet) { n.set(d, 0); for (const x of l) names.add(x); }
  return { t: [...n].map(([v, k]) => ({ v, n: k })).sort((a, b) => b.n - a.n || b.v - a.v), name: names.size === 1 ? [...names][0] : '', drop };
}
