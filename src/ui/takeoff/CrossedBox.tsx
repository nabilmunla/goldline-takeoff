// Two changes of the BOQ that did not know of each other (engine/boqcross.ts), said in the BOQ box for as long as nobody has answered:
// a quiet line each, for administrators, with the lines to look at. Nothing is taken out by itself.
import { useMemo, useState } from 'react';
import { arrivingChanges, arrivingText, crossedChanges, crossedText, lineIn, type Crossed } from '../../engine/boqcross';
import { linksByLine } from '../../engine/boqwrite';
import type { PurgeCheck } from '../../engine/boq';
import type { Store } from '../../engine/store';
import { useEscClose } from '../escape';
import { errText, fmtN, LeftOut, Links, MAX, qty, some, useTakeoffs, type TakeoffsOn } from '../ReplaceBoq';

const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
/** what the answers are called, for each kind */
const KEEP = (c: Crossed) => (c.kind === 'twice' ? 'Keep both' : c.kind === 'gone' ? 'Leave them out' : c.rows.length ? 'Keep' : 'All right');
const DO = (c: Crossed) => (c.kind === 'changed' && c.rows.length ? 'Remove…' : c.kind === 'gone' ? 'Put back…' : null);

export function CrossedLines(p: { hub: Store; ver: number; admins?: PurgeCheck; isAdmin: boolean; mayEdit: boolean; load: () => Promise<TakeoffsOn>; keep: (c: Crossed) => void; act: (c: Crossed) => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null);
  const arriving = useMemo(() => arrivingChanges(p.hub), [p.hub, p.ver]);
  const crossed = useMemo(() => (p.isAdmin ? crossedChanges(p.hub, p.admins) : []), [p.hub, p.ver, p.isAdmin, p.admins]);
  const shown = crossed.find((c) => c.key === open);
  return <>
    {arriving.map((a, k) => <div key={k} className="crossed24" data-arriving><span>{arrivingText(a, when)}</span></div>)}
    {crossed.map((c) => (
      <div key={c.key} className="crossed24" data-crossed={c.kind}>
        <span>{crossedText(c, when)}</span>
        <span className="acts">
          <button className="btn sm ghost" data-crossed-look onClick={() => setOpen(c.key)}>Look…</button>
          {p.mayEdit && <button className="btn sm ghost" data-crossed-keep title="Everything stays as it is now. Nobody is asked again" onClick={() => p.keep(c)}>{KEEP(c)}</button>}
          {p.mayEdit && DO(c) && <button className="btn sm ghost" data-crossed-do onClick={() => setOpen(c.key)}>{DO(c)}</button>}
        </span>
      </div>
    ))}
    {shown && <CrossedDialog key={shown.key} c={shown} hub={p.hub} mayEdit={p.mayEdit} load={p.load} keep={() => { p.keep(shown); setOpen(null); }} act={() => p.act(shown)} onClose={() => setOpen(null)} />}
  </>;
}

