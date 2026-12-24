// v0.18.1 (Nabil, 11 Nov: "the least used tools like line and area and so on are shown, while the others are hidden.
// maybe group them by architecture, structure, general, etc.?") - the tool bar by discipline: General, Architecture,
// Structure, Annotate, View. Each group shows its tools as buttons (the ones ticked in Customize) and ▾ lists all of
// them. Short of room, the bar gives way in one fixed order (GIVE_WAY). Customize (⚙ on a wide bar, the last line of every
// list): which tools are buttons, their order and the groups' order - for this user on this PC.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { TIcon } from './ticons';
import { PopMenu } from './Sheets16';

export type TbGroupId = 'general' | 'arch' | 'struct' | 'annot' | 'view';
export interface TbItem {
  id: string;
  label: string;
  /** a ticons key, or a drawing of its own */
  icon: string | ReactNode;
  key?: string;
  hint: string;
  on?: boolean;
  disabled?: boolean;
  /** its family's colour (measure, block, finish, struct, note) */
  cat?: string;
  /** the button's own text when it says more than the label ("Snap off", "Magnifier ×2") */
  text?: string;
  /** its words on a line of a list, when they say more than the button's ("Display: decimals, lines, labels…") */
  mtext?: string;
  /** the button's face in place of icon + text (the Display button's sample number) */
  face?: ReactNode;
  /** a toggle (Snap, Ortho...) rather than a tool */
  aux?: boolean;

  /** v0.25 in the ▾ menu behind one line of this name, which opens those that share it */
  under?: string;
  /** attributes on its button / on its line in the ▾ menu (kept for the tests: data-aid, data-structpick...) */
  attrs?: Record<string, string>;
  mattrs?: Record<string, string>;
  run: () => void;
}
export interface TbGroup { id: TbGroupId; label: string; items: TbItem[] }

export const TB_GROUP_LABEL: Record<TbGroupId, string> = { general: 'General', arch: 'Architecture', struct: 'Structure', annot: 'Annotate', view: 'View' };
/** in the group's ▾ only, until ticked in Customize */
const DEFAULT_MENU_ONLY = new Set(['sw', 'drop', 'stair', 'sog', 'raft', 'colmarks', 'swmarks', 'ftgmarks', 'beammarks', 'wallmarks', 'rwmarks', 'copyarea']);
/**
 * Short of room, one step at a time until it fits: a button goes into its group's ▾ (each group keeps its first one), a group
 * goes under », a group folds into its icon with ▾. What is used all day goes last: Area, Length, Count, Wall, Room, Beam,
 * Note and Snap are buttons at 1366 px with both panels open (review 2, M1).
 * A tool in use that is not a button comes out of its ▾ and takes only its own group's place (0.24, U7): no other group
 * moves under the mouse.
 */
type Step = { hide: string } | { more: TbGroupId } | { fold: TbGroupId };
const GIVE_WAY: Step[] = [
  ...['loupe', 'cross', 'opening', 'door', 'tagcount', 'rw', 'ftg', 'shear', 'slab', 'measure', 'hole', 'col', 'display', 'ortho'].map((hide) => ({ hide })),
  { more: 'annot' }, { more: 'struct' }, { hide: 'count' }, { more: 'view' }, { hide: 'line' }, { hide: 'room' }, { hide: 'area' },
  { fold: 'arch' }, { fold: 'general' }, { more: 'arch' }, { more: 'general' },
];

