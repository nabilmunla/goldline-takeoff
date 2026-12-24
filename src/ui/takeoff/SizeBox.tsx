// (v0.25.0) The number boxes of the properties, one take-off or several. A size in metres reads what the drawing reads (canvasDraw.ts
// parseTypedLength): 200 = 200 mm = 0.2 m, "20cm", "3.6m", "3,6"; 120 metres is "120m". They took 200 as 200 m (8,000 m³ in
// place of 8) and threw "200mm" away without a word (audit M5).
import { parseNum } from '../format';
import { parseTypedLength } from './canvasDraw';

/** "" -> null, not a size -> undefined. `zero`: 0 is a size here (no slab, no bearing) */
export function readSize(raw: string, zero = false): number | null | undefined {
  const t = raw.trim();
  if (!t) return null;
  const n = parseTypedLength(t);
  if (n !== null) return n;
  return zero && /^0*[.,]?0+\s*(mm|cm|m)?$/i.test(t) ? 0 : undefined;
}

/** any other number: 0 and below only where 0 is one */
function readPlain(raw: string, zero: boolean): number | null | undefined {
  const n = parseNum(raw);
  return typeof n === 'number' && (zero ? n < 0 : n <= 0) ? undefined : n;
}

/** what the box shows for a saved figure: metres that read back as themselves (120 m as "120.0": "120" is 120 mm) */
export const sizeText = (n: number | null): string => (n === null ? '' : n >= 100 && Number.isInteger(n) ? n.toFixed(1) : String(n));

/** from here on (m) a size is asked about: 3600 typed before was taken as metres, and 75 typed for 75 mm still is */
export const LONG = 20;

/** a box in progress: `text` what is typed (null = nothing), `bad` left with something that is no size */
export interface Typing { text: string | null; bad: boolean }
export const IDLE: Typing = { text: null, bad: false };

/** leaving a box: the figure to save (undefined = none), and what the box holds then. A size that cannot be read stays, in red;
 *  any other number is put back as it was */
export function leaveBox(t: Typing, value: number | null, size: boolean, zero: boolean): { save?: number | null; next: Typing } {
  if (t.text === null) return { next: IDLE };
  const n = size ? readSize(t.text, zero) : readPlain(t.text, zero);
  if (n === undefined) return { next: size ? { text: t.text, bad: true } : IDLE };
  return n === value ? { next: IDLE } : { save: n, next: IDLE };
}

/** the box itself, with its unit: while a figure in mm or with a unit is typed, the unit says what it is read as */
export function BoxInput({ value, shown, t, setT, onSave, size, zero = false, unit, placeholder, disabled, cls = '' }: {
  value: number | null;
  /** what it shows when nothing is typed (else the value) */
  shown?: string;
  t: Typing; setT: (t: Typing) => void;
  onSave: (n: number | null) => void;
  size: boolean; zero?: boolean; unit?: string; placeholder?: string; disabled?: boolean; cls?: string;
}) {
  const n = size && t.text !== null && !t.bad ? readSize(t.text, zero) : null;
  const read = typeof n === 'number' && n !== Number(t.text!.trim().replace(',', '.'));
  const leave = () => { const r = leaveBox(t, value, size, zero); setT(r.next); if (r.save !== undefined) onSave(r.save); };
  return (
    <div className={'sfx' + (t.bad ? ' bad' : read ? ' read' : '')}>
      <input className={'input' + cls} value={t.text ?? shown ?? (size ? sizeText(value) : value === null ? '' : String(value))} placeholder={placeholder} disabled={disabled} aria-invalid={t.bad || undefined}
        onChange={(e) => setT({ text: e.target.value, bad: false })} onBlur={leave}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setT(IDLE); }} />
      {(unit || t.bad) && <span>{t.bad ? 'Not a size' : read ? `= ${Number(n!.toPrecision(12))} m` : unit}</span>}
    </div>
  );
}

/** under a size of 20 m or more: its figure stays until somebody changes it */
export function LongSize({ value }: { value: number | null }) {
  if (value === null || value < LONG) return null;
  return <div className="long" data-longsize>{value.toLocaleString('en-US')} m. If it is mm, type {value >= 100 && Number.isInteger(value) ? value : value + 'mm'}</div>;
}
