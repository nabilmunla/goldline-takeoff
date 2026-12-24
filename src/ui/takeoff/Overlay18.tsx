// v0.18 (Feedback 3, D: "how do you suggest we allow the QS to overlay the drawings ... to get the ceiling layout (or
// walls elevations) right when taking a room's quantities?") - the sheet to show over the one open: any sheet of the
// project. It is put in place by two matching points (TakeoffView), drawn over, never changed.
import { useMemo, useState, type RefObject } from 'react';
import type { Box, Pt } from '../../engine/qto/geometry';
import type { OverAlign, QtoModel } from '../../engine/qto/model';
import { sheetLabel } from './Panels';
import { Popover } from './Popover';
import { TIcon } from './ticons';

export function OverlayPicker({ model, cur, on, aligned, onPick, onOff, anchor, onClose }: {
  model: QtoModel;
  cur: { dwg: string; pg: number };
  on: { dwg: string; pg: number } | null;
  /** put in place before for the sheet open */
  aligned: (dwg: string, pg: number) => boolean;
  onPick: (dwg: string, pg: number) => void;
  onOff: () => void;
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const all = useMemo(() => {
    const out: { dwg: string; pg: number; label: string; al: boolean }[] = [];
    for (const d of model.drawings) for (let pg = 0; pg < Math.max(1, d.pages || 1); pg++) {
      // (v0.18.1 Feedback 3, D: "or a region of the same sheet such as the ceiling layout beside the floor plan")
      const self = d.id === cur.dwg && pg === cur.pg;
      out.push({ dwg: d.id, pg, label: self ? 'This sheet — a layout beside the plan (then: A part only)' : sheetLabel(model, d.id, pg), al: aligned(d.id, pg) });
    }
    // (this sheet itself first, those put in place before next, then this drawing's other pages)
    const me = (x: { dwg: string; pg: number }) => Number(x.dwg === cur.dwg && x.pg === cur.pg);
    return out.sort((a, b) => me(b) - me(a) || Number(b.al) - Number(a.al) || Number(b.dwg === cur.dwg) - Number(a.dwg === cur.dwg) || a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [model, cur.dwg, cur.pg]);
  const f = q.trim().toLowerCase();
  const list = all.filter((x) => !f || x.label.toLowerCase().includes(f)).slice(0, 80);
  return (
    <Popover anchor={anchor} open onClose={onClose} align="end" width={300} className="menu24 ovr-menu"><div data-overmenu>
      <div className="mh">Show over this sheet</div>
      <input className="input sm" autoFocus placeholder="Find a sheet" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="ovr-list">
        {list.map((x) => (
          <button key={x.dwg + '#' + x.pg} className={'mi' + (on && on.dwg === x.dwg && on.pg === x.pg ? ' on' : '')} data-oversheet={x.label} onClick={() => onPick(x.dwg, x.pg)}>
            <span className="lb">{x.label}</span>{x.al && <span className="kb" title="Put in place before for this sheet">in place</span>}
          </button>
        ))}
        {!list.length && <div className="faint" style={{ padding: 8 }}>{all.length ? 'No sheet by that name.' : 'No other sheet in this project yet.'}</div>}
      </div>
      {on && <button className="mi" data-overnone onClick={onOff}><span className="lb">Remove the overlay</span></button>}
      <div className="faint ovr-foot">Then two clicks on each sheet put it in place. Only a picture to draw over: neither PDF changes.</div>
    </div></Popover>
  );
}

const OVR_TINTS = ['#e8590c', '#1971c2', '#2f9e44', '#c2255c', '#495057'];
const CHECK_TEXT = ['Check 1 of 2 · On THIS sheet: click a third point you can find on both, away from the first two', 'Check 2 of 2 · On the overlaid sheet: click the same point'];
const ALIGN_TEXT = ['1 of 4 · On THIS sheet: click a point you can find on both (a wall corner)', '2 of 4 · On the ORANGE sheet: click the same point', '3 of 4 · On THIS sheet: a second point, far from the first', '4 of 4 · On the ORANGE sheet: that second point'];

interface Ovr { alpha: number; show: boolean }
type Align = { pts: Pt[]; check?: boolean };
/** the overlay's own bar over the drawing: which sheet, how strong, its colour, put in place / checked / cropped / locked (v0.18) */
export function OverlayBar({ label, ovr, info, placed, loaded, readOnly, align, cropping, onOvr, onAlign, onCropping, onPut, onOff }: {
  label: string; ovr: Ovr; info: OverAlign | null; placed: boolean; loaded: boolean; readOnly: boolean; align: Align | null; cropping: boolean;
  onOvr: (x: Partial<Ovr>) => void; onAlign: (x: Align | null) => void; onCropping: () => void; onPut: (patch: { lk?: boolean; cr?: Box | null; tn?: string }, label: string) => void; onOff: () => void;
}) {
  const color = info?.tn || OVR_TINTS[0], lk = !!info?.lk;
  return (
    <div className={'qto-banner over' + (align ? ' aligning' : '')} data-overbar>
      <TIcon k="overlay" />
      {align ? (
        <>
          <span className="bt" data-alignstep={align.pts.length}><b>{align.check ? 'Checking the fit' : 'Putting it in place'}</b> — {(align.check ? CHECK_TEXT : ALIGN_TEXT)[align.pts.length] ?? ''} <span className="faint">(Backspace: the last point again · Esc: stop)</span></span>
          <button className="btn sm" onClick={() => onAlign(null)}>Stop</button>
        </>
      ) : (
        <>
          <span className="bt"><b style={{ color }}>{label}</b> over this sheet{placed ? (info?.cr ? ' · a part of it' : '') : ' — not put in place yet'}{!loaded ? ' · opening…' : ''}{lk ? ' · locked' : ''}</span>
          <label className="ovr-alpha" title="How strong the overlaid sheet shows"><input type="range" min={10} max={100} step={5} value={Math.round(ovr.alpha * 100)} data-overalpha onChange={(e) => onOvr({ alpha: Number(e.target.value) / 100 })} /></label>
          <span className="ovr-tints" title="Its colour">
            {OVR_TINTS.map((c) => <button key={c} className={'tint' + (color === c ? ' on' : '')} data-overtint={c} style={{ background: c }} disabled={readOnly || !placed} onClick={() => onPut({ tn: c === OVR_TINTS[0] ? '' : c }, 'Overlay colour')} />)}
          </span>
          <button className={'btn sm' + (ovr.show ? '' : ' on')} data-overshow onClick={() => onOvr({ show: !ovr.show })}>{ovr.show ? 'Hide' : 'Show'}</button>
          {placed && <button className="btn sm" data-overcheck disabled={lk} onClick={() => onAlign({ pts: [], check: true })} title="Click a third point on this sheet and the same one on the overlaid sheet: how far off it is, in mm">Check fit</button>}
          <button className="btn sm" data-overalign disabled={lk} onClick={() => onAlign({ pts: [] })} title="Click a point on this sheet and the same point on the overlaid sheet, twice">{placed ? 'Align again' : 'Put in place'}</button>
          {placed && (info?.cr
            ? <button className="btn sm" data-overcrop disabled={lk} onClick={() => onPut({ cr: null }, 'Overlay: all of it')} title="Show all of the overlaid sheet again">Show all</button>
            : <button className={'btn sm' + (cropping ? ' on' : '')} data-overcrop disabled={lk || readOnly} onClick={onCropping} title="Only a part of it (the ceiling layout beside the plan): draw a rectangle around that part, where it shows now">Crop</button>)}
          {placed && !readOnly && <button className={'btn sm' + (lk ? ' on' : '')} data-overlock onClick={() => onPut({ lk: !lk }, lk ? 'Overlay unlocked' : 'Overlay locked')} title={lk ? 'Locked: its place can\'t be changed by mistake - click to unlock' : 'Lock its place (for the team): Align again / a part only are off'}>{lk ? '🔒 Locked' : 'Lock'}</button>}
          <button className="btn sm" data-overoff onClick={onOff}>Remove</button>
        </>
      )}
    </div>
  );
}
