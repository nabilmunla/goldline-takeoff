// v0.24 (task 2D) the doors' figures: the Doors tab of Finalize, and the dialog that links the doors or the subframe of one
// or several door marks to a BOQ line (the ordinary link dialog, one link made per mark).
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { Op } from '../../engine/types';
import { alreadyLinked, doorItem, type Measure, type QtoModel, type TItem } from '../../engine/qto/model';
import { linkOps } from '../../engine/qto/ops';
import { doorSizeText, doorSummary, doorSummaryRows, noSizeWords, subframeWhy, type DoorMeasure } from '../../engine/qto/doorsum';
import { isOn, type ShowFilter } from '../../engine/qto/showfilter';
import { writeXlsx } from '../../engine/xlsxwrite';
import { gt } from '../api';
import { writeExport } from './exported';
import { excelName, shownWords, viewHead } from './finexport';
import { q as fq, useQtoFmt } from './numfmt';
import { TIcon } from './ticons';
import { LinkBtn } from './StructSummary';
import { LinkDialog } from './Dialogs';
import { boqLineText } from './roomui';

type Toast = (t: ReactNode, opts?: { action?: { label: string; fn: () => void } }) => void;
const marks = (n: number) => `${n} door mark${n === 1 ? '' : 's'}`;

export function DoorLinkDialog({ model, ids, measure, readOnly, onClose, onCommit, toast, by, projectId }: {
  model: QtoModel;
  ids: string[];
  measure: DoorMeasure;
  readOnly: boolean;
  onClose: () => void;
  onCommit: (ops: Op[], label: string) => boolean;
  toast: Toast;
  by?: { username: string; name: string };
  projectId?: string;
}) {
  const items = ids.map((id) => doorItem(model, id)).filter((x): x is TItem => !!x);
  /** several: the dialog links one stand-in, and its link is then made for each of them */
  const all = useRef('ds:__several');
  const said = useRef<ReactNode>(null);
  if (!items.length) return null;
  if (items.length === 1) return <LinkDialog key={ids[0] + measure} model={model} item={items[0]} measure={measure} readOnly={readOnly} onClose={onClose} onCommit={onCommit} toast={toast} by={by} projectId={projectId} />;
  const commit = (ops: Op[], label: string) => {
    const links = [...new Set(ops.filter((o) => o[1] === 'ti' && o[2] === all.current).map((o) => o[0]))];
    const out = ops.filter((o) => !links.includes(o[0]));
    let made = 0, had = 0;
    for (const id of links) {
      const get = (f: string) => ops.find((o) => o[0] === id && o[1] === f)?.[2];
      const to = String(get('to') ?? ''), q = get('q') as Measure, f = (get('f') as number | null) ?? 1;
      for (const it of items) {
        if (alreadyLinked(model, it.id, to, q)) { had++; continue; }
        out.push(...linkOps(it.id, to, q, f).ops);
        made++;
      }
    }
    if (!made && !out.length) { said.current = <span>All {items.length} are linked to that line already.</span>; return true; }
    if (!onCommit(out, made > 1 ? `Linked ${marks(made)} to BOQ` : label)) return false;
    said.current = <span>Linked <b>{marks(made)}</b> to the line in one step{had ? ` (${had} linked to it already: left as they were)` : ''}.</span>;
    return true;
  };
  return <LinkDialog model={model} item={{ ...items[0], id: all.current, name: marks(items.length) }} measure={measure} readOnly={readOnly} onClose={onClose} onCommit={commit} by={by} projectId={projectId}
    toast={(t, o) => { toast(said.current ?? t, o); said.current = null; }} />;
}

