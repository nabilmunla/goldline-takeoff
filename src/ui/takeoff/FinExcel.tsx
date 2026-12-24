// v0.25 (tools part 2, T6) the Excel button of Finalize: the same word at the same place in every tab, at the foot of the window
// next to Close. Each tab writes its own file; its button goes into the foot from here.
import { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { TIcon } from './ticons';

/** the place for it in the foot of Finalize */
export const FinFoot = createContext<HTMLElement | null>(null);

export function FinExcel({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  const foot = useContext(FinFoot);
  if (!foot) return null;
  return createPortal(
    <button className="btn" data-finexport disabled={disabled} title={disabled ? 'Nothing here to export' : 'What this tab shows, with its grouping and filters, as an Excel file'} onClick={onClick}><TIcon k="excel" /> Export to Excel</button>,
    foot,
  );
}
