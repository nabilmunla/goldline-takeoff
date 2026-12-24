// (v0.25.0) One field for a scale: written ("75", "1:75", "1/75"), or picked from its list - those read from the sheet first,
// then the standard ones. For the scale of the sheet (ScalePop) and the two-point window (Dialogs); each had rows of buttons.
// Typing + Enter sets; ↓ (or a click in the field, or ▾) opens the list; Esc closes the list first, then what it is in.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { STANDARD_SCALES } from '../../engine/qto/geometry';
import { Popover } from './Popover';

/** the rows of the list: the sheet's own first (in the order they were read), then every standard one that is not among them */
export function scaleRows(detected: readonly number[]): { r: number; sheet: boolean }[] {
  const own = [...new Set(detected)];
  return [...own.map((r) => ({ r, sheet: true })), ...STANDARD_SCALES.filter((r) => !own.includes(r)).map((r) => ({ r, sheet: false }))];
}

export function ScaleField({ value, onChange, onPick, onEnter, detected, now, label, hook = 'data-scaletext', input }: {
  value: string;
  onChange: (text: string) => void;
  /** a row of the list */
  onPick: (r: number) => void;
  /** Enter on what is typed */
  onEnter: () => void;
  /** read from the sheet itself */
  detected: readonly number[];
  /** the scale it has now ("1:100") */
  now?: string;
  /** what it is, for a screen reader */
  label: string;
  /** its name for the tests */
  hook?: string;
  input?: RefObject<HTMLInputElement>;
}) {
  const box = useRef<HTMLSpanElement>(null), list = useRef<HTMLDivElement>(null);
  const own = useRef<HTMLInputElement>(null);
  const inp = input ?? own;
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(-1);
  const rows = scaleRows(detected);
  const show = (v: boolean) => { setOpen(v); setHi(-1); };
  const pick = (r: number) => { show(false); inp.current?.focus(); onPick(r); };
  useEffect(() => { if (open && hi >= 0) list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [open, hi]);
  return (
    <span ref={box} className="scalefield">
      <input ref={inp} className="input" {...{ [hook]: '' }} inputMode="decimal" placeholder="e.g. 75" autoComplete="off" value={value} role="combobox" aria-expanded={open} aria-label={label}
        onChange={(e) => { show(false); onChange(e.target.value); }}
        onClick={() => show(true)}
        onBlur={() => show(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); if (open) setHi((h) => Math.min(rows.length - 1, h + 1)); else { setOpen(true); setHi(0); } }
          else if (e.key === 'ArrowUp' && open) { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); if (open && hi >= 0) pick(rows[hi].r); else onEnter(); }
        }} />
      <button type="button" className="car" tabIndex={-1} data-scalelist title="Pick a scale (↓)" onMouseDown={(e) => e.preventDefault()} onClick={() => { inp.current?.focus(); show(!open); }}>▾</button>
      <Popover anchor={box} open={open} onClose={() => show(false)} width={Math.max(190, box.current?.offsetWidth ?? 0)} className="scalelist">
        <div ref={list} role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {rows.map(({ r, sheet }, i) => (
            <button key={r} type="button" role="option" aria-selected={i === hi} className={(i === hi ? 'on' : '') + (now === '1:' + r ? ' now' : '')} data-scalepreset={r} data-scalefrom={sheet ? r : undefined} onClick={() => pick(r)}>
              <b>1:{r}</b>{sheet && <span className="faint">from this sheet</span>}{now === '1:' + r && <span className="faint">now</span>}
            </button>
          ))}
        </div>
      </Popover>
    </span>
  );
}

/** what is asked before a scale changes shapes that are measured already */
export interface ScaleChange { n: number; from: string; to: string }
export function ScaleAsk({ q, onBack, onSet }: { q: ScaleChange; onBack: () => void; onSet: () => void }) {
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => { go.current?.focus(); }, []);
  return (
    <div className="scaleask" data-scaleask>
      <h4>{q.n} shape{q.n === 1 ? ' changes' : 's change'} with it</h4>
      <p className="big">{q.from} → <b>{q.to}</b></p>
      <p className="d">Their lengths and areas are worked out again. One Ctrl+Z puts it back.</p>
      <div className="actions"><button className="btn" onClick={onBack}>Back</button><button ref={go} className="btn primary" data-scaleset onClick={onSet}>Set {q.to}</button></div>
    </div>
  );
}
