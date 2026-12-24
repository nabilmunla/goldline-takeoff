// v0.25 the type of a beam, core wall or retaining wall drawn: its own (the bar's Type list), else the take-off's. Changing
// the take-off's type changes what has none of its own, so it is asked first; keeping them gives them the type they had.
import type { Op } from '../types';
import { beamTypeOf, isConcWall, segLensAt, tagBase, tagOwn, wallTypeOf, withTagOwn, type MemberType, type QtoModel, type Shape, type StructKind, type TItem } from './model';
import { tagsOf, segTagsManyOps } from './ops';
import type { Pt } from './geometry';

/** drawn as lines, each segment with a type of a schedule */
export const isTypedLine = (it: Pick<TItem, 'kind' | 'sk'>): boolean => it.kind === 'beam' || isConcWall(it.sk);
/** the types what is drawn with this tool picks from ('beam', a core wall, a retaining wall) */
export const lineTypesFor = (m: Pick<QtoModel, 'beamTypes' | 'wallTypes' | 'rwTypes'>, what: 'beam' | StructKind): MemberType[] => (what === 'beam' ? m.beamTypes : what === 'shear' ? m.wallTypes : what === 'rw' ? m.rwTypes : []);

type LenModel = Pick<QtoModel, 'shapesByItem' | 'pages' | 'regions' | 'beamTypeById' | 'wallTypeById' | 'rwTypeById'>;
/** the type a segment has without its own */
const typeOf = (m: LenModel, it: TItem, tag: string | null) => (it.kind === 'beam' ? beamTypeOf(m, it, tag) : wallTypeOf(m, it, tag));
const hasOwn = (m: LenModel, it: TItem, tag: string | null): boolean => { const b = tagBase(tag); return !!b && typeOf(m, { ...it, bt: '' }, tag) !== null; };

export interface Untyped { len: number; segs: Map<Shape, number[]>; type: MemberType | null }
/** what is drawn of a take-off with no type of its own (m, repeats counted), and the type it takes now */
export function withoutOwnType(m: LenModel, it: TItem): Untyped {
  const out: Untyped = { len: 0, segs: new Map(), type: typeOf(m, it, null) };
  for (const s of m.shapesByItem.get(it.id) ?? []) {
    if (s.k !== 'line') continue;
    const tags = tagsOf(s), lens = segLensAt(m, s).lens;
    const at = tags.flatMap((t, i) => (hasOwn(m, it, t) ? [] : [i]));
    if (!at.length) continue;
    out.segs.set(s, at);
    for (const i of at) out.len += (lens[i] ?? 0) * s.m;
  }
  return out;
}
/** they keep the type they have now, as their own (a segment's own width, depth and steel stay with it) */
export function keepTypeOps(m: LenModel, it: TItem): Op[] {
  const u = withoutOwnType(m, it);
  if (!u.type) return [];
  return [...u.segs].flatMap(([s, at]) => segTagsManyOps(s, new Map(at.map((i) => [i, withTagOwn(u.type!.id, tagOwn(s.sg[i]))]))));
}
/** a line continued with a type picked on the bar: what is new in it (it touches a node the line had not) takes that type */
export function continuedTags(s: Shape, pts: Pt[], sg: (string | null)[] | undefined, type: string): (string | null)[] {
  const had = new Set(s.pts.map((p) => p.join())), old = tagsOf(s);
  return pts.slice(1).map((p, i) => (sg ? (had.has(pts[i].join()) && had.has(p.join()) ? sg[i] ?? null : type) : i < s.pts.length - 1 ? old[i] ?? null : type));
}