function CrossedDialog({ c, hub, mayEdit, load, keep, act, onClose }: { c: Crossed; hub: Store; mayEdit: boolean; load: () => Promise<TakeoffsOn>; keep: () => void; act: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const esc = useEscClose(onClose, busy);
  const { t, err: tErr } = useTakeoffs(load);
  const links = useMemo(() => (t ? linksByLine(t.live) : null), [t]);
  const list = (ids: string[], both: boolean) => {
    const by = new Map<string, ReturnType<typeof lineIn>[]>();
    for (const l of ids.map((id) => lineIn(hub, c, id))) if (l.type === 'item' || !c.lines) (by.get(l.bill) ?? by.set(l.bill, []).get(l.bill)!).push(l);
    let left = MAX;
    return [...by].map(([bill, lines]) => {
      const some = lines.slice(0, Math.max(0, left));
      left -= some.length;
      return some.length ? (
        <div key={bill}>
          <p className="hint rb-hint"><b>{bill}</b> · {fmtN(lines.length)}{some.length < lines.length ? ` (first ${some.length} shown)` : ''}</p>
          {some.map((l) => (
            <div key={l.id} className="mt pgrow rb-row" data-crossed-line={l.id}>
              <span className="mr pgref">{l.ref}</span>
              <span className="md">{l.desc.slice(0, 160)}
                {both && <span className="rb-diff">{l.was ? <>{c.by.user} had: {qty(l.was.qty)} {l.was.unit}{l.was.desc !== l.desc ? `, “${l.was.desc.slice(0, 120)}”` : ''}</> : <>{c.by.user} had taken it out</>}</span>}
                {links?.get(l.id) && <Links links={links.get(l.id)!} />}
              </span>
              <span className="mc">{!l.shown && !c.undo ? 'not shown' : l.type === 'item' ? `${qty(l.qty)} ${l.unit}` : ''}</span>
            </div>
          ))}
        </div>
      ) : null;
    });
  };
  const linked = links ? c.rows.filter((id) => links.has(id)).length : 0;
  const go = async () => {
    if (busy) return;
    setBusy(true); setErr(null);
    try { await act(); onClose(); } catch (e) { setErr('Nothing was changed: ' + errText(e)); setBusy(false); }
  };
  const verb = c.kind === 'gone' ? 'Put back' : 'Remove';
  // (of a bill that is there twice both are listed whole)
  const rows = c.kind === 'twice' ? [...hub.ents.keys()].filter((id) => { for (let x: unknown = id, n = 0; typeof x === 'string' && n < 64; x = hub.get(x, 'parent'), n++) { if (hub.get(x, 'del') === true) return false; if (c.rows.includes(x)) return true; } return false; }) : c.rows;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()} onKeyDown={esc.onKeyDown}>
      <div className="modal wide issue" data-crossed-dialog={c.kind} ref={esc.box} tabIndex={-1}>
        <h2>{c.kind === 'twice' ? 'A bill that is there twice' : c.undo ? 'Taken out with “Undo import”' : 'Two changes of the BOQ at the same time'}</h2>
        <p className="sub">{crossedText(c, when)}</p>
        {!links && !tErr && <p className="faint"><span className="dot busy" /> Reading the take-offs on this BOQ…</p>}
        {tErr && <p className="err">{tErr}</p>}
        {t && <LeftOut t={t} />}
        <div className="pick-list is-list rb-list">
          {list(rows, false)}
          {c.other.length > 0 && <><p className="rb-hint">{c.rows.length ? 'And as in the later change:' : 'As they are now, and as they were:'}</p>{list(c.other, true)}</>}
        </div>
        {c.kind === 'twice' && <p className="hint">To have it once, replace the BOQ with all its files: press BOQ ▾ › Replace with a new issue…, choose them, press Next, choose “Remove it too” (or “them”) and press Replace the BOQ. Then link again what was linked to the copy that goes: the window lists it before anything changes.</p>}
        {DO(c) && linked > 0 && <p className="hint warn24" data-crossed-linked>{some(linked, 'of these lines is', 'of these lines are')} linked. {c.kind === 'gone' ? 'The links wake when the lines are back.' : 'What is measured stays; the links sleep, and wake when the lines are put back.'}</p>}
        {err && <p className="err">{err}</p>}
        <div className="actions">
          <button className="btn ghost" disabled={busy} onClick={onClose}>Close</button>
          {mayEdit && <button className="btn" data-crossed-dialog-keep disabled={busy} onClick={keep}>{KEEP(c)}</button>}
          {mayEdit && DO(c) && <button className={'btn ' + (c.kind === 'gone' ? 'primary' : 'dangerfill')} data-crossed-go disabled={busy || (!links && !tErr)} onClick={() => void go()}>{busy ? 'Making the backup…' : `${verb} ${c.lines ? some(c.lines, 'line') : 'them'}`}</button>}
        </div>
      </div>
    </div>
  );
}
