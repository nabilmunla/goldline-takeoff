// The top of every "schedule from Excel" panel (item 13, UI-REVIEW 6.5): where the sizes are (two columns or one),
// then each figure with its column, three of that column's own values beside it, needed ones marked.
import { useMemo, useState } from 'react';
import { columnsOf, countColumn, type SheetColumn, type SizeMode } from '../../engine/qto/doorsched';
import { visibleSheets } from '../../engine/qto/schedsheets';
import { SPLIT, splitName, type MarkSizes } from '../../engine/qto/schedmarks';
import type { XWorkbook } from '../../engine/xlsx';

export interface PickField { k: string; label: string; need?: boolean }

export function SchedPanel({ wb, file, files, noun, sheet, header, fits, onLook, rowCount, markCol, only, ask, mode, onMode, fields, more, cols, onCol }: {
  wb: XWorkbook;
  file: string;
  /** several files at once: whose columns are shown below */
  files?: { n: number; names: string[]; at: number; onAt: (i: number) => void };
  /** these rows of the sheet only, with columns of their own (the ones off the headings) */
  only?: ReadonlySet<number>;
  /** "Doors", "Columns" … */
  noun: string;
  sheet: string;
  header: number;
  /** the sheets that can be read as this schedule */
  fits: string[];
  /** another headings row: the columns are guessed again there. Another sheet (no `header`): as it was left, or its own headings and columns found */
  onLook: (sheet: string, header?: number) => void;
  rowCount: number;
  /** the marks' column: the values shown are from rows that have one */
  markCol?: number;
  /** the one question about the sizes; none for thicknesses and stairs */
  ask?: { question: string; two: string; one: string };
  mode: SizeMode;
  onMode: (m: SizeMode) => void;
  fields: PickField[];
  /** figures the schedule can do without, folded away */
  more?: { title: string; fields: PickField[] };
  cols: Partial<Record<string, number>>;
  onCol: (k: string, c: number | null) => void;
}) {
  const columns = useMemo<SheetColumn[]>(() => { try { return columnsOf(wb, sheet, header, markCol, only); } catch { return []; } }, [wb, sheet, header, markCol, only]);
  // (A1: a quantity in the file is not read - said, so that nobody thinks it was)
  const count = useMemo(() => { try { return only ? null : countColumn(wb, sheet, header, Object.values(cols)); } catch { return null; } }, [wb, sheet, header, only, cols]);
  const others = fits.filter((s) => s !== sheet);
  // (folded away, unless something there was taken from the file: then its values are in sight)
  const [open, setOpen] = useState(() => !!more?.fields.some((f) => cols[f.k] !== undefined));
  const row = (f: PickField) => {
    const col = columns.find((c) => c.c === cols[f.k]);
    return (
      <label key={f.k} className="spick">
        <span className="spick-l">{f.label}{f.need && <b className="spick-need" title="Needed"> *</b>}</span>
        <select className="input sm" data-col={f.k} value={cols[f.k] ?? ''} onChange={(e) => onCol(f.k, e.target.value ? Number(e.target.value) : null)}>
          <option value="">{f.need ? 'not chosen' : 'not in the file'}</option>
          {columns.map((c) => <option key={c.c} value={c.c}>{c.letter}{c.head ? `  “${c.head}”` : ''}</option>)}
        </select>
        <span className="spick-s" title={col?.samples.join('\n')}>{col?.samples.join(', ')}</span>
      </label>
    );
  };
  return (
    <div className="spanel">
      <div className="spanel-from">
        {files ? (
          <label>{noun} from {files.n > 1 ? files.n + ' files' : ''}
            <select className="input sm spanel-file" data-file value={files.at} onChange={(e) => files.onAt(Number(e.target.value))}>{files.names.map((n, i) => <option key={i} value={i}>{n}</option>)}</select>
          </label>
        ) : <span>{noun} from <b>{file}</b></span>}
        {!only && <label>sheet
          <select className="input sm" data-sheet value={sheet} onChange={(e) => onLook(e.target.value)}>{visibleSheets(wb).map((s) => <option key={s}>{s}</option>)}</select>
        </label>}
        {!only && <label>headings on row
          <input key={sheet + ':' + header} className="input sm num" data-header defaultValue={header || ''} placeholder="none" title="Empty: the sheet has no headings"
            onBlur={(e) => { const n = Math.max(0, Math.round(Number(e.target.value)) || 0); if (n !== header) onLook(sheet, n); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>}
        <span>{rowCount} row{rowCount === 1 ? '' : 's'} read</span>
      </div>
      {!only && others.length > 0 && <p className="hint" data-othersheets>{others.length === 1 ? 'Another sheet' : 'Other sheets'} of this file can be read as {noun.toLowerCase()} too: {others.slice(0, 4).map((s, i) => <span key={s}>{i > 0 && ', '}<button type="button" className="linkbtn" onClick={() => onLook(s)}>{s}</button></span>)}{others.length > 4 && ` and ${others.length - 4} more`}. Each import takes one sheet.</p>}
      {ask && (
        <div className="spanel-ask" role="radiogroup" aria-label={ask.question}>
          <span>{ask.question}</span>
          {(['two', 'one'] as const).map((m) => (
            <label key={m}><input type="radio" name="sched-mode" data-mode={m} checked={mode === m} onChange={() => onMode(m)} /> {ask[m]}</label>
          ))}
        </div>
      )}
      {fields.map(row)}
      {more && (
        <div className="spanel-more">
          <button type="button" className="linkish" data-more aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? '▾' : '▸'} {more.title}</button>
          {open && more.fields.map(row)}
        </div>
      )}
      {count && <p className="hint" data-notused>“{count.head}” (column {count.letter}) is not used: how many there are is counted on the drawing.</p>}
      <p className="hint">Sizes are in the unit a column's heading names (mm, cm, m); without one, over 20 is millimetres, else metres.</p>
    </div>
  );
}

/** the marks with more than one size: each size with its number, the one taken, or a row per size (2D) */
export function SizesPicker({ several, noun, onPick }: { several: MarkSizes[]; noun: string; onPick: (picks: [string, string][]) => void }) {
  if (!several.length) return null;
  const n = (x: number) => `${x} ${noun}${x === 1 ? '' : 's'}`;
  return (
    <div data-several={several.length}>
      <h5 className="msize-h">{several.length} mark{several.length === 1 ? '' : 's'} with more than one size
        <button type="button" className="linkish" data-allmost onClick={() => onPick(several.map((m) => [m.key, m.sizes[0].key]))}>The size most {noun}s have, for all</button>
        <button type="button" className="linkish" data-allsplit onClick={() => onPick(several.map((m) => [m.key, SPLIT]))}>A row per size, for all</button>
      </h5>
      {several.map((m) => (
        <div key={m.key} className="dchg msize" role="radiogroup" aria-label={'Size of ' + m.tag} data-mark={m.tag}>
          <b>{m.tag}</b>
          {m.sizes.map((s) => (
            <label key={s.key}>
              <input type="radio" name={'msize-' + m.key} checked={m.pick === s.key} onChange={() => onPick([[m.key, s.key]])} /> {s.label.replace(/ x /g, ' × ')} <span className="faint">{n(s.n)}</span>
              {m.now === s.key && <span className="tagapp" title="The size this mark has in the schedule now">in the schedule</span>}
            </label>
          ))}
          <label title={`${m.tag} for the size most have, and ${splitName(m.tag, m.sizes[m.sizes.length - 1].label)} … for the others`}>
            <input type="radio" name={'msize-' + m.key} data-split checked={m.pick === SPLIT} onChange={() => onPick([[m.key, SPLIT]])} /> a row per size
          </label>
          {m.none > 0 && <span className="faint">{n(m.none)} without a size</span>}
        </div>
      ))}
    </div>
  );
}

/** the panel's foot: Back, why the import is grey, the import with its number */
export function SchedActions({ reason, count, noun, apply, onBack, onApply }: { reason: string; count: number; noun: string; apply: 'data-doorapply' | 'data-beamapply'; onBack: () => void; onApply: () => void }) {
  return (
    <div className="actions">
      <button className="btn" onClick={onBack}>Back</button>
      <div className="grow" />
      {reason && <span className="spanel-why" data-why role="status">{reason}</span>}
      <button className="btn primary" {...{ [apply]: true }} disabled={!!reason} title={reason || undefined} onClick={onApply}>Import {count} {noun}{count === 1 ? '' : 's'}</button>
    </div>
  );
}
