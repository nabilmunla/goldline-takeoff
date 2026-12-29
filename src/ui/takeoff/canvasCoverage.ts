// 0.24.0 "Show on drawing" (People, What, Show only this, Headings) as the drawing shows it: which shapes are there at all,
// what is painted where it counts (floors, ceilings, bulkheads...), and the rooms that lack it, hatched. "Is it all covered?"
// is answered by looking. Screen only (showfilter.ts); what is painted is worked out once per filter and model (coverage.ts).
import { bbox, pointInPoly, signedArea, type Box, type Pt } from '../../engine/qto/geometry';
import type { QtoModel, Shape } from '../../engine/qto/model';
import { coverageOf, type CoverArea, type CoverLine, type Coverage } from '../../engine/qto/coverage';
import { numbered } from '../../engine/qto/finishes';
import { isOn, shapeShown, type ShowFilter, type WhatKey } from '../../engine/qto/showfilter';
import { applyMat, hexA, label, type Mat6 } from './canvasDraw';
import { insidePoint, type NameIn } from './canvasLabels';

/** what the drawing needs for the filter: a new object only when one of them changed */
export interface CanvasFilter {
  model: QtoModel;
  dwg: string;
  pg: number;
  f: ShowFilter;
  /** take-offs switched off by their eye: not painted, their rooms not hatched */
  hidden?: ReadonlySet<string>;
}
/** a place the pointer can pick: a painted area (its take-off) or a room that lacks something */
export interface CoverSpot { item: string; ring: Pt[]; holes: Pt[][]; box: Box; words: string; missing: boolean }
export interface FilterView {
  shown: (s: Shape) => boolean;
  /** the mark of a door / an opening */
  markShown: (id: string) => boolean;
  /** rooms and parts that are painted or hatched here */
  has: (item: string) => boolean;
  /** its areas are painted (its own shape: the outline alone); its lengths are (its own line: not drawn beside them) */
  areaOf: ReadonlySet<string>;
  lineOf: ReadonlySet<string>;
  cover: Coverage;
  spots: CoverSpot[];
  /** the rooms that lack something, named by the first thing they lack (all of them under the pointer), else by the room alone */
  names: NameIn[];
}

/** what a room lacks, in words */
export const LACKS: Partial<Record<WhatKey, string>> = {
  floor: 'no floor finish', skirting: 'no skirting', wall: 'no wall finish', ceiling: 'no false ceiling', soffit: 'no soffit finish',
  bulkhead: 'no bulkhead', gap: 'no shadow gap', wp: 'no waterproofing',
};
const MISSING = '#4b5563';

const views = new WeakMap<CanvasFilter, FilterView>();
/** null: no filter - everything is drawn as ever */
export function filterView(x: CanvasFilter | null | undefined): FilterView | null {
  if (!x || !isOn(x.f)) return null;
  let v = views.get(x);
  if (v) return v;
  const { model: m, f, hidden } = x;
  const off = (item: string) => !!hidden && (hidden.has(item) || hidden.has(m.itemById.get(item)?.rm ?? ''));
  const all = coverageOf(m, x.dwg, x.pg, f);
  const cover: Coverage = { ...all, fill: all.fill.filter((c) => !off(c.item)), stroke: all.stroke.filter((c) => !off(c.item)), missing: all.missing.filter((c) => !off(c.room)) };
  const name = (item: string) => { const it = m.itemById.get(item), room = it?.rm ? m.itemById.get(it.rm)?.name : ''; return (room ? room + ' · ' : '') + (it ? numbered(it.name, m.fin.partById.get(item)?.no) : ''); };
  // (looked up from the front: a room that lacks something before what is painted, the smaller before the larger)
  const size = (s: CoverSpot) => (s.box.x1 - s.box.x0) * (s.box.y1 - s.box.y0);
  const spots: CoverSpot[] = [
    ...cover.missing.map((c) => ({ item: c.room, ring: c.ring, holes: [], box: bbox(c.ring), words: name(c.room) + ': ' + c.lacks.map((k) => LACKS[k] ?? k).join(', '), missing: true })),
    ...cover.fill.filter((c) => !c.ghost).map((c) => ({ item: c.item, ring: c.ring, holes: c.holes, box: bbox(c.ring), words: name(c.item), missing: false })),
  ].sort((a, b) => size(a) - size(b));
  const items = new Set([...cover.fill, ...cover.stroke].map((c) => c.item)), rooms = new Set(cover.missing.map((c) => c.room));
  const seen = new Map<string, boolean>();
  const shown = (s: Shape) => { let y = seen.get(s.id); if (y === undefined) seen.set(s.id, (y = shapeShown(m, s, f))); return y; };
  let onShape: Map<string, string> | null = null;
  const byId = new Map<string, Shape>();
  v = {
    shown, cover, spots,
    names: cover.missing.map((c, i) => ({ id: '~c:' + i, ring: c.ring, at: insidePoint(c.ring), texts: [[name(c.room) + ': ' + (LACKS[c.lacks[0]] ?? c.lacks[0])], [name(c.room)]], color: MISSING })),
    has: (item) => items.has(item) || rooms.has(item),
    areaOf: new Set(cover.fill.filter((c) => !c.ghost).map((c) => c.item)), lineOf: new Set(cover.stroke.filter((c) => !c.ghost).map((c) => c.item)),
    markShown: (id) => {
      if (f.what) return f.what.has('door');
      // (People, Show only this, Headings: with the wall or the room it is on)
      if (!onShape) { onShape = new Map(); for (const l of m.openingsByShape.values()) for (const o of l) onShape.set(o.id, o.sh); for (const s of m.shapes) byId.set(s.id, s); }
      const s = byId.get(onShape.get(id) ?? '');
      return !s || shown(s);
    },
  };
  views.set(x, v);
  return v;
}

