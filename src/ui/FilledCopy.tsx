// v0.16.2 "Filled copy": the consultant's own Excel BOQ with the take-off quantities written in, as a NEW file
// (engine/boqfill.ts). Never into an existing file: a name that is already there is refused.
import { createContext, useContext, useState } from 'react';
import { gt } from './api';
import { Modal } from './takeoff/Dialogs';
import { otherUnitText } from './takeoff/boqrows';
import type { Measure } from '../engine/qto/model';
import { QS_HEAD, fillWorkbook, filledName, peopleOf, type FillResult, type FillTarget } from '../engine/boqfill';

const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
const dirOf = (p: string) => { const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')); return i > 0 ? p.slice(0, i) : ''; };

/** the team's name for the total's column, and for an administrator how to change it (false: it could not be saved) */
export const TotalHead = createContext<{ name: string | null; save: ((name: string) => boolean) | null }>({ name: null, save: null });

type Done = { file: string; out: string; r: FillResult };

export function FilledCopyDialog({ targets, from, note, others, nameOf, onClose }: {
  targets: FillTarget[];
  /** combined: every take-off on the BOQ added up · takeoff: what this take-off project measured */
  from: 'combined' | 'takeoff';
  /** said above the files (a take-off that could not be read) */
  note?: string;
  /** lines with something of another unit in them, by the line's id (otherUnits) */
  others?: ReadonlyMap<string, ReadonlyMap<Measure, number>>;
  /** the name people see for a username: the columns' headings (left out: the usernames) */
  nameOf?: (username: string) => string;
  onClose: () => void;
}) {
  const team = useContext(TotalHead), head = team.name ?? QS_HEAD;
  const [naming, setNaming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Done[]>([]);
  const make = async (t: FillTarget) => {
    if (busy) return;
    setErr(null);
    // (busy from the click on: a double-click opened the file picker twice)
    setBusy('pick');
    try {
      const picked = (await gt().pickFiles({ title: `The consultant's file: ${t.file.name}` }))[0];
      if (!picked) return;
      if (/\.xls$/i.test(picked)) { setErr('That is the old .xls format. Open it in Excel, Save As .xlsx, and pick that file.'); return; }
      if (!/\.(xlsx|xlsm)$/i.test(picked)) { setErr('Pick the consultant\'s Excel file (.xlsx or .xlsm).'); return; }
      setBusy(t.key);
      const bytes = await gt().files.readBytes(picked);
      if (!bytes) throw new Error('That file could not be read.');
      const r = fillWorkbook(bytes, t, nameOf, head);
      if (!r.filled && !r.added) throw new Error(r.skipped.length ? `None of its rows holds the lines imported from ${t.file.name} (is it the same file?). Nothing was written.` : 'Nothing is measured on these lines yet. Nothing was written.');
      const out = await gt().saveFile({ title: 'Save the filled copy', name: filledName(base(picked), from === 'combined'), dir: dirOf(picked), filters: [{ name: 'Excel workbook', extensions: [picked.toLowerCase().endsWith('.xlsm') ? 'xlsm' : 'xlsx'] }] });
      if (!out) return;
      // never into an existing file - the consultant's own or an earlier copy
      if (await gt().files.stat(out)) throw new Error(`${base(out)} is already there. Goldline Takeoff never writes over a file: give the copy another name.`);
      await gt().files.writeBytes(out, r.bytes);
      setDone((d) => [...d.filter((x) => x.file !== t.key), { file: t.key, out, r }]);
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally { setBusy(null); }
  };
  return (
    <Modal title="Filled copy of the consultant's BOQ" onClose={onClose} sub={<>
      A new copy of the consultant's own Excel file. After the last column: one <b>Qty</b> column per person who measured, <b data-totalhead>{head}</b>, <b>Difference</b>. Always everyone, whatever is filtered.
      {' '}Lines their BOQ doesn't have go on a sheet of their own. Their file is never changed.
      {' '}{from === 'combined' ? 'Quantities: every take-off on this BOQ added up.' : 'Quantities: what this take-off measured.'}{note ? <><br /><span className="warn">{note}</span></> : null}
    </>}>
      <div className="fillrows" data-fillcopy>
        {targets.map((t) => {
          const measured = t.lines.filter((l) => l.qs !== null).length;
          const d = done.find((x) => x.file === t.key);
          // who gets a column in this file's copy, and on how many of its lines - before the file is made
          const people = peopleOf(t, nameOf), other = t.lines.filter((l) => l.id && others?.has(l.id));
          return (
            <div key={t.key} className="fillrow">
              <div className="grow">
                <b>{t.file.name}</b>
                <div className="faint">{t.lines.length} line{t.lines.length === 1 ? '' : 's'} from it · {measured} measured{t.adds.length ? ` · ${t.adds.length} not in their BOQ` : ''}</div>
                {people.length > 0 && <div className="faint" data-fillpeople>Columns: {people.map((x) => `${x.head.replace(/ Qty$/, '')} (${x.lines} line${x.lines === 1 ? '' : 's'})`).join(' · ')}</div>}
                {other.length > 0 && (
                  <div className="warnline" data-fillunits>
                    <b>{other.length === 1 ? 'One line takes' : `${other.length} lines take`} a figure of another unit.</b> Written as it is:
                    {other.slice(0, 4).map((l) => <div key={l.id} title={l.desc}>{l.ref && l.ref + ' '}{l.desc.slice(0, 60)}: {otherUnitText(others!.get(l.id!)!, l.unit ?? '')}</div>)}
                    {other.length > 4 && <div>…and {other.length - 4} more</div>}
                  </div>
                )}
                {d && (
                  <div className="filldone" data-filldone>
                    Saved {base(d.out)}: {d.r.filled} filled, {d.r.blank} not measured (blank){d.r.added ? `, ${d.r.added} on “${d.r.addSheet}”` : ''}.
                    {d.r.skipped.length > 0 && <div className="warn">{d.r.skipped.length} line{d.r.skipped.length === 1 ? '' : 's'} left out: {d.r.skipped.slice(0, 4).map((s) => `${s.sheet} row ${s.row}${s.ref ? ` (${s.ref})` : ''}`).join(', ')}{d.r.skipped.length > 4 ? '…' : ''} — {d.r.skipped[0].why}.</div>}
                    {' '}<button className="btn sm ghost" onClick={() => gt().openPath(d.out)}>Open it</button>
                  </div>
                )}
              </div>
              {/* (not disabled while busy: a disabled button lets the keyboard go, and Esc no longer closes the dialog) */}
              <button className="btn primary sm" aria-busy={!!busy} data-fillpick onClick={() => make(t)}>{busy === t.key ? 'Writing…' : d ? 'Again…' : 'Pick their file…'}</button>
            </div>
          );
        })}
        {!targets.length && <div className="faint">No line of this BOQ came from an Excel file (it was not imported), so there is nothing to fill.</div>}
      </div>
      {team.save && (naming === null
        ? <button className="linkbtn" data-totalname onClick={() => setNaming(head)}>Rename the “{head}” column…</button>
        : <form className="fillname" onSubmit={(e) => { e.preventDefault(); if (team.save!(naming)) { setNaming(null); setErr(null); } else setErr('Not saved: the accounts are view only on this PC (or a newer version of the app wrote them).'); }}>
          <label>The total’s column, for the whole team <input data-totalinput autoFocus maxLength={40} value={naming} placeholder={QS_HEAD} onChange={(e) => setNaming(e.target.value)} /></label>
          <button className="btn sm">Save</button>
        </form>)}
      {err && <div className="err" data-fillerr>{err}</div>}
      <div className="actions"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
