// v0.24 (item 4) an area take-off with a height, on screen: a shaft drawn on the plan, its walls = perimeter × height.
// The fields of the Size section, what the names of its two m² figures are, and the question about a link that still
// takes the plan area. What the figures do is in engine/qto/areaheight.ts.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Op } from '../../engine/types';
import { MEASURE_LABEL, countsAs, type Link, type Measure, type QtoModel, type TItem } from '../../engine/qto/model';
import { areaHeightOps, areaMoves, asksWallArea, canHaveHeight, countsAsChange, useWallAreaOps, type Move } from '../../engine/qto/areaheight';
import { measureForUnit } from '../../engine/qto/units';
import { m2, q as fmt } from './numfmt';
import { Num } from './Panels15';

/** a measure's name on this take-off: with a height it has two areas, so its "Area" is its "Plan area" */
export const measureName = (it: Pick<TItem, 'ah'>, ms: Measure): string => (ms === 'area' && it.ah ? 'Plan area' : MEASURE_LABEL[ms]);

/** Height and Thickness of an area, both optional */
export function AreaFields({ model, it, onCommit }: { model: QtoModel; it: TItem; onCommit: (ops: Op[], label: string) => void }) {
  return (
    <>
      {canHaveHeight(it) && <Num name="ah" label="Height" suffix="m" value={it.ah ?? null} placeholder="optional" onSave={(v) => onCommit(areaHeightOps(model, it.id, v), 'Height')} title="Perimeter × height = wall area" />}
      <Num name="d" label="Thickness" suffix="m" value={it.d} placeholder="optional" onSave={(v) => onCommit([[it.id, 'd', v]], 'Thickness')} title="Area × thickness = volume" />
    </>
  );
}

// "Counts as" pressed where it would move a figure in use: nothing is changed, the question (UseWallArea, in the same panel)
// asks. For these take-offs only: gone with the panel, or when others are selected.
let asked: { key: string; what: 'warea' | 'area' } | null = null;
const heard = new Set<() => void>();
const ask = (a: typeof asked) => { asked = a; for (const f of heard) f(); };
const onAsk = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
const keyOf = (items: TItem[]) => items.map((it) => it.id).join(' ');

/** "Counts as: Wall area / Plan area" chosen, for one take-off or several: at once, or the question first */
export function pickCountsAs(model: QtoModel, items: TItem[], what: 'warea' | 'area', onCommit: (ops: Op[], label: string) => void) {
  const c = countsAsChange(model, items.map((it) => it.id), what);
  if (c.moves.length) return ask({ key: keyOf(items), what });
  ask(null);
  if (c.ops.length) onCommit(c.ops, items.length > 1 ? `Counts as (${items.length} take-offs)` : 'Counts as');
}

/** under the fields: what a height is for; with one, which of the two areas counts */
export function AreaCounts({ model, it, ro, onCommit }: { model: QtoModel; it: TItem; ro: boolean; onCommit: (ops: Op[], label: string) => void }) {
  if (!canHaveHeight(it)) return null;
  if (!it.ah) return <p className="hint area24" data-areahint>For shaft walls: draw the shaft on the plan and give its height.</p>;
  const now = countsAs(it), q = model.qty.get(it.id);
  const opt = (k: 'warea' | 'area', label: string, title: string) => (
    <button type="button" className={now === k ? 'on' : ''} data-countsas={k} disabled={ro} title={title} onClick={() => pickCountsAs(model, [it], k, onCommit)}>{label}</button>
  );
  return (
    <div className="countsas24">
      <span className="k" title="Its figure in the list, and what a new link to an m² line takes">Counts as</span>
      <span className="seg">
        {opt('warea', 'Wall area', `Perimeter × height: ${m2(q?.warea ?? 0)}`)}
        {opt('area', 'Plan area', `As drawn: ${m2(q?.area ?? 0)}`)}
      </span>
    </div>
  );
}

