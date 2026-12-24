// v0.25 beams that stop at the column faces (`bcf` on a beam take-off: on for new ones, off for those from before).
//
// A beam is usually drawn from column centre to column centre. What of its line lies inside a column counted on the same
// sheet is the column's concrete: it comes off the beam's length, and its concrete, formwork and steel follow. A beam drawn
// from face to face loses nothing; a column in the middle comes off whole.
//
// Only where a beam clearly meets a column. As drawn stay: a beam at an angle or curved, one whose line only grazes the
// column's side, and one at a column without a size.
// Nor one at a column that may not stand at its centre (Shape.mk): placed from its mark it stands at the text, and before 0.25
// nothing kept which it was. Those near the beams are named in the panel, where one press says they are at their centres.
// (A slab's "soffit less beams" goes by the beams as drawn: over a column there is no formwork of either.)
import { segDist, type Pt } from './geometry';
import { colTypeOf, pageKey, scaleAt, segLensAt, type QtoModel, type Shape, type TItem } from './model';

type EndsModel = Pick<QtoModel, 'pages' | 'regions' | 'itemById'> & Partial<Pick<QtoModel, 'shapesByPage' | 'colTypeById'>>;
/** a column on plan, in sheet points: half its size across [0] and up [1] the sheet, `in5`: 5 cm */
interface Col { c: Pt; half: [number, number]; round: boolean; in5: [number, number] }
/** the columns of one sheet; how many are counted there, how many of them have no size yet; `marks`: those that may not stand
 *  at their centre, `reach`: as far as their mark may be from a beam that meets them (m, and in sheet points) */
interface Columns { at: Col[]; columns: number; noSize: number; marks: { id: string; c: Pt; reach: number; pt: [number, number]; sc: number; ry: number }[] }
/** what the panel says of the beams on a sheet: `skew` at an angle or curved, `near`: columns by them that may be off centre */
export interface EndsSheet { columns: number; noSize: number; skew: number; near: Set<string> }
/** a mark is written this near to its column (m, past the column's half size) */
const BESIDE = 1;

/** worked out once per model and sheet (and per owner, for private beams): every beam of the sheet asks for them */
const kept = new WeakMap<object, Map<string, Columns>>();
function columnsOn(m: EndsModel, it: TItem, dwg: string, pg: number): Columns {
  if (!m.shapesByPage) return { at: [], columns: 0, noSize: 0, marks: [] };
  const all = kept.get(m.shapesByPage) ?? new Map<string, Columns>(), key = pageKey(dwg, pg) + (it.priv ? '\n' + it.owner : '');
  kept.set(m.shapesByPage, all);
  const had = all.get(key);
  if (had) return had;
  const out: Columns = { at: [], columns: 0, noSize: 0, marks: [] };
  all.set(key, out);
  for (const s of m.shapesByPage.get(pageKey(dwg, pg)) ?? []) {
    const ci = m.itemById.get(s.ti);
    if (ci?.sk !== 'col' || s.k !== 'pt') continue;
    // (someone's private columns are not seen by the others: they do not change the others' beams either)
    if (ci.priv && !(it.priv && it.owner === ci.owner)) continue;
    const t = colTypeOf(m, ci, s.mt), round = !!t?.round && s.xd === undefined;
    const w = s.xw ?? t?.w ?? null, d = round ? w : s.xd ?? t?.d ?? null;
    for (const c of s.pts) {
      out.columns++;
      if (!s.mk && (!w || !d)) { out.noSize++; continue; }
      const h = scaleAt(m, dwg, pg, c);
      if (s.mk) {
        const reach = Math.max(w ?? 0, d ?? 0) / 2 + BESIDE;
        if (h.sc) out.marks.push({ id: s.id, c, reach, pt: [reach / h.sc, reach / (h.sc * h.ry)], sc: h.sc, ry: h.ry });
      } else if (h.sc) { const x = h.sc, y = h.sc * h.ry; out.at.push({ c, half: [w! / 2 / x, d! / 2 / y], round, in5: [0.05 / x, 0.05 / y] }); }
    }
  }
  return out;
}

