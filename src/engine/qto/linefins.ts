// v0.30.0 several finishes on the lines of one length: plaster, paint and tiles from one drawn line. Each is a take-off of its own
// (code, BOQ links, waste, heading) with `lf` = the take-off whose lines it is on, and no shapes. The model (model.ts) gives it that
// one's shapes, and its height, Times and openings until it has its own.
import { randomId } from '../ids';
import type { Op } from '../types';
import type { Store } from '../store';
import { moveNodesOps } from './headings';
import { takesFinishes, type QtoModel, type TItem } from './model';
import { nextColor } from './ops';

/** a new finish on the lines of `ti`, right after it and the finishes it has: at the first one's height until one is typed */
export function addLineFinishOps(m: QtoModel, ti: string, owner: string): { id: string; ops: Op[] } | null {
  const it = m.itemById.get(ti);
  if (!it || !takesFinishes(it)) return null;
  const id = 'ti:' + randomId(10);
  const fins = m.finsByLine.get(ti) ?? [], names = new Set(fins.map((f) => m.itemById.get(f)!.name));
  let name = 'Additional wall finish';
  for (let n = 2; names.has(name); n++) name = 'Additional wall finish ' + n;
  const list = m.tree.get(it.par) ?? [];
  let after = list.findIndex((n) => n.id === ti) + 1;
  while (after < list.length && fins.includes(list[after].id)) after++;
  return { id, ops: [[id, 'kind', 'line'], [id, 'name', name], [id, 'color', nextColor(m)], [id, 'owner', owner], [id, 'lf', ti],
    ...moveNodesOps(m.itemTree, [id], { par: it.par, before: list[after]?.id ?? null })] };
}

/** what makes `id` a finish on the lines of `lf` like `it`: only what was typed on `it`, so that the copy follows its first one in the
 *  rest. `map`: take-offs copied with it (the openings it deducts) */
export function ownLineOps(id: string, it: TItem, lf: string, map?: Map<string, string>): Op[] {
  const ops: Op[] = [[id, 'lf', lf]];
  for (const f of ['h', 'x', 'dmin'] as const) { const v = it.own?.[f]; if (v !== null && v !== undefined) ops.push([id, f, v]); }
  if (it.own?.ded) ops.push([id, 'ded', JSON.stringify(it.own.ded.map((x) => map?.get(x) ?? x))]);
  return ops;
}

/** what moves when `ids` are put under another heading: each length with those of its finishes that are under its own heading */
export function withLineFinishes(m: QtoModel, ids: string[]): string[] {
  const par = (id: string) => m.itemById.get(id)?.par;
  return [...new Set(ids.flatMap((id) => [id, ...(m.finsByLine.get(id) ?? []).filter((f) => par(f) === par(id))]))];
}

/** do these changes put a finish on the lines of a length? (0.29 would count 0 for it: format 17) */
export const needsLineFinFormat = (ops: readonly Op[]): boolean => ops.some(([e, f, v]) => f === 'lf' && !!v && e.startsWith('ti:'));

/** the same of a take-off as it is: a copy or a backup can have lost the mark (holdsFormat25) */
export function holdsLineFinFormat(store: Store): boolean {
  for (const [id, ent] of store.ents) if (id.startsWith('ti:') && ent.get('lf')?.v) return true;
  return false;
}