/** the painted area or the hatched room under the pointer, the smallest one */
export const spotUnder = (v: FilterView | null, p: Pt): CoverSpot | null =>
  v?.spots.find((s) => p[0] >= s.box.x0 && p[0] <= s.box.x1 && p[1] >= s.box.y0 && p[1] <= s.box.y1 && pointInPoly(p, s.ring) && !s.holes.some((h) => pointInPoly(p, h))) ?? null;

export interface CoverView { mat: Mat6; s: number; onScreen: (b: Box) => boolean; color: (item: string) => string; fill: number }
/** areas / lengths of one take-off colour drawn in one go: 40 at a time, those off screen left out */
interface Lot { item: string; what: WhatKey; ghost: boolean; path: Path2D; box: Box; n: number }
const lots = new WeakMap<object, Lot[]>();
const join = (b: Box, c: Box): Box => ({ x0: Math.min(b.x0, c.x0), y0: Math.min(b.y0, c.y0), x1: Math.max(b.x1, c.x1), y1: Math.max(b.y1, c.y1) });
/** (by colour, once per filter: a change of colour is a new model, so a new filter) */
function lotsOf(list: readonly (CoverArea | CoverLine | Coverage['missing'][number])[], color: (item: string) => string): Lot[] {
  let l = lots.get(list);
  if (l) return l;
  l = [];
  const open = new Map<string, Lot>();
  for (const c of list) {
    const area = 'ring' in c, rings = 'pts' in c ? [c.pts] : [c.ring, ...('holes' in c ? c.holes : [])];
    if (rings[0].length < 2) continue;
    const item = 'item' in c ? c.item : '', ghost = 'ghost' in c && c.ghost, what = 'what' in c ? c.what : 'other';
    const key = (item && color(item)) + '|' + what + '|' + ghost, bb = bbox(rings[0]);
    let o = open.get(key);
    if (!o || o.n >= 40) { o = { item, what, ghost, path: new Path2D(), box: bb, n: 0 }; open.set(key, o); l.push(o); }
    // (every outline the same way round and its cut-outs the other: one on top of another stays painted)
    rings.forEach((r0, k) => {
      const r = area && signedArea(r0) > 0 !== (k === 0) ? [...r0].reverse() : r0;
      r.forEach(([x, y], i) => (i ? o.path.lineTo(x, y) : o.path.moveTo(x, y)));
      if (area) o.path.closePath();
    });
    o.box = join(o.box, bb); o.n++;
  }
  lots.set(list, l);
  return l;
}
let tile: CanvasPattern | null = null;
/** a light grey wash and its hatch in one: filled once per frame, not twice */
function missingHatch(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (tile) return tile;
  const c = document.createElement('canvas');
  c.width = c.height = 10;
  const x = c.getContext('2d')!;
  x.fillStyle = hexA(MISSING, 0.1); x.fillRect(0, 0, 10, 10);
  x.strokeStyle = hexA(MISSING, 0.45); x.lineWidth = 1.2;
  x.beginPath();
  for (const d of [-10, 0, 10]) { x.moveTo(d - 5, 15); x.lineTo(d + 15, -5); }
  x.stroke();
  return (tile = ctx.createPattern(c, 'repeat'));
}
/** under the take-offs: the painted areas and lengths, and the rooms that lack something (their names: FilterView.names) */
export function drawCoverage(ctx: CanvasRenderingContext2D, fv: FilterView, v: CoverView) {
  ctx.save();
  ctx.transform(...v.mat);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  for (const o of lotsOf(fv.cover.fill, v.color)) {
    if (!v.onScreen(o.box)) continue;
    ctx.fillStyle = hexA(v.color(o.item), Math.min(0.85, (o.ghost ? 0.2 : 0.4) * v.fill)); ctx.fill(o.path);
    ctx.strokeStyle = hexA(v.color(o.item), o.ghost ? 0.4 : 0.8); ctx.lineWidth = 1.2 / v.s; ctx.stroke(o.path);
  }
  for (const o of lotsOf(fv.cover.stroke, v.color)) {
    if (!v.onScreen(o.box)) continue;
    ctx.strokeStyle = hexA(v.color(o.item), o.ghost ? 0.4 : 0.85);
    ctx.lineWidth = (o.what === 'gap' ? 3 : 5) / v.s;
    ctx.stroke(o.path);
  }
  ctx.restore();
  // (the hatch keeps its size on screen: filled there)
  const missing = lotsOf(fv.cover.missing, v.color), pat = missing.length ? missingHatch(ctx) : null;
  for (const o of missing) {
    if (!v.onScreen(o.box)) continue;
    const at = new Path2D();
    at.addPath(o.path, new DOMMatrix(v.mat));
    if (pat) { ctx.fillStyle = pat; ctx.fill(at); }
    ctx.strokeStyle = MISSING; ctx.lineWidth = 1.4; ctx.stroke(at);
  }
}
/** the one under the pointer: lit, with its name */
export function drawSpot(ctx: CanvasRenderingContext2D, s: CoverSpot, mat: Mat6, color: string) {
  ctx.save();
  ctx.beginPath();
  for (const r of [s.ring, ...s.holes]) { r.forEach((q, i) => { const [x, y] = applyMat(mat, q); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); }
  ctx.fillStyle = hexA(s.missing ? MISSING : color, 0.18);
  ctx.fill('evenodd');
  ctx.strokeStyle = s.missing ? MISSING : color;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
  const [x, y] = applyMat(mat, insidePoint(s.ring));
  label(ctx, s.words, x, y, s.missing ? MISSING : color, 'center');
}
