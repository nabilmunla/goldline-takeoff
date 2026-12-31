// Dialogs of v0.15: duplicate a take-off, beam types, the door schedule (typed, imported, re-imported),
// and the picker that opens on the drawing when a door (D) or another opening (O) is put on a wall.
import { activeWin } from '../popout';
import { DOOR_COUNTER_NAME } from '../../engine/qto/doorcount';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Op } from '../../engine/types';
import { doorTagKey, tagBase, type QtoModel, type TItem, type DoorRow, type BeamType } from '../../engine/qto/model';
import { applyDoorPlanOps, beamTypeOps, memberTypeOps, deleteDoorOps, doorRowsOps, planDoorImport, renameDoorOps, setSegTagsOps, shapeOverrideOps, type DoorField, type DoorIn, type DoorPlan } from '../../engine/qto/ops';
import { colsForOff, doorColsFor, doorModeOf, doorSheet, doorSheetsIn, guessDoorsAt, markRows, oddSize, rowsInWords, sizeOf, startDoorsAt, type DoorCols, type SizeMode } from '../../engine/qto/doorsched';
import { readXlsx, type XWorkbook } from '../../engine/xlsx';
import { isThk, applyBeamPlanOps, beamColsFor, beamSheet, beamSheetsIn, guessBeamsAt, nextTypeName, planBeamImport, memberScheduleRows, startBeamsAt, MEMBER_PRE, type BeamCols, type BeamField, type BeamIn, type MemberCat } from '../../engine/qto/beamsched';
import { firstSheet } from '../../engine/qto/schedsheets';
import { excelName } from './finexport';
import { SchedActions, SchedPanel, SizesPicker, type PickField } from './SchedImport';
import { writeXlsx } from '../../engine/xlsxwrite';
import { doorLinks, noSizeWords, subframeWhy, type DoorMeasure } from '../../engine/qto/doorsum';
import { doorsWithoutSubframeSize, hasSubframe, subframeOf, subframeOps, subframeTotal, type SubframeSet } from '../../engine/qto/subframe';
import { DoorLinkDialog } from './Doors24';
import { q as fq, useQtoFmt } from './numfmt';
import { typeInstances, groupOverrideOps, underHeads } from '../../engine/qto/structsum';
import { HeadsFilter } from './StructSummary';
import { byTag, tagKey, type Found, type TagMode } from '../../engine/qto/autocount';
import { gt } from '../api';
import { writeExport } from './exported';
import { parseNum } from '../format';
import { Modal } from './Dialogs';
import { TIcon } from './ticons';
import { namedAfter, tagName, takesMarks } from './tagtarget';
import { ColorButton } from './ColorPicker';
import { openSizeText, type OpenSize } from './openplace';

/** metres shown as millimetres (door and beam sizes are written in mm on drawings) */
export const mmOf = (v: number | null | undefined) => (v ? String(Math.round(v * 1000 * 10) / 10) : '');
/** a sill as typed (m): empty or 0 = from the floor; undefined: no size */
export const sillIn = (s: string): number | undefined => (/^\s*0*(\.0*)?\s*(mm|cm|m)?\s*$/i.test(s) ? 0 : sizeIn(s) ?? undefined);
const sizeIn = (s: string): number | null | undefined => {
  const t = s.trim();
  if (!t) return null;
  const v = sizeOf(t);
  return v === null ? undefined : v;
};

