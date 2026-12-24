// v0.24 (item 1) a room's ceiling, bulkheads and shadow gaps drawn on another sheet than its outline - the ceiling plan - and still the
// same room's. This is the window's side: the rooms' dashed outlines on the sheet, the one question for a pair of sheets, laying one
// sheet over the other by hand, the menu on a dashed outline. What counts: engine/qto/crosssheet.ts, rooms.ts; the steps' own
// arithmetic: engine/qto/elsewhere.ts. Nothing is worked out here.
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent, type ReactNode } from 'react';
import type { Op } from '../../engine/types';
import { pageKey, segLensAt, type QtoModel, type Shape, type TItem } from '../../engine/qto/model';
import { edgeFlags } from '../../engine/qto/rooms';
import type { Box, Pt } from '../../engine/qto/geometry';
import { alignBetween, inverse, partsElsewhere, through, type Ghost, type Matrix, type PageRef } from '../../engine/qto/crosssheet';
import { firstLay, ghostsToShow, goesElsewhere, laidOver, gapAlong, layGhosts, layOff, movedLay, onPage, outlineFor, repeatOf, outlinesHere, outlinesOfRoom, pointLay, putInPlaceOps, settleAllOps, settleOps, toPlace, turnedLay } from '../../engine/qto/elsewhere';
import { edgeAt } from '../../engine/qto/roomdraw';
import { addBulkheadOps, addFinishOps, pickEdgeLineOps, setCeilingModeOps } from '../../engine/qto/roomops';
import { shapeOps } from '../../engine/qto/ops';
import type { ShowFilter } from '../../engine/qto/showfilter';
import type { OverSpec, SheetApi } from './SheetCanvas';
import type { RoomMode } from './roommode';
import { sheetNo } from './roomui';
import { PopMenu } from './Sheets16';
import { TIcon } from './ticons';
import { q as fq } from './numfmt';

type Toast = (t: ReactNode, o?: { action?: { label: string; fn: () => void }; color?: string }) => void;
const WARN = '#b45309';

/** may this step be done on a sheet the room's outline is not on: its ceilings, bulkheads and shadow gaps */
export const stepsElsewhere = (m: QtoModel, s: RoomMode): boolean =>
  outlinesOfRoom(m, s.room).length > 0 && (s.k === 'gap' || ((s.k === 'ceil' || s.k === 'addArea' || s.k === 'addLine' || s.k === 'pickLine') && goesElsewhere(m, s.part)));
/** why a room step cannot be done on this sheet */
export function whyNotHere(m: QtoModel, s: RoomMode): string {
  const name = m.itemById.get(s.room)?.name ?? 'The room', o = outlinesOfRoom(m, s.room)[0];
  return o ? `${name} is drawn on ${sheetNo(m, o.dwg, o.pg)}: its walls, skirting, doors and floors are drawn there. Here only its ceilings, bulkheads and shadow gaps.`
    : `${name} has no outline yet: draw it on its floor plan first.`;
}
/** said after a room's outline is deleted on the drawing: its ceilings on other sheets stay */
export function leftElsewhere(m: QtoModel, ids: string[]): string {
  const gone = new Set(ids), rooms = new Set(m.shapes.filter((s) => gone.has(s.id) && s.k === 'poly' && m.itemById.get(s.ti)?.kind === 'room').map((s) => s.ti));
  const on = new Set<string>();
  for (const r of rooms) if (outlinesOfRoom(m, r).every((o) => gone.has(o.id))) for (const x of partsElsewhere(m, r)) if (!gone.has(x.shape.id)) on.add(sheetNo(m, x.shape.dwg, x.shape.pg));
  return on.size ? ` What is drawn of ${rooms.size === 1 ? 'the room' : 'the rooms'} on ${[...on].join(', ')} stays and still counts: delete the room in the list to take it off too.` : '';
}
/** a copy to other sheets takes what is drawn on the outline's own sheet only */
export function notCopied(m: QtoModel, shapes: Shape[]): string {
  const n = new Set(shapes.filter((s) => s.k === 'poly' && m.itemById.get(s.ti)?.kind === 'room' && partsElsewhere(m, s.ti).length).map((s) => s.ti)).size;
  return n ? ` The ceilings that ${n === 1 ? 'a room has' : n + ' rooms have'} on another sheet were not copied: draw them for the copies.` : '';
}