export function DoorsSummary({ model, filter, words, projectName, readOnly: ro, noLink, onLink, toast }: {
  /** the one filter and its words ('' = off): the figures, rows and the Excel are of what is shown */
  filter: ShowFilter;
  words: string;
  model: QtoModel;
  projectName?: string;
  readOnly: boolean;
  noLink: (ids: string[]) => string;
  onLink: (ids: string[], ms: DoorMeasure) => void;
  toast: Toast;
}) {
  useQtoFmt();
  const [q, setQ] = useState('');
  const s = useMemo(() => doorSummary(model, filter, q), [model, filter, q]);
  const uns = model.openings.filter((o) => o.uns).length;
  const of = (x: { shown: number; all: number }, ms: DoorMeasure) => (x.all - x.shown > 1e-9 ? <small className="fs-of" data-of> of {fq(x.all, ms)}</small> : null);
  const link = (ids: string[], linked: number, ms: DoorMeasure, to: string) => {
    const what = ms === 'cnt' ? 'The doors' : 'Their subframe';
    const state = !linked ? 'none' : linked >= ids.length ? 'all' : 'some';
    const why = noLink(ids), off = ro || !!why;
    return <LinkBtn ms={ms} state={state} disabled={off && state === 'none'} onClick={() => { if (!off) onLink(ids, ms); }}
      title={`${what}: ${to ? 'linked to ' + to : state === 'none' ? 'not linked yet' : state === 'all' ? 'linked to the BOQ' : `${linked} of ${ids.length} marks linked to the BOQ`}${off ? why && '. ' + why : ' — click to link ' + (ids.length > 1 ? `these ${ids.length} marks` : 'it') + ' to a BOQ item'}${!off && isOn(filter) ? ' (all of it, whatever is filtered)' : ''}`} />;
  };
  const subs = s.rows.filter((r) => r.each !== 0);
  const exportIt = async () => {
    const shown = shownWords(words, q);
    const p = await gt().saveFile({ title: 'Export the doors summary', name: excelName((projectName ? projectName + ' - ' : '') + 'doors summary', shown), filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }] });
    if (!p) return;
    const head = viewHead((projectName ? projectName + ' — ' : '') + 'doors summary', shown);
    await writeExport(toast, p, () => writeXlsx([{ name: 'Doors', rows: [...head, ...doorSummaryRows(s, (to) => boqLineText(model, to))] }]));
  };
  return (
    <>
      <div className="fs-bar" data-sumbar="doors">
        {s.noSize.length > 0 && <span className="warnt" data-nosize title={noSizeWords(s.noSize)}>{noSizeWords(s.noSize, 6)}</span>}
        {uns > 0 && !isOn(filter) && <span className="warnt" data-uns title="Their row of the door schedule was deleted. Add the tag to the schedule again and they are counted here">{uns} door{uns === 1 ? '' : 's'} on the drawings not in the door schedule: not counted here</span>}
        <span className="grow" />
        <input className="input sm fs-q" placeholder="Find a door" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.stopPropagation(); setQ(''); } }} />
        <button className="btn sm" data-sumexport disabled={!s.rows.length} onClick={exportIt}><TIcon k="excel" /> Export…</button>
      </div>
      <div className="paper-scroll fs-scroll">
        <table className="register fs-table sum-table doors-table" data-sumtable="doors">
          <thead>
            <tr>
              <th style={{ width: 190 }}>Door</th><th>Description</th><th className="r" style={{ width: 130 }}>Size <small>mm</small></th>
              <th className="r" style={{ width: 120 }}>Doors <small>nr</small></th><th style={{ width: 140 }}>Subframe</th>
              <th className="r" style={{ width: 110 }}>Per door <small>m</small></th><th className="r" style={{ width: 160 }}>Subframe <small>m</small></th>
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r) => (
              <tr key={r.door.id} className="sum-row d1" data-sumrow={r.door.tag}>
                <td><b>{r.door.tag}</b></td>
                <td>{r.door.desc || <span className="faint">—</span>}</td>
                <td className="r num">{doorSizeText(r.door) || <span className="warnt">no size</span>}</td>
                <td className="r num sum-cell">{fq(r.n.shown, 'cnt')}{of(r.n, 'cnt')}{link([r.door.id], r.links.cnt.length, 'cnt', r.links.cnt.map((l) => boqLineText(model, l.to)).join(', '))}</td>
                <td>{subframeWhy(r.door)}</td>
                <td className="r num">{r.each === null ? <span className="warnt">no size</span> : r.each ? fq(r.each, 'sfr') : <span className="faint">—</span>}</td>
                <td className="r num sum-cell">{r.each ? <>{fq(r.sub.shown, 'sfr')}{of(r.sub, 'sfr')}</> : <span className="faint">—</span>}{r.each !== 0 ? link([r.door.id], r.links.sfr.length, 'sfr', r.links.sfr.map((l) => boqLineText(model, l.to)).join(', ')) : <span className="lkb gap" />}</td>
              </tr>
            ))}
            {s.rows.length > 1 && (
              <tr className="sum-row tot" data-sumrow="Total">
                <td colSpan={3}>Total, {marks(s.rows.length)}</td>
                <td className="r num sum-cell">{fq(s.total.n.shown, 'cnt')}{of(s.total.n, 'cnt')}{link(s.rows.map((r) => r.door.id), s.rows.filter((r) => r.links.cnt.length).length, 'cnt', '')}</td>
                <td /><td />
                <td className="r num sum-cell">{fq(s.total.sub.shown, 'sfr')}{of(s.total.sub, 'sfr')}{subs.length ? link(subs.map((r) => r.door.id), subs.filter((r) => r.links.sfr.length).length, 'sfr', '') : <span className="lkb gap" />}</td>
              </tr>
            )}
            {!s.rows.length && (
              <tr><td colSpan={7} className="hint" style={{ padding: 18 }}>
                {q ? 'No door by that name.' : filter.heads.length && !filter.heads.includes('') ? 'Doors are under no heading: show all headings to see them.' : isOn(filter) ? 'Nothing here with what is shown.' : 'No doors counted yet: place them on the walls (Door, D), or count them where there is no wall.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
