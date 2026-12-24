// v0.24 (item 2) the scale of the sheet: one popover on the chip above the drawing (S opens it too). Type it, take the sheet's
// own words for it, or measure it; for this sheet, this folder's or every sheet without one.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { QtoModel } from '../../engine/qto/model';
import { scaleFromRatio } from '../../engine/qto/geometry';
import { paperText, scaleTargetsOf, typedRatio, type PageAt, type ScaleScope } from '../../engine/qto/pagescale';
import { shapesLosingScale } from '../../engine/qto/drawaids';
import { parseNum } from '../format';
import { Popover } from './Popover';
import { TIcon } from './ticons';

export const TYPED = [20, 50, 75, 100, 200, 500];
export interface ScaleSet { sc: number; label: string; y: { sc: number; label: string } | null; scope: ScaleScope }
const ratioText = (n: number) => '1:' + String(n);

export function ScalePop({ model, cur, sheets, label, warn, note, page, detected, picture, armed, readOnly, open, onOpen, onSet, onMeasure, onViewport, onClear }: {
  model: QtoModel;
  cur: PageAt;
  /** every sheet, in the list's order */
  sheets: readonly PageAt[];
  /** "1:100"; '' = no scale yet */
  label: string;
  /** it needs a look: none yet, or set on paper of another size */
  warn: boolean;
  note?: string;
  page: { w: number; h: number } | null;
  /** what the sheet itself says */
  detected: readonly number[];
  /** a PNG / JPG: its paper size is a guess */
  picture: boolean;
  /** the two-point tool is ready behind it */
  armed: boolean;
  readOnly: boolean;
  open: boolean;
  onOpen: (v: boolean) => void;
  onSet: (s: ScaleSet) => void;
  onMeasure: () => void;
  onViewport: () => void;
  onClear: () => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} className={'scalechip ' + (warn ? 'warn' : 'ok') + (open ? ' open' : '')} data-scalechip disabled={readOnly || !page} onClick={() => onOpen(!open)}
        title={note ?? (label ? 'Scale of this sheet: change it, or give it to other sheets (S)' : 'Set the scale before measuring lengths or areas: type it, or measure a known dimension (S)')}>
        <TIcon k="scale" /> {label || 'No scale'}{(warn || !label) && <span className="todo"> — {label ? 'paper size changed, check' : 'set it'}</span>} <span className="car">▾</span>
      </button>
      <Popover anchor={btn} open={open && !!page} onClose={() => onOpen(false)} width={400} className="scalepop">
        {page && <Body key={cur.dwg + '.' + cur.pg} {...{ model, cur, sheets, label, note, page, detected, picture, armed, onSet, onMeasure, onViewport, onClear }} />}
      </Popover>
    </>
  );
}

