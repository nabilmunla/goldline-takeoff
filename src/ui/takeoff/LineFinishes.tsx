// v0.30.0 several finishes on the lines of one length, under its Size: each with its quantity, height and code. A row opens the
// finish's own properties (a click on the div: a button would be dead in the disabled fieldset of a view-only panel).
import { useEffect, useState } from 'react';
import type { Op } from '../../engine/types';
import { MEASURE_UNIT, mainMeasure, measureOf, type QtoModel, type TItem } from '../../engine/qto/model';
import { addLineFinishOps } from '../../engine/qto/linefins';
import { setFinishCodeOps } from '../../engine/qto/roomops';
import { q as fq } from './numfmt';
import { Num } from './Panels15';
import { CodeBox } from './CodeBox';
import { LinkMark } from './BoqTab';

type Commit = (ops: Op[], label: string) => boolean;

export function LineFinishes({ model, it, me, ro, onCommit, onOpen }: { model: QtoModel; it: TItem; me: string; ro: boolean; onCommit: Commit; onOpen: (id: string) => void }) {
  /** the one just added: the keyboard is in its name */
  const [fresh, setFresh] = useState('');
  const fins = model.finsByLine.get(it.id) ?? [];
  if (!fins.length && (!it.h || ro)) return null;
  const add = () => {
    const r = addLineFinishOps(model, it.id, me);
    if (r && onCommit(r.ops, 'Additional wall finish')) setFresh(r.id);
  };
  return (
    <div className={'lfins' + (fins.length ? ' has' : '')} data-linefins>
      {fins.map((id) => <Row key={id} model={model} f={model.itemById.get(id)!} first={it} ro={ro} fresh={id === fresh} onCommit={onCommit} onOpen={onOpen} />)}
      {!ro && <button type="button" className="linkbtn" data-addfin onClick={add}>+ Additional wall finish</button>}
    </div>
  );
}

function Row({ model, f, first, ro, fresh, onCommit, onOpen }: { model: QtoModel; f: TItem; first: TItem; ro: boolean; fresh: boolean; onCommit: Commit; onOpen: (id: string) => void }) {
  const [name, setName] = useState(f.name);
  useEffect(() => { setName(f.name); }, [f.name]);
  const ms = mainMeasure(f);
  return (
    <div className="lfin" data-finrow={f.id} onClick={(e) => { if (!(e.target as Element).closest('input, button, .field')) onOpen(f.id); }}>
      <div className="lfin-top">
        <i className="sw" style={{ background: f.color }} />
        <input
          className="input lfin-name"
          value={name}
          disabled={ro}
          autoFocus={fresh}
          onFocus={fresh ? (e) => e.target.select() : undefined}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (!name.trim()) setName(f.name); else if (name !== f.name) onCommit([[f.id, 'name', name.trim()]], 'Renamed take-off'); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        />
        <LinkMark model={model} ti={f.id} />
        <span className="lfin-q num">{fq(measureOf(model.qty.get(f.id)!, ms), ms)} {MEASURE_UNIT[ms]}</span>
        <span className="lfin-go" title="Its own properties: BOQ link, waste, Times, deductions, heading, delete">›</span>
      </div>
      <div className="lfin-f">
        <Num name="finh" label="Height" suffix="m" value={f.own!.h} disabled={ro} placeholder={first.h ? first.h.toFixed(2) + ' as above' : 'length only'} onSave={(v) => onCommit([[f.id, 'h', v]], 'Height')} title={'Empty = as ' + first.name} />
        <div className="field">
          <label>Code</label>
          <CodeBox model={model} name="fcode" kind="wall" value={f.fcode ?? ''} disabled={ro} placeholder="no code" onSave={(c) => onCommit(setFinishCodeOps(model, [f.id], c), c ? 'Finish code' : 'Finish code cleared')} />
        </div>
      </div>
    </div>
  );
}
