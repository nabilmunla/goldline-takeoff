// Dialogs of the take-off workspace.
import { watchDraft } from '../closeGuards';
import { useMemo, useState, type ReactNode, useEffect, useRef } from 'react';
import type { Op } from '../../engine/types';
import { typedRatio, type ScaleScope } from '../../engine/qto/pagescale';
import { dist, ratioOf, scaleFromRatio, STANDARD_SCALES, type Pt } from '../../engine/qto/geometry';
import { alreadyLinked, MEASURE_BASE, MEASURE_LABEL, MEASURE_UNIT, measuresFor, measureOf, mainMeasure, flattenMirror, mirrorPath, pageKey, emptyQty, type QtoModel, type Shape, type TItem, type Measure, headingPath, doorQty } from '../../engine/qto/model';
import { linkOps, dummyOps } from '../../engine/qto/ops';
import { measureForUnit, unitMismatch } from '../../engine/qto/units';
import { fmtQty, parseNum } from '../format';
import { q as fq } from './numfmt';
import { TIcon } from './ticons';
import { BoqRows } from './BoqLines';
import { ScaleAsk, ScaleField, type ScaleChange } from './ScaleField';
import { copyScaleOf } from './copyscale';
import { moveTargets } from './movefits';
import { isRoomOutline } from '../../engine/qto/roomdraw';
import { sheetLabel } from './Panels';
import { AddDialog } from './BoqTab';
import { revealInBoq } from './boqnav';
import { additionalItemOps, billLabel, hasBoq, linkTarget } from '../../engine/qto/additional';


export function Modal({ title, sub, children, onClose, wide, cls }: { title: string; sub?: ReactNode; children: ReactNode; onClose: () => void; wide?: boolean; cls?: string }) {
  // Esc closes a dialog only when the keyboard is in it: one opened from a button with nothing in it that
  // takes the keyboard (the door schedule, beam types, Duplicate on a take-off with no BOQ link - its first
  // tick is disabled) left the keyboard on the button behind it, and Esc did nothing
  const box = useRef<HTMLDivElement>(null);
  // (the document it is in: the drawing's own window too - v0.16.3; there the main document's focus is elsewhere)
  useEffect(() => {
    const el = box.current, doc = el?.ownerDocument, win = doc?.defaultView;
    if (!el || !doc || !win) return;
    if (!el.contains(doc.activeElement)) el.focus();
    // (opened by a press on the drawing - a note, a scale: when the press is over the browser gives the keyboard to the drawing,
    // what is typed went to the tools' keys and Esc closed nothing. It comes back to the field that had it)
    const at = doc.activeElement as HTMLElement | null;
    const t = win.setTimeout(() => { if (!el.contains(doc.activeElement) && [...doc.querySelectorAll('.scrim')].pop() === el.parentElement) (at && el.contains(at) ? at : el).focus(); }, 0);
    return () => win.clearTimeout(t);
  }, []);
  // (and when the keyboard was left nowhere - a dialog opened over this one and closed again: Esc still closes the
  // one on top - 0.23.2, DeepSeek #47)
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const doc = box.current?.ownerDocument;
    const win = doc?.defaultView;
    if (!doc || !win) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const a = doc.activeElement;
      if (a && a !== doc.body) return;
      const scrims = doc.querySelectorAll('.scrim');
      if (scrims[scrims.length - 1] !== box.current?.parentElement) return;
      e.preventDefault();
      closeRef.current();
    };
    win.addEventListener('keydown', h);
    return () => win.removeEventListener('keydown', h);
  }, []);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div ref={box} tabIndex={-1} className={'modal' + (wide ? ' wide' : '') + (cls ? ' ' + cls : '')}>
        <h2>{title}</h2>
        {sub && <p className="sub">{sub}</p>}
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
/** a scale for both directions, or only across (X) / up and down (Y): drawings with heights drawn at
 *  another scale (long sections), or a sheet printed stretched (v0.12.5, as in the PDF Editor) */
