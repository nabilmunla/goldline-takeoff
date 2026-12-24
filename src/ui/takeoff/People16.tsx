// v0.16 (group e, item 27): each person's measurements on a shared drawing.
//  - People ▾ on the sheet bar and in Finalize: a QS has one switch (show other people's take-offs, to look at only);
//    estimators and administrators tick whose are shown, and can switch on "Edit other people's shapes".
//  - "Also in use by <name>" for the sheet open.
//  - In the properties of a take-off: who drew the selected shape (and who edited it since), and the split of
//    a total the shapes on screen don't explain.
// What is counted never changes: the BOQ, the estimate and every file are everyone's. v0.24: the figures on screen follow
// People ▾, and the sign says so (FilterBar.tsx).
import { useRef, useState } from 'react';
import type { PresenceInfo } from '../../engine/types';
import { MEASURE_UNIT, type QtoModel, type Shape, type TItem } from '../../engine/qto/model';
import { isMine, ownerSplit, ownerText } from '../../engine/qto/owners';
import { colorFor } from '../../engine/ids';
import { initials } from '../format';
import { Popover } from './Popover';
import type { FilterCtl } from './FilterBar';
import { q as fq, useQtoFmt } from './numfmt';

const Ico = () => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden>
    <circle cx="6" cy="5.5" r="2.4" /><path d="M1.8 13.5c.4-2.4 2.1-3.8 4.2-3.8s3.8 1.4 4.2 3.8" />
    <circle cx="11.6" cy="6.2" r="1.9" /><path d="M11.2 9.8c1.7 0 3 1.1 3.3 3" />
  </svg>
);

/** whose is shown, said in a word or two on the button */
function stateText(pick: ReadonlySet<string> | null, me: string, nameOf: (u: string) => string) {
  if (!pick) return 'everyone';
  if (pick.size !== 1) return pick.size + ' people';
  return pick.has(me) ? 'mine' : nameOf([...pick][0]);
}

/** People ▾: whose take-offs are shown - on the drawing, in the list, in the BOQ tab and in Finalize (v0.24: the one filter,
 *  FilterBar.tsx). On the sheet bar it has the switch for editing other people's shapes too */
