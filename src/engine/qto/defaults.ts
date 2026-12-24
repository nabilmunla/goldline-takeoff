// v0.25 what new take-offs start with, set for the project or for a heading ("Level 1"): the nearest heading that has one counts,
// field by field, then the project's. Only what is made afterwards takes them: nothing already made changes. Kept as fields of the
// heading or the project (0.24 leaves them alone and starts with none).
import type { Op } from '../types';
import type { Store } from '../store';
import { materialize } from './headings';
import type { QtoModel, TItem } from './model';
import type { RoomSettings } from './rooms';

export interface Defaults { rmh: number | null; hw: number | null; hs: number | null; wh: number | null; ch: number | null }
export type DefField = keyof Defaults;
/** the field in the project file, and what it is for */
export const DEF_FIELDS: { k: DefField; f: string; label: string; title: string; zero?: boolean }[] = [
  { k: 'rmh', f: 'dfrmh', label: 'Room height', title: 'Finished floor to the underside of the slab' },
  // (v0.25.2) none = up to the soffit, as always
  { k: 'hw', f: 'dfhw', label: 'Wall finish height', title: 'How high the wall finish of a room goes. Empty: up to the soffit' },
  { k: 'hs', f: 'dfhs', label: 'Skirting height', title: 'Its height comes off the wall finish', zero: true },
  { k: 'wh', f: 'dfwh', label: 'Blockwork wall height', title: 'Of a new wall take-off' },
  { k: 'ch', f: 'dfch', label: 'Column and concrete wall height', title: 'Of new columns, shear walls, core walls and retaining walls' },
];
const none = (): Defaults => ({ rmh: null, hw: null, hs: null, wh: null, ch: null });

/** as saved: '' = the project, else a heading */
export function readDefaults(store: Pick<Store, 'get'>, headings: Iterable<string>): Map<string, Defaults> {
  const r = new Map<string, Defaults>();
  const read = (id: string, at: string) => {
    const d = none(); let any = false;
    for (const x of DEF_FIELDS) { const v = store.get(id, x.f); if (typeof v === 'number' && Number.isFinite(v) && (v > 0 || (x.zero && v === 0))) { d[x.k] = v; any = true; } }
    if (any) r.set(at, d);
  };
  read('project', '');
  for (const h of headings) read(h, h);
  return r;
}

type M = Pick<QtoModel, 'defs' | 'headingById'>;
/** what a take-off made under this heading starts with, and where each comes from ('' = the project) */
export function defaultsAt(m: M, par: string): { v: Defaults; from: Partial<Record<DefField, string>> } {
  const v = none(), from: Partial<Record<DefField, string>> = {};
  if (!m.defs.size) return { v, from };
  const seen = new Set<string>();
  for (let at = m.headingById.has(par) ? par : ''; ; at = m.headingById.get(at)?.par ?? '') {
    const d = m.defs.get(at);
    if (d) for (const { k } of DEF_FIELDS) if (v[k] === null && d[k] !== null) { v[k] = d[k]; from[k] = at; }
    if (!at || seen.has(at)) return { v, from };
    seen.add(at);
  }
}

export function setDefaultOps(m: Pick<QtoModel, 'itemTree'>, at: string, k: DefField, v: number | null): Op[] {
  const f = DEF_FIELDS.find((x) => x.k === k)!.f;
  return at ? [...materialize(m.itemTree, at), [at, f, v]] : [['project', f, v]];
}

/** v0.25.2 (Nabil: "change the default for multiple rooms under a certain heading") the wall finish height of the rooms already there
 *  follows its default: those with an empty box, or still at the height a default gave them. One typed in a room stays, the same
 *  figure or not (v0.25.3) */
export function roomsFollowing(m: Pick<QtoModel, 'fin' | 'defs' | 'headingById'>, at: string, v: number | null, may: (room: string) => boolean = () => true): Op[] {
  const defs = new Map(m.defs), mine = { ...(defs.get(at) ?? none()), hw: v }; defs.set(at, mine);
  const ops: Op[] = [];
  for (const r of m.fin.rooms) {
    const was = defaultsAt(m, r.par).v.hw, to = defaultsAt({ defs, headingById: m.headingById }, r.par).v.hw, has = r.hw ?? null;
    if (to !== was && (has === null || has === r.hwd) && may(r.id)) ops.push([r.id, 'hw', to], [r.id, 'hwd', to]);
  }
  return ops;
}

const CONC = ['col', 'sw', 'shear', 'rw'];
/** v0.25.3 (Nabil: "changing defaults seem to not work for older already placed items") what is there already under the project or the
 *  heading `at`, takes this default of it and has another height, or none: counted under its box, and changed when asked to */
export function notAtDefault(m: Pick<QtoModel, 'fin' | 'items' | 'defs' | 'headingById'>, at: string, k: DefField, may: (item: string) => boolean = () => true): { id: string; v: number | null }[] {
  const to = m.defs.get(at)?.[k] ?? null;
  if (to === null) return [];
  const has = (it: TItem): number | null | undefined => {
    if (k === 'wh') return it.kind === 'wall' && !it.sk ? it.h ?? null : undefined;
    if (k === 'ch') return CONC.includes(it.sk ?? '') ? it.h ?? null : undefined;
    return m.fin.roomById.get(it.id)?.[k];
  };
  return m.items.flatMap((it) => { const v = has(it); return v !== undefined && v !== to && defaultsAt(m, it.par).from[k] === at && may(it.id) ? [{ id: it.id, v }] : []; });
}
export const toDefaultOps = (ids: string[], k: DefField, v: number): Op[] => ids.flatMap((id): Op[] => (k === 'hw' ? [[id, 'hw', v], [id, 'hwd', v]] : [[id, k === 'wh' || k === 'ch' ? 'h' : k, v]]));

/** a new room's settings: a height the room it is made like did not have, or had only from the defaults of its own heading, is the
 *  one of the heading the new room is in; one typed for that room stays */
export function withRoomDefaults(m: M, par: string, s: Partial<RoomSettings>, like?: { par: string }): Partial<RoomSettings> {
  const to = defaultsAt(m, par).v, was = like ? defaultsAt(m, like.par).v : null, r = { ...s };
  for (const k of ['rmh', 'hs'] as const) if (to[k] !== null && ((r[k] ?? null) === null || (was && r[k] === was[k]))) r[k] = to[k];
  if (to.hw !== null && ((r.hw ?? null) === null || r.hw === r.hwd)) r.hw = r.hwd = to.hw;
  return r;
}

/** a new wall, columns or concrete wall take-off, with the height of its heading (over a ready-made type's) */
export function withDefaults(m: M, r: { id: string; ops: Op[] }): { id: string; ops: Op[] } {
  const g = (f: string) => r.ops.find((o) => o[0] === r.id && o[1] === f)?.[2];
  const sk = g('sk'), conc = sk === 'col' || sk === 'sw' || sk === 'shear' || sk === 'rw';
  if (!conc && !(g('kind') === 'wall' && !sk)) return r;
  const d = defaultsAt(m, String(g('par') ?? '')).v, h = conc ? d.ch : d.wh;
  return h === null ? r : { ...r, ops: [...r.ops.filter((o) => !(o[0] === r.id && o[1] === 'h')), [r.id, 'h', h]] };
}

/** a room that has nothing but what it was made with counts as blank: naming it can still bring the settings of its name */
export const isDefault = (m: M, par: string, k: string, v: unknown): boolean => (k === 'rmh' || k === 'hw' || k === 'hs') && v !== null && defaultsAt(m, par).v[k] === v;