export type ScaleDir = 'both' | 'x' | 'y';
function DirChoice({ dir, setDir, hint }: { dir: ScaleDir; setDir: (d: ScaleDir) => void; hint: string }) {
  return (
    <div className="row">
      <label>Direction</label>
      <div className="seg">
        <button className={dir === 'both' ? 'on' : ''} onClick={() => setDir('both')}>Both ways</button>
        <button className={dir === 'x' ? 'on' : ''} title="Across the sheet only" onClick={() => setDir('x')}>Across (X)</button>
        <button className={dir === 'y' ? 'on' : ''} title="Up and down the sheet only" onClick={() => setDir('y')}>Up-down (Y)</button>
      </div>
      {dir !== 'both' && <p className="faint" style={{ margin: '6px 0 0' }}>{hint}</p>}
    </div>
  );
}

/** where a scale goes: a sheet and perhaps others without one - or (v0.25.0) only the viewport both points were clicked in */
export type ScaleWhere = ScaleScope | 'viewport';

export function ScaleDialog({ a, b, detected, groupName, cur, region, next, nextScope, change, onClose, onSave }: {
  a: Pt;
  b: Pt;
  detected: number[];
  groupName: string;
  /** this sheet's scale now (null = none yet): across, and up-down when it has its own */
  cur: { sc: number; scy: number | null } | null;
  /** the viewport both points are in, with its scale now */
  region: { sc: number; scy: number | null; label: string } | null;
  /** the up-down step right after across was set */
  next?: ScaleDir | null;
  /** ...and the sheets the across step went on (the up-down step goes on the same ones) */
  nextScope?: ScaleWhere;
  /** the measured shapes that change with it (asked first), and what the scale goes from and to */
  change: (sc: number, label: string, scope: ScaleWhere, dir: ScaleDir) => ScaleChange;
  onClose: () => void;
  /** more: the dialog stays open for the next direction */
  onSave: (sc: number, label: string, scope: ScaleWhere, dir: ScaleDir, more: boolean) => void;
}) {
  const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
  // (v0.25.0 two points in a viewport changed the whole sheet's scale: that viewport is chosen now, the sheet still offered)
  const [scope, setScope] = useState<ScaleWhere>(nextScope && (nextScope !== 'viewport' || region) ? nextScope : region ? 'viewport' : 'page');
  const was = scope === 'viewport' ? region : cur;
  const [dir, setDir] = useState<ScaleDir>(() => next ?? (was?.scy ? (dx >= dy ? 'x' : 'y') : 'both'));
  // a line drawn mostly across measures across (X), mostly up-down Y: only that extent counts
  const d = dir === 'x' ? dx : dir === 'y' ? dy : dist(a, b);
  const tooSlanted = dir !== 'both' && d < 0.5 * dist(a, b);
  const [len, setLen] = useState('');
  const [unit, setUnit] = useState<'m' | 'mm'>('mm');
  /** the drawing's own scale, written or picked, in place of a length: the one typed last counts, the other is emptied */
  const [own, setOwn] = useState('');
  const typed = typedRatio(own, parseNum);
  const n0 = parseNum(len);
  const n = typeof n0 === "number" && n0 > 0 ? n0 : null; // a length is never 0 or below
  const metres = n ? (unit === 'mm' ? n / 1000 : n) : null;
  const sc = metres && d > 0 && !tooSlanted ? metres / d : null;
  const ratio = sc ? sc / scaleFromRatio(1) : null;
  const near = ratio ? STANDARD_SCALES.reduce((best, s) => (Math.abs(s - ratio) < Math.abs(best - ratio) ? s : best), STANDARD_SCALES[0]) : null;
  const close = ratio && near ? Math.abs(near - ratio) / near < 0.015 : false;
  const [round, setRound] = useState(true);
  const final = typed ? scaleFromRatio(typed) : sc && close && round && near ? scaleFromRatio(near) : sc;
  const label = typed ? '1:' + typed : final ? (ratioOf(final) ? '1:' + ratioOf(final) : `calibrated (≈1:${Math.round(ratio!)})`) : '';
  /** measured shapes change with it: said before anything does, as the scale of the sheet does it */
  const [ask, setAsk] = useState<{ q: ScaleChange; go: () => void } | null>(null);
  // (Enter that brings the question up must not answer it too: its "Set" has the focus by then - the fields take the key)
  const set = (x: number, l: string, more: boolean, then?: () => void) => {
    const go = () => { setAsk(null); onSave(x, l, scope, dir, more); then?.(); };
    const q = change(x, l, scope, dir);
    if (q.n) setAsk({ q, go });
    else go();
  };
  const save = () => { if (typed) pick(typed); else if (final) set(final, label, false); };
  // a scale picked from the list: across first, then the dialog stays for up-down
  /** across was set from the list (the dialog stayed for up-down): closing it keeps that - "Done" */
  const [xSet, setXSet] = useState(false);
  const pick = (r: number) => set(scaleFromRatio(r), '1:' + r, dir === 'x', () => { setOwn(''); if (dir === 'x') { setDir('y'); setXSet(true); } });
  const along = dir === 'x' ? ' across' : dir === 'y' ? ' up-down' : '';
  const hint = tooSlanted
    ? `Give the ${dir === 'x' ? 'across' : 'up-down'} scale itself, above. A typed length needs a ${dir === 'x' ? 'horizontal' : 'vertical'} dimension: this line runs mostly ${dir === 'x' ? 'up and down' : 'across'}.`
    : dir === 'x' ? 'Only the scale across the sheet is set; up-down stays as it is (set it next).'
      : was ? 'Only the scale up and down the sheet is set; across stays as it is.' : 'No scale yet: this one is used both ways until across (X) is set.';
  if (ask) return <Modal title="Set the scale" onClose={onClose}><ScaleAsk q={ask.q} onBack={() => setAsk(null)} onSet={ask.go} /></Modal>;
  return (
    <Modal title="Set the scale" onClose={onClose} sub={<>You clicked two points {fmtQty(Math.round(dist(a, b) * 10) / 10)} pt apart on the sheet{dir !== 'both' && !tooSlanted ? <> ({fmtQty(Math.round(d * 10) / 10)} pt{along})</> : null}. How long is that in reality? Use a long dimension for accuracy.</>}>
      <div className="row">
        <label>Real length</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" autoFocus value={len} placeholder={unit === 'mm' ? 'e.g. 7200' : 'e.g. 7.2'} onChange={(e) => { setLen(e.target.value); setOwn(''); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
          <div className="seg">
            <button className={unit === 'mm' ? 'on' : ''} onClick={() => setUnit('mm')}>mm</button>
            <button className={unit === 'm' ? 'on' : ''} onClick={() => setUnit('m')}>m</button>
          </div>
        </div>
        {/* (a comma can be a decimal or a thousands one: what was understood is said) */}
        {/,/.test(len) && n !== null && <div className="faint" style={{ marginTop: 4 }}>Read as {n.toLocaleString('en-GB', { maximumFractionDigits: 6 })} {unit}.</div>}
      </div>
      {ratio && (
        <div className="scaleres">
          That is about <b>1:{ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}</b>{along} at true paper size.
          {close && near && (
            <label className="check tp" style={{ marginTop: 6 }}>
              <input type="checkbox" checked={round} onChange={(e) => setRound(e.target.checked)} /> Use exactly 1:{near} (the click was {Math.abs((ratio - near) / near * 100).toFixed(1)}% off)
            </label>
          )}
          {!close && <div className="faint" style={{ marginTop: 4 }}>Not a standard scale — fine if the PDF was printed to fit; the measured scale is used as it is.</div>}
        </div>
      )}
      <div className="row">
        <label>Or the drawing's scale (when the PDF is at its true paper size)</label>
        <div className="scale1">1 : <ScaleField value={own} onChange={(t) => { setOwn(t); setLen(''); }} onEnter={save} onPick={pick} detected={detected} label="The drawing's scale, 1 to" /></div>
      </div>
      <DirChoice dir={dir} setDir={setDir} hint={hint} />
      <div className="row">
        <label>Apply to</label>
        <div className="choice" data-scalewhere>
          {region && <label className={'choice-opt' + (scope === 'viewport' ? ' on' : '')}><input type="radio" checked={scope === 'viewport'} onChange={() => setScope('viewport')} /><span><b>This viewport</b><span className="d">you clicked in it; it is {region.label} now</span></span></label>}
          <label className={'choice-opt' + (scope === 'page' ? ' on' : '')}><input type="radio" checked={scope === 'page'} onChange={() => setScope('page')} /><span><b>{region ? 'The whole sheet' : 'This sheet'}</b>{region && <span className="d">viewports keep their own</span>}</span></label>
          {groupName && <label className={'choice-opt' + (scope === 'group' ? ' on' : '')}><input type="radio" checked={scope === 'group'} onChange={() => setScope('group')} /><span><b>Every sheet in “{groupName}”</b><span className="d">that has no scale yet</span></span></label>}
          <label className={'choice-opt' + (scope === 'all' ? ' on' : '')}><input type="radio" checked={scope === 'all'} onChange={() => setScope('all')} /><span><b>Every sheet in the project</b><span className="d">that has no scale yet</span></span></label>
        </div>
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={onClose} title={xSet || next === 'y' ? 'Across (X) stays as set; up-down stays as it was' : undefined}>{xSet || (dir === 'y' && next === 'y') ? 'Done' : 'Cancel'}</button>
        <button className="btn primary" disabled={!final} onClick={save}>Set {dir === 'x' ? 'across ' : dir === 'y' ? 'up-down ' : ''}scale{label ? ' ' + label : ''}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
/** what a viewport's scale counts for (scaleAt: an area by its middle, a length part by part) */
export const VIEWPORT_TAKES = 'Areas with their middle inside, and the parts of lengths inside, use this scale';

export function RegionDialog({ detected, change, onClose, onSave }: { detected: number[]; change: (sc: number, label: string, y: { sc: number; label: string } | null) => ScaleChange; onClose: () => void; onSave: (sc: number, label: string, y: { sc: number; label: string } | null) => void }) {
  const [custom, setCustom] = useState('');
  /** a different vertical scale in this box (a section with exaggerated heights): 0 = the same */
  const [yr, setYr] = useState(0);
  const n = typedRatio(custom, parseNum);
  /** (v0.25.0 laid over shapes measured already, it changed them without a word) */
  const [ask, setAsk] = useState<{ q: ScaleChange; go: () => void } | null>(null);
  const save = (r: number) => {
    const sc = scaleFromRatio(r), label = '1:' + r, y = yr && yr !== r ? { sc: scaleFromRatio(yr), label: '1:' + yr } : null;
    const q = change(sc, label, y), go = () => onSave(sc, label, y);
    if (q.n) setAsk({ q, go });
    else go();
  };
  if (ask) return <Modal title="Viewport scale" onClose={onClose}><ScaleAsk q={ask.q} onBack={() => setAsk(null)} onSet={ask.go} /></Modal>;
  return (
    <Modal title="Viewport scale" onClose={onClose} sub={<>{VIEWPORT_TAKES}, instead of the sheet’s (details, enlarged plans on the same sheet).</>}>
      <div className="row">
        <label>Up-down (Y) scale</label>
        <select className="input sm" style={{ maxWidth: 240 }} value={yr} onChange={(e) => setYr(Number(e.target.value))} title="Only for a box drawn with a different vertical scale (e.g. a long section)">
          <option value={0}>Same as across</option>
          {STANDARD_SCALES.map((s) => <option key={s} value={s}>1:{s}</option>)}
        </select>
      </div>
      <div className="row">
        <label>{yr ? 'Across (X) scale' : 'Scale'}</label>
        <div className="scale1">1 : <ScaleField value={custom} onChange={setCustom} onEnter={() => n && save(n)} onPick={save} detected={detected} label="The viewport's scale, 1 to" /></div>
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!n} onClick={() => n && save(n)}>Use 1:{n || '…'}{yr && n && yr !== n ? ` · Y 1:${yr}` : ''}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
export function CopyDialog({ model, from, shapes, onClose, onCopy }: { model: QtoModel; from: { dwg: string; pg: number }; shapes: Shape[]; onClose: () => void; onCopy: (t: { dwg: string; pg: number }[]) => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const fromD = model.dwgById.get(from.dwg);
  const sheets = model.drawings.flatMap((d) => Array.from({ length: Math.max(1, d.pages || 1) }, (_, pg) => ({ d, pg }))).filter(({ d, pg }) => !(d.id === from.dwg && pg === from.pg));
  const f = q.trim().toLowerCase();
  const shown = sheets.filter(({ d }) => !f || d.title.toLowerCase().includes(f) || d.name.toLowerCase().includes(f) || d.grp.toLowerCase().includes(f));
  const k = (d: string, pg: number) => pageKey(d, pg);
  const same = sheets.filter(({ d }) => d.grp === fromD?.grp);
  const count = shapes.length;
  const scales = useMemo(() => new Map(sheets.map(({ d, pg }) => [k(d.id, pg), copyScaleOf(model, shapes, { dwg: d.id, pg })])), [model, shapes]);
  const seen = new Set(shown.map(({ d, pg }) => k(d.id, pg)));
  const hidden = [...sel].filter((x) => !seen.has(x)).length;
  return (
    <Modal title="Copy to other sheets" onClose={onClose} wide sub={<>{count} shape{count > 1 ? 's' : ''} will be copied to the same position on each sheet you tick — the quick way through typical floors. Check every sheet afterwards for walls that moved.</>}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <input className="input" placeholder="Filter sheets, e.g. Tower A" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn" onClick={() => setSel(new Set(shown.map(({ d, pg }) => k(d.id, pg))))}>Tick shown</button>
        {same.length > 0 && <button className="btn" onClick={() => setSel(new Set(same.map(({ d, pg }) => k(d.id, pg))))}>Same folder</button>}
        <button className="btn ghost" onClick={() => setSel(new Set())}>None</button>
      </div>
      <div className="picklist" style={{ maxHeight: 360 }}>
        {shown.map(({ d, pg }) => (
          <label key={k(d.id, pg)} className="pick check" style={{ display: 'flex' }}>
            <input type="checkbox" checked={sel.has(k(d.id, pg))} onChange={(e) => setSel((s) => { const n = new Set(s); e.target.checked ? n.add(k(d.id, pg)) : n.delete(k(d.id, pg)); return n; })} />
            <span style={{ flex: 1 }}>{sheetLabel(model, d.id, pg)}</span>
            <span className="faint">{d.grp}</span>
            {(({ text, is }) => <span className={is === 'same' ? 'faint' : 'warntext'} data-copyscale={is} title={is === 'differs' ? 'Another scale than here: the shapes come out with other lengths and areas there' : is === 'none' ? 'No quantity there until its scale is set' : undefined}>{text}</span>)(scales.get(k(d.id, pg))!)}
          </label>
        ))}
      </div>
      <div className="actions">
        {hidden > 0 && <span className="hint" data-copyhidden>{hidden} of the ticked sheets {hidden === 1 ? 'is' : 'are'} not shown by the filter.</span>}
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!sel.size} onClick={() => onCopy([...sel].map((x) => ({ dwg: x.slice(0, x.lastIndexOf('.')), pg: Number(x.slice(x.lastIndexOf('.') + 1)) })))}>Copy to {sel.size} sheet{sel.size === 1 ? '' : 's'}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
export function RepeatDialog({ count, current, onClose, onSave }: { count: number; current: number; onClose: () => void; onSave: (m: number) => void }) {
  const [v, setV] = useState(String(current));
  const n = parseNum(v);
  return (
    <Modal title="Repeat" onClose={onClose} sub={<>Counts {count > 1 ? 'these shapes' : 'this shape'} several times without drawing it again: typical floors (×12), identical units. Both faces of a wall: use its Times instead, so its doors count once.</>}>
      <div className="row">
        <label>Times</label>
        <input className="input" autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && n && n > 0 && onSave(n)} />
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!n || n <= 0} onClick={() => n && n > 0 && onSave(n)}>Set ×{n && n > 0 ? n : '…'}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
export function MoveToItemDialog({ model, shapes, onClose, onPick, onNew }: { model: QtoModel; shapes: Shape[]; onClose: () => void; onPick: (ti: string) => void; onNew?: (name: string) => void }) {
  const [nn, setNn] = useState('');
  const kinds = new Set(shapes.map((s) => s.k));
  const fits = moveTargets(model, shapes);
  return (
    <Modal title="Move to another take-off" onClose={onClose} sub="The shapes stay where they are on the sheet; only the take-off they count in changes.">
      <div className="picklist">
        {fits.map((it) => (
          <button key={it.id} className="pick" onClick={() => onPick(it.id)}><i className="sw" style={{ background: it.color }} /> {it.name} <span className="faint">{[it.kind === 'room' ? 'room' : '', headingPath(model, it.par)].filter(Boolean).join(' · ')}</span></button>
        ))}
        {fits.length === 0 && <div className="hint" style={{ padding: 12 }}>{shapes.some((s) => isRoomOutline(model, s)) ? 'No other room: a room’s outline can only go into another room.' : 'No other take-off of the same type.'}</div>}
      </div>
      {onNew && kinds.size === 1 && !kinds.has('pt') && (
        <div className="row" style={{ marginTop: 12 }}>
          <label>Or a new take-off for {shapes.length > 1 ? 'them' : 'it'} (same heading)</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" value={nn} placeholder="e.g. Blockwork 100 mm" onChange={(e) => setNn(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && nn.trim() && onNew(nn.trim())} />
            <button className="btn primary" disabled={!nn.trim()} onClick={() => onNew(nn.trim())}>Create and move</button>
          </div>
        </div>
      )}
      <div className="actions"><button className="btn" onClick={onClose}>Cancel</button></div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
export function NoteDialog({ model, on, pinned, onClose, onSave }: { model: QtoModel; on: string; pinned: boolean; onClose: () => void; onSave: (text: string, to: 'est' | 'me', on: string) => void }) {
  const [text, setText] = useState('');
  const [to, setTo] = useState<'est' | 'me'>('est');
  const [target, setTarget] = useState(on);
  // closing the app with a note half written asks first (App.tsx)
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(() => watchDraft(() => (textRef.current.trim() ? 'a note' : '')), []);
  const it = target ? model.itemById.get(target) : null;
  // Esc or a press beside the window with a note written: asked first (it was gone without a word - 0.24.0)
  const [ask, setAsk] = useState(false);
  return (
    <Modal title={pinned ? 'Note on the drawing' : 'New note'} onClose={() => (text.trim() ? setAsk(true) : onClose())}>
      <div className="row">
        <textarea className="input" style={{ height: 110, padding: 10 }} autoFocus value={text} placeholder="e.g. Ceiling heights not shown on L03 — assumed 2.8 m as L02. Please confirm." onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="row">
        <label>For</label>
        <div className="seg">
          <button className={to === 'est' ? 'on' : ''} onClick={() => setTo('est')}>The administrator (everyone)</button>
          <button className={to === 'me' ? 'on' : ''} onClick={() => setTo('me')}>Just me</button>
        </div>
      </div>
      <div className="row">
        <label>About</label>
        <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{pinned ? 'This spot on the sheet' : 'The project in general'}</option>
          {model.items.map((x) => <option key={x.id} value={x.id}>Take-off: {x.name}</option>)}
        </select>
        {it && <span className="hint">Shown with the take-off “{it.name}”.</span>}
      </div>
      <div className="actions">
        {ask && <span className="hint" data-noteask>The note is not saved.</span>}
        <button className="btn ghost" data-notedrop onClick={onClose}>{ask ? 'Drop it' : 'Cancel'}</button>
        <button className="btn primary" disabled={!text.trim()} onClick={() => onSave(text, to, target)}>Save note</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
export function LinkDialog({ model, item, readOnly, onClose, onCommit, toast, by, projectId, measure }: {
  /** v0.17.1 the quantity asked for (a summary's link button: its column - concrete, formwork, steel...) */
  measure?: Measure;
  model: QtoModel;
  item: TItem;
  readOnly: boolean;
  onClose: () => void;
  /** chosen: the quantity somebody picked in the dialog (or it was opened for); null = "From unit" */
  onCommit: (ops: Op[], label: string, chosen?: Measure | null) => boolean;
  toast: (t: ReactNode, opts?: { action?: { label: string; fn: () => void } }) => void;
  /** v0.16: who is linking (an additional item made here records who added it) */
  by?: { username: string; name: string };
  /** v0.16: the take-off project (the message after linking offers "Show in BOQ") */
  projectId?: string;
}) {
  const showIn = (to: string) => (projectId ? { action: { label: 'Show in BOQ', fn: () => revealInBoq(projectId, to) } } : undefined);
  const [addNew, setAddNew] = useState(false);
  const boqHere = hasBoq(model);
  const [q, setQ] = useState('');
  const [ms, setMs] = useState<Measure | null>(measure ?? null);
  const [factor, setFactor] = useState('1');
  const [newLine, setNewLine] = useState(false);
  const [ndIn, setNd] = useState<{ ref: string; desc: string; unit: string | null }>({ ref: '', desc: item.name, unit: null });
  // (the unit of what is being linked, until another is picked)
  const nd = { ...ndIn, unit: ndIn.unit ?? unitFor(ms ?? mainMeasure(item)) };
  // a door of the door schedule: its number (doors placed on walls)
  const isDoor = item.id.startsWith('ds:');
  const qty = isDoor ? doorQty(model, item.id) : model.qty.get(item.id) ?? emptyQty();
  const measures: Measure[] = measuresFor(item);
  const rows = useMemo(() => (model.boqById.size ? flattenMirror(model, q).filter((r) => r.bt === 'item' || !q.trim()).slice(0, 400) : []), [model, q]);
  const dms = model.dummies.filter((d) => !q.trim() || d.desc.toLowerCase().includes(q.trim().toLowerCase()));
  // (v0.16: additional items listed on their own once the BOQ is here; matched temporary lines are their BOQ line)
  const adds = boqHere ? dms.filter((d) => d.add && !d.map) : [];
  const temps = boqHere ? dms.filter((d) => !d.add && !d.map) : dms;
  // (empty is 1; what is not a number is refused as 0 is: "2x" was linked at 1 without a word - 0.24.0)
  const fx = parseNum(factor);
  const f = fx === undefined ? NaN : fx ?? 1;
  const linked = new Set((model.linksByItem.get(item.id) ?? []).map((l) => l.to));
  const link = (to0: string, unit: string, label: string) => {
    // a factor of 0 or less is refused (it turned the BOQ line's quantity negative, or 0 became 1 without a word -
    // 0.23.2, DeepSeek #11; openings and deductions are given on the take-off itself)
    if (!(f > 0)) { toast(<span>The factor must be a number above 0 — it is “×{factor}”.</span>); return; }
    // a line of the BOQ copy that is this take-off's own additional item: linked to the item itself
    const to = linkTarget(model, to0);
    let m = ms ?? measureForUnit(unit, item) ?? mainMeasure(item);
    if (alreadyLinked(model, item.id, to, m)) { toast(<span>“{item.name}” is already linked to {label} — it would count twice.</span>); return; }
    // the line's unit asks for something this take-off can't give yet (a volume from an area without
    // a thickness): linked as the line asks - it gets 0 until the size is given, and says so
    // (linking the area into an m³ line instead would stay wrong after the thickness is added)
    if (!measures.includes(m)) {
      if (!onCommit(linkOps(item.id, to, m, f).ops, 'Linked to BOQ', ms)) return;
      toast(<span>Linked to {label} as {MEASURE_LABEL[m].toLowerCase()} — <b>0 until “{item.name}” has a {m === 'vol' ? 'thickness' : m === 'area' || m === 'warea' ? 'height' : 'size'}</b> (set it in its details).</span>, showIn(to));
      onClose();
      return;
    }
    if (!onCommit(linkOps(item.id, to, m, f).ops, 'Linked to BOQ', ms)) return;
    toast(<span>Linked to {label}: {MEASURE_LABEL[m].toLowerCase()} {fq(measureOf(qty, m) * (f), m)} {MEASURE_UNIT[m]}{unitMismatch(unit, m) ? ` — careful, the line is in ${unit}` : ''}.</span>, showIn(to));
    onClose();
  };
  return (
    <Modal wide title={`Link “${item.name}” to the BOQ`} onClose={onClose} sub="Pick the line its quantity belongs to. The quantity type follows the line's unit (m² → area, m → length, nr → count) unless you choose one.">
      <div className="linkopts">
        <div className="seg">
          <button className={ms === null ? 'on' : ''} onClick={() => setMs(null)}>From unit</button>
          {measures.map((m) => (
            <button key={m} className={ms === m ? 'on' : ''} onClick={() => setMs(m)} title={`${fq(measureOf(qty, m), m)} ${MEASURE_UNIT[m]}`}>{MEASURE_LABEL[m]}</button>
          ))}
        </div>
        <label className="fx">× <input className={'input xs num' + (f > 0 ? '' : ' bad')} value={factor} onChange={(e) => setFactor(e.target.value)} title="e.g. 2 when the line covers both faces (more than 0)" /></label>
        <input className="input" autoFocus placeholder={model.boqById.size ? 'Search the BOQ (description or ref)' : 'Search temporary lines'} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="picklist" style={{ maxHeight: 380 }}>
        <BoqRows model={model} rows={rows} searching={!!q.trim()} item={(r, under, title) => (
          <button key={r.id} className={'pick psp' + (linked.has('b:' + r.id) ? ' on' : '')} disabled={readOnly} onClick={() => link('b:' + r.id, r.unit, r.ref || 'the line')} title={title}>
            <span className="pa">{r.ref}</span>
            <span className="pd" style={{ paddingLeft: q.trim() ? 0 : r.depth * 8 }}>{r.desc}{under}</span>
            <span className="pa">{r.unit}{r.qty !== null ? ` · ${fmtQty(r.qty)}` : ''}</span>
          </button>
        )} />
        {adds.length > 0 && <div className="pickhead d0">Additional items</div>}
        {adds.map((d) => (
          <button key={d.id} className={'pick psp' + (linked.has(d.id) ? ' on' : '')} disabled={readOnly} onClick={() => link(d.id, d.unit, '“' + d.desc + '”')} title={[billLabel(model, d.bill), d.loc].filter(Boolean).join(' · ')}>
            <span className="pa"><span className="qam add">A+</span></span>
            <span className="pd">{d.desc}{d.loc ? <span className="faint"> · {d.loc}</span> : null}</span>
            <span className="pa">{d.unit}</span>
          </button>
        ))}
        {temps.length > 0 && <div className="pickhead d0">Temporary lines{boqHere ? ' (not resolved)' : ''}</div>}
        {temps.map((d) => (
          <button key={d.id} className={'pick psp' + (linked.has(d.id) ? ' on' : '')} disabled={readOnly} onClick={() => link(d.id, d.unit, '“' + d.desc + '”')}>
            <span className="pa">{d.ref}</span>
            <span className="pd">{d.desc}</span>
            <span className="pa">{d.unit}</span>
          </button>
        ))}
        {!rows.length && !adds.length && !temps.length && <div className="hint" style={{ padding: 12 }}>{model.boqById.size ? 'No line matches.' : 'No BOQ yet — make a temporary line below.'}</div>}
      </div>
      {!readOnly && boqHere ? (
        <button className="btn sm ghost lk-addnew" style={{ marginTop: 10 }} onClick={() => setAddNew(true)}><TIcon k="plus" /> Not in the BOQ? Add an additional item…</button>
      ) : !readOnly && (newLine ? (
        <div className="dmadd" style={{ marginTop: 10 }}>
          <input className="input sm ref" placeholder="Ref" value={nd.ref} onChange={(e) => setNd({ ...ndIn, ref: e.target.value })} />
          <input className="input sm" placeholder="Description" value={nd.desc} onChange={(e) => setNd({ ...ndIn, desc: e.target.value })} />
          <select className="input sm unit" value={nd.unit} onChange={(e) => setNd({ ...nd, unit: e.target.value })}>{['m2', 'm', 'm3', 'nr', 'kg', 'item'].map((u) => <option key={u}>{u}</option>)}</select>
          <button className="btn sm primary" disabled={!nd.desc.trim() || !(f > 0)} title={f > 0 ? '' : 'The factor must be a number above 0'} onClick={() => {
            const d = dummyOps(model, nd);
            const m = ms ?? measureForUnit(nd.unit, item) ?? mainMeasure(item);
            if (!onCommit([...d.ops, ...linkOps(item.id, d.id, m, f).ops], 'Temporary line + link', ms)) return;
            toast(<span>Temporary line made and linked. Match it to the real BOQ line once the BOQ is attached.</span>);
            onClose();
          }}>Make and link</button>
        </div>
      ) : (
        <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={() => setNewLine(true)}><TIcon k="plus" /> Not in the list? Make a temporary line…</button>
      ))}
      <div className="actions"><button className="btn" onClick={onClose}>Close</button></div>
      {addNew && (
        <AddDialog model={model} mode="link" onClose={() => setAddNew(false)} onSave={(fd) => {
          if (!(f > 0)) { toast(<span>The factor must be a number above 0 — it is “×{factor}”.</span>); return; }
          const d = additionalItemOps(model, fd, by ?? { username: '', name: '' });
          const m = ms ?? measureForUnit(fd.unit, item) ?? mainMeasure(item);
          if (!onCommit([...d.ops, ...linkOps(item.id, d.id, m, f).ops], 'Additional item + link', ms)) return;
          toast(<span>Added the additional item “{fd.desc.trim()}” and linked <b>{item.name}</b> to it. It reaches the BOQ flagged Additional – QS.</span>, showIn(d.id));
          setAddNew(false);
          onClose();
        }} />
      )}
    </Modal>
  );
}

const unitFor = (m: Measure) => ({ area: 'm2', len: 'm', vol: 'm3', cnt: 'nr', kg: 'kg' })[MEASURE_BASE[m]];

// HUB: the dialog that attaches the BOQ source to a take-off goes here (it replaces the old "Link to an estimate" picker).
