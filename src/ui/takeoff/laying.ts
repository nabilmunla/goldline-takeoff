// v0.26 placing a floor's tiles on the drawing: the panel starts it, the drawing says where they are while they are dragged, and the
// panel and the bar follow. A bus of its own, so a drag does not redraw the whole window.
import { useSyncExternalStore } from 'react';
import type { Lay } from '../../engine/qto/pieces';

export interface Laying { /** the take-off being placed */ ti: string | null; /** an outline under the pointer's hand, not saved yet */ live: { shape: string; lay: Lay } | null }
let now: Laying = { ti: null, live: null };
const subs = new Set<() => void>();
const set = (n: Laying) => { now = n; for (const f of subs) f(); };
export const laying = {
  start: (ti: string) => set({ ti, live: null }),
  stop: () => { if (now.ti) set({ ti: null, live: null }); },
  live: (shape: string, lay: Lay | null) => { if (now.ti) set({ ti: now.ti, live: lay && { shape, lay } }); },
  get: () => now,
};
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useLaying = (): Laying => useSyncExternalStore(subscribe, laying.get);
export const useLayingItem = (): string | null => useSyncExternalStore(subscribe, () => now.ti);
