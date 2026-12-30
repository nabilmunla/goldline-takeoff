// Replace the BOQ with a new issue, delete it, put the previous one back (item 9; administrators). What happens is worked out in
// engine/boqwrite.ts and is shown here before anything changes: lines that match keep their id, and so every link to them.
import { Fragment, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import type { FilePlan } from '../engine/boqimport';
import { buildModel, type BoqNode, type PurgeCheck } from '../engine/boq';
import { billOf } from '../engine/pages';
import { planReplace, type GoneLine, type PrevBoq, type ReplaceMatch, type ReplacePlan } from '../engine/boqwrite';
import { sawNow, type AttachedState } from '../engine/hub';
import type { Store } from '../engine/store';
import { IWarn } from './icons';
import { useEscClose } from './escape';

export const fmtN = (n: number) => n.toLocaleString('en-US');
export const some = (n: number, one: string, many = one + 's') => `${fmtN(n)} ${n === 1 ? one : many}`;
export const qty = (v: number | null | undefined) => (v == null ? '–' : v.toLocaleString('en-US', { maximumFractionDigits: 3 }));
const billName = (n: BoqNode) => (n.ref ? n.ref + ' · ' : '') + n.desc;
export const errText = (e: unknown) => String((e as Error)?.message ?? e);
export const MAX = 500;

/** the take-offs on this BOQ, read once: whose links a line has (`binned`: the deleted ones by name, '' where none is known) */
export type TakeoffsOn = { live: AttachedState[]; binned: string[] };
export function useTakeoffs(load: () => Promise<TakeoffsOn>) {
  const [t, setT] = useState<TakeoffsOn | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let on = true; load().then((x) => on && setT(x), (e) => on && setErr('The take-offs on this BOQ could not be read: ' + errText(e))); return () => { on = false; }; }, []);
  return { t, err };
}
/** take-offs whose links are not in the counts: always said, a count that is short in silence is a wrong one */
export function LeftOut({ t }: { t: TakeoffsOn }) {
  const unread = t.live.filter((x) => !x.store);
  return <>
    {unread.length > 0 && <div className="imp-warn" data-unread><IWarn /> Could not be read: {unread.map((x) => x.name).join(', ')}. What is linked there is not counted here.</div>}
    {t.binned.length > 0 && <p className="hint" data-binned-out>{some(t.binned.length, 'deleted take-off')} on this BOQ {t.binned.length === 1 ? 'is' : 'are'} not counted{t.binned.every(Boolean) ? ` (${t.binned.join(', ')})` : ''}.</p>}
  </>;
}
export const Links = ({ links }: { links: GoneLine['links'] }) => (
  <span className="rb-links">{links.map((l) => <span key={l.takeoff}><b>{l.name}</b>: {l.items.slice(0, 6).join(', ')}{l.items.length > 6 ? ` and ${l.items.length - 6} more` : ''}</span>)}</span>
);

