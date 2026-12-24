// v0.24 (2V3, U11, B2-2) the revision chip on the sheet bar and its menu, out of TakeoffView. The menu is in the common popover:
// it closed by itself when the pointer left it, and was cut where the drawing area is low.
import { useRef, useState } from 'react';
import type { Drawing, Revision } from '../../engine/qto/model';
import { isPageSheet } from '../../engine/qto/model';
import { revLabel } from '../../engine/qto/revisions';
import { Popover } from './Popover';
import { TIcon } from './ticons';

/** one way to write a date: 23 Dec 2026 */
export const dayText = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
type Rev = { rev: string; issue: string; added?: number };
/** (a file in a folder called just "rev" had that word for its issue: it says nothing) */
const said = (x: Rev) => [x.rev, x.issue].some((s) => s && !/^\s*(rev(ision)?s?|issues?)\s*\.?\s*$/i.test(s));
/** "Rev B · 260901 PTA 02"; with neither: "Revision of 23 Dec 2026" */
export const revName = (x: Rev) => (said(x) || !x.added ? revLabel(said(x) ? x : { rev: '', issue: '' }) : 'Revision of ' + dayText(x.added));
/** the same after a verb: "Compare with the one of 23 Dec 2026" */
export const revThat = (x: Rev) => (said(x) || !x.added ? revName(x) : 'the one of ' + dayText(x.added));

export type Compare = { rv: string; mode: 'overlay' | 'previous'; pg?: number };

export function RevMenu({ drawing, revisions, cmp, pages, readOnly, onCompare, onMakeCurrent }: {
  drawing: Drawing;
  revisions: Revision[];
  cmp: Compare | null;
  /** the earlier revision shown has several pages: which one */
  pages: { pg: number; n: number } | null;
  readOnly: boolean;
  onCompare: (c: Compare | null) => void;
  onMakeCurrent: (r: Revision) => void;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pick = (c: Compare | null) => { setOpen(false); onCompare(c); };
  return (
    <>
      <button ref={btn} data-revchip className={'revchip' + (cmp ? ' on' : '') + (revisions.length ? '' : ' single')} onClick={() => revisions.length && setOpen((x) => !x)} title={revisions.length ? 'Revisions of this sheet — compare with an earlier one' : 'Only one revision so far'}>
        <TIcon k="layers" /> <span className={said(drawing) ? 'rv' : 'rv cur'}>{said(drawing) ? revName(drawing) : 'Current'}</span>
        {revisions.length > 0 && <span className="pill">{revisions.length + 1}</span>}
        {cmp && <span className="cmpon">{cmp.mode === 'overlay' ? 'comparing' : 'earlier'}</span>}
      </button>
      {cmp && pages && (
        <span className="cmppg" title="Page of the earlier revision">
          <button className="btn icon ghost sm" disabled={pages.pg <= 0} onClick={() => onCompare({ ...cmp, pg: pages.pg - 1 })}>‹</button>
          <span className="faint">its page {pages.pg + 1}/{pages.n}</span>
          <button className="btn icon ghost sm" disabled={pages.pg >= pages.n - 1} onClick={() => onCompare({ ...cmp, pg: pages.pg + 1 })}>›</button>
        </span>
      )}
      <Popover anchor={btn} open={open && revisions.length > 0} onClose={() => setOpen(false)} width={470} className="revmenu">
        <div className="msec">This sheet</div>
        <button className={'mi' + (!cmp ? ' on' : '')} onClick={() => pick(null)}>
          <span className="lb"><b>{revName(drawing)}</b><span className="d">current · {drawing.name}{isPageSheet(drawing) ? ' p.' + (drawing.fp! + 1) : ''}</span></span>
        </button>
        {revisions.map((r) => (
          <div key={r.id} className="revrow">
            <span className="lb"><b>{revName(r)}</b><span className="d">replaced {dayText(r.superseded || r.added)} · {r.name}{r.fp !== undefined ? ' p.' + (r.fp + 1) : ''}</span></span>
            <button className={'btn sm' + (cmp?.rv === r.id && cmp.mode === 'overlay' ? ' on' : '')} onClick={() => pick({ rv: r.id, mode: 'overlay' })} title="Red = only in this one (removed), blue = only in the current one (added)">Compare</button>
            <button className={'btn sm' + (cmp?.rv === r.id && cmp.mode === 'previous' ? ' on' : '')} onClick={() => pick({ rv: r.id, mode: 'previous' })}>View</button>
            {!readOnly && <button className="btn sm ghost" title="Make this the current revision again" onClick={() => { setOpen(false); onMakeCurrent(r); }}>Make current</button>}
          </div>
        ))}
      </Popover>
    </>
  );
}
