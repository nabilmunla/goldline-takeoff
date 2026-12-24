// v0.24 what the filter (FilterBar.tsx) does to the drawing: which shapes and door marks a sheet shows, what is painted and
// hatched (coverage), and that nobody measures into something the filter hides. No quantity is worked out here.
import { useEffect, useMemo, useRef } from 'react';
import { pageKey, type QtoModel, type Shape, type TItem } from '../../engine/qto/model';
import { isRoomOutline } from '../../engine/qto/roomdraw';
import { shownFor } from '../../engine/qto/owners';
import { isOn, itemPasses, shapeShown, type ShowFilter } from '../../engine/qto/showfilter';
import type { FilterCtl } from './FilterBar';
import { filterView, type CanvasFilter } from './canvasCoverage';

/** the shapes a sheet shows: not those behind a closed eye, nor what the filter takes away. Not drawn, not hit, not boxed, not
 *  snapped to. Rooms' outlines first: drawn under, picked after what is drawn in them */
export function shapesShown(m: QtoModel, all: Shape[], hiddenItems: ReadonlySet<string>, f: ShowFilter): Shape[] {
  const l = hiddenItems.size || f.people || f.what || f.only || f.heads.length ? all.filter((x) => !hiddenItems.has(x.ti) && shapeShown(m, x, f)) : all;
  const room = (x: Shape) => isRoomOutline(m, x);
  return l.some(room) ? [...l.filter(room), ...l.filter((x) => !room(x))] : l;
}

/** the shapes whose doors and openings are not marked: a mark goes with its wall - and What: Doors and openings shows them all,
 *  also on walls that are not shown themselves */
export function openingsHidden(m: QtoModel, all: readonly Shape[], f: ShowFilter): Set<string> {
  const doors = !!f.what?.has('door');
  return new Set(all.filter((s) => (doors ? !shownFor(m, s, f.people) : !shapeShown(m, s, f))).map((s) => s.id));
}

/** "4 of the 5 rooms drawn here have none (hatched)": what is missing, from what the sheet's own drawing worked out for its paint
 *  (kept per filter object), null: no rooms, or What is off */
export function roomsLacking(x: CanvasFilter | null): string | null {
  const c = x?.f.what ? filterView(x)?.cover : null;
  if (!c?.rooms) return null;
  const n = c.rooms - c.covered, here = c.rooms === 1 ? 'the room drawn here' : `the ${c.rooms} rooms drawn here`;
  if (!n) return 'none missing in ' + here;
  const several = x!.f.what!.size > 1;
  return `${c.rooms === 1 ? '' : n + ' of '}${here} ${several ? (n === 1 ? 'lacks one of them' : 'lack one of them') : n === 1 ? 'has none' : 'have none'} (hatched)`;
}

/**
 * What is measured is seen. A take-off picked to measure into (or a new one) that the filter hides: the filter gives way, and
 * says so. The filter changed while measuring into something it hides: the measuring stops - one is looking now.
 */
export function useMeasuredSeen({ model, ctl, active, stop, say }: { model: QtoModel; ctl: FilterCtl; active: TItem | null; stop: () => void; say: (text: string) => void }) {
  const was = useRef<{ id: string; f: ShowFilter } | null>(null);
  const f = ctl.f, id = active?.id ?? '';
  useEffect(() => {
    const w = was.current;
    was.current = id ? { id, f } : null;
    if (!id) return;
    const hidden = !itemPasses(model, id, f), notMe = !!f.people && !f.people.has(ctl.me);
    if (!hidden && !notMe) return;
    if (w && w.id === id && w.f !== f) { stop(); return; }
    ctl.set({ ...(hidden ? { what: null, only: null, heads: [] } : {}), ...(notMe ? { people: new Set([...f.people!, ctl.me]) } : {}) });
    say(hidden ? `“${active!.name || 'The new take-off'}” was hidden by what is shown: all kinds are shown again, so you see what you measure.` : 'You are shown too now, so you see what you measure.');
  }, [id, f, model]);
}

/** the filter as the drawing area takes it (canvasCoverage.ts), one object per model, filter, eyes and sheet: a new one is a new
 *  calculation there */
export function useCanvasFilter(model: QtoModel, f: ShowFilter, hidden: ReadonlySet<string>): (dwg: string, pg: number) => CanvasFilter | null {
  return useMemo(() => {
    const had = new Map<string, CanvasFilter>();
    return (dwg, pg) => {
      if (!isOn(f)) return null;
      const k = pageKey(dwg, pg);
      if (!had.has(k)) had.set(k, { model, dwg, pg, f, hidden });
      return had.get(k)!;
    };
  }, [model, f, hidden]);
}
