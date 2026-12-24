// v0.24 (U20) the take-off list's one row for a new take-off; v0.25.0 (T4) one list in place of its six buttons: the five made
// all day, the structure, typical ones, a heading - and a box to type in. Beside it, always there so that the list never jumps
// (review 2 M2), where it goes: "in Unit Type A ✕".
import { useRef, useState, type ReactNode } from 'react';
import { TIcon } from './ticons';
import { RoomIcon } from './RoomIcon';
import { Popover } from './Popover';
import { STRUCT_TOOLS, type StructTool } from './StructButton';
import { TEMPLATES, type Template } from '../../engine/qto/templates';
import type { Kind } from '../../engine/qto/model';

const MAIN: { k: Kind; label: string; hint: string }[] = [
  { k: 'area', label: 'Area', hint: 'Floors, ceilings, slabs; with a height: the walls of a shaft' },
  { k: 'line', label: 'Length', hint: 'Skirting, kerbs, walls by their length' },
  { k: 'count', label: 'Count', hint: 'Doors, fittings' },
  { k: 'wall', label: 'Wall', hint: 'Blockwork: doors (D) and openings (O) come off it, with lintels' },
  { k: 'room', label: 'Room', hint: 'Draw its outline, then name it: its finishes, doors, waterproofing' },
];

interface Row { sec: string; key: string; label: string; hint?: string; tip?: string; icon: ReactNode; attrs: Record<string, string>; run: () => void }

export function NewRow({ headName, onNew, onNewStruct, onHeading, onTop }: {
  /** the heading new take-offs go under ('' = top level) */
  headName: string;
  onNew: (k: Kind, t?: Template) => void;
  onNewStruct: (st: Exclude<StructTool, 'beam'>) => void;
  onHeading: () => void;
  onTop: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const btn = useRef<HTMLButtonElement>(null);
  const rows: Row[] = [
    ...MAIN.map((x) => ({ sec: '', key: x.k, label: x.label, hint: x.hint, icon: x.k === 'room' ? <RoomIcon size={13} /> : <TIcon k={x.k} size={13} />, attrs: { 'data-new': x.k }, run: () => onNew(x.k) })),
    { sec: '', key: 'heading', label: 'Heading', hint: 'A place in the list to put take-offs under', icon: <TIcon k="plus" size={13} />, attrs: { 'data-newheading': '' }, run: onHeading },
    ...STRUCT_TOOLS.map((t) => ({ sec: 'Structure', key: t.k, label: t.label, tip: t.hint, icon: <TIcon k={t.icon} size={13} />, attrs: { 'data-newstructpick': t.k }, run: () => (t.k === 'beam' ? onNew('beam') : onNewStruct(t.k)) })),
    ...TEMPLATES.map((t) => ({ sec: 'Typical · ' + t.group, key: t.key, label: t.name, hint: t.hint, icon: <TIcon k={t.kind} size={13} />, attrs: { 'data-newtypical': t.key }, run: () => onNew(t.kind, t) })),
  ];
  const f = q.trim().toLowerCase();
  const shown = rows.filter((r) => !f || (r.sec + ' ' + r.label).toLowerCase().includes(f));
  const pick = (r: Row) => { setOpen(false); r.run(); };
  return (
    <div className="qto-new new24">
      <button ref={btn} className={'btn sm' + (open ? ' on' : '')} data-newmore aria-expanded={open} onClick={() => { setQ(''); setOpen((x) => !x); }}>+ New take-off ▾</button>
      {headName && <span className="in24" data-curhead={headName} title={`New take-offs go under "${headName}"`}>in <b>{headName}</b><button className="x24" title="Top level instead" onClick={onTop}>✕</button></span>}
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={330} className="more24">
        <input autoFocus className="input sm" data-newfind placeholder="Type to find" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && f && shown[0]) { e.preventDefault(); pick(shown[0]); } }} />
        <p className="hint">Always starts a new one. To go on with the one picked, use the tool bar.</p>
        {[...new Set(shown.map((r) => r.sec))].map((sec) => (
          <div key={sec}>
            {sec && <div className="msec">{sec}</div>}
            <div className={sec === 'Structure' ? 'two' : undefined}>
              {shown.filter((r) => r.sec === sec).map((r) => (
                <button key={r.key} className="mi" title={r.tip} {...r.attrs} onClick={() => pick(r)}><span className="ck">{r.icon}</span><span className="lb">{r.hint ? <><b>{r.label}</b><span className="d">{r.hint}</span></> : r.label}</span></button>
              ))}
            </div>
          </div>
        ))}
        {!shown.length && <p className="hint">Nothing by that name.</p>}
      </Popover>
    </div>
  );
}