/** the second step: the new issue's files are chosen and read by the import's own screen (Import.tsx onNext) */
export function ReplaceDialog(p: {
  plans: FilePlan[];
  hub: Store;
  /** goes up with every change of the BOQ, here or on another PC */
  ver: number;
  admins?: PurgeCheck;
  load: () => Promise<TakeoffsOn>;
  /** a backup of the BOQ, then the change; throws in words */
  apply: (plan: ReplacePlan) => Promise<void>;
  /** the line in the BOQ tab (the dialog closes) */
  onReveal: (id: string) => void;
  /** to the files again */
  onBack: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [plan, setPlan] = useState<ReplacePlan | null>(null);
  /** bills that are in none of the files stay (null: not asked yet) */
  const [keep, setKeep] = useState<boolean | null>(null);
  const [show, setShow] = useState<'both' | 'units' | 'linked' | 'changed' | 'added' | 'gone' | null>(null);
  const [applying, setApplying] = useState(false);
  const esc = useEscClose(p.onBack, applying);
  // (back at the files, their screen has the keyboard again: without it Esc did nothing there)
  useLayoutEffect(() => { const at = esc.box.current?.ownerDocument.activeElement as HTMLElement | null; return () => { if (at?.isConnected) at.focus({ preventScroll: true }); }; }, []);
  const { t, err: tErr } = useTakeoffs(p.load);
  // (not its revision: a change made earlier on a PC that was offline comes in under it)
  const rev = useMemo(() => sawNow(p.hub), [p.hub, p.ver]);
  const model = useMemo(() => buildModel(p.hub, p.admins), [p.hub, rev]);

  // worked out again when the BOQ changes under it (an import on another PC): it went on showing the old one (B5-5)
  useEffect(() => {
    const plans = p.plans;
    if (!t) return;
    setBusy('Matching the lines…');
    const h = setTimeout(() => {
      try {
        let k = keep ?? true;
        let r = planReplace(p.hub, t.live, plans, p.admins, { keepOther: k });
        // (one bill's new issue leaves the others alone; files that go with no bill at all are another BOQ)
        if (keep === null && r.otherBills.length && !r.update.pairs.some((x) => x.bill && model.byId.has(x.bill.id))) r = planReplace(p.hub, t.live, plans, p.admins, { keepOther: (k = false) });
        if (keep === null) setKeep(k);
        setPlan(r);
        // (what needs a decision, and all of it: a changed unit was behind the lost links - 0.24.0)
        const un = r.changed.some((x) => x.links);
        setShow((s) => s ?? (un && r.goneLinked.length ? 'both' : un ? 'units' : r.goneLinked.length ? 'linked' : r.changed.some((x) => x.diff[0] === 'unit') ? 'changed' : null));
      } catch (e) { setPlan(null); setErr(errText(e)); }
      setBusy(null);
    }, 30);
    return () => clearTimeout(h);
  }, [p.plans, t, keep, rev]);

  const n = plan && { match: plan.kept.length + plan.changed.length, changed: plan.changed.length, added: plan.added.length, linked: plan.goneLinked.length, gone: plan.gone.length, back: [...plan.kept, ...plan.changed].filter((x) => x.back).length };
  /** linked lines with another unit: what is linked still gives a quantity of the old one */
  const linkedUnits = plan?.changed.filter((x) => x.links) ?? [];
  const units = plan ? plan.changed.filter((x) => x.diff[0] === 'unit').length : 0;
  const nothing = !!n && !n.changed && !n.added && !n.gone && !n.back;
  const total = n ? n.match + n.gone : 0;
  const odd = !!n && total > 20 && n.match < total * 0.3;
  const go = async () => {
    if (!plan || busy || applying) return;
    setApplying(true); setErr(null);
    try { await p.apply(plan); p.onClose(); } catch (e) { setErr('Not replaced: ' + errText(e)); setApplying(false); }
  };
  // (a function, not a component of its own: made anew at every render it lost the keyboard, and Esc with it)
  const seen = (k: typeof show) => show === k || (show === 'both' && (k === 'units' || k === 'linked'));
  const stat = (k: NonNullable<typeof show>, v: number, label: ReactNode, warn?: boolean) => (
    <button className={'linkbtn' + (warn && v ? ' warnc' : '') + (seen(k) ? ' on' : '')} data-rb={k} disabled={!v} aria-pressed={seen(k)} onClick={() => setShow(show === k ? null : k)}><b>{fmtN(v)}</b> {label}</button>
  );
  const row = (n: BoqNode, extra?: ReactNode) => (
    <button key={n.id} className="mt pgrow rb-row" data-rb-line={n.id} onClick={() => p.onReveal(n.id)} title="Show it in the BOQ">
      <span className="mr pgref">{n.ref}</span>
      <span className="md"><span className="pp">{model.byId.has(n.id) ? billName(billOf(model, n)) : 'Deleted before, comes back'}</span>{n.desc.slice(0, 160)}{extra}</span>
      <span className="mc">{n.type === 'item' ? `${qty(n.qty)} ${n.unit}` : ''}</span>
    </button>
  );
  const was = (m: ReplaceMatch) => (
    <span className="rb-diff">
      {m.diff.map((d) => {
        const r = m.line.row;
        return <span key={d} className={d === 'unit' ? 'unit' : ''}>{d === 'unit' ? <>unit {m.node.unit || '–'} → <b>{r.unit || '–'}</b></> : d === 'qty' ? <>quantity {qty(m.node.q0)} → <b>{qty(r.qty)}</b></> : d === 'desc' ? <>now “{r.desc.slice(0, 160)}”</> : d === 'ref' ? <>item {m.node.ref || '–'} → <b>{r.ref || '–'}</b></> : <>page {String(m.node.page ?? '–')} → <b>{String(r.page ?? '–')}</b></>}</span>;
      })}
      {m.links && <Links links={m.links} />}
    </span>
  );
  const listOf = (k: Exclude<typeof show, 'both' | null>) => !plan ? null
    : k === 'units' ? { n: linkedUnits.length, rows: linkedUnits.slice(0, MAX).map((m) => row(m.node, was(m))) }
    : k === 'linked' ? { n: plan.goneLinked.length, rows: plan.goneLinked.slice(0, MAX).map((g) => row(g.node, <Links links={g.links} />)) }
    : k === 'gone' ? { n: plan.gone.length, rows: plan.gone.slice(0, MAX).map((g) => row(g)) }
    : k === 'changed' ? { n: plan.changed.length, rows: plan.changed.slice(0, MAX).map((m) => row(m.node, was(m))) }
    : { n: plan.added.length, rows: plan.added.slice(0, MAX).map((l, k) => <div key={k} className="mt pgrow rb-row"><span className="mr pgref">{l.row.ref}</span><span className="md"><span className="pp">{l.where}</span>{l.row.desc.slice(0, 160)}</span><span className="mc">{l.row.kind === 'item' ? `${qty(l.row.qty)} ${l.row.unit}` : ''}</span></div>) };
  return (
    <div className="scrim" onKeyDown={esc.onKeyDown}>
      <div className="modal wide issue" data-replace ref={esc.box} tabIndex={-1}>
        <h2>Replace the BOQ with a new issue</h2>
        <p className="sub">Nothing changes until you press Replace. Lines that match keep everything linked to them and take the new text, unit and quantity. A backup is made first.</p>
        {(busy || applying) && <div className="imp-note"><span className="dot busy" /> {busy ?? 'Making a backup, then replacing…'}</div>}
        {!t && !tErr && !busy && <div className="imp-note"><span className="dot busy" /> Reading the take-offs on this BOQ…</div>}
        {(err || tErr) && <p className="err" data-rb-err>{err ?? tErr}</p>}
        {plan && n && t && (
          <>
            <div className="is-pairs">
              {plan.update.pairs.map((x, k) => (
                <div key={k} className={'is-pair' + (x.bill ? '' : ' none')}>
                  <span className="is-sheet" title={x.file}>{x.sheet}</span><span className="faint">→</span>
                  <span>{!x.bill ? 'a new bill' : billName(x.bill) + (model.byId.has(x.bill.id) ? '' : ' (deleted before, comes back)')}</span><span className="faint r">{some(x.lines, 'line')}</span>
                </div>
              ))}
            </div>
            {odd && <div className="imp-warn" data-rb-odd><IWarn /> Only {fmtN(n.match)} of {some(total, 'line')} match. Is this the right BOQ?</div>}
            <div className="is-stats" data-rb-stats>
              <span><b>{fmtN(n.match)}</b> {n.match === 1 ? 'line matches and keeps its' : 'lines match and keep their'} links</span>
              {stat('changed', n.changed, `of them changed${units ? ` (${fmtN(units)} with another unit)` : ''}`)}
              {stat('added', n.added, 'new')}
              {linkedUnits.length > 0 && stat('units', linkedUnits.length, `linked ${linkedUnits.length === 1 ? 'line has' : 'lines have'} another unit`, true)}
              {stat('linked', n.linked, `linked ${n.linked === 1 ? 'line is' : 'lines are'} not in the new BOQ`, true)}
              {n.gone > n.linked && stat('gone', n.gone, n.gone === 1 ? 'line goes in all' : 'lines go in all')}
              {n.back > 0 && <span><b>{fmtN(n.back)}</b> deleted before, back with their links</span>}
            </div>
            <LeftOut t={t} />
            {show && (
              <div className="pick-list is-list rb-list">
                {(show === 'both' ? ['units', 'linked'] as const : [show]).map((k) => {
                  const list = listOf(k)!;
                  return (
                    <Fragment key={k}>
                      {k === 'units' && <p className="hint rb-hint">These lines stay, with another unit. What is linked to them gives what it gave before: check each link after replacing.</p>}
                      {k === 'linked' && <p className="hint rb-hint">These lines go. What is measured stays, and its link sleeps: it wakes when the line comes back. Link it to another line in the BOQ tab.</p>}
                      {list.rows}
                      {list.n > MAX && <div className="faint" style={{ padding: 8 }}>First {MAX} shown.</div>}
                    </Fragment>
                  );
                })}
              </div>
            )}
            {plan.otherBills.length > 0 && (
              <div className="rb-other" data-rb-other>
                <span>In none of these files: {plan.otherBills.slice(0, 6).map((o) => `${billName(o.bill)} (${some(o.items, 'line')})`).join(', ')}{plan.otherBills.length > 6 ? ` and ${some(plan.otherBills.length - 6, 'more bill')}` : ''}</span>
                <label className="check"><input type="radio" name="rb-keep" checked={!!keep} onChange={() => setKeep(true)} /> Keep {plan.otherBills.length === 1 ? 'it' : 'them'} as {plan.otherBills.length === 1 ? 'it is' : 'they are'}</label>
                <label className="check"><input type="radio" name="rb-keep" checked={!keep} onChange={() => setKeep(false)} /> Remove {plan.otherBills.length === 1 ? 'it' : 'them'} too</label>
              </div>
            )}
          </>
        )}
        <div className="actions">
          <button className="btn" data-rb-back onClick={p.onBack} disabled={applying}>Back to the files</button>
          <span className="grow" />
          <button className="btn" disabled={applying} onClick={p.onClose}>Cancel</button>
          <button className="btn primary" data-rb-go disabled={!plan || !!busy || applying || nothing} onClick={() => void go()}>{nothing ? 'Nothing to replace: it is the same BOQ' : 'Replace the BOQ'}</button>
        </div>
      </div>
    </div>
  );
}

/** Delete the BOQ, or put the previous one back: what it does, said before it is done */
export function BoqAskDialog(p: { hub: Store; ver: number; admins?: PurgeCheck; what: 'delete' | 'back'; prev: PrevBoq | null; nameOf: (u: string) => string; load: () => Promise<TakeoffsOn>; apply: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const esc = useEscClose(p.onClose, busy);
  const { t, err: tErr } = useTakeoffs(p.load);
  // (every line is gone from files that hold none: the same count of who links to what as for a replacement)
  const all = useMemo(() => (t ? planReplace(p.hub, t.live, [], p.admins) : null), [t, p.ver]);
  const items = all?.gone.filter((n) => n.type === 'item').length ?? 0;
  const go = async () => {
    if (busy) return;
    setBusy(true); setErr(null);
    try { await p.apply(); p.onClose(); } catch (e) { setErr((p.what === 'delete' ? 'Not deleted: ' : 'Not put back: ') + errText(e)); setBusy(false); }
  };
  const when = p.prev ? new Date(p.prev.t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && p.onClose()} onKeyDown={esc.onKeyDown}>
      <div className="modal" data-boq-ask={p.what} ref={esc.box} tabIndex={-1}>
        <h2>{p.what === 'delete' ? 'Delete the BOQ?' : 'Put the previous BOQ back?'}</h2>
        {p.what === 'delete' ? (
          <p className="sub">Its lines go from every take-off on it. What is measured stays, and so do additional items. The links sleep: they wake when the BOQ is put back, or when a BOQ with the same lines is imported. A backup is made first.</p>
        ) : (
          <p className="sub">The BOQ goes back to how it was before it was {p.prev?.what} by {p.nameOf(p.prev?.by ?? '')} on {when}, for every take-off on it. Links to lines that come back wake up. A backup of how it is now is made first.</p>
        )}
        {!all && !tErr && <p className="faint"><span className="dot busy" /> Reading the take-offs on this BOQ…</p>}
        {all && t && (
          <>
            <ul className="facts24" data-boq-facts>
              <li>{items ? some(items, 'line') : 'No lines'} in the BOQ now{p.what === 'delete' && all.goneLinked.length ? <>, <b>{fmtN(all.goneLinked.length)}</b> of them linked</> : null}</li>
              <li>{some(t.live.length, 'take-off')} on it: {t.live.map((x) => x.name).join(', ')}</li>
            </ul>
            <LeftOut t={t} />
          </>
        )}
        {(err || tErr) && <p className="err">{err ?? tErr}</p>}
        <div className="actions">
          <button className="btn ghost" disabled={busy} onClick={p.onClose}>Cancel</button>
          <button className={'btn ' + (p.what === 'delete' ? 'dangerfill' : 'primary')} data-boq-go disabled={!all || busy} onClick={() => void go()}>{busy ? 'Making the backup…' : p.what === 'delete' ? 'Delete the BOQ' : 'Put it back'}</button>
        </div>
      </div>
    </div>
  );
}
