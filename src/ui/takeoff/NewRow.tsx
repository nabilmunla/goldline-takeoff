// (v0.25.2: as in 0.24.1 again; 0.25.0 had one list in its place)
// v0.24 (U20) the take-off list's one row for a new take-off: the five made all day, the rest under "More ▾" (structure, typical
// ones, a heading). Over it, always there so that the list never jumps (review 2 M2), where it goes: "New take-off in Unit Type A ✕".
import { useRef, useState } from 'react';
import { TIcon } from './ticons';
import { Popover } from './Popover';
import { STRUCT_TOOLS, type StructTool } from './StructButton';
import { TEMPLATES, type Template } from '../../engine/qto/templates';
import type { Kind } from '../../engine/qto/model';

const MAIN: { k: Kind; label: string; cat: string; title: string }[] = [
  { k: 'area', label: 'Area', cat: 'measure', title: 'New area take-off (floors, ceilings, slabs; with a height: the walls of a shaft)' },
  { k: 'line', label: 'Length', cat: 'measure', title: 'New length take-off (walls, skirting, kerbs)' },
  { k: 'count', label: 'Count', cat: 'measure', title: 'New count (doors, fittings)' },
  { k: 'wall', label: 'Wall', cat: 'block', title: 'New blockwork wall: length, height, width; doors (D) and openings (O) come off it, with lintels' },
  { k: 'room', label: 'Room', cat: 'finish', title: 'New room: draw its outline, then name it - floor, wall, skirting and ceiling finishes (codes, heights), doors, waterproofing' },
];

export function NewRow({ headName, onNew, onNewStruct, onHeading, onTop }: {
  /** the heading new take-offs go under ('' = top level) */
  headName: string;
  onNew: (k: Kind, t?: Template) => void;
  onNewStruct: (st: Exclude<StructTool, 'beam'>) => void;
  onHeading: () => void;
  onTop: () => void;
}) {
  const [more, setMore] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pick = (f: () => void) => () => { setMore(false); f(); };
  const under = headName ? ' under ' + headName : '';
  return (
    <div className="qto-new new24">
      <div className="to24">
        {headName
          ? <span className="in24" data-curhead={headName} title={`New take-offs go under "${headName}"`}>New take-off in <b>{headName}</b><button className="x24" title="Top level instead" onClick={onTop}>✕</button></span>
          : 'New take-off'}
      </div>
      {MAIN.map((x) => <button key={x.k} className="btn sm" data-cat={x.cat} data-new={x.k} data-newroom={x.k === 'room' ? '' : undefined} title={x.title + under} onClick={() => onNew(x.k)}>{x.label}</button>)}
      <button ref={btn} className={'btn sm' + (more ? ' on' : '')} data-newmore title={'Beam, column, slab and the rest of the structure; typical take-offs with the deductions already set; a heading' + under} onClick={() => setMore((x) => !x)}>More ▾</button>
      <Popover anchor={btn} open={more} onClose={() => setMore(false)} width={330} align="end" className="more24">
        <button className="mi" data-newheading onClick={pick(onHeading)}><span className="ck"><TIcon k="plus" size={13} /></span><span className="lb">Heading</span></button>
        <div className="msec">Structure</div>
        <div className="two">
          {STRUCT_TOOLS.map((t) => (
            <button key={t.k} className="mi" data-newstructpick={t.k} title={t.hint} onClick={pick(() => (t.k === 'beam' ? onNew('beam') : onNewStruct(t.k)))}><span className="ck"><TIcon k={t.icon} size={13} /></span><span className="lb">{t.label}</span></button>
          ))}
        </div>
        {[...new Set(TEMPLATES.map((t) => t.group))].map((g) => (
          <div key={g}>
            <div className="msec">Typical · {g}</div>
            {TEMPLATES.filter((t) => t.group === g).map((t) => (
              <button key={t.key} className="mi" data-newtypical={t.key} onClick={pick(() => onNew(t.kind, t))}><span className="ck"><TIcon k={t.kind} size={13} /></span><span className="lb"><b>{t.name}</b><span className="d">{t.hint}</span></span></button>
            ))}
          </div>
        ))}
      </Popover>
    </div>
  );
}