interface Prefs { groups?: TbGroupId[]; vis?: Record<string, boolean>; order?: Partial<Record<TbGroupId, string[]>> }
const KEY = (user: string) => 'qto.toolbar.v1.' + (user || 'x');
function loadPrefs(user: string): Prefs {
  try { const v = JSON.parse(localStorage.getItem(KEY(user)) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
const byOrder = <T,>(xs: T[], id: (x: T) => string, order: string[] | undefined) => {
  if (!order?.length) return xs;
  const ix = new Map(order.map((k, i) => [k, i]));
  return xs.map((x, i) => ({ x, i })).sort((a, b) => (ix.get(id(a.x)) ?? 1e3 + a.i) - (ix.get(id(b.x)) ?? 1e3 + b.i)).map((o) => o.x);
};
const shownOf = (p: Prefs, id: string) => p.vis?.[id] ?? !DEFAULT_MENU_ONLY.has(id);
const iconOf = (it: TbItem, size?: number) => (typeof it.icon === 'string' ? <TIcon k={it.icon} size={size} /> : it.icon);

export function ToolBarGroups({ groups, user, after, onList }: { groups: TbGroup[]; user: string; after?: ReactNode; /** a list opens: what hangs under its button closes */ onList: () => void }) {
  const [prefs, setPrefs] = useState<Prefs>(() => loadPrefs(user));
  useEffect(() => setPrefs(loadPrefs(user)), [user]);
  const save = (p: Prefs) => { setPrefs(p); setLevel(0); setFit(false); try { localStorage.setItem(KEY(user), JSON.stringify(p)); } catch { /* full */ } };
  const ordered = byOrder(groups, (g) => g.id, prefs.groups).map((g) => ({ ...g, items: byOrder(g.items, (i) => i.id, prefs.order?.[g.id]) }));
  // ---- room on the bar: how many steps of GIVE_WAY are taken (worked out before the bar is painted)
  const [level, setLevel] = useState(0);
  const [, setTick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const lastW = useRef(0);
  // (a group's first button never goes, and what is no button has no step)
  const firsts = new Set(ordered.map((g) => g.items.find((i) => shownOf(prefs, i.id))?.id ?? ''));
  const steps = GIVE_WAY.filter((s) => !('hide' in s) || (!firsts.has(s.hide) && shownOf(prefs, s.hide)));
  /** the level is worked out without what a tool in use brings out; then that is squeezed into its own group */
  const [fit, setFit] = useState(false);
  const [squeeze, setSqueeze] = useState<{ id: string; n: number }>({ id: '', n: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    lastW.current = el.clientWidth;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      // (another width: worked out again from everything open - before the bar is painted)
      if (Math.abs(w - lastW.current) > 1) { setLevel(0); setFit(false); } else setTick((t) => t + 1);
      lastW.current = w;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const taken = steps.slice(0, level);
  const autoHidden = new Set(taken.map((s) => ('hide' in s ? s.hide : '')));
  const folded = new Set(taken.map((s) => ('fold' in s ? s.fold : '')));
  const under = new Set(taken.map((s) => ('more' in s ? s.more : '')));
  const inBar = ordered.filter((g) => !under.has(g.id));
  const inMore = ordered.filter((g) => under.has(g.id));
  const visOf = (g: TbGroup) => g.items.filter((i) => shownOf(prefs, i.id) && !autoHidden.has(i.id));
  /** the tool in use that is not a button now (one at a time), and how many steps its group can give way */
  let out: { it: TbItem; max: number } | null = null;
  if (fit) for (const g of inBar) {
    const it = g.items.find((i) => i.on && !i.aux);
    if (!it) continue;
    const v = visOf(g);
    if (!folded.has(g.id) && !v.includes(it)) out = { it, max: v.length + 1 };
    break;
  }
  const sq = out && squeeze.id === out.it.id ? squeeze.n : 0;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const over = el.scrollWidth > el.clientWidth;
    if (!fit) { if (over && level < steps.length) setLevel(level + 1); else setFit(true); }
    else if (over && out && sq < out.max) setSqueeze({ id: out.it.id, n: sq + 1 });
    else if (over && level < steps.length) { setLevel(level + 1); setFit(false); }
  });
  const [menu, setMenu] = useState<{ g: TbGroupId | 'more'; x: number; y: number } | null>(null);
  const [open, setOpen] = useState('');
  const [custom, setCustom] = useState<{ x: number; y: number } | null>(null);
  const openAt = (e: React.MouseEvent, g: TbGroupId | 'more') => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); onList(); setOpen(''); setMenu({ g, x: r.left, y: r.bottom + 4 }); };

  const button = (it: TbItem, bare = false) => (
    <button
      key={it.id}
      {...it.attrs}
      data-tb={it.id}
      data-cat={it.cat}
      className={'qtool' + (bare ? ' bare' : '') + (it.aux ? ' aux' : '') + (it.on ? ' on' + (it.aux ? (it.id === 'snap' ? ' snap' : ' aid') : '') : '')}
      aria-pressed={it.aux ? !!it.on : undefined}
      disabled={it.disabled}
      title={`${it.label}${it.key ? ' (' + it.key + ')' : ''} — ${it.hint}`}
      onMouseDown={it.face ? (e) => e.preventDefault() : undefined}
      onClick={it.run}
    >
      {it.face ?? <>{iconOf(it)}<span>{it.text ?? it.label}</span></>}
    </button>
  );
  const menuLine = (it: TbItem) => (
    <span key={it.id}>
    <button {...it.mattrs} data-tbpick={it.id} className={'mi' + (it.on ? ' on' : '')} disabled={it.disabled} title={it.hint} onClick={() => { setMenu(null); it.run(); }}>
      <span className="ck">{iconOf(it, 13)}</span><span className="lb">{it.mtext ?? it.text ?? it.label}</span>{it.key && <span className="kb">{it.key}</span>}
    </button>
    </span>
  );
  const menuGroup = menu ? (menu.g === 'more' ? inMore : ordered.filter((g) => g.id === menu.g)) : [];
  return (
    <>
      <div className="tbgroups" ref={box} data-tbgroups data-level={level}>
        {inBar.map((g) => {
          const on = g.items.find((i) => i.on && !i.aux);
          if (folded.has(g.id)) {
            // (folded: one button with the icon of its tool in use, else of its first; a click lists them all)
            const face = on ?? g.items[0];
            return (
              <div key={g.id} className={'qto-tools tbg folded' + (on ? ' hason' : '')} data-tbg={g.id}>
                <button className={'qtool tbfold' + (on ? ' on' : '')} data-cat={face?.cat} data-tbcaret={g.id} {...(g.id === 'struct' ? { 'data-structmenu': '' } : {})} title={`${g.label}: ${g.items.map((i) => i.label).join(', ')}`} onClick={(e) => openAt(e, g.id)}>
                  {face && iconOf(face)}<span>▾</span>
                </button>
              </div>
            );
          }
          // (the one in use takes the place of the group's last ones, and its name goes when even that is not enough)
          const own = visOf(g), mine = out && g.items.includes(out.it) ? out.it : null;
          const kept = new Set(mine ? [...own.slice(0, Math.max(0, own.length - sq)), mine] : own);
          const vis = g.items.filter((i) => kept.has(i));
          return (
            <div key={g.id} className="qto-tools tbg" data-tbg={g.id} title={g.label}>
              {vis.map((i) => button(i, i === mine && sq > own.length))}
              <button className="qtool caret tbg-caret" data-tbcaret={g.id} {...(g.id === 'struct' ? { 'data-structmenu': '' } : {})} title={`${g.label}: all of them${vis.length < g.items.length ? ' (' + (g.items.length - vis.length) + ' more here)' : ''}`} onClick={(e) => openAt(e, g.id)}>▾</button>
            </div>
          );
        })}
        {inMore.length > 0 && (
          <div className="qto-tools tbg">
            <button className={'qtool tbfold' + (inMore.some((g) => g.items.some((i) => i.on && !i.aux)) ? ' on' : '')} data-tbmore title={'More: ' + inMore.map((g) => g.label).join(', ')} onClick={(e) => openAt(e, 'more')}>
              <span className="tbmore">»</span><span>More</span>
            </button>
          </div>
        )}
      </div>
      <button className="qtool aux tbcust" data-tbcustom title="Customize the tool bar: which tools are buttons, their order (for you, on this PC)" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setCustom({ x: r.left, y: r.bottom + 4 }); }}>
        <TIcon k="cog" />
      </button>
      {after}
      {menu && (
        <PopMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} className={'tbmenu' + (menuGroup.some((g) => g.id === 'struct') ? ' structmenu' : '')}>
          {menuGroup.map((g) => (
            <div key={g.id} data-tbmenu={g.id}>
              <div className="mh">{g.label}</div>
              {g.items.filter((i) => !i.under).map(menuLine)}
              {[...new Set(g.items.flatMap((i) => i.under ?? []))].map((u) => (
                <span key={u}>
                  <button className="mi" data-tbunder={g.id} aria-expanded={open === u} onClick={() => setOpen((x) => (x === u ? '' : u))}><span className="ck">{open === u ? '▾' : '▸'}</span><span className="lb">{u}</span></button>
                  {open === u && <div className="tbunder">{g.items.filter((i) => i.under === u).map(menuLine)}</div>}
                </span>
              ))}
            </div>
          ))}
          <div className="msep" />
          <button className="mi" data-tbcustommi onClick={() => { setCustom({ x: menu.x, y: menu.y }); setMenu(null); }}><span className="ck"><TIcon k="cog" size={13} /></span><span className="lb">Customize the tool bar…</span></button>
        </PopMenu>
      )}
      {custom && <Customize groups={ordered} prefs={prefs} x={custom.x} y={custom.y} onSave={save} onClose={() => setCustom(null)} />}
    </>
  );
}

