// v0.25 (tools part 2, M3) one line in a room's panel: the doors and windows of the walls beside it that it does not have, taken
// over with one click. The sill of a window is asked once per size, where it is not known. (roomdoors.ts: they correct the
// room's finishes and are counted nowhere.)
import { useMemo, useState } from 'react';
import type { Op } from '../../engine/types';
import type { QtoModel } from '../../engine/qto/model';
import { besideText, openingsBeside, sillsToAsk, takeOverOps } from '../../engine/qto/roomdoors';
import { sizeOf } from '../../engine/qto/doorsched';
import { TIcon } from './ticons';

const f2 = (x: number | null) => (x === null ? '?' : x.toFixed(2));
/** a sill as typed (mm or m); 0 = from the floor; null: not one */
const sillOf = (t: string): number | null => (/^\s*0*(\.0*)?\s*(mm|cm|m)?\s*$/i.test(t) && /0/.test(t) ? 0 : sizeOf(t.trim()));

export function RoomDoorsLine({ model, room, readOnly, onCommit }: { model: QtoModel; room: string; readOnly: boolean; onCommit: (ops: Op[], label: string) => boolean }) {
  const list = useMemo(() => openingsBeside(model, room), [model, room]);
  /** the sills being typed, by size (null: not asked) */
  const [asked, setAsked] = useState<Record<string, string> | null>(null);
  if (!list.length) return null;
  const sizes = sillsToAsk(list);
  const vals = sizes.map((s) => [s.key, sillOf(asked?.[s.key] ?? '')] as const);
  const ok = vals.every(([, v]) => v !== null);
  const take = () => {
    if (sizes.length && !asked) return setAsked({});
    if (!ok) return;
    const ops = takeOverOps(model, list, new Map(vals as [string, number][]));
    if (ops.length && onCommit(ops, 'Doors and windows of the walls beside it')) setAsked(null);
  };
  const word = list.length === 1 ? 'Take it over' : 'Take them over';
  return (
    <div className="warnbox rm-beside" data-beside>
      <TIcon k="door" />
      <div>
        <div>{besideText(list)}{!readOnly && !asked && <> <button type="button" className="linkbtn" data-takeover title="Puts them in this room with their tag and size. They correct its finishes only and are never counted as doors" onClick={take}>{word}</button></>}</div>
        {asked && sizes.length > 0 && !readOnly && (
          <div className="ask" data-sillask>
            {sizes.map((s, i) => (
              <label key={s.key}>Sill of the window {f2(s.w)} × {f2(s.h)} <input
                className="input xs num" autoFocus={i === 0} placeholder="900" value={asked[s.key] ?? ''} data-sill={s.key} title="From the floor, in mm or m. 0 = from the floor"
                onChange={(e) => setAsked({ ...asked, [s.key]: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter') take(); if (e.key === 'Escape') { e.stopPropagation(); setAsked(null); } }} /></label>
            ))}
            <span className="rf-btns"><button type="button" className="btn sm primary" data-takeover disabled={!ok} onClick={take}>{word}</button><button type="button" className="btn sm ghost" onClick={() => setAsked(null)}>Cancel</button></span>
          </div>
        )}
      </div>
    </div>
  );
}