/** a bulkhead along an edge (of a dashed outline, a room's outline or a ceiling): into the room's bulkhead, or a new one. Again: taken back */
function bulkheadOps(m: QtoModel, me: string, room: string, s: Shape, seg: number): { ops: Op[]; label: string } | null {
  const have = (m.fin.partsByRoom.get(room) ?? []).filter((p) => p.ak === 'bh');
  // (the one that runs along this edge already, else the last one made)
  const same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5, a = s.pts[seg], b = s.pts[(seg + 1) % s.pts.length];
  const on = have.find((p) => (m.shapesByItem.get(p.id) ?? []).some((x) => onPage(x, s) && x.pts.length === 2 && ((same(x.pts[0], a) && same(x.pts[1], b)) || (same(x.pts[0], b) && same(x.pts[1], a)))));
  const into = on ?? have.at(-1);
  if (into) { const r = pickEdgeLineOps(m, into.id, s, seg, me); return 'error' in r ? null : { ops: r.ops, label: r.on ? 'Bulkhead along an edge' : 'Bulkhead taken back' }; }
  const n = addBulkheadOps(m, me, room);
  if (!n) return null;
  const r = shapeOps(n.id, s.dwg, s.pg, 'line', [a, b], me, s.m, s.rv ?? '', [s.b[seg] ?? 0], [null]);
  return { ops: [...n.ops, ...r.ops, ...(s.xo ? [[r.id, 'xo', s.xo] as Op] : [])], label: 'Bulkhead along an edge' };
}
/** the entry of an edge's right-click menu: on a room's outline or one of its ceilings */
export function BulkheadHere({ model, me, shape, seg, off, onCommit, onClose }: { model: QtoModel; me: string; shape: Shape; seg: number; off: boolean; onCommit: (ops: Op[], label: string) => void; onClose: () => void }) {
  const it = model.itemById.get(shape.ti), room = it?.kind === 'room' ? it.id : goesElsewhere(model, shape.ti) ? it?.rm : null;
  if (!room) return null;
  return <button className="mi" data-edge="bulkhead" disabled={off} onClick={() => { const r = bulkheadOps(model, me, room, shape, seg); if (r) onCommit(r.ops, r.label); onClose(); }}><span className="ck" /><span className="lb">Bulkhead along it</span></button>;
}

interface Pair { f: Pt; t: Pt }
/** one sheet being laid over the other: how it lies now, the points matched so far, the corner picked; what it was before (Backspace) */
interface Lay { at: string; room: string; from: PageRef; mat: Matrix; pts: Pair[]; pick: Pt | null; was: Lay | null }

