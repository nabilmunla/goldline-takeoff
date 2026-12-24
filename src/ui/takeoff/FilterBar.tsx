// v0.24 (items 3 and 5) the one filter of the open take-off (qto/showfilter.ts), as it is worked: its state (useFilter),
// the button Show ▾, and the sign "Showing only: …". People ▾ is in People16.tsx. The same buttons and the same sign serve
// the drawing, the list, the BOQ tab and Finalize: set in one, it holds in all.
// Screen only: nothing here goes into a link, a total that is stored, or a file for the consultant.
import { useMemo, useRef, useState } from 'react';
import type { QtoModel } from '../../engine/qto/model';
import { NO_FILTER, WHAT_KEYS, WHAT_LABEL, filterWords, isOn, whatsHere, type ShowFilter, type WhatKey } from '../../engine/qto/showfilter';
import { Popover } from './Popover';

/** the filter and what changes it, handed to everything that shows it (`filter` = ctl.f, for the engine's functions) */
export interface FilterCtl {
  f: ShowFilter;
  /** every change through here: a new object each time (the engine keeps results per object) */
  set: (part: Partial<ShowFilter>) => void;
  /** "Show all" */
  clear: () => void;
  /** "Show only this" on / off: a take-off, a room, a room's part, or a finish line "<room id>/<RoomFinish.key>" */
  only: (id: string) => void;
  /** the words of the sign, '' when the filter is off */
  words: string;
  nameOf: (username: string) => string;
  me: string;
  /** a QS starts with his own; "Show other people's take-offs" is remembered on this PC */
  qs: boolean;
  setOthers: (on: boolean) => void;
  /** who has shapes in this take-off, and how many */
  people: { username: string; n: number }[];
}

/** where a QS's "show other people's take-offs" is kept (as before 0.24) */
export const othersKey = (projectId: string) => 'qto.people.' + projectId;
const readOthers = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };

/** what a project opens with: nothing filtered; a QS: his own, unless he switched the others on */
export function startFilter(qs: boolean, me: string, others: boolean): ShowFilter {
  return qs && !others ? { ...NO_FILTER, people: new Set([me]) } : NO_FILTER;
}
/** ids that are there no more (deleted, by anyone) leave "Show only this" and the headings; the same object when nothing does */
export function tidyFilter(m: QtoModel, f: ShowFilter): ShowFilter {
  const there = (id: string) => { const cut = id.indexOf('/'); return cut < 0 ? m.itemById.has(id) : !!m.fin.qty.get(id.slice(0, cut))?.byKey.has(id.slice(cut + 1)); };
  const only = f.only && [...f.only].filter(there), heads = f.heads.filter((h) => !h || m.headingById.has(h));
  if ((!only || only.length === f.only!.size) && heads.length === f.heads.length) return f;
  return { ...f, only: only?.length ? new Set(only) : null, heads };
}

/** the state, one per open project: not saved, gone when it is closed */
export function useFilter(o: { model: QtoModel; projectId: string; qs: boolean; me: string; nameOf: (u: string) => string; people: { username: string; n: number }[] }): FilterCtl {
  const key = othersKey(o.projectId);
  const [raw, setRaw] = useState<ShowFilter>(() => startFilter(o.qs, o.me, readOthers(key)));
  const f = useMemo(() => tidyFilter(o.model, raw), [o.model, raw]);
  const words = useMemo(() => filterWords(o.model, f, o.nameOf, o.me), [o.model, f, o.nameOf, o.me]);
  return {
    f, words, nameOf: o.nameOf, me: o.me, qs: o.qs, people: o.people,
    set: (part) => setRaw({ ...f, ...part }),
    clear: () => setRaw(NO_FILTER),
    only: (id) => setRaw({ ...f, only: f.only?.has(id) && f.only.size === 1 ? null : new Set([id]) }),
    setOthers: (on) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch { /* */ } setRaw({ ...f, people: on ? null : new Set([o.me]) }); },
  };
}

