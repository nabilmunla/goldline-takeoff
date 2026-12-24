// Where rows dropped in a tree go. The tree on screen can be in another order than the real one (the drawings "by name"): the
// place is always one of the real order.
import { moveNodesOps, type DropAt } from '../../engine/qto/headings';
import type { TreeView } from '../../engine/qto/model';
import type { Op } from '../../engine/types';

export type DropSpot = { id: string; pos: 'before' | 'after' | 'into' } | { id: '__end'; pos: 'after' };

/**
 * B3-1 (0.24): `real` is the tree that is kept, never the sorted one on screen - with that one a drop took its place from the
 * wrong neighbours, and where the names' order and the real one disagreed the whole heading was numbered anew by name, for
 * everyone. `par` the heading the row dropped on is in; `to` null: nowhere.
 */
export function dropOps(real: TreeView, ids: string[], d: DropSpot, par: string): { to: DropAt; ops: Op[] } {
  const sib = real.tree.get(par) ?? [];
  const to: DropAt = d.id === '__end' ? { par: '', before: null }
    : d.pos === 'into' ? { par: d.id, before: null }
    : { par, before: d.pos === 'before' ? d.id : sib[sib.findIndex((n) => n.id === d.id) + 1]?.id ?? null };
  return { to, ops: moveNodesOps(real, ids, to) };
}
