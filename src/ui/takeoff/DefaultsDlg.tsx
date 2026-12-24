// v0.25 Project settings: what new rooms, walls and columns start with, for the project or one heading. What is there already changes
// only when the line under a box is clicked (and an empty wall finish height, which follows).
import { useState, type ReactNode } from 'react';
import type { Op } from '../../engine/types';
import type { QtoModel } from '../../engine/qto/model';
import { DEF_FIELDS, defaultsAt, notAtDefault, roomsFollowing, setDefaultOps, toDefaultOps, type DefField } from '../../engine/qto/defaults';
import { useEscClose } from '../escape';
import { BoxInput, IDLE, LongSize, type Typing } from './SizeBox';

export function DefaultsDlg({ model, at, readOnly: ro, may, onAt, onCommit, onClose }: {
  model: QtoModel; at: string; readOnly: boolean; may: (room: string) => boolean; onAt: (id: string) => void;
  onCommit: (ops: Op[], label: string) => unknown; onClose: () => void;
}) {
  const esc = useEscClose(onClose);
  const here = model.headingById.has(at) ? at : '';
  const name = (id: string) => (id ? model.headingById.get(id)?.name ?? '' : 'the project');
  const older = (k: DefField, label: string) => {
    const to = own?.[k] ?? null, l = to === null || ro ? [] : notAtDefault(model, here, k, may);
    if (!l.length) return null;
    const what = (k === 'wh' ? 'wall take-off' : k === 'ch' ? 'take-off' : 'room') + (l.length > 1 ? 's' : ''), had = [...new Set(l.map((x) => x.v))].sort((a, b) => (a ?? -1) - (b ?? -1)).map((v) => (v === null ? 'empty' : String(v)));
    return (
      <button type="button" className="linkbtn" data-defolder={k} title={`Now: ${had.join(', ')}. One step, Ctrl+Z brings them back`} onClick={() => onCommit(toDefaultOps(l.map((x) => x.id), k, to!), `${label} of ${l.length} ${what}, ${name(here)}`)}>
        Change {l.length} {what} already there to {to} (now {had.slice(0, 4).join(', ')}{had.length > 4 ? '…' : ''})
      </button>
    );
  };
  const own = model.defs.get(here), up = here ? defaultsAt(model, model.headingById.get(here)!.par) : null;
  return (
    <div className="scrim" onKeyDown={esc.onKeyDown} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={esc.box} tabIndex={-1} className="modal" style={{ width: 460, outline: 'none', color: 'var(--text)' }} role="dialog" aria-label="Project settings" data-defaults>
        <h2>Project settings</h2>
        <p className="faint">What new take-offs start with. Those already made keep their height until you click the line under a box. Only an empty wall finish height follows by itself.</p>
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
              onSave={(v) => onCommit([...setDefaultOps(model, here, x.k, v), ...(x.k === 'hw' ? roomsFollowing(model, here, v, may) : [])], `${x.label}${x.k === 'hw' ? '' : ' of new take-offs'}, ${name(here)}`)} older={older(x.k, x.label)} />)}
          </div>
        </fieldset>
        {here && <p className="faint">An empty box takes the heading above it, then the project.</p>}
        <div className="actions"><button className="btn primary" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

function Row({ label, title, value, zero, placeholder, onSave, older }: { label: string; title: string; value: number | null; zero?: boolean; placeholder: string; onSave: (v: number | null) => void; older: ReactNode }) {
  const [t, setT] = useState<Typing>(IDLE);
  return (
    <div className="field" title={title} data-def={label}>
      <label>{label}</label>
      <BoxInput {...{ value, t, setT, onSave, size: true, zero, unit: 'm', placeholder }} />
      <LongSize value={value} />
      {older}
    </div>
  );
}
