// (v0.25.0) What setting a scale does to what is measured already. A scale typed asked before measured shapes changed; one
// set by two points and a new viewport did not (audit M2, S7): all three count them here now. Pure: no screen, no store.
import type { Op, Value } from '../types';
import { randomId } from '../ids';
import { scaleText, yRatio, type Box } from './geometry';
import { pageKey, shapeQtyAt, type QtoModel, type Region, type Shape } from './model';
import type { ScaleDirection } from './pagescale';

/** the scale of a viewport, set again: both ways, or across (X) / up-down (Y) only - the other one stays as it is */
export function regionScaleOps(r: Region, o: { sc: number; label: string; dir?: ScaleDirection }): { ops: Op[]; text: string; xy: boolean } {
  const { sc, label, dir = 'both' } = o;
  let x = sc, xl = label, y: number | null = null, yl: string | null = null;
  if (dir === 'x') { y = r.scy ?? r.sc; yl = r.scy ? r.scyl : r.scl; }
  else if (dir === 'y') { x = r.sc; xl = r.scl; y = sc; yl = label; }
  if (y !== null && yRatio(x, y) === 1) { y = null; yl = null; }
  const ops: Op[] = dir === 'y' ? [] : [[r.id, 'sc', x], [r.id, 'scl', xl]];
  ops.push([r.id, 'scy', y], [r.id, 'scyl', yl]);
  return { ops, text: scaleText(x, xl, y, yl ?? ''), xy: y !== null };
}

/** a new viewport over a box of the sheet; `y`: a scale of its own up and down */
export function newRegionOps(b: Box, at: { dwg: string; pg: number }, sc: number, label: string, y: { sc: number; label: string } | null): Op[] {
  const id = 'sr:' + randomId(10);
  const ops: Op[] = [[id, 'dwg', at.dwg], [id, 'pg', at.pg], [id, 'r', JSON.stringify([b.x0, b.y0, b.x1, b.y1].map((v) => Math.round(v * 10) / 10))], [id, 'sc', sc], [id, 'scl', label]];
  if (y) ops.push([id, 'scy', y.sc], [id, 'scyl', y.label]);
  return ops;
}

type Measured = Pick<QtoModel, 'pages' | 'regions' | 'shapesByPage'>;
const off = (a: number, b: number) => Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a));
const areaOf = (r: Region) => (r.r.x1 - r.r.x0) * (r.r.y1 - r.r.y0);

/** how many measured shapes get another length or area by these changes of a sheet's scale ('pg:') or a viewport ('sr:', a new
 *  one too). A shape that waits for its first scale is none of them: it has no figure to lose */
export function shapesChangedBy(m: Measured, ops: readonly Op[]): number {
  const by = new Map<string, Map<string, Value>>();
  for (const [id, f, v] of ops) (by.get(id) ?? by.set(id, new Map()).get(id)!).set(f, v);
  const pages = new Map(m.pages), sheets = new Set<string>();
  let regions = m.regions;
  const num = (v: Value | undefined) => (typeof v === 'number' ? v : null);
  for (const [id, f] of by) {
    if (id.startsWith('pg:')) {
      const key = id.slice(3), was = m.pages.get(key);
      if (!was?.sc) continue;
      // (scy0: the up-down scale as it was, when only across is set - an up-down one of its own wins over it, model.ts)
      const scy = f.has('scy') ? num(f.get('scy')) : f.has('scy0') ? num(f.get('scy0')) : was.scy;
      pages.set(key, { ...was, sc: num(f.get('sc')) ?? was.sc, scy });
      sheets.add(key);
    } else if (id.startsWith('sr:')) {
      const was = m.regions.find((r) => r.id === id);
      const set = { sc: num(f.get('sc')) ?? was?.sc ?? 0, scy: f.has('scy') ? num(f.get('scy')) : was?.scy ?? null };
      const c = was ? null : (JSON.parse(String(f.get('r'))) as number[]);
      const now: Region = was ? { ...was, ...set } : { id, dwg: String(f.get('dwg')), pg: num(f.get('pg')) ?? 0, r: { x0: c![0], y0: c![1], x1: c![2], y1: c![3] }, scl: '', scyl: '', ...set };
      // (the smallest first, as the model has them: a detail inside a detail is the one that counts)
      regions = [...regions.filter((r) => r.id !== id), now].sort((a, b) => areaOf(a) - areaOf(b));
      sheets.add(pageKey(now.dwg, now.pg));
    }
  }
  const changes = (s: Shape) => {
    if (s.k === 'pt') return false;
    const a = shapeQtyAt(m, s, null);
    if (!a.scaled) return false;
    const b = shapeQtyAt({ pages, regions }, s, null);
    return !b.scaled || off(a.len, b.len) || off(a.area, b.area);
  };
  let n = 0;
  for (const k of sheets) for (const s of m.shapesByPage.get(k) ?? []) if (changes(s)) n++;
  return n;
}

/** the scale the shapes would be measured at on another sheet, at the same place (Copy to other sheets): `differs` - they come
 *  out with other lengths or areas there; `none` - with no quantity until it has a scale. Points have none to lose */
export function scaleOnSheet(m: Pick<QtoModel, 'pages' | 'regions'>, shapes: readonly Shape[], to: { dwg: string; pg: number }): 'same' | 'differs' | 'none' {
  let out: 'same' | 'differs' = 'same';
  for (const s of shapes) {
    if (s.k === 'pt') continue;
    const b = shapeQtyAt(m, { ...s, dwg: to.dwg, pg: to.pg }, null);
    if (!b.scaled) return 'none';
    const a = shapeQtyAt(m, s, null);
    if (a.scaled && (off(a.len, b.len) || off(a.area, b.area))) out = 'differs';
  }
  return out;
}
