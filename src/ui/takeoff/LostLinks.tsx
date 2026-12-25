// v0.24 (2P4) "Links to lines no longer in the BOQ": under the BOQ tab's list until each is linked again or taken off. A line that
// went with a new issue took its links to sleep: what they measured counted nowhere, and nothing said so once the replace was done.
import { useMemo, useState } from 'react';
import type { Op } from '../../engine/types';
import { mirrorPath, type QtoModel } from '../../engine/qto/model';
import { BoqPlace } from './BoqLines';
import { similarity } from '../../engine/qto/units';
import { useEscClose } from '../escape';
import type { LostLink } from '../../engine/boqwrite';
import { againOps, dropLinkOps } from './linkagain';
import { niceUnit } from './boqrows';

export function LostLinksBox({ model, lost, readOnly, onCommit, onSelectItem }: { model: QtoModel; lost: LostLink[]; readOnly: boolean; onCommit: (ops: Op[], label: string) => boolean; onSelectItem: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [again, setAgain] = useState<LostLink | null>(null);
  if (!lost.length) return null;
  return (
    <div className="lost24" data-lostlinks={lost.length}>
      <button className="lh" aria-expanded={open} onClick={() => setOpen((x) => !x)} title="They count nowhere until they are linked again. If the line comes back, they wake by themselves."><span className={'car' + (open ? '' : ' closed')}>▾</span> Links to lines no longer in the BOQ ({lost.length})</button>
      {open && (
        <div className="ll">
          {lost.map((l) => (
            <div key={l.link} className="lr" data-lostlink={l.link}>
              <span className="lt">
                {l.item && model.itemById.has(l.item) ? <button className="linkbtn" title="Select this take-off" onClick={() => onSelectItem(l.item)}>{l.name || 'take-off'}</button> : <b>{l.name || 'link'}</b>}
                <span className="faint" title={l.text}> was: {l.text || 'a line that was removed'}</span>
              </span>
              {!readOnly && <button className="btn sm" data-linkagain onClick={() => setAgain(l)}>Link again…</button>}
              {!readOnly && <button className="x24" data-droplink title="Take the link off. What is measured stays." onClick={() => onCommit(dropLinkOps(l), 'Took off a link to a line no longer in the BOQ')}>✕</button>}
            </div>
          ))}
        </div>
      )}
      {again && <AgainDialog model={model} link={again} onClose={() => setAgain(null)} onPick={(ops) => { if (onCommit(ops, 'Linked again')) setAgain(null); }} />}
    </div>
  );
}

function AgainDialog({ model, link, onClose, onPick }: { model: QtoModel; link: LostLink; onClose: () => void; onPick: (ops: Op[]) => void }) {
  const [q, setQ] = useState('');
  const esc = useEscClose(onClose);
  const items = useMemo(() => [...model.boqById.values()].filter((b) => b.bt === 'item' && !b.qa), [model]);
  const like = { desc: link.text || link.name, unit: '' };
  const list = useMemo(() => {
    const f = q.trim().toLowerCase(), s = items.map((b) => ({ b, s: similarity(like, b) }));
    return f ? s.filter(({ b }) => b.desc.toLowerCase().includes(f) || b.ref.toLowerCase() === f).slice(0, 80) : s.filter((x) => x.s > 0.08).sort((a, z) => z.s - a.s).slice(0, 25);
  }, [items, q, link]);
  return (
    <div className="scrim" onKeyDown={esc.onKeyDown} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={esc.box} tabIndex={-1} className="modal wide" data-againdialog>
        <h2>Link “{link.name}” again</h2>
        <p className="sub">It was linked to “{link.text || 'a line that was removed'}”. Pick the line it belongs to now.</p>
        <input className="input" autoFocus placeholder="Search the BOQ" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="picklist" style={{ marginTop: 10 }}>
          {!q && list.length > 0 && <div className="msec" style={{ padding: '6px 10px' }}>Closest matches</div>}
          {list.map(({ b }) => (
            <button key={b.id} className="pick psp" data-againline={b.id} onClick={() => onPick(againOps(model, link, b))} title={mirrorPath(model, b.id)}>
              <span className="pa">{b.ref}</span><span className="pd">{b.desc}<BoqPlace model={model} id={b.id} /></span><span className="pa">{niceUnit(b.unit)}</span>
            </button>
          ))}
          {list.length === 0 && <div className="hint" style={{ padding: 12 }}>No similar line found. Search for it.</div>}
        </div>
        <div className="actions"><button className="btn" onClick={onClose}>Cancel</button></div>
      </div>
    </div>
  );
}
