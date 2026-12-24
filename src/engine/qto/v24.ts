// v0.24 data format 15 (version.ts): what a 0.23 app would get wrong, so the take-off is marked and older apps open it
// view only. Called from TakeoffView's commit, beside needsFormat3 ... needsFormat181. Four things mark it, no other:
// - `xo` on a shape: a room's part drawn on another sheet than its outline (0.23: another soffit, other wall heights);
// - `ah` on a take-off: the height of an area (0.23: no wall area);
// - `q` = warea on a link: the wall area goes to the BOQ (0.23 reads a measure it does not know as the plan area);
// - `q` = sfr on a link: a door's subframe goes to the BOQ (0.23 gives that line 0).
// A door row's own yes / no for its subframe (ds: `sf`) marks nothing: 0.23 keeps it, and no figure of 0.23's comes from it.
// Taking one of them away again marks nothing. Names, scales, filters, people's columns, deleted projects: no mark.
import type { Op, Value } from '../types';
import type { Store } from '../store';

/** do these changes use what only 0.24.0 and later read (session.needFormat(FORMAT_V24)) */
export const needsFormat24 = (ops: readonly Op[]): boolean => ops.some(([e, f, v]) => marks(e, f, v));
const FIELD: Record<string, string> = { 'sh:': 'xo', 'ti:': 'ah', 'lk:': 'q' };
function marks(e: string, f: string, v: Value | undefined): boolean {
  if (f !== FIELD[e.slice(0, 3)] || v === undefined || v === null || v === false || v === '') return false;
  // (0 is no height: the model reads it as none)
  return f === 'xo' || (f === 'ah' ? Number(v) > 0 : v === 'warea' || v === 'sfr');
}
/** the same of a take-off as it is. 0.23.2 keeps what it does not know, but can lose the mark: a backup it makes has the last mark
 *  written, not the highest */
export function holdsFormat24(store: Store): boolean {
  for (const [id, ent] of store.ents) { const f = FIELD[id.slice(0, 3)]; if (f && marks(id, f, ent.get(f)?.v)) return true; }
  return false;
}