export function useRoomElsewhere(o: {
  model: QtoModel; modelRef: MutableRefObject<QtoModel>; me: string;
  cur: PageRef | null; page: { w: number; h: number } | null; off: boolean;
  active: TItem | null; step: RoomMode | null; picked: ReadonlySet<string>; roomTool: boolean; f: ShowFilter; hidden: ReadonlySet<string>;
  api: MutableRefObject<SheetApi | null>; over: OverSpec | null; showOver: (from: PageRef | null) => void; fit: () => void;
  commit: (ops: Op[], label: string) => unknown; toast: Toast;
  openSheet: (dwg: string, pg: number, o?: { box?: Box }) => void; pickRoom: (id: string) => void; startStep: (m: RoomMode) => void; toggleGap: (shape: string, seg: number) => void;
}) {
  const { model, cur, off, step, active } = o;
  const pk = cur ? pageKey(cur.dwg, cur.pg) : '';
  /** "Later": not asked again for these two sheets until the window is opened again (the room's panel still offers it) */
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  /** the room whose "Put in place" was pressed in the panel */
  const [forRoom, setForRoom] = useState<{ room: string; pk: string } | null>(null);
  const [lay, setLayS] = useState<Lay | null>(null);
  const layRef = useRef<Lay | null>(null);
  const setLay = (l: Lay | null) => { layRef.current = l; setLayS(l); };
  const [menu, setMenu] = useState<{ g: Ghost; x: number; y: number; p: Pt } | null>(null);

  const rm = (it: TItem | null | undefined) => (it ? (it.kind === 'room' ? it.id : it.rm || null) : null);
  /** the room a ceiling, bulkhead or shadow gap is being drawn for */
  const drawing = step ? (stepsElsewhere(model, step) ? step.room : null) : active && goesElsewhere(model, active.id) ? rm(active) : null;
  const pickedRoom = useMemo(() => { const l = new Set([...o.picked].map((id) => rm(model.itemById.get(id)))); return l.size === 1 ? [...l][0] : null; }, [o.picked, model]);
  /** the room in hand: drawn into, else the one selected in the list or on the sheet */
  const inHand = step?.room ?? rm(active) ?? pickedRoom;

  const asked = forRoom?.pk === pk ? forRoom.room : null, about = asked ?? drawing;
  const need = useMemo(() => (cur && about && !off ? toPlace(model, about, cur) : null), [model, about, off, cur?.dwg, cur?.pg]);
  const pair = need ? pk + '|' + pageKey(need.from.dwg, need.from.pg) : '';
  const ask = need && about && !lay && (asked || !later.has(pair)) ? { room: about, ...need } : null;

  // ---------- laying it by hand ----------
  const begin = (room: string, from: PageRef, mat: Matrix | null) => {
    const m = o.modelRef.current, out = outlinesOfRoom(m, room).find((x) => onPage(x, from));
    if (!cur || !o.page || !out) return;
    o.api.current?.keepShape();
    setMenu(null);
    setLay({ at: pk, room, from, mat: mat ?? firstLay(m, cur, from, out.flat, { x0: 0, y0: 0, x1: o.page.w, y1: o.page.h }), pts: [], pick: null, was: null });
    o.showOver(from);
    if (!mat) o.fit();
  };
  const endLay = () => { if (!layRef.current) return; setLay(null); drag.current = null; o.showOver(null); };
  // (another sheet opened, view only, or one of the two taken off the project: let go)
  useEffect(() => { const l = layRef.current; if (l && (l.at !== pk || off || !model.itemById.has(l.room) || !model.dwgById.has(l.from.dwg))) endLay(); }, [pk, off, model]);
  useEffect(() => { setMenu(null); }, [pk]);
  // "Put in place" pressed in the panel: with a guess the question, else at once
  useEffect(() => { if (asked && need && !need.guess && !lay && o.page) begin(asked, need.from, null); }, [asked, pair, !!o.page]);

  /** a click while laying: a point of the other sheet, then where it belongs on this one */
  const point = (p: Pt) => {
    const l = layRef.current;
    if (!l) return;
    if (!l.pick) { const back = inverse(l.mat); if (back) setLay({ ...l, pick: through(back, p), was: l }); return; }
    const one = { f: l.pick, t: p }, pts = l.pts.length === 1 ? [l.pts[0], one] : [one];
    const mat = pointLay(l.mat, pts[0], pts[1]);
    if (!mat) { o.toast('Those two points are the same: pick a corner further away.', { color: WARN }); return; }
    setLay({ ...l, mat, pts, pick: null, was: l });
  };
  /** the button held down and moved: the whole of it moves (what the press itself set is taken back) */
  const drag = useRef<{ x: number; y: number; p: Pt; from: Lay; on: boolean } | null>(null);
  const pane = {
    onPointerDownCapture: (e: PointerEvent) => {
      // (asked only on the sheet itself: a pane that shows no drawing has no place to give)
      const l = layRef.current, p = l && e.button === 0 && (e.target as Element).tagName === 'CANVAS' ? o.api.current?.at(e.clientX, e.clientY) : null;
      drag.current = l && p ? { x: e.clientX, y: e.clientY, p, from: l, on: false } : null;
    },
    onPointerMoveCapture: (e: PointerEvent) => {
      const d = drag.current;
      if (!d || !layRef.current) return;
      if (!(e.buttons & 1)) { drag.current = null; return; }
      if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      const p = o.api.current?.at(e.clientX, e.clientY);
      if (!p) return;
      d.on = true;
      setLay({ ...d.from, mat: movedLay(d.from.mat, p[0] - d.p[0], p[1] - d.p[1]), pts: [], pick: null, was: d.from });
    },
    onPointerUpCapture: () => { drag.current = null; },
  };
  /** the two sheets are put in place: one step, with the ceilings this room has here from before; the other rooms' are offered */
  const put = (room: string, from: PageRef, mat: Matrix) => {
    if (!cur) return;
    const m = o.modelRef.current, at = { dwg: cur.dwg, pg: cur.pg }, ops = putInPlaceOps(m, at, from, mat, room);
    if (!ops.length) return;
    const mine = new Set(ops.map((x) => x[0]));
    if (!o.commit(ops, `Put ${sheetNo(m, from.dwg, from.pg)} in place over ${sheetNo(m, at.dwg, at.pg)}`)) return;
    const rest = settleAllOps(laidOver(m, at, from, mat), at), more = rest.ops.filter((x) => !mine.has(x[0]));
    const n = new Set(more.map((x) => m.itemById.get(m.shapes.find((s) => s.id === x[0])?.ti ?? '')?.rm)).size;
    endLay(); setForRoom(null);
    o.toast(<span><b>{sheetNo(m, from.dwg, from.pg)}</b> is in place here, for the whole team.{n ? ` ${n} other room${n === 1 ? ' has' : 's have'} a ceiling here from before.` : ''}</span>,
      n ? { action: { label: n === 1 ? 'Put it in place too' : 'Put them in place too', fn: () => { o.commit(settleAllOps(o.modelRef.current, at).ops, 'Ceilings put in place'); } } } : undefined);
  };
  const notNow = () => { if (need) setLater(new Set(later).add(pair)); setForRoom(null); endLay(); };
  /** Esc: the corner picked is let go, else it is left for later; Backspace: one back. true: it was for this */
  const key = (e: KeyboardEvent): boolean => {
    const l = layRef.current;
    if (!l || e.ctrlKey || e.metaKey || e.altKey || (e.key === 'Enter' && (e.target as Element | null)?.tagName === 'BUTTON')) return false;
    if (e.key === 'Escape') { l.pick ? setLay({ ...l, pick: null }) : notNow(); } else if (e.key === 'Backspace') { if (l.was) setLay(l.was); } else if (e.key === 'Enter') put(l.room, l.from, l.mat); else return false;
    e.preventDefault(); e.stopImmediatePropagation();
    return true;
  };

  /** the panel's "Put in place": on the sheet its ceilings are on */
  const place = (room: string) => {
    if (off && cur) { o.toast('View only.'); return; }
    const m = o.modelRef.current, l = partsElsewhere(m, room).filter((x) => x.place !== 'placed' && goesElsewhere(m, x.part));
    const s = (l.find((x) => cur && onPage(x.shape, cur)) ?? l[0])?.shape;
    if (!s) return;
    const ops = settleOps(m, room, s);
    if (ops.length) { o.commit(ops, 'Put in place'); return; }
    setForRoom({ room, pk: pageKey(s.dwg, s.pg) });
    if (!cur || !onPage(s, cur)) o.openSheet(s.dwg, s.pg, { box: s.box });
  };

  // ---------- what is shown ----------
  const all = o.roomTool || !!o.f.what && (['ceiling', 'bulkhead', 'gap'] as const).some((k) => o.f.what!.has(k));
  const ghosts = useMemo(() => (!cur ? null : lay && lay.at === pk ? layGhosts(model, cur, lay.from, lay.mat, o.hidden)
    : ghostsToShow(model, cur, { room: inHand, all, ask: ask?.guess ? ask.room : null, hidden: o.hidden })), [model, pk, lay, inHand, all, ask?.room, !!ask?.guess, o.hidden]);
  /** picking edges on this sheet: the room's outline as it lies here. (A shadow gap: only while no ceiling of it is drawn here - their edges are the same) */
  const edgeShapes = useMemo((): Shape[] => {
    if (!cur || !step || off || (step.k !== 'gap' && step.k !== 'pickLine') || !stepsElsewhere(model, step)) return [];
    if (step.k === 'gap' && (model.roomParts.get(step.room) ?? []).some((p) => goesElsewhere(model, p) && (model.shapesByItem.get(p) ?? []).some((s) => s.k === 'poly' && onPage(s, cur)))) return [];
    return outlinesHere(model, step.room, cur).map((s) => ({ ...s, xo: s.id }));
  }, [model, step, off, pk]);

  const name = (room: string) => o.model.itemById.get(room)?.name ?? 'the room';
  const fromNo = (p: PageRef) => sheetNo(model, p.dwg, p.pg);
  const canvas = {
    ghosts: ghosts?.length ? ghosts : null, ghostPick: lay?.room ?? ask?.room ?? inHand,
    ghostFirst: o.roomTool && !active && !lay,
    onGhost: lay ? undefined : (g: Ghost | null) => {
      if (!g) return;
      o.pickRoom(g.room);
      const out = model.shapes.find((s) => s.id === g.outline);
      if (o.roomTool && out) o.toast(<span><b>{name(g.room)}</b> is measured on {fromNo(out)} already: draw its ceiling here from its panel, or right-click it.</span>);
    },
    onGhostMenu: lay ? undefined : (g: Ghost, x: number, y: number, p: Pt) => setMenu({ g, x, y, p }),
    ...(lay ? {
      keyFirst: key, tool: 'count' as const, readOnly: false, over: o.over && { ...o.over, m: lay.mat, crop: null }, onShape: (k: string, pts: Pt[]) => { if (k === 'pt') point(pts[0]); return null; },
      hintText: lay.pick ? 'Now click where that corner is on this sheet' : 'Drag it, or click a corner of it and then its place',
      // (the place of a corner is on this sheet: not one of the dashed lines' own)
      ghostSnap: !lay.pick, proposals: lay.pick ? [{ p: through(lay.mat, lay.pick), on: true, label: 'this corner' }] : null, onProposal: undefined, edgePick: null, stepBar: null, rail: null, modeStrip: null,
    } : {}),
  };

  // ---------- the question, the bar while laying ----------
  const size = lay && cur ? layOff(model, cur, lay.from, lay.mat, inverse(lay.mat) ? outlinesOfRoom(model, lay.room)[0]?.flat[0] ?? [0, 0] : [0, 0]) : null;
  const bar: ReactNode = lay ? (
    <div className="qto-banner over aligning far24" data-lay={lay.pick ? 'pick' : lay.pts.length}>
      <TIcon k="overlay" />
      <span className="bt"><b>Put {fromNo(lay.from)} in place over this sheet, once.</b> {lay.pick ? 'Now click where that corner is on this sheet.'
        : lay.pts.length === 1 ? 'If it is turned or another size: a second corner, far from the first, then its place.'
          : lay.pts.length ? 'Look at a few rooms: do the dashed lines sit on the walls?' : 'Drag it until the dashed rooms sit right, or click a corner of a dashed room and then where that corner is here.'}
        {size !== null && Math.abs(size) > 0.02 && <span className="warn" data-layoff> It lies {Math.round(Math.abs(size) * 100)} % {size > 0 ? 'larger' : 'smaller'} than the two scales say: check them.</span>}</span>
      <button className="btn sm" data-layturn onClick={() => { const r = outlinesOfRoom(model, lay.room).find((x) => onPage(x, lay.from)); if (r) setLay({ ...lay, mat: turnedLay(lay.mat, mid(r.flat.map((p) => through(lay.mat, p)))), pts: [], pick: null, was: lay }); }} title="A quarter turn, for a sheet drawn the other way round">Turn 90°</button>
      <button className="btn sm primary" data-layok onClick={() => put(lay.room, lay.from, lay.mat)} title="Kept for the whole team; not asked again for these two sheets">It sits right</button>
      <button className="btn sm" data-laylater onClick={notNow} title="Esc">Later</button>
    </div>
  ) : ask ? (
    <div className="qto-banner over far24" data-farask={ask.guess ? 'guess' : 'none'}>
      <TIcon k="overlay" />
      {ask.guess ? <span className="bt"><b>Does the dashed outline sit on {name(ask.room)}?</b> It is drawn on {fromNo(ask.from)}. Asked once for these two sheets.</span>
        : <span className="bt"><b>{name(ask.room)} is drawn on {fromNo(ask.from)}.</b> Lay that sheet over this one, once, so the walls follow the ceiling you draw here.</span>}
      {ask.guess && <button className="btn sm primary" data-faryes onClick={() => put(ask.room, ask.from, ask.guess!)}>Yes</button>}
      <button className={'btn sm' + (ask.guess ? '' : ' primary')} data-farplace onClick={() => begin(ask.room, ask.from, ask.guess)}>Put it in place</button>
      <button className="btn sm" data-farlater onClick={notNow} title="The area counts all the same; the walls go to the room height until it is put in place">Later</button>
    </div>
  ) : null;

  // ---------- right-click on a dashed outline ----------
  const menuEl = menu && cur && (() => {
    const { g } = menu, room = model.fin.roomById.get(g.room), out = model.shapes.find((s) => s.id === g.outline);
    if (!room || !out) return null;
    const here = g.sure ? outlinesHere(model, g.room, cur).find((s) => s.id === g.outline) : undefined;
    // (an arc through a sheet stretched one way has no edges of its own here)
    const hit = here && here.pts.length === out.pts.length ? edgeAt([here], menu.p, Infinity) : null;
    const len = hit ? segLensAt(model, out).lens[hit.seg] : null;
    const on = !!hit && edgeFlags(out.sg[hit.seg]).gap, twice = !on && !!hit && !!gapAlong(model, out, hit.seg);
    const go = (f: () => void) => () => { setMenu(null); f(); };
    const kinds = (model.fin.partsByRoom.get(g.room) ?? []).filter((p) => (room.cs ? p.rk === 'add' && p.cat === 'ceiling' && !p.ak : p.rk === 'ceil'));
    const ceiling = () => {
      const have = kinds.at(-1), made = have ? null : room.cs ? addFinishOps(model, o.me, g.room, 'ceiling') : null;
      const m = room.cs || (have && room.cm === 'manual') ? null : setCeilingModeOps(model, o.me, g.room, 'manual');
      const part = have?.id ?? made?.id ?? m?.ceil;
      if (made) o.commit(made.ops, 'False ceiling'); else if (m) o.commit(m.ops, 'Ceiling drawn');
      o.pickRoom(g.room);
      if (part) o.startStep({ k: room.cs ? 'addArea' : 'ceil', room: g.room, part });
    };
    const lk = model.overAligns.get(pk + '|' + pageKey(out.dwg, out.pg))?.lk;
    return (
      <PopMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
        <div className="mh" data-ghostmenu>{name(g.room)} · drawn on {fromNo(out)}</div>
        <button className="mi" data-ghost="pick" onClick={go(() => o.pickRoom(g.room))}><span className="ck" /><span className="lb">Pick this room</span></button>
        <button className="mi" data-ghost="ceiling" disabled={off} onClick={go(ceiling)}><span className="ck" /><span className="lb">Draw its {room.cs ? 'false ceiling' : 'ceiling'} here</span></button>
        {hit && here && <>
          <div className="msec">The nearest edge{len ? ` (${fq(len, 'len')} m)` : ''}</div>
          <button className="mi" data-ghost="gap" disabled={off || twice} title={twice ? 'A ceiling of the room has its shadow gap along this edge already: it counts once' : undefined} onClick={go(() => o.toggleGap(out.id, hit.seg))}><span className="ck">{on ? '✓' : ''}</span><span className="lb">Shadow gap here</span></button>
          <button className="mi" data-ghost="bulkhead" disabled={off} onClick={go(() => { const r = bulkheadOps(model, o.me, g.room, { ...here, xo: here.id }, hit.seg); if (r) o.commit(r.ops, r.label); })}><span className="ck" /><span className="lb">Bulkhead along it</span></button>
        </>}
        <div className="msep" />
        <button className="mi" data-ghost="go" onClick={go(() => o.openSheet(out.dwg, out.pg, { box: out.box }))}><span className="ck" /><span className="lb">Go to it on {fromNo(out)}</span></button>
        <button className="mi" data-ghost="again" disabled={off} onClick={go(() => (lk ? o.toast(`The place of ${fromNo(out)} is locked: unlock it with the overlay button of the sheet bar.`, { color: WARN }) : begin(g.room, { dwg: out.dwg, pg: out.pg }, alignBetween(model, cur, out))))}><span className="ck" /><span className="lb">Put {fromNo(out)} in place again…</span></button>
      </PopMenu>
    );
  })();

  /** a ceiling, bulkhead or floor area just drawn: it counts as often as its outline; a ceiling or bulkhead for a room of another
   *  sheet: which outline it is for */
  const drawnFor = (part: TItem, id: string, pts: Pt[]): Op[] => {
    const m = o.modelRef.current;
    if (!cur || !part.rm) return [];
    const xo = goesElsewhere(m, part.id) ? outlineFor(m, part.rm, cur, pts) : null, n = repeatOf(m, part.id, cur, pts);
    return [...(xo ? [[id, 'xo', xo] as Op] : []), ...(n !== 1 ? [[id, 'm', n] as Op] : [])];
  };

  return { laying: !!lay, canvas, pane, bar, menu: menuEl, key, place, edgeShapes, drawnFor };
}
const mid = (r: Pt[]): Pt => { const x = r.map((p) => p[0]), y = r.map((p) => p[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2]; };
