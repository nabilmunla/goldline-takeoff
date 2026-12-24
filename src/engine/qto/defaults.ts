// v0.25 what new take-offs start with, set for the project or for a heading ("Level 1"): the nearest heading that has one counts,
// field by field, then the project's. Only what is made afterwards takes them: nothing already made changes. Kept as fields of the
// heading or the project (0.24 leaves them alone and starts with none).
import type { Op } from '../types';
import type { Store } from '../store';
import { materialize } from './headings';
import type { QtoModel } from './model';
import type { RoomSettings } from './rooms';

export interface Defaults { rmh: number | null; hs: number | null; wh: number | null; ch: number | null }
export type DefField = keyof Defaults;
/** the field in the project file, and what it is for */
export const DEF_FIELDS: { k: DefField; f: string; label: string; title: string; zero?: boolean }[] = [
  { k: 'rmh', f: 'dfrmh', label: 'Room height', title: 'Finished floor to the underside of the slab' },
  { k: 'hs', f: 'dfhs', label: 'Skirting height', title: 'Its height comes off the wall finish', zero: true },
  { k: 'wh', f: 'dfwh', label: 'Blockwork wall height', title: 'Of a new wall take-off' },
  { k: 'ch', f: 'dfch', label: 'Column and concrete wall height', title: 'Of new columns, shear walls, core walls and retaining walls' },
];
const none = (): Defaults => ({ rmh: null, hs: null, wh: null, ch: null });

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

/** a new room's settings: a height the room it is made like did not have, or had only from the defaults of its own heading, is the
 *  one of the heading the new room is in; one typed for that room stays */
export function withRoomDefaults(m: M, par: string, s: Partial<RoomSettings>, like?: { par: string }): Partial<RoomSettings> {
  const to = defaultsAt(m, par).v, was = like ? defaultsAt(m, like.par).v : null, r = { ...s };
  for (const k of ['rmh', 'hs'] as const) if (to[k] !== null && ((r[k] ?? null) === null || (was && r[k] === was[k]))) r[k] = to[k];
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
export const isDefault = (m: M, par: string, k: string, v: unknown): boolean => (k === 'rmh' || k === 'hs') && v !== null && defaultsAt(m, par).v[k] === v;