/** 0 = the segment runs across the sheet, 1 = up it, null = at an angle (more than 1 in 100) or curved */
function axisOf(a: Pt, b: Pt, bulge: number): 0 | 1 | null {
  const x = Math.abs(b[0] - a[0]), y = Math.abs(b[1] - a[1]);
  return bulge ? null : y <= x / 100 ? 0 : x <= y / 100 ? 1 : null;
}

/** how much of a segment of length L (m) lies inside the columns (two columns on one spot come off once) */
function insideOf(a: Pt, b: Pt, k: 0 | 1, L: number, cols: Col[]): number {
  const o = k ? 0 : 1, lo = Math.min(a[k], b[k]), hi = Math.max(a[k], b[k]), side = (a[o] + b[o]) / 2;
  let cut = 0, end = lo;
  const spans: [number, number][] = [];
  for (const { c, half, round, in5 } of cols) {
    const off = Math.abs(side - c[o]);
    if (off > half[o] - in5[o] || c[k] + half[k] < lo || c[k] - half[k] > hi) continue;
    const r = half[k] * (round ? Math.sqrt(1 - (off / half[o]) ** 2) : 1);
    spans.push([c[k] - r, c[k] + r]);
  }
  if (!spans.length) return 0;
  spans.sort((x, y) => x[0] - y[0]);
  for (const [f, t] of spans) {
    const from = Math.max(f, end), to = Math.min(t, hi);
    if (to > from) { cut += to - from; end = to; }
  }
  const m = hi > lo ? (cut / (hi - lo)) * L : 0;
  // (it ends on the face: points are kept to a hundredth)
  return m < 0.005 ? 0 : m;
}

export interface BeamEnds {
  /** what comes off each segment of a beam (m); `lens`: its lengths as drawn (segLensAt); null = nothing does */
  off: (s: Shape, lens: (number | null)[]) => number[] | null;
  /** what there is to say of a beam, added to its sheet's */
  see: (s: Shape) => void;
  sheets: Map<string, EndsSheet>;
}
/** null: this take-off's beams count as drawn */
export function beamEnds(m: EndsModel, it: TItem): BeamEnds | null {
  if (it.kind !== 'beam' || !it.bcf) return null;
  const sheets = new Map<string, EndsSheet>();
  return {
    sheets,
    see: (s) => {
      if (s.k !== 'line') return;
      const key = pageKey(s.dwg, s.pg), on = columnsOn(m, it, s.dwg, s.pg);
      const say = sheets.get(key) ?? sheets.set(key, { columns: on.columns, noSize: on.noSize, skew: 0, near: new Set() }).get(key)!;
      if (on.at.length) s.pts.slice(1).forEach((p, i) => { if (axisOf(s.pts[i], p, s.b[i] || 0) === null) say.skew++; });
      for (const { id, c, reach, pt, sc, ry } of on.marks) {
        if (say.near.has(id) || c[0] < s.box.x0 - pt[0] || c[0] > s.box.x1 + pt[0] || c[1] < s.box.y0 - pt[1] || c[1] > s.box.y1 + pt[1]) continue;
        const real = ([x, y]: Pt): Pt => [(x - c[0]) * sc, (y - c[1]) * sc * ry];
        if (s.flat.some((p, i) => i > 0 && segDist([0, 0], real(s.flat[i - 1]), real(p)).d <= reach)) say.near.add(id);
      }
    },
    off: (s, lens) => {
      if (s.k !== 'line') return null;
      const on = columnsOn(m, it, s.dwg, s.pg);
      if (!on.at.length) return null;
      return lens.map((L, i) => {
        const a = s.pts[i], b = s.pts[(i + 1) % s.pts.length], k = axisOf(a, b, s.b[i] || 0);
        return L === null || k === null ? 0 : insideOf(a, b, k, L, on.at);
      });
    },
  };
}

/** segLensAt with a beam's lengths as they count: between the column faces when its take-off says so (`off`: what came off) */
export function segCountedAt(m: EndsModel, it: TItem | undefined, s: Shape): ReturnType<typeof segLensAt> & { off: number[] | null } {
  const sl = segLensAt(m, s), off = it ? beamEnds(m, it)?.off(s, sl.lens) ?? null : null;
  return { ...sl, lens: off ? sl.lens.map((L, i) => (L === null ? null : L - off[i])) : sl.lens, off };
}
