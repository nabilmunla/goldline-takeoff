// v0.25 the structural tools: the Type list on the bar, and the panel's lines about what a take-off counts (the default type
// and what was drawn before it, the slab over it, beam ends, the formwork around a core wall's doors).
import { useMemo, useState } from 'react';
import type { Op } from '../../engine/types';
import type { ItemQty, MemberType, QtoModel, TItem } from '../../engine/qto/model';
import type { MemberCat } from '../../engine/qto/beamsched';
import { keepTypeOps, withoutOwnType } from '../../engine/qto/owntype';
import { slabField, slabOver } from '../../engine/qto/slabover';
import { m1 } from './numfmt';
import { mmOf } from './Dialogs15';
import { typeSize } from './Panels15';

type Set1 = (f: string, v: string | number | boolean | null, label?: string) => void;
type Commit = (ops: Op[], label: string) => void;

/** on the bar under the drawing: the type of what is drawn or counted next */
export function TypePick({ types, cat, what, value, def, onPick, onSchedule }: { types: MemberType[]; cat: MemberCat; what: string; value: string; def: string | undefined; onPick: (id: string) => void; onSchedule: () => void }) {
  const d = types.find((t) => t.id === def);
  return (
    <>
      <span className="faint">Type</span>
      <select className="input sm" data-coltype value={types.some((t) => t.id === value) ? value : ''} title="The type of what you draw next. What is drawn already keeps its own" onChange={(e) => { if (e.target.value === '+') onSchedule(); else onPick(e.target.value); }}>
        <option value="">{d ? 'the take-off’s default (' + d.name + ')' : '— none —'}</option>
        {types.map((t) => <option key={t.id} value={t.id}>{t.name} ({typeSize(t, cat)})</option>)}
        <option value="+">{what} schedule…</option>
      </select>
    </>
  );
}

/** the type (of one take-off, or several selected) for what has none of its own. Changing it asks first whether what is
 *  drawn before follows */
export function DefaultType({ model, items, types, cat, what, ro, onCommit, onTypes }: { model: QtoModel; items: TItem[]; types: MemberType[]; cat: MemberCat; what: string; ro: boolean; onCommit: Commit; onTypes: () => void }) {
  const [ask, setAsk] = useState<{ of: string; to: string } | null>(null);
  const of = items.map((it) => it.id + it.bt).join();
  // (another take-off, or its type changed meanwhile: the question is gone)
  const q = ask && ask.of === of ? ask : null;
  const mixed = items.some((it) => it.bt !== items[0].bt);
  const label = what + ' type';
  const drawnBefore = (to: string) => items.filter((it) => it.bt !== to).map((it) => withoutOwnType(model, it)).filter((u) => u.type && u.segs.size);
  const save = (to: string, keep: boolean) => {
    onCommit(items.filter((it) => it.bt !== to).flatMap((it) => [...(keep ? keepTypeOps(model, it) : []), [it.id, 'bt', to || null] as Op]), label);
    setAsk(null);
  };
  const pick = (to: string) => {
    if (items.every((it) => it.bt === to)) return setAsk(null);
    if (drawnBefore(to).length) setAsk({ of, to }); else save(to, false);
  };
  const before = q ? drawnBefore(q.to) : [];
  const len = before.reduce((n, u) => n + u.len, 0), segs = before.reduce((n, u) => n + [...u.segs.values()].reduce((k, l) => k + l.length, 0), 0);
  const names = new Set(before.map((u) => u.type!.name));
  return (
    <div className="field l" style={{ gridColumn: 'span 2' }}>
      <label>Type of segments without one</label>
      <div style={{ display: 'flex', gap: 6 }}>
        <select className={'input' + (mixed && !q ? ' mixed' : '')} data-deftype value={q ? q.to : mixed ? '__mixed' : items[0].bt} disabled={ro} onChange={(e) => pick(e.target.value)}>
          {mixed && <option value="__mixed" disabled>Multiple values</option>}
          <option value="">— none —</option>
          {types.map((t) => <option key={t.id} value={t.id}>{t.name} ({typeSize(t, cat)})</option>)}
        </select>
        <button className="btn sm" onClick={onTypes} title={what + ' schedule: sizes, steel, colours'}>Types…</button>
      </div>
      {q && before.length > 0 && (
        <div className="typeask" data-typeask>
          <span>{len > 0 ? m1(len) : `${segs} segment${segs > 1 ? 's' : ''}`} drawn before {len <= 0 && segs === 1 ? 'has no type of its own' : 'have no type of their own'}.</span>
          <span className="acts">
            <button className="btn sm primary" data-typekeep onClick={() => save(q.to, true)}>Keep them {names.size === 1 ? [...names][0] : 'as they are'}</button>
            <button className="btn sm" data-typechange onClick={() => save(q.to, false)}>Change them too</button>
            <button className="linkbtn" onClick={() => setAsk(null)}>Cancel</button>
          </span>
        </div>
      )}
    </div>
  );
}

