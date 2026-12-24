// v0.25.0 (M4) the cut-outs an area leaves in: too small to come off ("leave in openings up to ... m²"). They were drawn as
// holes while the figure kept them.
import { polyArea, polyInside, polysOverlap, type Pt } from './geometry';
import type { Shape } from './model';

type Asked = { sc: number; dmin: number; ry: number; left: boolean[] | null };
/** (the drawing asks for every area with cut-outs each time it is painted: worked out once for a shape, its scale and rule) */
const known = new WeakMap<object, Asked>();

/** which cut-outs of an area are left in - by the rule, scale and limit of shapeQty (model.ts), whose holesKept they add up to;
 *  null: none. sc: metres per sheet point across; ry: its up-down scale (yRatio) */
export function holesLeftIn(s: Pick<Shape, 'holes' | 'flat'>, sc: number | null, dmin: number | null, ry = 1): boolean[] | null {
  if (!s.holes.length || sc === null || dmin === null) return null;
  const was = known.get(s);
  if (was && was.sc === sc && was.dmin === dmin && was.ry === ry) return was.left;
  const small = s.holes.map((h) => polyArea(h) * sc * sc * ry <= dmin + 1e-9);
  const good: Pt[][] = [];
  // (one outside its area or over another one is no cut-out of it: reported there, drawn as before)
  const left = small.some(Boolean) ? s.holes.map((h, i) => {
    if (!polyInside(h, s.flat) || good.some((g) => polysOverlap(h, g))) return false;
    good.push(h);
    return small[i];
  }) : null;
  const out = left?.some(Boolean) ? left : null;
  known.set(s, { sc, dmin, ry, left: out });
  return out;
}
