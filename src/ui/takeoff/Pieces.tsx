// v0.26 "Count tiles / slabs" under a floor finish and in an area's properties: size, joint, where they lie, offcuts; how many, how
// many cut, how much is wasted. The m² above it never changes. Nothing is counted until it is ticked.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Op } from '../../engine/types';
import type { QtoModel, TItem } from '../../engine/qto/model';
import { floorPieces, layAtCorner, layInMiddle, layKind, outlinePieces, wasteText } from '../../engine/qto/floorpieces';
import { tickOps } from '../../engine/qto/tilecodes';
import { layText, pieceSizeText, readPieceSize } from '../../engine/qto/pieces';
import { Help } from './RoomHelp';
import { PopMenu } from './Sheets16';
import { TIcon } from './ticons';
import { laying, useLaying } from './laying';

const COMMON = ['200x600', '300x300', '600x600', '600x1200', '1200x1200', '1200x2400'];
const nr = (n: number) => n.toLocaleString('en-GB');

export function PiecesBlock({ model, it, ro, onCommit }: { model: QtoModel; it: TItem; ro: boolean; onCommit: (ops: Op[], label: string) => unknown }) {
  const live = useLaying(), set = it.tl, on = !!set?.on;
  const [size, setSize] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const [no, setNo] = useState('');
  const f = on ? floorPieces(model, it.id, live.ti === it.id && live.live ? live.live : undefined) : null;
  const tick = <label className="check tp"><input type="checkbox" data-pieces checked={on} disabled={ro} onChange={(e) => onCommit(e.target.checked ? tickOps(model, it) : [[it.id, 'tl', null]], e.target.checked ? 'Count tiles / slabs' : 'Tiles / slabs not counted')} /> Count tiles / slabs {on && <Help k="pieces" />}</label>;
  if (!on || !f) return <div className="pcs">{tick}</div>;
  const polys = (model.shapesByItem.get(it.id) ?? []).filter((s) => s.k === 'poly');
  const known = [...new Set([...model.items.map((x) => x.tl?.size && pieceSizeText(x.tl.size)).filter((x): x is string => !!x), ...COMMON])];
  const saveSize = () => {
    if (size === null) return;
    const v = readPieceSize(size);
    if (!v) { setBad(!!size.trim()); if (!size.trim()) setSize(null); return; }
    setBad(false); setSize(null);
    if (pieceSizeText(v) !== (set!.size && pieceSizeText(set!.size))) onCommit([[it.id, 'tls', pieceSizeText(v)]], 'Tile / slab size');
  };
  const inputs = polys.map((s) => outlinePieces(model, it, s)).filter((o) => !!o), deg = inputs[0]?.input.lay?.deg ?? 0;
  const kinds = new Set(inputs.map((o) => layKind(o.input, o.shape.tlp))), kind = kinds.size === 1 ? [...kinds][0] : 'hand';
  const place = (k: string) => {
    if (k === 'move') { laying.start(it.id); return; }
    if (k === 'hand') return;
    onCommit(inputs.map((o): Op => { const d = o.input.lay!.deg, l = k === 'first' ? layAtCorner(o.input, null, d) : layInMiddle(o.input, k as 'c' | 'j', d); return [o.shape.id, 'tlp', k === 'first' && !d ? null : layText(l)]; }), 'Placed the tiles');
  };
  // (an angle typed: about the same start, a full piece still on the floor side of its corner)
  const turn = (v: number | null) => onCommit(inputs.map((o): Op => {
    const l = o.input.lay!, d = v ?? 0, k = layKind(o.input, o.shape.tlp);
    const to = k === 'c' || k === 'j' ? layInMiddle(o.input, k, d) : /[cj]/.test(l.at) ? { ...l, deg: d } : layAtCorner(o.input, [o.input.outline[0] + l.dx, o.input.outline[1] + l.dy], d);
    return [o.shape.id, 'tlp', !d && k === 'first' ? null : layText(to)];
  }), 'Turned the tiles');
  const ok = f.state === 'ok', W = set!.size;
  const what = { ok: '', size: 'Type the size, for example 600x600.', joint: 'Type the joint (0 = none).', outline: 'Draw the floor and the pieces are counted.', scale: 'Set the scale of this sheet and the pieces are counted.', many: 'Too many pieces along the edges to count one by one. For mosaic type the size of its sheet, for example 300x300.' }[f.state];
  return (
    <div className="pcs on" data-piecesblock>
      {tick}
      <div className="pcs-r" data-presult>
        <div><b>{ok ? `${nr(f.pieces)} pieces${f.times !== 1 ? ` each · ${nr(f.pieces * f.times)} in all` : ''}` : '—'}</b><b data-pwaste>{ok ? `wastage ${wasteText(f.waste)}` : ''}</b></div>
        <div className="faint">{ok ? `${nr(f.full)} full + ${nr(f.cut)} cut${f.parts !== f.cut ? ` (${nr(f.parts)} parts)` : ''} · ${f.buy.toFixed(2)} m² to buy` : what}</div>
      </div>
      {ok && f.thin > 0 && <p className="hint bad" data-pthin><b>{f.thin === 1 ? '1 thin strip along a wall is not counted' : `${nr(f.thin)} thin strips along a wall are not counted`} (under 20 mm).</b> With them: {nr(f.withStrips.pieces)} pieces, wastage {wasteText(f.withStrips.waste)}. Mostly the outline goes a little past the joint: outlined in orange on the plan.</p>}
      <div className="rf-f pcs-f">
        <div className="field">
          <label>Size</label>
          <div className="sfx lst"><input className={'input' + (bad ? ' bad' : '')} data-psize disabled={ro} value={size ?? (W ? pieceSizeText(W) : '')} placeholder="600x600" title="Along its first side × the other, mm (60x60cm and 0.6x1.2m are read too)" onChange={(e) => { setSize(e.target.value); setBad(false); }} onBlur={saveSize} onKeyDown={(e) => { if (e.key === 'Enter') saveSize(); if (e.key === 'Escape') { setSize(null); setBad(false); } }} /><span>mm</span><List name="psize" disabled={ro} items={known.map((x) => [x, ''])} onPick={(x) => { setBad(false); setSize(null); if (x !== (W && pieceSizeText(W))) onCommit([[it.id, 'tls', x]], 'Tile / slab size'); }} /></div>
        </div>
        <Small name="pjoint" label="Joint" unit="mm" value={set!.j} placeholder="0 = none" min={0} max={50} say="The joint is 0 to 50 mm." disabled={ro} onBad={setNo} onSave={(v) => onCommit([[it.id, 'tlj', v]], 'Joint')} title="Between the pieces, 0 to 50 mm. 0 = no joint (stone, hairline)" />
        <div className="field">
          <label>Place</label>
          <select className="input" data-pplace disabled={ro || !inputs.length} value={kind} onChange={(e) => place(e.target.value)}>
            <option value="first">First corner</option>
            <option value="j">Joint in the middle</option>
            <option value="c">Piece in the middle</option>
            {kind === 'hand' && <option value="hand">Placed by hand</option>}
            <option value="move">Move or align on the drawing…</option>
          </select>
        </div>
        <Small name="pangle" label="Angle" unit="°" value={deg || null} placeholder="0" min={-360} max={360} say="The angle is in degrees, for example 45 or -45." disabled={ro || !inputs.length} onBad={setNo} onSave={(v) => { if ((v ?? 0) !== deg) turn(v); }} title="0 = along the sheet" />
        <Small name="pstagger" label="Stagger" unit="%" value={set!.stagger || null} placeholder="0 = straight" min={0} max={99} say="The stagger is 0 to 99 %. 50 = half a piece." list={[['0', 'straight'], ['50', 'half a piece'], ['33', 'a third'], ['25', 'a quarter']]} disabled={ro} onBad={setNo} onSave={(v) => { if ((v || 0) !== set!.stagger) onCommit([[it.id, 'tlg', v || null]], 'Stagger'); }} title="How far each row is shifted from the one before, along the long side of the piece: 50 = half a piece (brick bond), 33 = a third. Pick one or type any percentage" />
        <div className="field">
          <label>Offcuts</label>
          <select className="input" title="Not optimized: each cut takes a new piece. Optimized: an offcut is used again where it fits" data-pcuts disabled={ro} value={set!.opt ? 'fit' : ''} onChange={(e) => onCommit([[it.id, 'tlr', e.target.value || null]], 'Offcuts')}>
            <option value="">Not optimized{ok ? `: ${nr(f.each)}` : ''}</option>
            <option value="fit">Optimized{ok ? `: ${nr(f.opt)}` : ''}</option>
          </select>
        </div>
      </div>
      {no && <p className="hint bad">{no}</p>}
      {bad && <p className="hint bad">Not a size: 10 to 5000 mm a side, for example 600x1200.</p>}
      {W && W.w < 100 && W.h < 100 && <p className="hint">{W.w} × {W.h} mm. For {W.w} × {W.h} cm type {W.w * 10}x{W.h * 10}.</p>}
      {ok && set!.opt && <p className="hint" data-pcutnote>No breakage in it.{f.noTurn > f.opt ? ` Tiles that can’t be turned half round (click planks, veined stone, an arrow on the back): ${nr(f.noTurn)} pieces.` : ''}{f.tight > 0 ? ` ${nr(f.tight)} ${f.tight === 1 ? 'tile leaves' : 'tiles leave'} less than 3 mm between the two cuts for the saw: each is counted as one tile.` : ''}</p>}
      {ok && f.narrow > 0 && <p className="hint bad" data-pnarrow>{nr(f.narrow)} {f.narrow === 1 ? 'cut piece is' : 'cut pieces are'} narrower than {Math.min(set!.size!.w, set!.size!.h) < 300 ? '150 mm or half the tile' : '150 mm'} (counted): moving the tiles may avoid {f.narrow === 1 ? 'it' : 'them'}.</p>}
      {ok && f.short > 0 && <p className="hint bad" data-pshort>{nr(f.short)} {f.short === 1 ? 'piece is' : 'pieces are'} short by 20 mm or less (counted as cut): the layout or the drawing may be wrong.</p>}
      {ok && f.differs !== null && <p className="hint">Counted over {f.area.toFixed(2)} m², the finish is {f.differs.toFixed(2)} m²: a small cut-out left in the m², or something deducted that is not drawn on this sheet.</p>}
      {ok && it.kind === 'area' && !it.rk && it.waste > 0 && <p className="hint">The Waste of {it.waste} % is not in the pieces.</p>}
    </div>
  );
}