export function PeopleButton({ ctl, editOthers, onEditOthers, hiddenHere }: {
  ctl: FilterCtl;
  editOthers?: boolean;
  /** not given / null: no such switch here (a QS, view only, Finalize) */
  onEditOthers?: ((v: boolean) => void) | null;
  /** shapes on this sheet not shown because of the choice */
  hiddenHere?: number;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const { me, qs, nameOf } = ctl, pick = ctl.f.people;
  const people = ctl.people.some((x) => x.username === me) ? ctl.people : [{ username: me, n: 0 }, ...ctl.people];
  // me first, then the others as listed (most shapes first)
  const list = [...people.filter((x) => x.username === me), ...people.filter((x) => x.username !== me)];
  const mine = !!pick && pick.size === 1 && pick.has(me);
  // (as in Show ▾: from "Everyone" the first tick is that person alone; the last one off, or everyone on, is everyone again -
  //  people who measure later are shown too)
  const tick = (u: string) => {
    const n = new Set(pick ?? []);
    n.has(u) ? n.delete(u) : n.add(u);
    ctl.set({ people: !n.size || list.every((x) => n.has(x.username)) ? null : n });
  };
  return (
    <>
      <button
        ref={btn}
        className={'btn sm ghost peoplebtn fltbtn' + (pick ? ' on' : '') + (open ? ' open' : '')}
        data-people-btn
        title={"Whose take-offs are shown: on the drawing, in the list, in the BOQ tab and in Finalize" + (hiddenHere ? ` — ${hiddenHere} shape${hiddenHere === 1 ? '' : 's'} of other people not shown on this sheet` : '')}
        onClick={() => setOpen((x) => !x)}
      >
        <Ico />
        <span>People</span>
        <span className="pst">{stateText(pick, me, nameOf)}</span>
        <span className="car">▾</span>
      </button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={320} className="fltmenu">
        <div data-people-menu>
          {qs ? (
            <label className="pm-row check tp" data-people-others>
              <input type="checkbox" checked={!pick} onChange={(e) => ctl.setOthers(e.target.checked)} />
              <span className="lb"><b>Show other people's take-offs</b><span className="d">To look at only — they can't be changed. Remembered on this PC.</span></span>
            </label>
          ) : (
            <>
              <button className={'mi' + (!pick ? ' on' : '')} data-people-all onClick={() => ctl.set({ people: null })}><span className="ck">{!pick ? '✓' : ''}</span><span className="lb">Everyone</span></button>
              <button className={'mi' + (mine ? ' on' : '')} data-people-mine onClick={() => ctl.set({ people: new Set([me]) })}><span className="ck">{mine ? '✓' : ''}</span><span className="lb">Only mine</span></button>
              <div className="msep" />
              {list.map((x) => (
                <label key={x.username} className="pm-row check tp" data-people-user={x.username}>
                  <input type="checkbox" checked={!!pick?.has(x.username)} onChange={() => tick(x.username)} />
                  <span className="avatar xs" style={{ background: colorFor(x.username) }}>{initials(nameOf(x.username))}</span>
                  <span className="lb">{nameOf(x.username)}{x.username === me ? ' (you)' : ''}</span>
                  <span className="faint num">{x.n} shape{x.n === 1 ? '' : 's'}</span>
                </label>
              ))}
              {onEditOthers && (
                <>
                  <div className="msep" />
                  <label className={'pm-row check tp editsw' + (editOthers ? ' on' : '')} data-people-edit>
                    <input type="checkbox" checked={!!editOthers} onChange={(e) => onEditOthers(e.target.checked)} />
                    <span className="lb"><b>Edit other people's shapes</b><span className="d">Off: theirs are view only. On (until the project is closed): a change keeps the shape theirs and adds you as a joint owner, in its history.</span></span>
                  </label>
                </>
              )}
            </>
          )}
          <div className="pm-note">The totals on screen follow this. Links, the filled BOQ and Export always count everyone.</div>
        </div>
      </Popover>
    </>
  );
}

/** "Editing other people's shapes ✕" on the sheet bar while the switch is on: the state always in sight */
export function EditOthersChip({ onOff }: { onOff: () => void }) {
  return (
    <button className="btn sm editothers" data-edit-others title="Other people's shapes can be changed now (you become a joint owner of what you change). Click to make them view only again." onClick={onOff}>
      <span className="t">✎ Editing others' shapes</span> <span className="x">✕</span>
    </button>
  );
}

/** "Also in use by Sara Khan" (+N) for the sheet open; without a name for a quantity surveyor (whoIsSeen) */
export function InUseBy({ people, unnamed }: { people: PresenceInfo[]; unnamed: boolean }) {
  if (!people.length) return unnamed ? <span className="inuse" data-inuse title="Somebody else has this sheet open now: check you are not taking off the same things twice">Also in use now</span> : null;
  const names = [...new Set(people.map((o) => o.u))];
  return (
    <span className="inuse" data-inuse title={'Also on this sheet now: ' + names.join(', ') + ' — check you are not taking off the same things twice'}>
      <span className="avatars">{people.slice(0, 3).map((o) => <span key={o.w} className="avatar xs" style={{ background: o.color }}>{initials(o.u)}</span>)}</span>
      <span>Also in use by <b>{names[0]}</b>{names.length > 1 ? ` +${names.length - 1}` : ''}</span>
    </span>
  );
}

/**
 * In the properties of a take-off: who drew the selected shapes of it (and who edited them since), and - when some
 * of its shapes are not shown - its total split between what is shown and what is not.
 */
export function OwnerBits({ model, it, me, nameOf, selected, shown, qs, locked }: {
  model: QtoModel;
  it: TItem;
  me: string;
  nameOf: (u: string) => string;
  selected: Set<string>;
  /** shown on the drawing for the people chosen (People ▾) */
  shown: (s: Shape) => boolean;
  /** a QS on his own shapes: "Yours · others"; else "Shown · not shown" */
  qs: boolean;
  /** view only for this person */
  locked: (s: Shape) => boolean;
}) {
  useQtoFmt();
  const all = model.shapesByItem.get(it.id) ?? [];
  const sel = all.filter((s) => selected.has(s.id));
  const hidden = all.some((s) => !shown(s));
  const split = hidden ? ownerSplit(model, it, qs ? (s) => isMine(model, s, me) : shown) : null;
  const byText = new Map<string, number>();
  for (const s of sel) { const t = ownerText(model, s, nameOf); byText.set(t, (byText.get(t) ?? 0) + 1); }
  if (!split && !byText.size) return null;
  const nLocked = sel.filter(locked).length;
  return (
    <div className="ownerbits" data-owner-bits>
      {byText.size > 0 && (
        <div className="ob-by" data-owner={[...byText.keys()].join(' | ')}>
          <span className="k">{sel.length === 1 ? 'This shape' : `${sel.length} shapes selected`}</span>
          <span className="v">{[...byText].map(([t, n]) => (byText.size > 1 || sel.length > 1 ? `${t} (${n})` : t)).join('; ')}{nLocked ? <span className="vo"> · view only</span> : null}</span>
        </div>
      )}
      {split && (
        <div className="ob-split" data-owner-split title={'Everyone’s shapes count in the BOQ and in every file, also those not shown now (People ▾ shows them).'}>
          <span>{qs ? 'Yours' : 'Shown'} <b className="num">{fq(split.mine, split.ms)}</b> {MEASURE_UNIT[split.ms]}</span>
          <span className="sep">·</span>
          <span>{qs ? 'others' : 'not shown'} <b className="num">{fq(split.others, split.ms)}</b> {MEASURE_UNIT[split.ms]}</span>
          <span className="faint">({split.nOthers} shape{split.nOthers === 1 ? '' : 's'})</span>
        </div>
      )}
    </div>
  );
}