/** a wall-area link of a take-off whose height was taken out since, or an area / volume link of a finish on lines left without a
 *  height: it brings 0 */
export const lostHeight = (it: Pick<TItem, 'ah' | 'h' | 'lf'>, l: Pick<Link, 'q'>): boolean => (l.q === 'warea' && !it.ah) || (!!it.lf && !it.h && (l.q === 'area' || l.q === 'vol'));

/** what a choice would do to the figures in use: "2.1 Plaster to walls: 5.00 → 29.00 m2" */
function Moves({ list }: { list: Move[] }) {
  const fig = (x: number, unit: string) => fmt(x, measureForUnit(unit) ?? 'area');
  const cut = (s: string) => (s.length > 60 ? s.slice(0, 58).trimEnd() + '…' : s);
  return (
    <>
      {list.slice(0, 4).map((x) => <span key={x.id} data-move title={x.name} style={{ flexBasis: '100%' }}>{cut(x.name) || 'A line of the BOQ'}: {fig(x.was, x.unit)} → <b>{fig(x.now, x.unit)}</b> {x.unit}</span>)}
      {list.length > 4 && <span style={{ flexBasis: '100%' }} title={list.slice(4).map((x) => x.name).join('\n')}>and {list.length - 4} more</span>}
    </>
  );
}

/** the question, with the figures it moves: nothing changes until it is answered. It is here for links that take the plan area,
 *  and when "Counts as" would move a figure in use */
export function UseWallArea({ model, items, ro, onCommit }: { model: QtoModel; items: TItem[]; ro: boolean; onCommit: (ops: Op[], label: string) => void }) {
  const a = useSyncExternalStore(onAsk, () => asked), key = keyOf(items), want = a?.key === key ? a.what : null;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => () => { if (asked?.key === key) ask(null); }, [key]);
  useEffect(() => { if (want) box.current?.scrollIntoView({ block: 'nearest' }); }, [want]);
  const open = useMemo(() => items.map((it) => ({ it, u: asksWallArea(model, it) })).filter((x) => x.u), [model, key]);
  const c = useMemo(() => {
    if (want) return countsAsChange(model, items.map((it) => it.id), want);
    const ops = open.flatMap((x) => useWallAreaOps(model, x.it.id));
    return { ops, moves: areaMoves(model, ops) };
  }, [model, key, want, open]);
  if (want) return (
    <div className="ask24" data-usewallarea={want} ref={box}>
      <span><b>{want === 'warea' ? 'Use the wall area?' : 'Count it as plan area?'}</b> {c.moves.length === 1 ? 'This figure changes:' : 'These figures change:'}</span>
      <Moves list={c.moves} />
      <span style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
        {!ro && <button className="btn sm" data-change onClick={() => { ask(null); onCommit(c.ops, items.length > 1 ? `Counts as (${items.length} take-offs)` : 'Counts as'); }}>Change it</button>}
        <button className="btn sm" data-leave onClick={() => ask(null)}>Leave it</button>
      </span>
    </div>
  );
  if (!open.length) return null;
  const { it, u } = open[0];
  const where = u!.links ? 'Linked by its plan area.' : u!.finish ? 'In Finalize it counts by its plan area.' : 'In its room it counts by its plan area.';
  const q = model.qty.get(it.id)!;
  return (
    <div className="ask24" data-usewallarea>
      <span>{items.length === 1 ? <>{where} <span className="faint">{m2(q.area)}</span></> : `${open.length} of them ${open.length === 1 ? 'is' : 'are'} linked by plan area.`}</span>
      {!ro && <Moves list={c.moves} />}
      {!ro && <button className="btn sm" title="Their links to the BOQ take the wall area from now on" onClick={() => onCommit(c.ops, 'Wall area to the BOQ')}>Use the wall area{items.length === 1 && q.warea !== undefined ? ` (${m2(q.warea)})` : ''}</button>}
    </div>
  );
}