/** the list beside a box that also takes typing: a pick counts at once */
function List({ name, items, disabled, onPick }: { name: string; items: string[][]; disabled: boolean; onPick: (v: string) => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      {/* (the box keeps the keyboard: what is half typed in it is not saved on the way to the list) */}
      <button type="button" className="lstb" data-list={name} disabled={disabled} tabIndex={-1} title="Pick from the list" onMouseDown={(e) => e.preventDefault()} onClick={(e) => { const r = e.currentTarget.parentElement!.getBoundingClientRect(); setAt({ x: r.left, y: r.bottom + 2 }); }}><TIcon k="chev" size={10} /></button>
      {at && createPortal(<PopMenu x={at.x} y={at.y} onClose={() => setAt(null)}>{items.map(([v, what, unit]) => <button key={v} type="button" className="mi" data-pick={v} onClick={() => { setAt(null); onPick(v); }}>{v}{unit ? ' ' + unit : ''}{what ? <span className="faint"> {what}</span> : null}</button>)}</PopMenu>, document.body)}
    </>
  );
}

/** a figure with its unit ("2", "2mm", "-45°"); one that cannot be stays in red, and said why */
function Small({ name, label, unit, value, placeholder, title, min, max, say, list, disabled, onSave, onBad }: { list?: [string, string][]; name: string; label: string; unit: string; value: number | null; placeholder: string; title: string; min: number; max: number; say: string; disabled: boolean; onSave: (v: number | null) => void; onBad: (say: string) => void }) {
  const [t, setT] = useState<string | null>(null), [bad, setBad] = useState(false);
  const back = () => { setT(null); setBad(false); onBad(''); };
  const save = () => {
    if (t === null) return;
    const s = t.trim().toLowerCase().replace(',', '.').replace(unit, '').trim(), v = s === '' ? null : Number(s);
    if (v !== null && !(/^-?(\d+\.?\d*|\.\d+)$/.test(s) && v >= min && v <= max)) { setBad(true); onBad(say); return; }
    back();
    if (v !== value) onSave(v);
  };
  return (
    <div className="field" data-num={name} title={title}>
      <label>{label}</label>
      <div className={'sfx' + (list ? ' lst' : '')}><input className={'input num' + (bad ? ' bad' : '')} disabled={disabled} placeholder={placeholder} value={t ?? (value === null ? '' : String(value))} onChange={(e) => { setT(e.target.value); setBad(false); }} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.stopPropagation(); back(); } }} /><span>{unit}</span>{list && <List name={name} disabled={disabled} items={list.map(([v, what]) => [v, what, unit])} onPick={(v) => { back(); if (Number(v) !== value) onSave(Number(v)); }} />}</div>
    </div>
  );
}

/** what the bar under the drawing says while they are placed */
export function LayingText({ model }: { model: QtoModel }) {
  const l = useLaying(), f = l.ti ? floorPieces(model, l.ti, l.live ?? undefined) : null;
  return <><span title="A corner: a full piece starts there. An edge: they run along it, clicked again a quarter turn. Alt while dragging: no sticking">Drag, or click a corner or an edge</span>{f?.state === 'ok' && <b data-laylive> · {nr(f.pieces)} pieces · {nr(f.cut)} cut · {wasteText(f.waste)}</b>}</>;
}
