// v0.25 (tools part 2, T1) "+ Add to this room": the one list of what can be added to a room, by name (it was eleven buttons down
// the panel, and the same three on the bar). Typing finds a line, ↑ ↓ and Enter take it.
import { useRef, useState } from 'react';
import { Popover } from './Popover';

export interface AddLine {
  k: string;
  label: string;
  tip?: string;
  /** why it cannot be added now */
  off?: string;
  run: () => void;
}

export function AddToRoom({ lines }: { lines: AddLine[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = lines.filter((l) => words.every((w) => l.label.toLowerCase().includes(w)));
  const on = list[Math.min(at, list.length - 1)];
  const close = () => { setOpen(false); setQ(''); setAt(0); };
  const take = (l: AddLine | undefined) => { if (!l || l.off) return; close(); l.run(); };
  return (
    <>
      <button ref={btn} type="button" className={'btn sm' + (open ? ' on' : '')} data-addtoroom aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>+ Add to this room ▾</button>
      <Popover anchor={btn} open={open} onClose={close} width={290} className="addroom25">
        <input
          className="input sm" autoFocus placeholder="Type to find" value={q} data-addfind
          onChange={(e) => { setQ(e.target.value); setAt(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))); }
            if (e.key === 'Enter') { e.preventDefault(); take(on); }
          }}
        />
        {list.map((l) => <button key={l.k} type="button" className={l === on ? 'on' : ''} data-add={l.k} disabled={!!l.off} title={l.off ?? l.tip} onClick={() => take(l)}>{l.label}{l.off && <small className="faint"> · {l.off}</small>}</button>)}
        {!list.length && <div className="faint none">Nothing by that name.</div>}
      </Popover>
    </>
  );
}