/** under an empty Slab box: the slab over them, one press to take it off */
export function SlabLine({ model, it, set, ro }: { model: QtoModel; it: TItem; set: Set1; ro: boolean }) {
  const f = slabField(it), o = useMemo(() => slabOver(model, it), [model, it]);
  if (!f || !o) return null;
  const what = o.drop ? 'Slab and drop panel' : 'Slab' + (o.name ? ' ' + o.name.replace(/^slab\s+/i, '') : '');
  const one = o.t.length === 1 ? o.t[0].v : null;
  return (
    <p className="hint" data-slabline>
      Slab not taken off. {!o.t.length ? 'No slab with a thickness on this sheet.'
        : one !== null ? <>{what} here {o.drop ? 'are' : 'is'} {mmOf(one)} mm{ro ? '.' : <>: <button className="linkbtn" data-useslab onClick={() => set(f, one, 'Slab thickness')}>use it</button></>}</>
        : `Slabs here are ${o.t.map((x) => mmOf(x.v)).join(', ')} mm: type the one to take off.`}
    </p>
  );
}

/** beams: their ends stop at the faces of the columns counted on the sheet */
export function BeamEndsTick({ it, qty, set, onCommit, ro }: { it: TItem; qty: ItemQty; set: Set1; onCommit: Commit; ro: boolean }) {
  const sheets = it.bcf ? [...(qty.ends?.sheets.values() ?? [])] : [];
  const none = sheets.filter((s) => !s.columns).length, noSize = sheets.reduce((n, s) => n + s.noSize, 0), skew = sheets.reduce((n, s) => n + s.skew, 0), near = sheets.flatMap((s) => [...s.near]);
  return (
    <>
      <label className="check tp" title="The part of a beam inside a column counted on the same sheet comes off its length, concrete, formwork and steel: it is counted with the column. Beams drawn to the faces already, at an angle or curved stay as drawn">
        <input type="checkbox" data-colfaces checked={!!it.bcf} disabled={ro} onChange={(e) => set('bcf', e.target.checked ? true : null, e.target.checked ? 'Beams stop at the column faces' : 'Beams as drawn')} /> Stop at the column faces
      </label>
      {none > 0 && <p className="hint" data-nocols>{sheets.length > 1 ? `No columns on ${none} of its ${sheets.length} sheets: beams as drawn there.` : 'No columns on this sheet: beams as drawn.'}</p>}
      {skew > 0 && <p className="hint" data-skew>{skew} beam{skew > 1 ? 's' : ''} at an angle or curved: as drawn.</p>}
      {near.length > 0 && <p className="hint" data-atmarks>{near.length} column{near.length > 1 ? 's' : ''} here may not be at {near.length > 1 ? 'their centres (placed from their marks' : 'its centre (placed from its mark'}, or before 0.25): beams count as drawn there.{!ro && <> <button className="linkbtn" data-atcentre onClick={() => onCommit(near.map((id) => [id, 'mk', false] as Op), 'Columns at their centres')}>{near.length > 1 ? 'They are at their centres' : 'It is at its centre'}</button></>}</p>}
      {noSize > 0 && <p className="hint">{noSize} column{noSize > 1 ? 's have' : ' has'} no size: beams as drawn there.</p>}
    </>
  );
}

/** core walls: the edges of their doors and openings are formwork too (off to begin with) */
export function DoorEdgeTick({ it, set, ro }: { it: TItem; set: Set1; ro: boolean }) {
  return (
    <label className="check tp" title="A door or opening comes off both faces. Ticked: its two sides and its top × the wall's thickness are added to the formwork">
      <input type="checkbox" data-dooredge checked={!!it.dfw} disabled={ro} onChange={(e) => set('dfw', e.target.checked ? true : null, e.target.checked ? 'Formwork around openings' : 'No formwork around openings')} /> Formwork around doors and openings
    </label>
  );
}
