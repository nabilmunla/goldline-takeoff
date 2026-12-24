// v0.24 (2V3, U8) Export ▾: what goes out, by name. The button wrote the take-off's own file at once; the consultant's BOQ was in
// the BOQ tab, so the wrong file was sent or the right one not found.
import { useRef, useState } from 'react';
import type { QtoModel } from '../../engine/qto/model';
import { lineTotals, otherUnits } from '../../engine/qto/additional';
import { targetsFromMirror } from '../../engine/boqfill';
import { lineWaste } from '../../engine/qto/boqwaste';
import { splitTargets } from '../../engine/qto/peoplesplit';
import { FilledCopyDialog } from '../FilledCopy';
import { Popover } from './Popover';
import { TIcon } from './ticons';

export function ExportMenu({ model, sharing, onQuantities, onCombined, words, nameOf }: {
  model: QtoModel;
  /** take-offs on this BOQ, this one included */
  sharing: number;
  onQuantities: () => void;
  onCombined: () => void;
  /** the filter's words, '' when it is off */
  words: string;
  nameOf?: (u: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [fill, setFill] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const boq = model.boqImports.size > 0;
  const line = (k: string, label: string, tip: string, run: () => void, off = false) => (
    <button className="mi" data-export={k} disabled={off} title={tip} onClick={() => { setOpen(false); run(); }}><span className="ck"><TIcon k="excel" size={13} /></span><span className="lb">{label}</span></button>
  );
  const none = 'No line of this BOQ came from an Excel file: there is nothing to fill';
  return (
    <>
      <button ref={btn} className={'btn' + (open ? ' on' : '')} data-exportbtn onClick={() => setOpen((x) => !x)} title="Export to Excel: the quantities of this take-off, or the consultant's own BOQ with the quantities filled in"><TIcon k="excel" /><span className="tb-label"> Export ▾</span></button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} align="end" width={320} className="menu24">
        {words && <div className="hint" data-exportall>Always everything, by everyone. The filter does not count here ({words[0].toLowerCase() + words.slice(1)}).</div>}
        {line('qty', 'Take-off quantities (Excel)', 'Quantities by take-off, by sheet, by segment and tag, doors and openings, and against the BOQ', onQuantities)}
        {line('boq', 'Consultant’s BOQ, filled (Excel)…', boq ? 'A new copy of the consultant’s own Excel BOQ with what this take-off measured (their file is never changed)' : none, () => setFill(true), !boq)}
        {sharing > 1 && line('all', '…all take-offs on this BOQ', boq ? `The same, with the ${sharing} take-offs on this BOQ added up` : none, onCombined, !boq)}
      </Popover>
      {fill && <FilledCopyDialog targets={targetsFromMirror(model.boqById.values(), model.boqImports, lineTotals(model), splitTargets(model), lineWaste(model))} from="takeoff" others={otherUnits(model)} nameOf={nameOf} onClose={() => setFill(false)} />}
    </>
  );
}
