// v0.25 Project settings: what new rooms, walls and columns start with, for the project or one heading. Nothing already made changes.
import { useState } from 'react';
import type { Op } from '../../engine/types';
import type { QtoModel } from '../../engine/qto/model';
import { DEF_FIELDS, defaultsAt, roomsFollowing, setDefaultOps } from '../../engine/qto/defaults';
import { useEscClose } from '../escape';
import { BoxInput, IDLE, LongSize, type Typing } from './SizeBox';

export function DefaultsDlg({ model, at, readOnly: ro, may, onAt, onCommit, onClose }: {
  model: QtoModel; at: string; readOnly: boolean; may: (room: string) => boolean; onAt: (id: string) => void;
  onCommit: (ops: Op[], label: string) => unknown; onClose: () => void;
}) {
  const esc = useEscClose(onClose);
  const here = model.headingById.has(at) ? at : '';
  const name = (id: string) => (id ? model.headingById.get(id)?.name ?? '' : 'the project');
  const own = model.defs.get(here), up = here ? defaultsAt(model, model.headingById.get(here)!.par) : null;
  return (
    <div className="scrim" onKeyDown={esc.onKeyDown} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={esc.box} tabIndex={-1} className="modal" style={{ width: 460, outline: 'none', color: 'var(--text)' }} role="dialog" aria-label="Project settings" data-defaults>
        <h2>Project settings</h2>
        <p className="faint">What new take-offs start with. Those already made keep theirs, except the wall finish height: your rooms here with an empty box follow it.</p>
        <div className="row">
          <label>For</label>
          <select className="input" data-defat value={here} onChange={(e) => onAt(e.target.value)}>
            <option value="">The whole project</option>
            {model.headings.map((h) => <option key={h.id} value={h.id}>{'\u00a0\u00a0'.repeat(h.depth + 1) + h.name + (model.defs.has(h.id) ? ' •' : '')}</option>)}
          </select>
        </div>
        <fieldset className="qd-fields" disabled={ro}>
          <div className="fields">
            {DEF_FIELDS.map((x) => <Row key={here + x.k} label={x.label} title={x.title} zero={x.zero} value={own?.[x.k] ?? null}
              placeholder={up && up.v[x.k] !== null ? `${up.v[x.k]} from ${name(up.from[x.k]!)}` : x.k === 'hw' ? 'up to soffit' : 'none'}
              onSave={(v) => onCommit([...setDefaultOps(model, here, x.k, v), ...(x.k === 'hw' ? roomsFollowing(model, here, v, may) : [])], `${x.label}${x.k === 'hw' ? '' : ' of new take-offs'}, ${name(here)}`)} />)}
          </div>
        </fieldset>
        {here && <p className="faint">An empty box takes the heading above it, then the project.</p>}
        <div className="actions"><button className="btn primary" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

function Row({ label, title, value, zero, placeholder, onSave }: { label: string; title: string; value: number | null; zero?: boolean; placeholder: string; onSave: (v: number | null) => void }) {
  const [t, setT] = useState<Typing>(IDLE);
  return (
    <div className="field" title={title} data-def={label}>
      <label>{label}</label>
      <BoxInput {...{ value, t, setT, onSave, size: true, zero, unit: 'm', placeholder }} />
      <LongSize value={value} />
    </div>
  );
}
