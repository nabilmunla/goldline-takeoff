// v0.25.0 data format 16 beside structformat.ts: a sill on an opening of a length or a wall (0.24 takes a window off a skirting all
// the same, and does not know a wall's sill at all), and the faces of cut-outs in a room (0.24 leaves them out).
import type { Op } from '../types';
import type { Store } from '../store';
import type { QtoModel } from './model';
import { needsStructFormat } from './structformat';

export function needsFormat25(m: Pick<QtoModel, 'openings' | 'roomOpenings' | 'shapes' | 'itemById'>, ops: readonly Op[]): boolean {
  if (ops.some(([e, f, v]) => f === 'cfw' && v === true && e.startsWith('ti:'))) return true;
  const sills = ops.filter(([e, f, v]) => f === 'sill' && e.startsWith('op:') && Number(v) > 0);
  // (a shape or a take-off made by the same step: read from it)
  const now = (id: unknown, f: string) => ops.find((o) => o[0] === id && o[1] === f)?.[2];
  return sills.some(([id]) => {
    const sh = now(id, 'sh') ?? [...m.openings, ...m.roomOpenings].find((o) => o.id === id)?.sh;
    const ti = now(sh, 'ti') ?? m.shapes.find((s) => s.id === sh)?.ti;
    return !!ti && (now(ti, 'kind') ?? m.itemById.get(String(ti))?.kind) !== 'room';
  });
}

/** the same of a take-off as it is: a copy or a backup can have lost the mark (holdsFormat24) */
export function holdsFormat25(store: Store): boolean {
  const text = (e: string, f: string) => { const v = store.get(e, f); return typeof v === 'string' ? v : ''; };
  for (const [id, ent] of store.ents) {
    if (id.startsWith('ti:')) {
      const ops = ['bcf', 'dfw', 'cst'].map((f): Op => [id, f, ent.get(f)?.v ?? null]);
      if (ent.get('cfw')?.v === true || needsStructFormat(ops, (e) => text(e, 'sk'))) return true;
    } else if (id.startsWith('op:') && Number(ent.get('sill')?.v) > 0) {
      const ti = text(text(id, 'sh'), 'ti');
      if (ti && text(ti, 'kind') !== 'room') return true;
    }
  }
  return false;
}