/** Show ▾: floors, false ceilings, … (several can be ticked) */
export function WhatButton({ ctl, model, className }: { ctl: FilterCtl; model: QtoModel; className?: string }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const { what, only } = ctl.f;
  /** (looked for when the menu opens) */
  const here = useMemo(() => (open ? whatsHere(model) : null), [open, model]);
  // (what is ticked stays in sight, to be taken off)
  const rows = here ? WHAT_KEYS.filter((k) => here.offer.includes(k) || what?.has(k)) : [], rest = here ? WHAT_KEYS.filter((k) => !rows.includes(k)) : [];
  const tick = (k: WhatKey) => {
    const n = new Set(what ?? []);
    n.has(k) ? n.delete(k) : n.add(k);
    ctl.set({ what: n.size && n.size < WHAT_KEYS.length ? n : null });
  };
  const now = [...(what ?? [])];
  return (
    <>
      <button ref={btn} className={'btn sm ghost fltbtn' + (what || only ? ' on' : '') + (open ? ' open' : '') + (className ? ' ' + className : '')} data-what-btn
        title="What is shown: floors, false ceilings, bulkheads … on the drawing, in the list and in Finalize" onClick={() => setOpen((x) => !x)}>
        <span>Show:</span>
        <span className="pst">{only ? 'one thing' : !what ? 'all' : now.length === 1 ? WHAT_LABEL[now[0]] : now.length + ' picked'}</span>
        <span className="car">▾</span>
      </button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={270} className="fltmenu">
        <div data-what-menu>
          <button className={'mi' + (!what && !only ? ' on' : '')} data-what-all onClick={() => ctl.set({ what: null, only: null })}><span className="ck">{!what && !only ? '✓' : ''}</span><span className="lb">All</span></button>
          {only && <button className="mi on" data-what-only onClick={() => ctl.set({ only: null })}><span className="ck">✓</span><span className="lb">Only the one picked with "Show only this"</span><span className="faint">✕</span></button>}
          <div className="msep" />
          {rows.map((k) => (
            <label key={k} className={'pm-row check tp' + (here!.has.has(k) ? '' : ' none')} data-what={k}>
              <input type="checkbox" checked={!!what?.has(k)} onChange={() => tick(k)} />
              <span className="lb">{WHAT_LABEL[k]}</span>
              {!here!.has.has(k) && <span className="faint">none yet</span>}
            </label>
          ))}
          {rest.length > 0 && <div className="pm-note" data-what-rest>Nothing measured yet of: {rest.map((k) => WHAT_LABEL[k].toLowerCase()).join(', ')}.</div>}
          {model.items.some((it) => it.kind === 'room') && <div className="pm-note">On the drawing, rooms without what is ticked are hatched.</div>}
        </div>
      </Popover>
    </>
  );
}

/**
 * The sign: a coloured line, the same words everywhere, with "Show all". Nothing while the filter is off.
 * people: only that part of the filter counts here (the BOQ tab's Take-off column does not follow What).
 */
export function FilterSign({ ctl, model, where, people, extra, hidden, onShowHidden }: {
  ctl: FilterCtl;
  model: QtoModel;
  where: 'drawing' | 'list' | 'boq' | 'finalize';
  people?: boolean;
  /** after the words: "4 of the 5 rooms drawn here have none (hatched)" */
  extra?: string | null;
  /** closed eyes: "3 hidden · show" */
  hidden?: number;
  onShowHidden?: () => void;
}) {
  const f = people ? { ...NO_FILTER, people: ctl.f.people } : ctl.f;
  if (!isOn(f)) return null;
  const words = people ? filterWords(model, f, ctl.nameOf, ctl.me) : ctl.words;
  return (
    <div className="fltsign" data-filtersign={where} role="status">
      <span className="dot" aria-hidden />
      <span className="w" title={words}>{words}</span>
      {extra && <span className="cnt" title={extra}>· {extra}</span>}
      {!!hidden && onShowHidden && <span className="cnt hid">· {hidden} hidden · <button className="linkbtn" data-showhidden onClick={onShowHidden}>show</button></span>}
      <button className="btn sm" data-showall onClick={() => (people ? ctl.set({ people: null }) : ctl.clear())}>Show all</button>
    </div>
  );
}