// ---------------------------------------------------------------------
export function DuplicateDialog({ item, links, shapes, lines, onClose, onDo }: { item: TItem; links: number; shapes: number; /** v0.30 a finish: the take-off whose lines it is on */ lines?: string; onClose: () => void; onDo: (o: { links: boolean; shapes: boolean }) => void }) {
  const [withLinks, setWithLinks] = useState(links > 0);
  // (a finish stays on its lines unless unticked)
  const [withShapes, setWithShapes] = useState(!!lines);
  return (
    <Modal title={`Duplicate “${item.name}”`} onClose={onClose} sub={<>The copy goes right below it as <b>{item.name} (copy)</b>, with the same settings (height, thickness, openings, lintels, display).</>}>
      <label className="check tp" style={{ marginBottom: 8 }}>
        <input type="checkbox" checked={withLinks} disabled={!links} onChange={(e) => setWithLinks(e.target.checked)} autoFocus />
        With its linked BOQ item{links === 1 ? '' : 's'} {links ? <span className="faint">({links} line{links > 1 ? 's' : ''}; the copy's quantity adds to the same line{links > 1 ? 's' : ''})</span> : <span className="faint">(not linked)</span>}
      </label>
      <label className="check tp">
        <input type="checkbox" checked={withShapes} disabled={!lines && !shapes} onChange={(e) => setWithShapes(e.target.checked)} />
        {lines ? `On the same lines (${lines})` : <>With its shapes {shapes ? <span className="faint">({shapes}, on the same sheets in the same places — usually you measure the copy afresh)</span> : <span className="faint">(none yet)</span>}</>}
      </label>
      {withLinks && withShapes && <div className="warnbox" style={{ marginTop: 10 }}><TIcon k="warn" /><div>Both ticked: the same shapes count <b>twice</b> on the same BOQ line{links > 1 ? 's' : ''} until you move or change them.</div></div>}
      <div className="actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={() => onDo({ links: withLinks, shapes: withShapes })}><TIcon k="copy" /> Duplicate</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------
const BEAM_COLORS = ['#364fc7', '#c2255c', '#2b8a3e', '#e67700', '#5f3dc4', '#0b7285', '#a61e4d', '#5c940d', '#d9480f', '#1864ab'];

/** v0.17 the schedules (doors, beams, columns, shear walls): one tool bar button, a tab each */
export type SchedTab = 'doors' | MemberCat;
export const SCHED_LABEL: Record<SchedTab, string> = { doors: 'Doors', beam: 'Beams', col: 'Columns', wall: 'Core walls', swall: 'Shear walls', ftg: 'Footings', rwall: 'Retaining walls', stair: 'Stairs' };
export function SchedTabs({ tab, onTab }: { tab: SchedTab; onTab?: (t: SchedTab) => void }) {
  if (!onTab) return null;
  return (
    <label className="sched-tabs">Schedule
      <select className="input sm" data-schedtabs value={tab} onChange={(e) => onTab(e.target.value as SchedTab)}>
        {(['doors', 'beam', 'col', 'swall', 'wall', 'rwall', 'ftg', 'stair'] as SchedTab[]).map((t) => <option key={t} value={t}>{SCHED_LABEL[t]}{t === 'swall' ? ' (counted)' : t === 'wall' ? ' (drawn)' : ''}</option>)}
      </select>
    </label>
  );
}
const MEMBER_NOUN: Record<MemberCat, string> = { beam: 'beam', col: 'column', wall: 'core wall', swall: 'shear wall', ftg: 'footing', rwall: 'retaining wall', stair: 'stair' };
/** v0.18.1 a schedule's size columns (mm), in order */
type SizeF = 'w' | 'd' | 't' | 'tr' | 'ri';
const SIZE_COLS: Record<MemberCat, [SizeF, string][]> = {
  beam: [['w', 'Width'], ['d', 'Depth']], col: [['w', 'Width / Ø'], ['d', 'Depth']], wall: [['w', 'Thickness']], rwall: [['w', 'Thickness']],
  swall: [['w', 'Length'], ['d', 'Thickness']], ftg: [['w', 'Length'], ['d', 'Width'], ['t', 'Depth']],
  stair: [['tr', 'Tread'], ['ri', 'Riser'], ['w', 'Flight width'], ['d', 'Waist'], ['t', 'Landing']],
};
/** the types of one schedule as the model has them */
export const typesOf = (model: QtoModel, cat: MemberCat): BeamType[] => (cat === 'beam' ? model.beamTypes : cat === 'col' ? model.colTypes : cat === 'swall' ? model.swTypes : cat === 'ftg' ? model.ftgTypes : cat === 'rwall' ? model.rwTypes : cat === 'stair' ? model.stairTypes : model.wallTypes);

/** beam / column / shear wall types: sizes, steel ratio, colour; import / update from Excel, export; marks on the drawing */
export function BeamTypesDialog({ model, readOnly, onCommit, onClose, onAutoTag, toast, cat = 'beam', onTab }: {
  model: QtoModel; readOnly: boolean; onCommit: (ops: Op[], label: string) => boolean; onClose: () => void;

  /** v0.16.6 the marks on the open sheet tag the beam segments they sit by (null: no sheet / no beams on it) */
  onAutoTag?: (() => void) | null;
  toast: (t: ReactNode) => void;
  /** v0.17 which schedule (beams, columns, shear walls) and the tabs to the others */
  cat?: MemberCat;
  onTab?: (t: SchedTab) => void;
}) {
  const [imp, setImp] = useState<BeamFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const types = typesOf(model, cat);
  const pre = MEMBER_PRE[cat];
  const noun = MEMBER_NOUN[cat];
  const used = useMemo(() => {
    const n = new Map<string, number>();
    for (const s of model.shapes) {
      for (const t0 of s.sg ?? []) { const t = tagBase(t0); if (t && t.startsWith(pre + ':')) n.set(t, (n.get(t) ?? 0) + 1); }
      if ((cat === 'col' || cat === 'swall' || cat === 'ftg' || cat === 'stair') && s.mt && s.mt.startsWith(pre + ':')) n.set(s.mt, (n.get(s.mt) ?? 0) + s.m);
    }
    for (const it of model.items) if (it.bt && it.bt.startsWith(pre + ':')) n.set(it.bt, (n.get(it.bt) ?? 0) + 1);
    return n;
  }, [model, cat]);
  const [sure, setSure] = useState<string | null>(null);
  /** v0.18 the type whose instances are shown under it */
  const [openT, setOpenT] = useState<string | null>(null);
  const [heads, setHeads] = useState<string[]>([]);
  const save = (id: string, f: 'name' | 'w' | 'd' | 'r' | 'color' | 'round' | 't' | 'tr' | 'ri', v: string | number | boolean | null) => onCommit([[id, f, v]], SCHED_LABEL[cat].replace(/s$/, '') + ' type');
  // a type removed: what was tagged with it goes to the take-off's default type, as the button says (the
  // tags were left pointing at the removed type: no volume, formwork or steel, "(type removed)" in the
  // totals); a take-off whose default it was has none
  const removeOps = (id: string): Op[] => {
    const ops: Op[] = [[id, 'del', true]];
    for (const s of model.shapes) {
      const idx = (s.sg ?? []).flatMap((t, i) => (tagBase(t) === id ? [i] : []));
      if (idx.length) ops.push(...setSegTagsOps(s, idx, null));
      if (s.mt === id) ops.push([s.id, 'mt', null]);
    }
    for (const it of model.items) if (it.bt === id) ops.push([it.id, 'bt', null]);
    return ops;
  };
  const add = () => {
    const first = cat === 'beam' ? 'B' : cat === 'col' ? 'C' : cat === 'ftg' ? 'F' : cat === 'swall' ? 'SW' : cat === 'rwall' ? 'RW' : cat === 'stair' ? 'ST' : 'CW';
    const t = cat === 'beam' ? { w: 0.3, d: 0.6 } : cat === 'col' ? { w: 0.4, d: 0.4 } : cat === 'swall' ? { w: 2, d: 0.25 } : cat === 'ftg' ? { w: 1.5, d: 1.5, t: 0.5 }
      : cat === 'stair' ? { tr: 0.28, ri: 0.18, w: 1.4, d: 0.25, t: 0.25 } : cat === 'rwall' ? { w: 0.3, d: null } : { w: 0.25, d: null };
    const name = nextTypeName(types, first), n = Number(name.slice(first.length));
    onCommit(memberTypeOps(pre, { name, ...t, r: null, color: BEAM_COLORS[(n - 1) % BEAM_COLORS.length] }).ops, 'New ' + noun + ' type');
  };
  // v0.16.6 the schedule from Excel (as the door schedule's)
  const pick = async () => {
    const files = await gt().pickFiles({ title: `Choose the ${noun} schedule (Excel)` });
    if (!files.length) return;
    setBusy(true); setErr(null);
    try {
      const raw = await gt().fs.readFrom(files[0], 0, 256 * 1024 * 1024);
      if (!raw) throw new Error('Could not read the file.');
      const wb = readXlsx(raw.data);
      const found = beamSheetsIn(wb, cat);
      // (v0.17 review: not found by itself - the columns are chosen by hand)
      const sheet = found[0]?.plan.sheet ?? firstSheet(wb, cat);
      if (!sheet) throw new Error('This file has no sheet to read.');
      setImp({ file: files[0], wb, sheet, start: found[0]?.plan ?? startBeamsAt(wb, sheet, cat), fits: found.filter((x) => x.fit >= 0).map((x) => x.plan.sheet),
        note: found.length ? '' : `No ${noun} schedule was recognised: choose the sheet, the headings row and the columns.` });
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  // v0.17 the schedule to Excel
  const exportIt = async () => {
    const p = await gt().saveFile({ title: `Export the ${noun} schedule`, name: excelName((model.name ? model.name + ' - ' : '') + SCHED_LABEL[cat].toLowerCase() + ' schedule'), filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }] });
    if (!p) return;
    await writeExport(toast, p, () => writeXlsx([{ name: SCHED_LABEL[cat], rows: memberScheduleRows(types, cat) }]));
  };
  if (imp) return <BeamImport model={model} cat={cat} imp={imp} onBack={() => setImp(null)} onCommit={(ops, label, msg) => { if (!onCommit(ops, label)) return; toast(msg); setImp(null); }} />;
  const f = q.trim().toLowerCase();
  const rows = types.filter((t) => !f || t.name.toLowerCase().includes(f));
  const sub = cat === 'beam'
    ? 'Each beam segment tagged with a type takes its size and steel from here (tag them in the take-off\'s segment list, or from the marks on the drawing). Depth is the full depth — the slab thickness set on the take-off comes off it (not for upstands).'
    : cat === 'col'
      ? 'Each column counted takes its section and steel from its type: concrete = section × the take-off\'s height, formwork = perimeter × height. Round columns: the width is the diameter.'
      : cat === 'swall' ? 'Each shear wall counted takes its length, thickness and steel from its type: concrete = length × thickness × the take-off\'s height (less the slab), formwork all round.'
      : cat === 'rwall' ? 'Each retaining wall segment takes its thickness and steel from its type: concrete = length × the take-off\'s height × thickness, formwork both faces; waterproofing as set on the take-off.'
      : cat === 'stair' ? 'Each flight and landing drawn takes its sizes from its type (its own, else the take-off\'s): steps = the flight\'s area ÷ (width × tread); concrete = steps + waist + landings; steel by ratio.'
      : cat === 'ftg' ? 'Each footing counted takes its length, width, depth and steel from its type: concrete = L × W × D, formwork = its four sides. Irregular footings and rafts: draw them (Structure ▾ › Raft).'
      : 'Each core wall segment takes its thickness and steel from its type: concrete = length × the take-off\'s height × thickness, formwork both faces; openings on it come off.';
  return (
    <Modal wide title={SCHED_LABEL[cat].replace(/s$/, '') + ' schedule'} onClose={onClose} sub={sub}>
      <SchedTabs tab={cat} onTab={onTab} />
      <div className="dsched-bar">
        <input className="input sm" placeholder={'Find a ' + noun} value={q} onChange={(e) => setQ(e.target.value)} />
        {/* v0.18.1 (Feedback 3, 7: "it can be filtered and/or grouped by headings and subheadings") where a type is used: under these headings */}
        <HeadsFilter model={model} heads={heads} onChange={setHeads} />
        <div className="grow" />
        {!readOnly && onAutoTag !== undefined && (
          <button className="btn sm" data-beamautotag disabled={!onAutoTag || !types.length} onClick={() => onAutoTag?.()} title={!types.length ? 'Add the types first' : !onAutoTag ? `Open a sheet with ${noun}s measured on it` : `Find the ${noun} marks on the open sheet: each tags the ${noun} it sits by - shown first, kept when you say`}>
            <TIcon k="auto" /> Tag {noun}s from their marks
          </button>
        )}

        {types.length > 0 && <button className="btn sm" data-schedexport onClick={exportIt}><TIcon k="excel" /> Export…</button>}
        {!readOnly && <button className="btn sm" data-beamimport disabled={busy} onClick={pick}><TIcon k="excel" /> {types.length ? 'Update from Excel…' : 'Import from Excel…'}</button>}
      </div>
      {err && <div className="warnbox" style={{ margin: '8px 0' }}><TIcon k="warn" /><div>{err}</div></div>}
      <table className="qtbl">
        <thead><tr><th>Name</th>{cat === 'col' && <th>Shape</th>}{SIZE_COLS[cat].map(([k, l]) => <th key={k} className="r">{l} mm</th>)}<th className="r">Steel kg/m³</th><th>Colour</th><th className="r" title="Tagged with it (and take-offs with it as their type)">Used</th><th /></tr></thead>
        <tbody>
          {rows.map((t) => (<Fragment key={t.id}>
            <tr data-typerow={t.name}>
              <td><span className="tyname"><button className={'btn icon ghost sm tychev' + (openT === t.id ? ' on' : '')} data-typeopen disabled={!used.get(t.id)} title={used.get(t.id) ? 'Where it is used, take-off by take-off: give a group figures of its own' : 'Not used yet'} onClick={() => setOpenT(openT === t.id ? null : t.id)}>{openT === t.id ? '▾' : '▸'}</button><Cell value={t.name} disabled={readOnly} onSave={(v) => { if (!v.trim()) return false; save(t.id, 'name', v.trim()); }} /></span></td>
              {cat === 'col' && (
                <td>
                  <select className="input sm" disabled={readOnly} value={t.round ? 'round' : 'rect'} onChange={(e) => { const r = e.target.value === 'round'; onCommit([[t.id, 'round', r ? true : null], ...(r ? [] : t.d ? [] : [[t.id, 'd', t.w] as Op])], 'Column type'); }}>
                    <option value="rect">Rectangular</option>
                    <option value="round">Round</option>
                  </select>
                </td>
              )}
              {SIZE_COLS[cat].map(([k]) => (
                <td key={k} className="r">{cat === 'col' && k === 'd' && t.round ? <span className="faint">—</span> : <Cell num value={mmOf((t[k] as number | null | undefined) ?? null)} disabled={readOnly} onSave={(v) => { const x = sizeIn(v); if (x === undefined) return false; return save(t.id, k, x); }} />}</td>
              ))}
              <td className="r"><Cell num value={t.r === null ? '' : String(t.r)} placeholder="—" disabled={readOnly} onSave={(v) => { const x = parseNum(v); if (x === undefined || (x !== null && x < 0)) return false; return save(t.id, 'r', x); }} /></td>
              <td>
                <ColorButton className="swbtn sm" value={t.color} disabled={readOnly} title="Colour of this type on the drawing" onPick={(c) => save(t.id, 'color', c)} />
              </td>
              <td className="r num faint">{used.get(t.id) ?? ''}</td>
              <td>
                {!readOnly && (sure === t.id
                  ? <button className="btn sm danger" onClick={() => { onCommit(removeOps(t.id), 'Removed ' + noun + ' type'); setSure(null); }}>Remove{used.get(t.id) ? ` (${used.get(t.id)} use${used.get(t.id)! > 1 ? 's' : ''} go to the default)` : ''}</button>
                  : <button className="btn icon ghost sm" title="Remove this type" onClick={() => setSure(t.id)}><TIcon k="x" /></button>)}
              </td>
            </tr>
            {openT === t.id && <TypeInstances model={model} cat={cat} t={t} readOnly={readOnly} onCommit={onCommit} heads={heads} />}
          </Fragment>))}
          {types.length === 0 && <tr><td colSpan={8} className="hint">No {noun} types yet — add them, or import the {noun} schedule from Excel.</td></tr>}
        </tbody>
      </table>
      <div className="actions">
        {!readOnly && <button className="btn" onClick={add}><TIcon k="plus" /> Add a type</button>}
        <div className="grow" />
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

/** v0.18 (Feedback 3, 7) a type's instances, take-off by take-off (under its headings): each group can be given a
 *  steel ratio of its own (all its elements of this type), or put back to the type's */
function TypeInstances({ model, cat, t, readOnly, onCommit, heads }: { model: QtoModel; cat: MemberCat; t: BeamType; readOnly: boolean; onCommit: (ops: Op[], label: string) => void; heads: string[] }) {
  const all = useMemo(() => typeInstances(model, cat, t.id), [model, cat, t.id]);
  // (v0.18.1 the schedule's heading filter: a heading takes everything under it)
  const groups = all.filter((g) => underHeads(model, g.par, heads));
  const line = cat === 'beam' || isThk(cat);
  // (the sizes a group can have of its own: the schedule's, in mm - a stair's are its type's only)
  const dims: ['w' | 'd' | 't', string][] = cat === 'stair' ? [] : isThk(cat) ? [['w', 'Thickness']] : cat === 'ftg' ? [['w', 'L'], ['d', 'W'], ['t', 'D']] : cat === 'swall' ? [['w', 'L'], ['d', 'T']] : [['w', 'W'], ['d', 'D']];
  const val = (v: number | null | 'mixed', mm: boolean) => (v === 'mixed' || v === null ? '' : mm ? String(Math.round(v * 1000)) : String(v));
  const ph = (v: number | null | 'mixed', def: number | null | undefined, mm: boolean) => (v === 'mixed' ? 'varies' : def == null ? '—' : mm ? String(Math.round(def * 1000)) : String(def));
  const def = { w: t.w, d: t.d, t: t.t ?? null };
  return (
    <tr className="tyinst" data-typeinst={t.name}>
      <td colSpan={11}>
        <div className="tyinst-box">
          <div className="faint">Used in — each takes {t.name}’s figures unless it has its own. Typed on a line here: for all of that take-off’s {line ? 'segments' : 'elements'} of {t.name}; one element: pick it on the drawing (its box is on the right).</div>
          {groups.map((g) => (
            <div key={g.ti} className="tyinst-row" data-instgroup={g.label}>
              <span className="lb">{g.label}</span>
              <span className="num">{line ? g.n.toFixed(2) + ' m' : g.n + ' nr'}</span>
              <span className={g.own ? 'autotag off' : 'faint'}>{g.own ? `${g.own} with own figures` : 'as the type'}</span>
              <span className="grow" />
              {dims.map(([k, l]) => (
                <span key={k} className="tyinst-f"><span className="faint">{l}</span><span className="tyinst-in" data-instdim={k}><Cell num value={val(g[('x' + k) as 'xw'], true)} placeholder={ph(g[('x' + k) as 'xw'], def[k], true)} disabled={readOnly} onSave={(v) => { const x = sizeIn(v); if (x === undefined) return false; onCommit(groupOverrideOps(cat, g, { [k]: x }), t.name + ' in ' + g.label + ': ' + l); }} /></span></span>
              ))}
              {dims.length > 0 && <span className="faint">mm</span>}
              <span className="faint">Steel</span>
              <span className="tyinst-in" data-instdim="r"><Cell num value={val(g.xr, false)} placeholder={ph(g.xr, t.r, false)} disabled={readOnly} onSave={(v) => { const x = parseNum(v); if (x === undefined || (x !== null && x < 0)) return false; onCommit(groupOverrideOps(cat, g, { r: x }), 'Steel ratio of ' + t.name + ' in ' + g.label); }} /></span>
              <span className="faint">kg/m³</span>
              {!readOnly && g.own > 0 && <button className="linkbtn" data-instreset onClick={() => onCommit([...groupOverrideOps(cat, g, { w: null, d: null, t: null, r: null }), ...(line ? [] : shapeOverrideOps(g.shapes, { xh: null, xn: null }))], t.name + ' in ' + g.label + ' back to the type')}>Back to the type</button>}
            </div>
          ))}
          {!groups.length && <div className="faint">{all.length ? 'None under the headings picked.' : 'Only as a take-off’s default type so far: nothing drawn with it.'}</div>}
        </div>
      </td>
    </tr>
  );
}

/** the figures each schedule asks for, in the answer chosen (two or three columns / one column) */
function memberFields(cat: MemberCat, mode: SizeMode, all: BeamCols, allRound: boolean): { fields: PickField[]; ask?: { question: string; two: string; one: string } } {
  const need = (k: string, label: string): PickField => ({ k, label, need: true });
  const can = (k: string, label: string): PickField => ({ k, label });
  const mark = need('mark', 'Mark'), steel = can('r', 'Steel kg/m³');
  if (isThk(cat)) return { fields: [mark, need(all.w === undefined && all.sz !== undefined ? 'sz' : 'w', 'Thickness'), steel] };
  if (cat === 'stair') {
    const one = all.sz !== undefined;
    return { fields: [mark, ...(one ? [need('sz', 'Tread × riser')] : []), one ? can('tr', 'Tread') : need('tr', 'Tread'), one ? can('ri', 'Riser') : need('ri', 'Riser'),
      can('w', 'Flight width'), can('d', 'Waist'), can('t', 'Landing thickness'), steel] };
  }
  const two = cat === 'ftg' ? [need('w', 'Length'), need('d', 'Width'), need('t', 'Depth')]
    : cat === 'swall' ? [need('w', 'Length'), need('d', 'Thickness')]
    : cat === 'col' ? [need('w', 'Width or Ø'), allRound ? can('d', 'Depth') : need('d', 'Depth')]
    : [need('w', 'Width'), need('d', 'Depth')];
  const label = cat === 'ftg' ? 'Length × width × depth' : cat === 'swall' ? 'Length × thickness' : cat === 'col' ? 'Width × depth, or Ø' : 'Width × depth';
  const ex = cat === 'ftg' ? '1500 × 1500 × 500' : cat === 'swall' ? '3000 × 250' : cat === 'col' ? '400 × 600, or Ø500' : '300 × 600';
  return {
    fields: [mark, ...(mode === 'two' ? two : [need('sz', label)]), steel],
    ask: { question: (cat === 'ftg' ? 'Length, width and depth' : cat === 'swall' ? 'Length and thickness' : 'Width and depth') + ' are in:', two: cat === 'ftg' ? 'three columns' : 'two columns', one: `one column (${ex})` },
  };
}

/** a sheet as it is read: its headings row, its columns and where the sizes are */
interface Look<C> { header: number; all: C; mode: SizeMode }
interface BeamFile { file: string; wb: XWorkbook; /** the sheet shown first */ sheet: string; start: Look<BeamCols>; /** the sheets that can be read as this schedule */ fits: string[]; note: string }
/** v0.16.6 a schedule from Excel: what is new, what changed (tick what to take); nothing changes until asked */
function BeamImport({ model, imp, onBack, onCommit, cat }: { model: QtoModel; imp: BeamFile; onBack: () => void; onCommit: (ops: Op[], label: string, msg: ReactNode) => void; cat: MemberCat }) {
  const [sheet, setSheet] = useState(imp.sheet);
  // (each sheet looked at, as it was left: headings and columns of one say nothing about another's)
  const [looks, setLooks] = useState<ReadonlyMap<string, Look<BeamCols>>>(new Map([[imp.sheet, imp.start]]));
  const { header, all, mode } = looks.get(sheet)!;
  const cols = useMemo(() => beamColsFor(cat, mode, all), [cat, mode, all]);
  const { rows, off } = useMemo<{ rows: BeamIn[]; off: number[] }>(() => { try { return beamSheet(imp.wb, { sheet, header, cols }, cat); } catch { return { rows: [], off: [] }; } }, [imp.wb, sheet, header, cols, cat]);
  const marked = useMemo(() => (cols.mark === undefined ? 0 : markRows(imp.wb, sheet, header, cols.mark)), [imp.wb, sheet, header, cols.mark]);
  const types = typesOf(model, cat);
  // (0.24.0 a mark with several sizes: the one picked for it, or a row per size)
  const [picks, setPicks] = useState<ReadonlyMap<string, string>>(new Map());
  const plan = useMemo(() => planBeamImport({ beamTypes: types }, rows, cat, picks), [types, rows, cat, picks]);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const added = plan.rows.filter((r) => r.k === 'new');
  const changed = plan.rows.filter((r) => r.k === 'changed');
  const same = plan.rows.filter((r) => r.k === 'same').length;
  const noun = MEMBER_NOUN[cat];
  const setLook = (s: string, l: Look<BeamCols>) => setLooks((m) => new Map(m).set(s, l));
  const look = (s: string, h?: number) => { setLook(s, h !== undefined ? { header: h, ...guessBeamsAt(imp.wb, s, h, cat) } : looks.get(s) ?? startBeamsAt(imp.wb, s, cat)); setSheet(s); };
  const pickCol = (k: string, c: number | null) => { const n: Record<string, number | undefined> = { ...all, [k]: c ?? undefined }; if (c === null) delete n[k]; setLook(sheet, { header, mode, all: n as BeamCols }); };
  const { fields, ask } = memberFields(cat, mode, all, rows.length > 0 && rows.every((r) => r.round));
  const lacking = fields.find((f) => f.need && cols[f.k as keyof BeamCols] === undefined);
  const reason = lacking ? lacking.label + ' is not chosen' : rows.length ? '' : `No ${noun}s read with these columns`;
  const toggle = (k: string) => setSkip((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const FL: Record<BeamField, string> = { w: isThk(cat) ? 'Thickness' : cat === 'swall' || cat === 'ftg' ? 'Length' : cat === 'stair' ? 'Flight width' : 'Width', d: cat === 'swall' ? 'Thickness' : cat === 'ftg' ? 'Width' : cat === 'stair' ? 'Waist' : 'Depth', r: 'Steel kg/m³', round: 'Round', t: cat === 'stair' ? 'Landing' : 'Depth', tr: 'Tread', ri: 'Riser' };
  const show = (f: BeamField, v: number | boolean | null) => (v === null ? '—' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : f === 'r' ? String(v) : mmOf(v));
  const size = (r: BeamIn) => (r.round ? 'Ø' + mmOf(r.w) : cat === 'stair' ? `${mmOf(r.tr ?? null)} / ${mmOf(r.ri ?? null)}, ${mmOf(r.w)} wide` : isThk(cat) ? mmOf(r.w) + ' thick' : mmOf(r.w) + ' × ' + mmOf(r.d) + (cat === 'ftg' ? ' × ' + mmOf(r.t ?? null) : ''));
  const apply = () => {
    const take = new Map<string, Set<BeamField> | true>();
    for (const r of plan.rows) {
      if (skip.has(r.key)) continue;
      if (r.k === 'changed') { const fs = new Set(r.ch.map((c) => c[0]).filter((f) => !skip.has(r.key + '|' + f))); if (fs.size) take.set(r.key, fs); }
      else if (r.k === 'new') take.set(r.key, true);
    }
    const res = applyBeamPlanOps(plan, take, BEAM_COLORS, types.length, cat);
    if (!res.ops.length) { onBack(); return; }
    onCommit(res.ops, SCHED_LABEL[cat].replace(/s$/, '') + ' schedule from Excel', <span>{SCHED_LABEL[cat].replace(/s$/, '')} schedule from <b>{imp.file.split(/[\\/]/).pop()}</b>: {res.added} added, {res.updated} changed.</span>);
  };
  return (
    <Modal wide title={SCHED_LABEL[cat].replace(/s$/, '') + ' schedule from Excel'} onClose={onBack} sub={<>Types are matched by mark (B-1 = B1). Nothing changes until you press <b>Import</b>.</>}>
      {imp.note && <div className="warnbox" style={{ margin: '0 0 10px' }}><TIcon k="warn" /><div>{imp.note}</div></div>}
      <SchedPanel wb={imp.wb} file={imp.file.split(/[\\/]/).pop()!} noun={SCHED_LABEL[cat]} sheet={sheet} header={header} fits={imp.fits} onLook={look} rowCount={marked} markCol={cols.mark}
        ask={ask} mode={mode} onMode={(m) => setLook(sheet, { header, all, mode: m })} fields={fields} cols={cols} onCol={pickCol} />
      {off.length > 0 && <div className="warnbox spanel-off" data-off={off.length}><TIcon k="warn" /><div><b>{off.length} row{off.length === 1 ? ' does' : 's do'} not line up with the headings</b> and {off.length === 1 ? 'is' : 'are'} left out: {rowsInWords(off)}. To read {off.length === 1 ? 'it' : 'them'} too, import, then open the file again and pick {off.length === 1 ? 'its' : 'their'} columns above by hand.</div></div>}
      <div className="dsum">
        <span><b>{rows.length}</b> {noun}s read, {Math.max(0, marked - rows.length - off.length)} without a size</span>
        {plan.rows.length < rows.length && <span><b>{plan.rows.length}</b> marks</span>}
        <span><b>{added.length}</b> new</span>
        <span><b>{changed.length}</b> changed</span>
        <span>{same} the same</span>
        {plan.missing.length > 0 && <span title={plan.missing.map((t) => t.name).join(', ')}>{plan.missing.length} in the schedule, not in the file (kept)</span>}
      </div>
      <div className="dsched-wrap">
        <SizesPicker several={plan.several} noun={noun} onPick={(ps) => setPicks((m) => new Map([...m, ...ps]))} />
        {changed.length > 0 && (
          <>
            <h5>Changed — tick what to take from the file</h5>
            {changed.map((r) => (
              <div key={r.key} className="dchg">
                <label className="check"><input type="checkbox" checked={!skip.has(r.key)} onChange={() => toggle(r.key)} /> <b>{r.row.name}</b></label>
                {r.ch.map(([fld, ov, nv]) => (
                  <label key={fld} className={'check dfield' + (skip.has(r.key) ? ' off' : '')}>
                    <input type="checkbox" disabled={skip.has(r.key)} checked={!skip.has(r.key + '|' + fld)} onChange={() => toggle(r.key + '|' + fld)} />
                    {FL[fld]}: <s>{show(fld, ov)}</s> → <b>{show(fld, nv)}</b>
                  </label>
                ))}
              </div>
            ))}
          </>
        )}
        {added.length > 0 && (
          <>
            <h5>New</h5>
            {added.map((r) => (
              <label key={r.key} className="check dchg" data-beamnew={r.row.name}>
                <input type="checkbox" checked={!skip.has(r.key)} onChange={() => toggle(r.key)} />
                <b>{r.row.name}</b> <span className="faint">{size(r.row)}{r.row.r ? ` · ${r.row.r} kg/m³` : ''}</span>
              </label>
            ))}
          </>
        )}
      </div>
      <SchedActions reason={reason} count={plan.rows.filter((r) => !skip.has(r.key)).length} noun={noun} apply="data-beamapply" onBack={onBack} onApply={apply} />
    </Modal>
  );
}

/** a cell edited in place: saved when you leave it (Enter), Esc puts it back; refused (onSave says false:
 *  a tag another row has, a size that is not one) it shows what is kept again, not what was typed */
function Cell({ value, onSave, disabled, num, placeholder, title }: { value: string; onSave: (v: string) => boolean | void; disabled?: boolean; num?: boolean; placeholder?: string; title?: string }) {
  const [v, setV] = useState(value);
  const el = useRef<HTMLInputElement>(null);
  const from = useRef(value);
  // someone else's change to this cell (another PC) shows - unless you are typing in it: what you typed is
  // not swapped for theirs under your fingers (it was, and leaving the cell then saved nothing)
  // (its own window's document: in a sheet window the main window's focus was asked - 0.23.2, DeepSeek #46)
  useEffect(() => { setV((cur) => (cur !== from.current && !!el.current && el.current.ownerDocument.activeElement === el.current ? cur : value)); from.current = value; }, [value]);
  return (
    <input
      ref={el}
      className={'input sm cellin' + (num ? ' num' : '')}
      value={v}
      title={title}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { if (v !== value && onSave(v) === false) setV(value); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape' && v !== value) { setV(value); e.stopPropagation(); } }}
    />
  );
}

// ---------------------------------------------------------------------
const FIELD_LABEL: Record<DoorField, string> = { desc: 'description', loc: 'location', sw: 'structural W', sh: 'structural H', cw: 'clear W', ch: 'clear H' };
const showField = (f: DoorField, v: string | number | null) => (v === null || v === '' ? '—' : f === 'desc' || f === 'loc' ? String(v) : mmOf(v as number));

const SUBSET: Record<SubframeSet, string> = { auto: 'Automatic', on: 'Yes', off: 'No' };
export function DoorScheduleDialog({ model, readOnly, noLink, onCommit, onLink, onClose, toast, onTab }: {
  model: QtoModel;
  readOnly: boolean;
  onCommit: (ops: Op[], label: string) => boolean;
  /** why these rows can't be linked by this person ('' = they can) */
  noLink: (ids: string[]) => string;
  onLink: (doorId: string) => void;
  onClose: () => void;
  toast: (t: ReactNode) => void;
  /** v0.17 the tabs to the other schedules */
  onTab?: (t: SchedTab) => void;
}) {
  // v0.17 the door schedule to Excel (read back by Import / Update)
  const exportIt = async () => {
    const p = await gt().saveFile({ title: 'Export the door schedule', name: excelName((model.name ? model.name + ' - ' : '') + 'door schedule'), filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }] });
    if (!p) return;
    const mm = (v: number | null) => (v === null ? null : Math.round(v * 1000 * 10) / 10);
    const m3 = (v: number) => Math.round(v * 1000) / 1000;
    const rows: (string | number | null)[][] = [['Tag', 'Description', 'Location', 'Structural width (mm)', 'Structural height (mm)', 'Clear width (mm)', 'Clear height (mm)', 'Placed', 'Subframe', 'Subframe per door (m)', 'Subframe total (m)'],
      ...model.doors.map((d) => { const one = subframeOf(d); return [d.tag, d.desc || null, d.loc || null, mm(d.sw), mm(d.sh), mm(d.cw), mm(d.ch), model.doorCount.get(d.id) ?? 0, subframeWhy(d), one === null ? 'no size' : m3(one), one === null ? 'no size' : m3(subframeTotal(model, d.id))]; }),
      ['Total', null, null, null, null, null, null, model.doors.reduce((n, d) => n + (model.doorCount.get(d.id) ?? 0), 0), null, null, m3(model.doors.reduce((n, d) => n + subframeTotal(model, d.id), 0))]];
    await writeExport(toast, p, () => writeXlsx([{ name: 'Door Schedule', rows }]));
  };
  const [q, setQ] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const [imp, setImp] = useState<ImpPart[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [newTag, setNewTag] = useState('');
  const placed = useMemo(() => {
    const n = new Map<string, number>();
    for (const o of model.openings) if (o.k === 'door' && o.door) n.set(o.door, (n.get(o.door) ?? 0) + 1);
    return n;
  }, [model]);
  const counted = useMemo(() => new Set(model.shapes.filter((s) => s.k === 'pt' && s.door).map((s) => s.door)), [model]);
  const uns = model.openings.filter((o) => o.uns).length;
  const f = q.trim().toLowerCase();
  useQtoFmt();
  /** the doors or the subframe of these rows, being linked to the BOQ */
  const [linking, setLinking] = useState<{ ids: string[]; ms: DoorMeasure } | null>(null);
  // v0.24 rows picked, for the subframe of several at once
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const noSub = useMemo(() => doorsWithoutSubframeSize(model).sort((a, b) => b.n - a.n), [model]);
  const setSub = (ids: string[], set: SubframeSet) => onCommit(subframeOps(ids, set), ids.length > 1 ? `Subframe of ${ids.length} doors` : 'Door subframe');
  const rows = model.doors.filter((d) => !f || d.tag.toLowerCase().includes(f) || d.desc.toLowerCase().includes(f) || d.loc.toLowerCase().includes(f));
  const setField = (d: DoorRow, fld: DoorField, v: string): boolean | void => {
    if (fld === 'desc' || fld === 'loc') return onCommit(doorRowsOps(model, [{ tag: d.tag, [fld]: v }]).ops, 'Door schedule');
    const x = sizeIn(v);
    if (x === undefined) { toast('Type a size in mm (900) or m (0.9).'); return false; }
    return onCommit(doorRowsOps(model, [{ tag: d.tag, [fld]: x }]).ops, 'Door schedule');
  };
  const rename = (d: DoorRow, v: string): boolean | void => {
    const ops = renameDoorOps(model, d.id, v);
    if (!ops) { toast(v.trim() ? <span>There is already a door <b>{v.trim()}</b> in the schedule.</span> : 'A door needs a tag.'); return false; }
    return onCommit(ops, 'Renamed door');
  };
  const addRow = () => {
    const t = newTag.trim();
    if (!t) return;
    if (model.doors.some((d) => doorTagKey(d.tag) === doorTagKey(t))) { toast(<span><b>{t}</b> is already in the schedule.</span>); return; }
    if (onCommit(doorRowsOps(model, [{ tag: t }]).ops, 'Added door')) setNewTag('');
  };
  const pick = async () => {
    // (0.24.0 several files are one schedule: a schedule printed on 16 sheets gives a file each, and a mark's doors are
    // counted over all of them. Only the first one picked was read, and nothing said so)
    const files = await gt().pickFiles({ title: 'Choose the door schedule (Excel), one file or several' });
    if (!files.length) return;
    setBusy(true); setErr(null);
    try {
      const parts: ImpPart[] = [];
      for (const file of [...files].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
        try {
          const raw = await gt().fs.readFrom(file, 0, 256 * 1024 * 1024);
          if (!raw) throw new Error('Could not read the file.');
          const wb = readXlsx(raw.data);
          const found = doorSheetsIn(wb), sheet = found[0]?.plan.sheet ?? firstSheet(wb, 'door');
          if (!sheet) throw new Error('This file has no sheet to read.');
          const { header, all, mode } = found[0]?.plan ?? startDoorsAt(wb, sheet);
          parts.push({ id: parts.length, file, wb, sheet, header, all, mode, fits: found.filter((x) => x.fit >= 0).map((x) => x.plan.sheet), looks: new Map(),
            note: found.length ? '' : 'No door tags with sizes were found. Is it the door schedule? Choose the sheet, the headings row and the columns.' });
        } catch (e: any) { throw files.length > 1 ? new Error(baseName(file) + ': ' + String(e?.message ?? e)) : e; }
      }
      setImp(parts);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  if (imp) return <DoorImport model={model} files={imp} onBack={() => setImp(null)} onCommit={(ops, label, msg) => { if (!onCommit(ops, label)) return; toast(msg); setImp(null); }} />;
  if (linking) return <DoorLinkDialog model={model} ids={linking.ids} measure={linking.ms} readOnly={readOnly} onClose={() => setLinking(null)} onCommit={onCommit} toast={toast} />;
  const on = rows.filter((d) => picked.has(d.id));
  const pickRows = (ids: string[], yes: boolean) => setPicked((s) => { const n = new Set(s); for (const id of ids) yes ? n.add(id) : n.delete(id); return n; });
  const count = (l: DoorRow[]) => l.reduce((n, d) => n + (model.doorCount.get(d.id) ?? 0), 0);
  const sub = (l: DoorRow[]) => l.reduce((n, d) => n + subframeTotal(model, d.id), 0);

  return (
    <Modal wide cls="doorsched" title="Door schedule" onClose={onClose} sub={<>Each door placed with <kbd>D</kbd> - on a wall, or counted where there is none - takes its size from here: the structural opening comes off the wall and carries the lintel; without one, the clear opening is used. Change a size here and every door with that tag follows.</>}>
      <SchedTabs tab="doors" onTab={onTab} />
      <div className="dsched-bar">
        <input className="input sm" placeholder="Find a door" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grow" />
        {model.doors.length > 0 && <button className="btn sm" data-schedexport onClick={exportIt}><TIcon k="excel" /> Export…</button>}
        {!readOnly && <button className="btn sm" disabled={busy} onClick={pick}><TIcon k="excel" /> {model.doors.length ? 'Update from Excel…' : 'Import from Excel…'}</button>}
      </div>
      {err && <div className="warnbox" style={{ margin: '8px 0' }}><TIcon k="warn" /><div>{err}</div></div>}
      {uns > 0 && <div className="warnbox" style={{ margin: '8px 0' }}><TIcon k="warn" /><div><b>{uns} door{uns > 1 ? 's' : ''} on the drawings {uns > 1 ? 'are' : 'is'} not in the schedule</b> (row deleted) — counted with {uns > 1 ? 'their' : 'its'} last size. Add the tag again and {uns > 1 ? 'they go' : 'it goes'} back on it.</div></div>}
      {noSub.length > 0 && <div className="warnbox spanel-off" data-nosubsize={noSub.length}><TIcon k="warn" /><div title={noSizeWords(noSub)}>{noSizeWords(noSub, 8)}.</div></div>}
      {on.length > 0 && (
        <div className="dsched-pick" data-doorspicked={on.length}>
          <b>{on.length} door{on.length > 1 ? 's' : ''} picked</b>
          <span>Subframe</span>
          <span className="seg">{(['auto', 'on', 'off'] as const).map((v) => <button key={v} data-subset={v} className={on.every((d) => (d.sf ?? 'auto') === v) ? 'on' : ''} onClick={() => setSub(on.map((d) => d.id), v)}>{SUBSET[v]}</button>)}</span>
          <button className="btn sm ghost" disabled={!!noLink(on.map((d) => d.id))} title={noLink(on.map((d) => d.id))} onClick={() => setLinking({ ids: on.map((d) => d.id), ms: 'sfr' })}><TIcon k="link" /> Link their subframe…</button>
          <button className="btn sm ghost" onClick={() => setPicked(new Set())}>Pick none</button>
        </div>
      )}
      <div className="dsched-wrap">
        <table className="qtbl dsched">
          <thead>
            <tr><th>Tag</th><th>Description</th><th>Location</th><th className="r" colSpan={2}>Structural W × H mm</th><th className="r" colSpan={2}>Clear W × H mm</th><th className="r" title="Doors placed on shared walls, and counted where there is no wall (× repeats)">Placed</th><th>BOQ</th>
              <th title="Two sides and the top of the structural opening (without one: the clear opening). Automatic: every door, except one whose description says it is metal">
                {!readOnly && <input type="checkbox" data-pickall title="Pick all the doors shown" disabled={!rows.length} checked={rows.length > 0 && on.length === rows.length} onChange={(e) => pickRows(rows.map((d) => d.id), e.target.checked)} />} Subframe</th>
              <th className="r">m / door</th><th className="r">Total m</th><th>BOQ</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const n = model.doorCount.get(d.id) ?? 0;
              const pl = placed.get(d.id) ?? 0;
              const links = doorLinks(model, d.id, 'cnt').length, subLinks = doorLinks(model, d.id, 'sfr').length;
              const one = subframeOf(d);
              return (
                <tr key={d.id}>
                  <td><span className="tagcell"><Cell value={d.tag} disabled={readOnly} onSave={(v) => rename(d, v)} />{d.app && <span className="tagapp" title="Added in the app (not from an Excel file): a later import keeps it">app</span>}</span></td>
                  <td><Cell value={d.desc} disabled={readOnly} onSave={(v) => setField(d, 'desc', v)} /></td>
                  <td><Cell value={d.loc} disabled={readOnly} onSave={(v) => setField(d, 'loc', v)} /></td>
                  {(['sw', 'sh', 'cw', 'ch'] as const).map((k) => (
                    <td key={k} className="r"><Cell num value={mmOf(d[k])} placeholder="—" disabled={readOnly} onSave={(v) => setField(d, k, v)} /></td>
                  ))}
                  <td className="r num">{n || (pl ? <span className="faint" title="Placed only on private take-offs">0</span> : '—')}</td>
                  <td>{!readOnly ? <button className={'btn sm ghost' + (links ? ' ok' : '')} disabled={!!noLink([d.id])} onClick={() => onLink(d.id)} title={noLink([d.id]) || 'Link the number of these doors to a BOQ line'}><TIcon k="link" />{links || ''}</button> : links ? <TIcon k="link" /> : null}</td>
                  <td><span className="dsub">
                    {!readOnly && <input type="checkbox" data-pick title="Pick this door, to set the subframe of several at once" checked={picked.has(d.id)} onChange={(e) => pickRows([d.id], e.target.checked)} />}
                    {readOnly ? (d.sf ? '' : 'automatic: ') + subframeWhy(d) : (
                      <select className="input sm" data-sub value={d.sf ?? 'auto'} onChange={(e) => setSub([d.id], e.target.value as SubframeSet)}>
                        <option value="auto">automatic: {subframeWhy({ desc: d.desc })}</option><option value="on">yes</option><option value="off">no</option>
                      </select>
                    )}
                  </span></td>
                  <td className="r" data-subone>{one === null ? <span className="warnt">no size</span> : one ? fq(one, 'sfr') : <span className="faint">—</span>}</td>
                  <td className="r" data-subtotal>{one && n ? fq(subframeTotal(model, d.id), 'sfr') : <span className="faint">—</span>}</td>
                  <td>{!hasSubframe(d) && !subLinks ? null : !readOnly ? <button className={'btn sm ghost' + (subLinks ? ' ok' : '')} data-sublink disabled={!!noLink([d.id])} onClick={() => setLinking({ ids: [d.id], ms: 'sfr' })} title={noLink([d.id]) || 'Link the subframe of these doors to a BOQ line'}><TIcon k="link" />{subLinks || ''}</button> : subLinks ? <TIcon k="link" /> : null}</td>
                  <td>
                    {!readOnly && (sure === d.id
                      ? <button className="btn sm danger" onClick={() => { onCommit(deleteDoorOps(model, d.id), 'Deleted door'); setSure(null); }}>{'Delete' + (pl ? ` — ${pl} placed keep this size` : '') + (counted.has(d.id) ? ' — those not on walls stop counting' : '')}</button>
                      : <button className="btn icon ghost sm" title="Delete this door" onClick={() => setSure(d.id)}><TIcon k="x" /></button>)}
                  </td>
                </tr>
              );
            })}
            {model.doors.length === 0 && <tr><td colSpan={14} className="hint">No doors yet — import the schedule from Excel, add them here, or type a new tag when you place a door.</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot><tr data-doortotal>
              <td colSpan={7}>Total{rows.length < model.doors.length ? ` of the ${rows.length} shown` : ''}</td>
              <td className="r">{fq(count(rows), 'cnt')}</td><td /><td /><td /><td className="r">{fq(sub(rows), 'sfr')}</td><td /><td />
            </tr></tfoot>
          )}
        </table>
      </div>
      <div className="actions">
        {!readOnly && (
          <>
            <input className="input sm" style={{ width: 120 }} placeholder="New tag" value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addRow()} />
            <button className="btn" disabled={!newTag.trim()} onClick={addRow}><TIcon k="plus" /> Add a door</button>
          </>
        )}
        <div className="grow" />
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

const baseName = (p: string) => p.split(/[\\/]/).pop()!;
/** what is read of one file: a sheet, its headings and columns. `of`: the rows of another part that do not line up with its
 *  headings, read with columns of their own */
interface ImpPart { id: number; file: string; wb: XWorkbook; sheet: string; header: number; all: DoorCols; mode: SizeMode; note: string; of?: number;
  /** the file's sheets that can be read as a door schedule */ fits: string[]; /** its other sheets, as they were left */ looks: ReadonlyMap<string, Look<DoorCols>> }
interface PartRead { cols: DoorCols; rows: DoorIn[]; /** rows off the headings, not read by a part of theirs either */ off: number[]; /** two rows of the table run into one */ two: number[]; /** read, with a size unlikely for a door */ odd: number[]; only?: ReadonlySet<number> }

/** what is needed: the tag, and the opening's sizes. A file with clear opening sizes only will do with those ('' = all there) */
function doorLacks(mode: SizeMode, all: DoorCols, cols: DoorCols): { clearOnly: boolean; why: string } {
  const clearSized = cols.csz !== undefined || (cols.cw !== undefined && cols.ch !== undefined);
  const clearOnly = clearSized && all.sw === undefined && all.sh === undefined && all.ssz === undefined;
  const sized = clearOnly || (mode === 'two' ? [cols.sw, cols.sh] : [cols.ssz]).every((c) => c !== undefined);
  return { clearOnly, why: cols.tag === undefined ? 'Door no. is not chosen' : !sized ? `${mode === 'one' ? 'Width × height' : cols.sw === undefined ? 'Width' : 'Height'} is not chosen` : '' };
}

/** an Excel door schedule (one file, or several) against the one in the project: what is new, what changed (field by field) */
function DoorImport({ model, files, onBack, onCommit }: { model: QtoModel; files: ImpPart[]; onBack: () => void; onCommit: (ops: Op[], label: string, msg: ReactNode) => void }) {
  const [parts, setParts] = useState(files);
  const [at, setAt] = useState(0);
  const read = useMemo(() => {
    const out = new Map<number, PartRead>();
    for (const p of parts) {
      const cols = doorColsFor(p.mode, p.all);
      const only = p.of !== undefined ? new Set(out.get(p.of)?.off) : undefined;
      const none = { rows: [], off: [], two: [], odd: [] };
      let r: Pick<PartRead, 'rows' | 'off' | 'two' | 'odd'> = none;
      try { r = doorSheet(p.wb, { sheet: p.sheet, header: p.header, cols }, only, p.of !== undefined ? out.get(p.of)?.cols : undefined); } catch { /* a sheet that can't be read */ }
      // (a door without its sizes' columns chosen is none yet, one file among several)
      out.set(p.id, { cols, only, ...(parts.length > 1 && doorLacks(p.mode, p.all, cols).why ? none : r) });
    }
    // (the rows a part of their own reads are not left out)
    for (const p of parts) if (p.of !== undefined) out.set(p.of, { ...out.get(p.of)!, off: [] });
    return out;
  }, [parts]);
  const part = parts[at], { cols, only } = read.get(part.id)!, { all, mode, sheet, header } = part;
  const setPart = (p: Partial<ImpPart>) => setParts((ps) => ps.map((x) => (x.id === part.id ? { ...x, ...p } : x)));
  const rows = useMemo(() => (parts.length === 1 ? read.get(parts[0].id)!.rows : parts.flatMap((p) => read.get(p.id)!.rows)), [parts, read]);
  // (a mark with several sizes: the one picked for it, or a row per size)
  const [picks, setPicks] = useState<ReadonlyMap<string, string>>(new Map());
  const plan: DoorPlan = useMemo(() => planDoorImport(model, rows, picks), [model, rows, picks]);
  // what to take: per row (by tag), per changed field; new / back rows: in or out
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [drop, setDrop] = useState<Set<string>>(new Set());
  // (the same key the engine uses: "D-10" = "D10")
  const key = (tag: string, f?: DoorField) => doorTagKey(tag) + (f ? '|' + f : '');
  const added = plan.rows.filter((r) => r.k === 'new' || r.k === 'back');
  const changed = plan.rows.filter((r) => r.k === 'changed');
  const same = plan.rows.filter((r) => r.k === 'same').length;
  const look = (s: string, h?: number) => {
    const looks = new Map(part.looks).set(sheet, { header, all, mode });
    const next = h !== undefined ? { header: h, ...guessDoorsAt(part.wb, s, h) } : looks.get(s) ?? startDoorsAt(part.wb, s);
    // (rows read with columns of their own were rows of what was shown before)
    setParts((ps) => ps.filter((x) => x.of !== part.id).map((x) => (x.id === part.id ? { ...x, sheet: s, ...next, looks } : x)));
  };
  const pickCol = (k: string, c: number | null) => { const n: Record<string, number | undefined> = { ...all, [k]: c ?? undefined }; if (c === null) delete n[k]; setPart({ all: n as DoorCols }); };
  /** the rows of a part that are off its headings: read with columns of their own, the same ones moved to where they fit */
  const readOff = (p: ImpPart) => {
    const own = colsForOff(p.wb, { sheet: p.sheet, header: p.header, cols: read.get(p.id)!.cols }, read.get(p.id)!.off);
    const i = parts.indexOf(p) + 1;
    setParts((ps) => [...ps.slice(0, i), { ...p, id: Math.max(...ps.map((x) => x.id)) + 1, all: own, mode: doorModeOf(own), note: '', of: p.id }, ...ps.slice(i)]);
    setAt(i);
  };
  const leaveOff = () => { setParts((ps) => ps.filter((x) => x.id !== part.id)); setAt(Math.max(0, at - 1)); };
  const partName = (p: ImpPart) => baseName(p.file) + (p.of !== undefined ? `, ${read.get(p.id)!.only!.size} rows off its headings` : '');
  const { clearOnly, why } = doorLacks(mode, all, cols);
  const need = (k: string, label: string): PickField => ({ k, label, need: k === 'tag' || !clearOnly });
  const fields: PickField[] = [need('tag', 'Door no.'), ...(mode === 'two' ? [need('sw', 'Width'), need('sh', 'Height')] : [need('ssz', 'Width × height')]),
    { k: 'desc', label: 'Description' }, { k: 'loc', label: 'Location' }];
  // (the clear opening in its own form when the file has it that way)
  const clearOne = cols.csz !== undefined || (mode === 'one' && cols.cw === undefined && cols.ch === undefined);
  const more = { title: 'Clear opening sizes too (optional)', fields: clearOne ? [{ k: 'csz', label: 'Width × height' }] : [{ k: 'cw', label: 'Width' }, { k: 'ch', label: 'Height' }] };
  // (one file among several that is not read: said above the list, the others can go in)
  const reason = parts.length === 1 && why ? why : rows.length ? '' : 'No doors read with these columns';
  const lacking = parts.length > 1 ? parts.filter((p) => !read.get(p.id)!.rows.length) : [];
  const offs = parts.filter((p) => read.get(p.id)!.off.length);
  const nOff = offs.reduce((n, p) => n + read.get(p.id)!.off.length, 0);
  const twos = parts.filter((p) => read.get(p.id)!.two.length);
  const nTwo = twos.reduce((n, p) => n + read.get(p.id)!.two.length, 0);
  // (0.24.0, A6: 90 x 210 mm, 9 x 21 m - read, and said: a gate may really be 7 m wide)
  const odds = parts.filter((p) => read.get(p.id)!.odd.length);
  const nOdd = odds.reduce((n, p) => n + read.get(p.id)!.odd.length, 0);
  const oddTag = (d: Pick<DoorIn, 'sw' | 'sh' | 'cw' | 'ch'>) => oddSize(d) && <span className="tagapp" data-oddsize title="Under 300 mm or over 6 m is unlikely for a door: check the columns and the unit in their headings">check the size</span>;
  const noSize = rows.filter((r) => !(r.sw && r.sh) && !(r.cw && r.ch)).length;
  const toggle = (k: string) => setSkip((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const apply = () => {
    const take = new Map<string, Set<DoorField> | true>();
    for (const r of plan.rows) {
      if (skip.has(key(r.tag))) continue;
      if (r.k === 'changed') {
        const fs = new Set(r.ch.map((c) => c[0]).filter((f) => !skip.has(key(r.tag, f))));
        if (fs.size) take.set(key(r.tag), fs);
      } else take.set(key(r.tag), true);
    }
    const r = applyDoorPlanOps(model, plan, take, [...drop]);
    if (!r.ops.length) { onBack(); return; }
    const name = files.length > 1 ? files.length + ' files' : baseName(files[0].file);
    onCommit(r.ops, 'Door schedule from Excel', <span>Door schedule from <b>{name}</b>: {r.added} added, {r.updated} changed{r.removed ? `, ${r.removed} removed` : ''}.{nOff + nTwo ? ` ${nOff + nTwo} row${nOff + nTwo > 1 ? 's' : ''} of the file left out.` : ''}</span>);
  };
  return (
    <Modal wide title="Door schedule from Excel" onClose={onBack} sub={<>Doors are matched by tag. Nothing changes until you press <b>Import</b>.</>}>
      {part.note && !read.get(part.id)!.rows.length && <div className="warnbox" style={{ margin: '0 0 10px' }}><TIcon k="warn" /><div>{part.note}</div></div>}
      <SchedPanel key={part.id} wb={part.wb} file={baseName(part.file)} noun="Doors" sheet={sheet} header={header} fits={part.fits} onLook={look} rowCount={read.get(part.id)!.rows.length} markCol={cols.tag} only={only}
        files={parts.length > 1 ? { n: files.length, names: parts.map(partName), at, onAt: setAt } : undefined}
        ask={{ question: 'Width and height are in:', two: 'two columns', one: 'one column (900 × 2100)' }} mode={mode} onMode={(m) => setPart({ mode: m })} fields={fields} more={more} cols={cols} onCol={pickCol} />
      {only && <p className="hint" style={{ margin: '0 0 8px' }}>These are the {only.size} rows that do not line up with the headings: check the values beside each column. <button className="linkbtn" data-leaveoff onClick={leaveOff}>Leave them out</button></p>}
      {lacking.length > 0 && (
        <div className="warnbox spanel-off" data-lacking={lacking.length}><TIcon k="warn" /><div>
          <b>No doors read in {lacking.length === 1 ? 'one' : lacking.length} of the {files.length > 1 ? files.length + ' files' : 'two sets of columns'}</b>, choose the columns by hand: {lacking.map((p, i) => <Fragment key={p.id}>{i > 0 && ', '}<button className="linkbtn" onClick={() => setAt(parts.indexOf(p))}>{partName(p)}</button></Fragment>)}
        </div></div>
      )}
      {offs.length > 0 && (
        <div className="warnbox spanel-off" data-off={nOff}><TIcon k="warn" /><div>
          <b>{nOff} row{nOff === 1 ? ' does' : 's do'} not line up with the headings</b> and {nOff === 1 ? 'is' : 'are'} left out:
          {offs.map((p) => (
            <div key={p.id}>{parts.length > 1 && <>{partName(p)}, </>}{rowsInWords(read.get(p.id)!.off)} <button className="linkbtn" data-readoff onClick={() => readOff(p)}>Pick {read.get(p.id)!.off.length === 1 ? 'its' : 'their'} columns</button></div>
          ))}
        </div></div>
      )}
      {nTwo > 0 && (
        <div className="warnbox spanel-off" data-two={nTwo}><TIcon k="warn" /><div>
          <b>{nTwo} row{nTwo === 1 ? ' holds' : 's hold'} two doors run into one</b> and {nTwo === 1 ? 'is' : 'are'} left out: {twos.map((p) => (parts.length > 1 ? partName(p) + ', ' : '') + rowsInWords(read.get(p.id)!.two)).join('; ')}. Give each door its own row in the file to read them.
        </div></div>
      )}
      {nOdd > 0 && (
        <div className="warnbox spanel-off" data-odd={nOdd}><TIcon k="warn" /><div>
          <b>{nOdd} row{nOdd === 1 ? ' has a size' : 's have sizes'} unlikely for a door</b> (under 300 mm or over 6 m): {odds.map((p) => (parts.length > 1 ? partName(p) + ', ' : '') + rowsInWords(read.get(p.id)!.odd)).join('; ')}. Check the columns and the unit in their headings: {nOdd === 1 ? 'it is' : 'they are'} imported as read.
        </div></div>
      )}
      <div className="dsum">
        <span><b>{rows.length}</b> doors read, {noSize} without a size</span>
        {plan.rows.length < rows.length && <span data-marks><b>{plan.rows.length}</b> marks</span>}
        <span><b>{added.length}</b> new</span>
        <span><b>{changed.length}</b> changed</span>
        <span>{same} the same</span>
        {plan.missing.length > 0 && <span><b>{plan.missing.length}</b> in the schedule, not in the file</span>}
        {plan.descs.length > 0 && <span title={plan.descs.join(', ')}>{plan.descs.length} mark{plan.descs.length > 1 ? 's' : ''} with several descriptions (the commonest is taken)</span>}
      </div>
      <div className="dsched-wrap">
        <SizesPicker several={plan.several} noun="door" onPick={(ps) => setPicks((m) => new Map([...m, ...ps]))} />
        {changed.length > 0 && (
          <>
            <h5>Changed — tick what to take from the file</h5>
            {changed.map((r) => (
              <div key={r.tag} className="dchg">
                <label className="check"><input type="checkbox" checked={!skip.has(key(r.tag))} onChange={() => toggle(key(r.tag))} /> <b>{r.tag}</b></label>{oddTag(r.row)}
                {r.ch.map(([fld, ov, nv]) => (
                  <label key={fld} className={'check dfield' + (skip.has(key(r.tag)) ? ' off' : '')}>
                    <input type="checkbox" disabled={skip.has(key(r.tag))} checked={!skip.has(key(r.tag, fld))} onChange={() => toggle(key(r.tag, fld))} />
                    {FIELD_LABEL[fld]}: <s>{showField(fld, ov)}</s> → <b>{showField(fld, nv)}</b>
                  </label>
                ))}
              </div>
            ))}
          </>
        )}
        {added.length > 0 && (
          <>
            <h5>New</h5>
            {added.map((r) => (
              <label key={r.tag} className="check dchg">
                <input type="checkbox" checked={!skip.has(key(r.tag))} onChange={() => toggle(key(r.tag))} />
                <b>{r.tag}</b> {r.row.desc && <span>{r.row.desc}</span>} <span className="faint">{mmOf(r.row.sw)}{r.row.sh ? ' × ' + mmOf(r.row.sh) : ''}{r.row.cw ? ` (clear ${mmOf(r.row.cw)}${r.row.ch ? ' × ' + mmOf(r.row.ch) : ''})` : ''}</span> {oddTag(r.row)}
                {r.k === 'back' && <span className="tagapp" title="It was in the schedule before and was deleted: it comes back with its BOQ links, and doors still placed with it go back on it">back</span>}
              </label>
            ))}
          </>
        )}
        {plan.missing.length > 0 && (
          <>
            <h5>In the schedule but not in this file</h5>
            {plan.missing.map((x) => (
              <label key={x.id} className="check dchg">
                <input type="checkbox" disabled={x.placed > 0} checked={drop.has(x.id)} onChange={() => setDrop((s) => { const n = new Set(s); n.has(x.id) ? n.delete(x.id) : n.add(x.id); return n; })} />
                Remove <b>{x.tag}</b> {x.app && <span className="tagapp">added in the app</span>}
                {x.placed > 0 ? <span className="faint"> — kept: placed {x.placed} time{x.placed > 1 ? 's' : ''} (delete it in the schedule if it really goes)</span> : <span className="faint"> — not placed anywhere</span>}
              </label>
            ))}
          </>
        )}
      </div>
      <SchedActions reason={reason} count={plan.rows.filter((r) => !skip.has(key(r.tag))).length} noun={plan.rows.length < rows.length ? 'door mark' : 'door'} apply="data-doorapply" onBack={onBack} onApply={apply} />
    </Modal>
  );
}

// ---------------------------------------------------------------------
/**
 * Where a door / an opening was clicked on a wall: pick the door's tag (type to find it, or a new tag
 * to add it to the schedule), or give an opening's size. Opens at the click.
 */
export function OpeningPicker({ k, at, model, current, onClose, onDoor, onOpen, room, counter, conc, next, sizes = [], also = [], alsoOn = false }: {
  /** v0.25 on a concrete wall: no lintel over it */
  conc?: boolean;
  k: 'door' | 'open';
  at: [number, number];
  model: QtoModel;
  /** changing one already placed */
  current?: { door: string | null; tag: string; w: number | null; h: number | null; lint: boolean; sill?: number | null } | null;
  onClose: () => void;
  /** a door from the schedule (id), or a new tag with its structural size (added to the schedule) */
  onDoor: (d: { id: string } | { tag: string; sw: number | null; sh: number | null }, lint: boolean, also: string[]) => void;
  onOpen: (o: OpenSize, lint: boolean, also: string[]) => void;
  /** opened from the bar: for the next clicks, not for a spot */
  next?: boolean;
  /** v0.25.0 (S1) the sizes used last: a click takes one */
  sizes?: OpenSize[];
  /** v0.25.0 (S2) the rooms beside it here: ticked, the door / opening corrects their finishes too. `alsoOn`: as ticked on the bar */
  also?: { shape: string; name: string }[];
  alsoOn?: boolean;
  /** v0.16.1 a door that is on no wall: counted in the schedule, no lintel */
  counter?: boolean;
  /** v0.16: in a room - it corrects the room's finishes only (no lintel); an opening has a sill */
  room?: boolean;
}) {
  const [q, setQ] = useState(current?.door ? '' : current?.tag ?? '');
  // the row picked with the arrows / the mouse, for the text it was picked in (typing more starts again)
  const [pick, setPick] = useState<{ q: string; i: number } | null>(null);
  const [lint, setLint] = useState(current?.lint ?? true);
  const [nw, setNw] = useState(mmOf(current?.w));
  const [nh, setNh] = useState(mmOf(current?.h));
  const [ns, setNs] = useState(mmOf(current?.sill));
  // (v0.25.3 off until ticked: a door on a wall is the wall's alone, as in 0.24)
  const [alsoIn, setAlsoIn] = useState<string[]>(() => (alsoOn ? also.map((r) => r.shape) : []));
  const box = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);
  // opened by a click on the drawing: the click's own mousedown gives the drawing the keyboard after
  // this has mounted - take it back once that is over
  useEffect(() => { const t = setTimeout(() => first.current?.focus(), 0); return () => clearTimeout(t); }, []);
  const f = q.trim().toLowerCase();
  const fk = doorTagKey(q);
  const tk = (d: DoorRow) => doorTagKey(d.tag);
  const list = model.doors.filter((d) => !f || (fk && tk(d).includes(fk)) || d.tag.toLowerCase().includes(f) || d.desc.toLowerCase().includes(f) || d.loc.toLowerCase().includes(f));
  // exact tag first, then tags starting with it ("D10" finds D-10 too)
  list.sort((a, b) => Number(tk(b) === fk) - Number(tk(a) === fk) || Number(!!fk && tk(b).startsWith(fk)) - Number(!!fk && tk(a).startsWith(fk)));
  const exact = model.doors.find((d) => doorTagKey(d.tag) === doorTagKey(q));
  const isNew = k === 'door' && !!f && !exact;
  const shown = list.slice(0, 60);
  // the row Enter takes. Worked out here, not set by an effect after typing: Enter pressed before that
  // effect ran saw the row of the text before (a tag typed whole and Enter at once did nothing)
  const sel = pick && pick.q === q ? pick.i : isNew ? -1 : 0;
  const setSel = (i: number) => setPick({ q, i });
  const w = sizeIn(nw), h = sizeIn(nh);
  // (v0.16 its sill height - empty or 0 = from the floor, an arch; v0.25.0 asked wherever it goes: a skirting runs on under it)
  const sill = sillIn(ns);
  const okSize = !!w && !!h && sill !== undefined;
  const pickDoor = (d: DoorRow) => onDoor({ id: d.id }, lint, alsoIn);
  // (a size that is not one - "abc" - is not dropped silently: the Add button is off, and so is Enter)
  const addNew = () => { if (isNew && w !== undefined && h !== undefined) onDoor({ tag: q.trim(), sw: w || null, sh: h || null }, lint, alsoIn); };
  const doOpen = () => { if (okSize) onOpen({ w: w!, h: h!, tag: q.trim(), sill: sill! }, lint, alsoIn); };
  /** the row of the last sizes the arrows are on */
  const [si, setSi] = useState(-1);
  // the row Enter takes: with a tag that is not in the schedule typed, none (-1: Enter adds the new tag)
  // until an arrow key goes into the rows found - typing part of a tag to find it then picking it with
  // the arrows must work (it used to: arrows did nothing and Enter added "D1" to the schedule)
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (k === 'door' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const lo = isNew ? -1 : 0, by = e.key === 'ArrowDown' ? 1 : -1;
      setPick((p) => ({ q, i: Math.max(lo, Math.min(shown.length - 1, (p && p.q === q ? p.i : lo === -1 ? -1 : 0) + by)) }));
      return;
    }
    if (k === 'open' && sizes.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setSi((i) => Math.max(-1, Math.min(sizes.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (k === 'open' && sizes[si]) onOpen(sizes[si], lint, alsoIn);
      else if (k === 'open') doOpen();
      else if (sel >= 0 && shown[sel] && !(e.target as HTMLElement).closest('.opick-new')) pickDoor(shown[sel]);
      else if (isNew) addNew();
    }
  };
  useEffect(() => { box.current?.querySelector('.opick-list .mi.on')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  // where it opens: by the click, inside the window whatever its height (a list and a new tag together
  // are ~440 px: a fixed 380 px allowance put the lintel tick and Cancel off a 768 px screen); above the
  // click when it does not fit below
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const bw = el.offsetWidth, bh = el.offsetHeight, W = activeWin().innerWidth, H = activeWin().innerHeight;
    let top = at[1] + 12;
    if (top + bh > H - 8) top = at[1] - 12 - bh >= 8 ? at[1] - 12 - bh : Math.max(8, H - 8 - bh);
    el.style.left = Math.max(8, Math.min(at[0] + 12, W - bw - 8)) + 'px';
    el.style.top = top + 'px';
  });
  return (
    <div className="scrim lite" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="opick" style={{ left: at[0] + 12, top: at[1] + 12 }} onKeyDown={onKey}>
        <div className="mh">{k === 'door' ? (current ? 'Change the door' : next ? 'Door for the next clicks' : 'Door here') : current ? 'Change the opening' : next ? 'Opening for the next clicks' : 'Opening here'}</div>
        {k === 'door' ? (
          <>
            <input ref={first} className="input sm" autoFocus placeholder="Door tag (type to find, or a new tag)" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="opick-list">
              {shown.map((d, i) => (
                <button key={d.id} className={'mi' + (i === sel ? ' on' : '')} onMouseMove={() => sel !== i && setSel(i)} onClick={() => pickDoor(d)}>
                  <b>{d.tag}</b>
                  <span className="d">{d.desc}{d.loc ? ' · ' + d.loc : ''}</span>
                  <span className="sz num">{d.sw || d.cw ? `${mmOf(d.sw ?? d.cw)}×${mmOf(d.sh ?? d.ch) || '?'}` : <span className="bad">no size</span>}</span>
                </button>
              ))}
              {model.doors.length === 0 && !f && <div className="hint">No door schedule yet: type the tag of this door to start one.</div>}
            </div>
            {isNew && (
              <div className="opick-new">
                <div><b>Add “{q.trim()}” to the schedule</b> <span className="faint">(sizes can wait)</span></div>
                <div className="opick-sz">
                  <input className="input sm num" placeholder="W mm" value={nw} onChange={(e) => setNw(e.target.value)} />
                  <span>×</span>
                  <input className="input sm num" placeholder="H mm" value={nh} onChange={(e) => setNh(e.target.value)} />
                  <span className="faint">structural opening</span>
                </div>
                <button className="btn sm primary" onClick={addNew} disabled={w === undefined || h === undefined}>Add and place {sel < 0 && <kbd>↵</kbd>}</button>
              </div>
            )}
          </>
        ) : (
          <>
            {sizes.length > 0 && (
              <div className="opick-list" data-lastsizes>
                {sizes.map((o, i) => <button key={openSizeText(o)} className={'mi' + (i === si ? ' on' : '')} onClick={() => onOpen(o, lint, alsoIn)}>{openSizeText(o)}</button>)}
              </div>
            )}
            <div className="opick-sz">
              <input ref={first} className="input sm num" autoFocus placeholder="W mm" value={nw} onChange={(e) => { setNw(e.target.value); setSi(-1); }} />
              <span>×</span>
              <input className="input sm num" placeholder="H mm" value={nh} onChange={(e) => setNh(e.target.value)} />
            </div>
            <div className="opick-sz">
              <span>Sill</span>
              <input className="input sm num" data-sill placeholder="0" value={ns} onChange={(e) => setNs(e.target.value)} />
              <span className="faint">0 = from the floor (an arch)</span>
            </div>
            <input className="input sm" placeholder="Name (optional: W1, louvre…)" value={q} onChange={(e) => setQ(e.target.value)} />
            <p className="hint">{room ? 'Corrects the room’s finishes only — never counted. Sizes in mm (1200) or m (1.2).' : 'Comes off the wall as a minus in its segment list. Sizes in mm (1200) or m (1.2).'}</p>
          </>
        )}
        {also.length > 0 && (
          <div className="opick-also" data-alsoin title="It corrects the finishes of these rooms. It is counted once.">
            <span>Also in</span>
            {also.map((r) => <label key={r.shape} className="check tp"><input type="checkbox" checked={alsoIn.includes(r.shape)} onChange={(e) => setAlsoIn(e.target.checked ? [...alsoIn, r.shape] : alsoIn.filter((x) => x !== r.shape))} /> {r.name}</label>)}
          </div>
        )}
        {counter ? <p className="hint">Not on a wall: counted in the door schedule, nothing comes off a wall, no lintel.</p> : room ? (k === 'door' ? <p className="hint">In a room: it corrects the room’s finishes only, never a door count.</p> : null) : conc ? null : <label className="check tp"><input type="checkbox" checked={lint} onChange={(e) => setLint(e.target.checked)} /> Lintel over it</label>}
        <div className="opick-act">
          <button className="btn sm" onClick={onClose}>Cancel <kbd>Esc</kbd></button>
          {k === 'open' && <button className="btn sm primary" disabled={!okSize} onClick={doOpen}>{current ? 'Save' : next ? 'Use it' : 'Put it here'} <kbd>↵</kbd></button>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
/**
 * Auto-count by tag on this sheet: the tag is looked for in the sheet's text; what is found is shown on the
 * drawing to keep or leave out, one by one, before anything is counted.
 */
export function AutoCountDialog({ items, active, isDoor, find, onClose, onShow }: {
  items: readonly TItem[];
  /** the take-off measured into now, if any */
  active: TItem | null;
  /** v0.16.2: door mode is on - a tag of the door schedule is counted as that door, in "Doors (not on walls)" */
  isDoor?: (text: string) => boolean;
  find: (q: string, mode: TagMode) => Promise<Found[]>;
  onClose: () => void;
  /** into: a take-off chosen in place of the one with the tag's own name */
  onShow: (found: Found[], q: string, perTag: boolean, into: string | null) => void;
}) {
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<TagMode>('exact');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ q: string; found: Found[] } | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [perTag, setPerTag] = useState(true);
  const [into, setInto] = useState('');
  const groups = res ? byTag(res.found) : [];
  /** the search asked for last: the answer to an earlier one (another tag, another way of looking) is not shown */
  const asked = useRef(0);
  const again = () => { asked.current++; setRes(null); setBusy(false); };
  const go = async () => {
    if (!q.trim()) return;
    const n = ++asked.current;
    setBusy(true);
    try {
      const found = await find(q.trim(), mode);
      if (n !== asked.current) return;
      setRes({ q: q.trim(), found });
      setOff(new Set());
      setInto('');
      // a take-off per tag when the tags are types that repeat (D1 ×12, D2 ×5); not when each tag is one door
      // (a plan's door ids - D-A0101-A, D-A0102-A: 126 take-offs of one each)
      const g = byTag(found);
      setPerTag(g.length > 1 && g.length <= 15 && found.length >= 2 * g.length);
    } finally { if (n === asked.current) setBusy(false); }
  };
  const kept = res ? res.found.filter((f) => !off.has(tagKey(f.text))) : [];
  const keptGroups = groups.filter((g) => !off.has(g.key));
  // door mode: which of the kept tags are doors of the schedule (they go into the door counter)
  const doorGroups = isDoor ? keptGroups.filter((g) => isDoor(g.text)) : [];
  const others = keptGroups.filter((g) => !doorGroups.includes(g));
  const many = others.length > 1;
  // (v0.25.0 a tag goes into the take-off with its own name; the one measured into is the second choice)
  const name = res && kept.length ? tagName(kept, res.q) : '';
  const own = namedAfter(items, name, active);
  const other = takesMarks(active) && active.id !== own?.id ? active : null;
  return (
    <Modal title="Count by tag on this sheet" onClose={onClose} sub="Finds a tag written on the sheet (door marks, fixture codes, room numbers…). Each one found is shown on the drawing: click any to leave it out, then count the rest.">
      <div className="acrow">
        <input className="input" autoFocus placeholder="Tag, e.g. D01 or SD-1" value={q} onChange={(e) => { setQ(e.target.value); again(); }} onKeyDown={(e) => e.key === 'Enter' && go()} />
        <span className="seg">
          {([['exact', 'Exactly'], ['starts', 'Starting with'], ['contains', 'Containing']] as [TagMode, string][]).map(([k, l]) => (
            <button key={k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); again(); }} title={k === 'exact' ? 'The whole tag: D01 finds D01 (and D-01, d 01), not D01A' : k === 'starts' ? 'D finds D01, D02, D12A… (a number after it; not DOOR)' : 'Anywhere in a word'}>{l}</button>
          ))}
        </span>
        <button className="btn primary" disabled={!q.trim() || busy} onClick={go}>{busy ? 'Looking…' : 'Find'}</button>
      </div>
      {res && !res.found.length && <div className="warnbox" style={{ marginTop: 10 }}><TIcon k="warn" /><div>“{res.q}” is not written anywhere on this sheet as text. (Some drawings have their text turned into lines when they are exported: count those by hand, with the Count tool.)</div></div>}
      {groups.length > 0 && (
        <div className="acres">
          {groups.map((g) => (
            <label key={g.key} className="check">
              <input type="checkbox" checked={!off.has(g.key)} onChange={() => setOff((s) => { const n = new Set(s); n.has(g.key) ? n.delete(g.key) : n.add(g.key); return n; })} />
              <b>{g.text}</b> <span className="faint">× {g.n}</span>
            </label>
          ))}
        </div>
      )}
      {many && (
        <label className="check tp" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={perTag} onChange={(e) => setPerTag(e.target.checked)} />
          A count take-off for each tag (named after it; one already there with that name is used)
        </label>
      )}
      {res && kept.length > 0 && (
        <p className="hint" style={{ marginTop: 8 }}>
          {doorGroups.length > 0 && <>{doorGroups.map((g) => g.text).join(', ')}: counted as {doorGroups.length > 1 ? 'doors' : 'a door'} of the door schedule, into “{DOOR_COUNTER_NAME}”.{others.length > 0 ? ' ' : ''}</>}
          {others.length > 0 && <>{doorGroups.length > 0 ? 'The rest: into ' : 'Into '}{many && perTag ? 'a count take-off per tag.' : other ? (
            <select className="input sm" style={{ width: 'auto', color: 'var(--text)' }} data-taginto aria-label="Into which take-off" value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">{own ? '' : 'new take-off '}“{name}”</option>
              <option value={other.id}>“{other.name}”, measured into now</option>
            </select>
          ) : own ? <>“{own.name}”.</> : <>a new count take-off “{name}”.</>}</>}
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!kept.length} onClick={() => onShow(kept, res!.q, many && perTag, other && into === other.id && !(many && perTag) ? into : null)}>Show the {kept.length || ''} on the drawing</button>
      </div>
    </Modal>
  );
}