function Body({ model, cur, sheets, label, note, page, detected, picture, armed, onSet, onMeasure, onViewport, onClear }: {
  model: QtoModel; cur: PageAt; sheets: readonly PageAt[]; label: string; note?: string; page: { w: number; h: number }; detected: readonly number[]; picture: boolean; armed: boolean;
  onSet: (s: ScaleSet) => void; onMeasure: () => void; onViewport: () => void; onClear: () => void;
}) {
  const [text, setText] = useState('');
  const [two, setTwo] = useState<string | null>(null);
  const [scope, setScope] = useState<ScaleScope>('page');
  /** shapes are measured on it: said before anything changes */
  const [ask, setAsk] = useState<{ s: ScaleSet; n: number; to: string } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { if (ask) go.current?.focus(); }, [ask]);
  const n = typedRatio(text, parseNum), n2 = two === null ? null : typedRatio(two, parseNum);
  const wide = (s: ScaleScope) => { const t = scaleTargetsOf(model, cur, sheets, s); return t.targets.length - 1; };
  const [inGroup, inAll] = [wide('group'), wide('all')];
  const set = (x: number | null, y: number | null = null) => {
    if (!x) return;
    const s: ScaleSet = { sc: scaleFromRatio(x), label: ratioText(x), y: y && y !== x ? { sc: scaleFromRatio(y), label: ratioText(y) } : null, scope };
    const to = s.y ? `X ${s.label} · Y ${s.y.label}` : s.label;
    const shapes = label && label !== to ? shapesLosingScale(model, cur.dwg, cur.pg).length : 0;
    if (shapes) setAsk({ s, n: shapes, to });
    else onSet(s);
  };
  const typed = () => { if (n && (two === null || n2)) set(n, n2); };
  if (ask) return (
    <div data-scaleask>
      <h4>{ask.n} shape{ask.n === 1 ? ' changes' : 's change'} with it</h4>
      <p className="big">{label} → <b>{ask.to}</b></p>
      <p className="d">Their lengths and areas are worked out again. One Ctrl+Z puts it back.</p>
      <div className="actions"><button className="btn" onClick={() => setAsk(null)}>Back</button><button ref={go} className="btn primary" data-scaleset onClick={() => onSet(ask.s)}>Set {ask.to}</button></div>
    </div>
  );
  const pick = (k: ScaleScope, words: ReactNode, off = false) => (
    <label className={'check' + (off ? ' off' : '')}><input type="radio" name="scalescope" checked={scope === k} disabled={off} data-scalescope={k} onChange={() => setScope(k)} /> <span>{words}</span></label>
  );
  return (
    <div data-scalepop>
      <div className="hd"><h4>Scale of this sheet</h4><span className="faint" data-paper title="A typed scale is right when the PDF has the drawing's own paper size: an A1 drawing on an A3 page needs two points">{paperText(page)}</span></div>
      {note && <p className="warnline">{note}</p>}
      {picture && <p className="warnline" data-picture>This is a picture, its paper size is a guess. Measure two points.</p>}
      <form className="typed" onSubmit={(e) => { e.preventDefault(); typed(); }}>
        <span className="one">{two === null ? '1 :' : 'Across 1 :'}</span>
        <input ref={box} className="input" data-scaletext inputMode="decimal" placeholder="e.g. 75" value={text} onChange={(e) => setText(e.target.value)} aria-label="Scale, 1 to" />
        {two !== null && <><span className="one">Up-down 1 :</span><input className="input" data-scaletext-y inputMode="decimal" value={two} onChange={(e) => setTwo(e.target.value)} aria-label="Up-down scale, 1 to" /></>}
        <button className="btn primary" data-scalego disabled={!n || (two !== null && !n2)}>Set</button>
      </form>
      <div className="presets">{TYPED.map((r) => <button key={r} className={'chip' + (label === ratioText(r) ? ' on' : '')} data-scalepreset={r} onClick={() => (two === null ? set(r) : setText(String(r)))}>1:{r}</button>)}</div>
      {detected.length > 0 && !picture && (
        <div className="fromsheet"><span>From the sheet:</span>{detected.slice(0, 3).map((r) => <button key={r} className="btn sm" data-scalefrom={r} onClick={() => set(r)}>Use 1:{r}</button>)}</div>
      )}
      <fieldset className="scope"><legend>Use it for</legend>
        {pick('page', 'this sheet')}
        {inGroup > 0 && inGroup < inAll && pick('group', <>this folder’s sheets without a scale <span className="faint">(+{inGroup})</span></>)}
        {pick('all', <>every sheet without a scale <span className="faint">{inAll ? `(+${inAll})` : '(no other)'}</span></>, !inAll)}
      </fieldset>
      <div className="msep" />
      <button className="mi" data-scalemeasure onClick={onMeasure}><span className="lb">Measure two points instead…</span>{armed ? <span className="faint">ready: click the drawing</span> : <kbd>S</kbd>}</button>
      <button className="mi" data-scaletwo onClick={() => { setTwo(two === null ? text : null); box.current?.focus(); }}><span className="lb">{two === null ? 'Different across and up-down…' : 'The same across and up-down'}</span></button>
      <button className="mi" data-scaleviewport onClick={onViewport}><span className="lb">Another scale for part of the sheet…</span><kbd>W</kbd></button>
      {label && <button className="mi danger" data-scaleclear onClick={onClear}><span className="lb">Clear scale</span></button>}
    </div>
  );
}
