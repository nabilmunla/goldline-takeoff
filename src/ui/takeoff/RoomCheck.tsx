// v0.25.1 "Rooms to check": a card with the rooms of this person to look at after the update (engine/qto/roomcheck.ts). It does not
// stop the work: a name goes to its room, it can be made small, and it stays until it is dismissed (on this PC, per project).
import { useMemo, useState } from 'react';
import type { QtoModel } from '../../engine/qto/model';
import { roomsToCheck, type RoomToCheck } from '../../engine/qto/roomcheck';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* it shows again next time */ } };

/** columns and what is too large for one, apart: "15 small, 60.90 m · 4 large, 232.00 m" */
const cutText = (r: RoomToCheck) => { const { n, big, bigLen } = r.cuts, small = n - big; return [small ? small + ' small, ' + (r.faces! - bigLen).toFixed(2) + ' m' : '', big ? big + ' large, ' + bigLen.toFixed(2) + ' m' : ''].filter(Boolean).join(' · '); };

export function RoomCheck({ model, me, project, onRoom }: { model: QtoModel; me: string; project: string; onRoom: (id: string) => void }) {
  const key = 'qto.roomcheck25:' + project + ':' + me;
  const [st, setSt] = useState(() => read(key) ?? '');
  const set = (v: string) => { setSt(v); write(key, v); };
  const rooms = useMemo(() => (st === 'done' ? [] : roomsToCheck(model, me)), [model, me, st === 'done']);
  if (!rooms.length) return null;
  const title = `${rooms.length} room${rooms.length > 1 ? 's' : ''} to check`;
  if (st === 'min') return <button className="roomcheck small" data-roomcheck="min" title="Open the list of your rooms to check" onClick={() => set('')}>{title}</button>;
  const list = <T extends { id: string; name: string }>(l: T[], say: (r: T) => string) => (
    <ul>{l.map((r) => <li key={r.id}><button className="linkbtn" data-checkroom={r.id} title="Go to this room" onClick={() => onRoom(r.id)}>{r.name}</button> <span className="faint">{say(r)}</span></li>)}</ul>
  );
  return (
    <div className="roomcheck" data-roomcheck="open" role="region" aria-label={title}>
      <div className="rc-head"><b>{title}</b><button className="btn icon ghost sm" data-checkmin title="Make it small" onClick={() => set('min')}>–</button></div>
      <div className="rc-body">
        {rooms.length > 0 && <><p>These rooms have cut-outs whose faces are not counted in the walls. <b>Columns:</b> tick “Faces of cut-outs” in the room. <b>Cores and shafts already measured as walls:</b> nothing to do.</p>{list(rooms, cutText)}</>}
      </div>
      <button className="btn sm" data-checkdone title="The list does not come back for this project" onClick={() => set('done')}>Dismiss</button>
    </div>
  );
}
