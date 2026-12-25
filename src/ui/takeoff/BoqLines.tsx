// v0.27.2 the lines found in the BOQ under their bill and headings (Nabil, 25 Dec 2026: "i do not know if a tile is repeated in 3 bills, i am
// choosing the one in which bill"). Before anything is typed: the whole BOQ with its headings, as before.
import type { ReactNode } from 'react';
import type { MirrorRow, QtoModel } from '../../engine/qto/model';
import { boqAbove } from '../../engine/qto/boqabove';

/** the rows for a list: a new place (bill, headings) gets one line above its items */
export function BoqRows({ model, rows, searching, item }: { model: QtoModel; rows: MirrorRow[]; searching: boolean; item: (r: MirrorRow, under: ReactNode, title: string) => ReactNode }) {
  let last = '';
  return <>{rows.map((r) => {
    if (r.bt !== 'item') return <div key={r.id} className={'pickhead d' + Math.min(r.depth, 2)}>{r.ref ? r.ref + ' · ' : ''}{r.desc}</div>;
    const a = boqAbove(model, r.id), key = a.bill + '›' + a.heads.join('›'), isNew = searching && key !== last;
    last = key;
    const title = [[a.bill, ...a.heads].filter(Boolean).join(' › '), a.note, r.desc].filter(Boolean).join('\n');
    const it = item(r, searching && a.note ? <span className="pn">{a.note}</span> : null, title);
    return isNew ? [<div key={r.id + '>'} className="pickhead place" data-boqplace title={[a.bill, ...a.heads].join(' › ')}><b>{a.bill || 'BOQ'}</b>{a.heads.length > 0 && <> › {a.heads.join(' › ')}</>}</div>, it] : it;
  })}</>;
}
/** one line: where a BOQ line stands */
export const BoqPlace = ({ model, id }: { model: QtoModel; id: string }) => { const a = boqAbove(model, id); return <span className="pn" data-boqplace><b>{a.bill || 'BOQ'}</b>{a.heads.length > 0 && <> › {a.heads.join(' › ')}</>}{a.note && <> · {a.note}</>}</span>; };