function Customize({ groups, prefs, x, y, onSave, onClose }: { groups: TbGroup[]; prefs: Prefs; x: number; y: number; onSave: (p: Prefs) => void; onClose: () => void }) {
  const moveGroup = (i: number, d: -1 | 1) => {
    const ids = groups.map((g) => g.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    onSave({ ...prefs, groups: ids });
  };
  const moveItem = (g: TbGroup, i: number, d: -1 | 1) => {
    const ids = g.items.map((t) => t.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    onSave({ ...prefs, order: { ...prefs.order, [g.id]: ids } });
  };
  const setVis = (id: string, v: boolean) => onSave({ ...prefs, vis: { ...prefs.vis, [id]: v } });
  return (
    <PopMenu x={x} y={y} onClose={onClose} className="tbcustom">
      <div className="mh">Tool bar <span className="faint">— ticked: a button; the rest: in the group’s ▾ (for you, on this PC)</span></div>
      <div className="tbc-body" data-tbcustom-pop>
        {groups.map((g, gi) => (
          <section key={g.id} data-tbc-group={g.id}>
            <div className="tbc-gh">
              <b>{g.label}</b>
              <span className="grow" />
              <button className="btn icon ghost sm" disabled={gi === 0} title="Move the group left" onClick={() => moveGroup(gi, -1)}>‹</button>
              <button className="btn icon ghost sm" disabled={gi === groups.length - 1} title="Move the group right" onClick={() => moveGroup(gi, 1)}>›</button>
            </div>
            {g.items.map((it, i) => (
              <div key={it.id} className="tbc-row">
                <label className="check tp">
                  <input type="checkbox" data-tbc-vis={it.id} checked={shownOf(prefs, it.id)} onChange={(e) => setVis(it.id, e.target.checked)} />
                  <span className="ck">{iconOf(it, 13)}</span> {it.label}{it.key && <span className="kb">{it.key}</span>}
                </label>
                <span className="grow" />
                <button className="btn icon ghost sm" disabled={i === 0} title="Earlier" onClick={() => moveItem(g, i, -1)}>↑</button>
                <button className="btn icon ghost sm" disabled={i === g.items.length - 1} title="Later" onClick={() => moveItem(g, i, 1)}>↓</button>
              </div>
            ))}
          </section>
        ))}
      </div>
      <div className="tbc-foot">
        <button className="btn sm" data-tbc-reset onClick={() => onSave({})}>Back to the default</button>
        <span className="grow" />
        <button className="btn sm primary" onClick={onClose}>Done</button>
      </div>
    </PopMenu>
  );
}
