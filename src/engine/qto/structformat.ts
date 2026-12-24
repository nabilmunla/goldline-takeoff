// v0.25 data format 16 (version.ts): what a 0.24 app would get wrong, so the take-off is marked and older apps open it view
// only. Called from TakeoffView's commit, beside needsFormat24. Three things mark it, no other:
// - `bcf` on a beam take-off: it stops at the column faces (0.24 counts the beams as drawn);
// - `dfw` on a core wall: the formwork around its openings (0.24 leaves it out);
// - `cst` on a core wall: the slab off its height (0.24 reads it on columns and counted shear walls only).
// Taking one of them away again marks nothing, nor does a 0 typed in a Slab box: 0.24 reads that as empty, the same figure.
import type { Op } from '../types';

/** do these changes use what only 0.25.0 and later read; `skOf`: what a take-off already there is ('shear' = a core wall) */
export function needsStructFormat(ops: readonly Op[], skOf: (id: string) => string | undefined): boolean {
  return ops.some(([e, f, v]) => e.startsWith('ti:') && (((f === 'bcf' || f === 'dfw') && v === true)
    || (f === 'cst' && Number(v) > 0 && (skOf(e) === 'shear' || ops.some((o) => o[0] === e && o[1] === 'sk' && o[2] === 'shear')))));
}
