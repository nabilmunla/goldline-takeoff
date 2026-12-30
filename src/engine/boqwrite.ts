// v0.24 (item 9) changing the BOQ of a hub (hub.ts): import, replace, delete, put back. commitBoq is the ONLY door: nothing
// else in the app commits a person's BOQ change to a hub. (A take-off's additional items keep their own way in, hub.ts
// pushAdditionalOps: only its own qx_ / qa_ lines.)
//
// Links hang on line ids. So a line that is matched keeps its id, and a line that is not in the new BOQ is marked `del`, never
// removed: its links stay in the take-offs, count nowhere, and wake up when the line comes back (put back, or the same BOQ
// imported again). `del` is known to every version: no new data format.
import { generateNKeysBetween } from 'fractional-indexing';
import type { Store } from './store';
import type { Op, Value } from './types';
import type { BoqModel, BoqNode, PurgeCheck } from './boq';
import { norm, planToOps, type BuiltImport, type FilePlan } from './boqimport';
import { buildQtoModel, type QtoModel } from './qto/model';
import { measureForUnit } from './qto/units';
import { qaGroupId, QA_GROUP_DESC, type SyncProject } from './qto/bridge';
import { applyLocal, boqChangeOps, canEditBoq, cloneStore, HUB_ROLLBACK_SKIP, sawNow, WHOLE } from './hub';
import { crossedChanges, outAgain, stillAsleep } from './boqcross';
import { sha256Hex } from './legacy';
import { buildModel, isPurged, UNFILED } from './boq';
import { rollbackOps, type BackupFile } from './backups';
import { alignKeys, matchIssue, type IssueLine, type IssueMatch, type IssueUpdate } from './revise';

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

/**
 * Writes a BOQ change to the hub, as one change, with the hub's new revision in it (take-offs take a change over by that number).
 * Throws, and nothing is written, unless `who` may change the BOQ (hub.ts canEditBoq: an administrator; the take-off's
 * maker while no BOQ is in it) - and when the hub is view only or closed, so a caller never says "done" for nothing.
 * Give it the WHOLE change in one call: after the first part of an import a BOQ is there, and its maker may not go on.
 * (A big change is cut into several journal lines by the session itself.) Not on the undo list: undone by the hub's backup,
 * or by the ops the caller kept.
 */
export function commitBoq(session: SyncProject, who: { username: string; isAdmin: boolean }, ops: Op[], label: string): void {
  if (!canEditBoq(session.store, who)) throw new Error('Only an administrator can change the BOQ.');
  if (!ops.length) return;
  const all = boqChangeOps(session.store, ops);
  if (session.readOnly || !session.commit(all, label, { recordUndo: false })) throw new Error('The BOQ is view only here: nothing was changed.');
}

/** what is different on a matched line. 'unit' matters most: its links keep their measure, so the figure is wrong now */
export type LineDiff = 'unit' | 'qty' | 'desc' | 'ref' | 'page';
export interface ReplaceMatch extends IssueMatch {
  diff: LineDiff[];
  /** it was deleted in the hub and comes back */
  back?: boolean;
  /** what is linked to it, where the unit is another now (as GoneLine.links) */
  links?: GoneLine['links'];
}
/** a take-off on this hub, for the links: `store` null = it could not be read (or is of a newer data format) */
export interface ReplaceTakeoff { id: string; name: string; store: Store | null }
export interface GoneLine {
  node: BoqNode;
  /** who links to it: the take-off (project), and the names of what is linked there */
  links: { takeoff: string; name: string; items: string[] }[];
}
export interface ReplaceOpts {
  /** bills that are in none of the files (otherBills) stay as they are (left) instead of going */
  keepOther?: boolean;
  /** these files come beside what is there ("Add bills…", the first import): no line of the BOQ is touched, only deleted lines
   *  that are in the files wake up */
  add?: boolean;
}
/** Every line of the hub's BOQ is in exactly one of kept, changed, gone, left; every line of the new files in exactly one of kept,
 *  changed, added. Additional items (qx_ / qa_) are in none. */
export interface ReplacePlan {
  /** matched and the same; matched and different - a changed unit first, then in the BOQ's order. All keep their ids */
  kept: ReplaceMatch[];
  changed: ReplaceMatch[];
  /** in the new files only */
  added: IssueLine[];
  /** in the hub only (a line already deleted there is not listed; one that matches comes back, under changed or kept) */
  gone: BoqNode[];
  /** those of `gone` that a take-off links to */
  goneLinked: GoneLine[];
  /** lines that stay as they are, in no file (see ReplaceOpts) */
  left: BoqNode[];
  /** bills of the BOQ that no sheet of the files goes with: one bill's new issue brings that bill only. Ask, before the
   *  other bills go */
  otherBills: { bill: BoqNode; items: number }[];
  /** take-offs that could not be read: their links are not in goneLinked - say so before going on */
  unread: number;
  /** the match it was made from, and the files, for replaceOps */
  update: IssueUpdate;
  files: FilePlan[];
  /** a sheet of the files ("file:sheet") -> the bill it becomes */
  bills: Map<string, string>;
  /** the changes of the BOQ it was worked out from (hub.ts sawNow): one that came in since, also one made earlier, makes it old */
  saw: string;
  opts: ReplaceOpts;
}

/** who links to which line: line id -> take-offs -> names of what is linked */
export function linksByLine(takeoffs: ReplaceTakeoff[]): Map<string, GoneLine['links']> {
  const out = new Map<string, GoneLine['links']>();
  for (const t of takeoffs) {
    if (!t.store) continue;
    for (const l of allLinks(buildQtoModel(t.store, null))) {
      const list = out.get(l.line) ?? out.set(l.line, []).get(l.line)!;
      let e = list.find((x) => x.takeoff === t.id);
      if (!e) list.push((e = { takeoff: t.id, name: t.name, items: [] }));
      if (!e.items.includes(l.name)) e.items.push(l.name);
    }
  }
  return out;
}

/** two spellings of one unit (m2, sqm) are not another unit */
const otherUnit = (a: string, b: string) => {
  const x = a.trim().toLowerCase(), y = b.trim().toLowerCase();
  if (x === y) return false;
  const m = measureForUnit(a), k = measureForUnit(b);
  // (feet and metres measure the same thing, and are not the same unit)
  return !m || m !== k || /f|y/.test(x.replace(/[^a-z]/g, '')) !== /f|y/.test(y.replace(/[^a-z]/g, '')) || (m === 'kg' && /^k/.test(x) !== /^k/.test(y));
};

/** Which lines hold a quantity somebody typed over the BOQ's: it stays when the BOQ's changes. The BOQ's own is kept beside it (`q0`).
 *  A line without one: the file had it blank, so a figure in it was typed - unless its whole import has none (a take-off from
 *  before 0.16.3): there the figure is the BOQ's, except where the history shows that somebody changed it after the import. */
function typedOver(hub: Store): (id: string) => boolean {
  const kept = new Set<string>();
  const from = (id: string) => text(hub.get(id, 'src')).split(':')[0];
  for (const [id, ent] of hub.ents) if (typeof ent.get('q0')?.v === 'number') kept.add(from(id));
  return (id) => {
    const q = hub.get(id, 'qty') ?? null, q0 = hub.get(id, 'q0') ?? null;
    if (q0 !== null) return q !== q0;
    if (q === null) return false;
    if (kept.has(from(id))) return true;
    const h = [...(hub.hist.get(id) ?? [])].sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : 0)), first = h[0], cell = hub.cell(id, 'qty')!;
    // (a big import is cut into several journal lines, all with its label)
    const own = h.filter((x) => x.f === 'qty' && x.w === first.w && (x.s === first.s || (!!x.m && x.m === first.m))).pop();
    return cell.v !== (own?.v ?? null);
  };
}

/** What replacing the BOQ by these files would do. Writes nothing. Lines deleted in the hub are matched too, after the living ones:
 *  the BOQ imported again after a delete wakes its links up. */
export function planReplace(hub: Store, takeoffs: ReplaceTakeoff[], files: FilePlan[], admins?: PurgeCheck, opts: ReplaceOpts = {}): ReplacePlan {
  // (as planToOps counts them: files with nothing chosen are no files)
  const used = files.filter((f) => f.sheets.some((s) => s.include && s.cols));
  const model = buildModel(hub, admins);
  const links = linksByLine(takeoffs);
  const key = (fi: number, si: number) => fi + ':' + si;
  const bills = new Map<string, string>(), taken = new Set<string>();
  const pairUp = (u: IssueUpdate) => { for (const p of u.pairs) if (p.bill && !bills.has(key(p.fi, p.si)) && !taken.has(p.bill.id)) { bills.set(key(p.fi, p.si), p.bill.id); taken.add(p.bill.id); } };

  // the living lines first
  const live: IssueUpdate = opts.add
    ? { matches: [], missing: [], pairs: [], added: used.flatMap((f, fi) => f.sheets.flatMap((s, si) => (s.include && s.cols ? s.rows.filter((r) => r.kind === 'item' || r.kind === 'note').map((row) => ({ fi, si, row, where: [f.ref, s.name.trim()].filter(Boolean).join(' · ') })) : []))) }
    : matchIssue(model, hub, used, { replace: true });
  pairUp(live);
  if (opts.add) for (const n of model.byId.values()) if (n.type === 'group') taken.add(n.id);

  // what is new to them against the deleted ones: a copy in which those are back
  let update = live;
  const back = new Set<string>();
  const dead: Op[] = [];
  for (const [id, ent] of hub.ents) {
    const t = ent.get('type')?.v;
    if ((t === 'group' || t === 'item' || t === 'note') && !ent.get('qa')?.v && ent.get('del')?.v === true && !isPurged(hub, id, admins)) dead.push([id, 'del', null]);
  }
  if (dead.length && live.added.length) {
    const copy = cloneStore(hub);
    applyLocal(copy, dead);
    const rest = new Set(live.added.map((l) => l.fi + ':' + l.si + ':' + l.row.r));
    // of several deleted bills that fit: the one with links, then the one deleted last
    const gone = (n: BoqNode) => hub.cell(n.id, 'del')?.t ?? 0;
    const rank = (bill: BoqNode, lines: BoqNode[]) => lines.reduce((a, l) => a + (links.has(l.id) ? 1 : 0), 0) + gone(bill) / 1e14;
    const u = matchIssue(buildModel(copy, admins), copy, used, { replace: true, only: (id) => !model.byId.has(id), rows: (fi, si, r) => rest.has(fi + ':' + si + ':' + r), rank });
    for (const m of u.matches) back.add(m.node.id);
    pairUp(u);
    update = { matches: [...live.matches, ...u.matches], added: u.added, missing: live.missing, pairs: live.pairs.map((p) => (p.bill ? p : u.pairs.find((x) => x.fi === p.fi && x.si === p.si) ?? p)) };
  }

  const place = new Map<string, number>();
  const lines: BoqNode[] = [];
  const walk = (list: BoqNode[]) => { for (const n of list) { place.set(n.id, place.size); if (n.type !== 'group') { if (!n.qa) lines.push(n); } else walk(n.children); } };
  walk(model.roots);
  const typed = typedOver(hub);
  const all = update.matches.map((m): ReplaceMatch => {
    // (no quantity of the BOQ's kept beside it, and nobody typed this one: it is the BOQ's)
    const x = m.node.type === 'item' && m.node.q0 === null && m.node.qty !== null && !typed(m.node.id) ? { ...m, node: { ...m.node, q0: m.node.qty }, qtyChanged: m.line.row.kind === 'item' && m.node.qty !== m.line.row.qty } : m;
    const unit = x.node.type === 'item' && otherUnit(x.node.unit, x.line.row.unit);
    const diff = ([[unit, 'unit'], [x.qtyChanged, 'qty'], [x.descChanged, 'desc'], [x.refChanged, 'ref'], [x.pageChanged, 'page']] as [boolean, LineDiff][]).filter(([on]) => on).map(([, d]) => d);
    return { ...x, diff, ...(back.has(x.node.id) ? { back: true } : {}), ...(unit && links.has(x.node.id) ? { links: links.get(x.node.id) } : {}) };
  });
  const at = (x: ReplaceMatch) => (x.diff[0] === 'unit' ? 0 : 1e9) + (place.get(x.node.id) ?? 5e8);
  const matched = new Set(all.map((x) => x.node.id));

  // the bill a line is in: the heading a sheet came in as, else the top one
  const inBill = new Map<string, BoqNode>();
  const mark = (n: BoqNode, bill: BoqNode | null) => {
    const b = n.type === 'group' && (n.src.split(':').length === 3 || (!bill && !n.children.some((c) => c.type === 'group' && c.src.split(':').length === 3))) ? n : bill;
    if (n.type !== 'group') { if (b) inBill.set(n.id, b); return; }
    for (const c of n.children) mark(c, b);
  };
  for (const r of model.roots) mark(r, null);
  const paired = new Set(bills.values());
  const other = new Map<string, { bill: BoqNode; items: number }>();
  const gone: BoqNode[] = [], left: BoqNode[] = [];
  for (const n of lines) {
    if (matched.has(n.id)) continue;
    const b = inBill.get(n.id);
    const elsewhere = !b || !paired.has(b.id);
    if (elsewhere && b && !opts.add) { const o = other.get(b.id) ?? other.set(b.id, { bill: b, items: 0 }).get(b.id)!; if (n.type === 'item') o.items++; }
    (opts.add || (elsewhere && opts.keepOther) ? left : gone).push(n);
  }
  return {
    kept: all.filter((x) => !x.diff.length), changed: all.filter((x) => x.diff.length).sort((a, b) => at(a) - at(b)), added: update.added, gone, left,
    otherBills: [...other.values()],
    goneLinked: gone.filter((n) => links.has(n.id)).map((node) => ({ node, links: links.get(node.id)! })),
    unread: takeoffs.filter((t) => !t.store).length, update: { ...update, missing: gone }, files: used, bills, saw: sawNow(hub), opts,
  };
}

interface NewRow { id: string; parent: string | null; ord: string; f: Map<string, Value>; kids: string[] }
/** what an imported row carries beside type, parent, place and source; all of it follows the new files */
const HEAD_F = ['ref', 'desc', 'ps'] as const;
const LINE_F = ['ref', 'desc', 'unit', 'q0', 'page', 'pe', 'ps', 'ro', 'st', 'stx'] as const;

/** everything a change of the BOQ writes on a row */
const ROW_F = ['type', 'parent', 'ord', 'src', ...LINE_F, 'qty', 'del'] as const;
const HEAD_ROW_F = ['type', 'parent', 'ord', 'src', ...HEAD_F, 'del'] as const;
const isRow = (t: unknown): t is 'group' | 'item' | 'note' => t === 'group' || t === 'item' || t === 'note';
/** `ops` with the named rows written out whole, as they are after it: also what is like that already, and what is empty. Somebody
 *  else may be changing the same rows on another PC at this moment; of two changes the later one then stands in every field */
function writtenOut(after: Store, ids: Iterable<string>): Op[] {
  const out: Op[] = [];
  for (const id of ids) {
    const t = after.get(id, 'type');
    if (!isRow(t) || after.get(id, 'qa')) continue;
    for (const f of t === 'group' ? HEAD_ROW_F : ROW_F) out.push([id, f, after.get(id, f) ?? null]);
  }
  return out;
}
/**
 * A change of the WHOLE BOQ (replaced, deleted, put back), so that it stands whole beside any other one made at the same time or
 * offline: every row it shows is written out in full, first the headings; what goes is marked last. Until all of it has arrived there
 * is too much, never too little. Rows this PC does not know stay as they are, and are said (boqcross.ts).
 */
export function wholeOps(hub: Store, ops: Op[], admins?: PurgeCheck): Op[] {
  if (!ops.length) return [];
  const after = cloneStore(hub);
  applyLocal(after, ops);
  const model = buildModel(after, admins), shown = [...model.byId.values()].filter((n) => n.id !== UNFILED);
  const rows = writtenOut(after, [...shown.filter((n) => n.type === 'group'), ...shown.filter((n) => n.type !== 'group')].map((n) => n.id));
  // out of it: marked, and only that - what they said stays, for the day they come back. (Also those hidden only by the heading over
  // them, whoever wakes that heading. What was marked before is left alone: somebody may just be bringing it back)
  const out: Op[] = [], row = (id: string) => (isRow(hub.get(id, 'type')) || isRow(after.get(id, 'type'))) && !hub.get(id, 'qa') && !after.get(id, 'qa');
  for (const id of after.ents.keys()) if (row(id) && !model.byId.has(id) && hub.ents.has(id) && hub.get(id, 'del') !== true && !isPurged(hub, id, admins)) out.push([id, 'del', true]);
  return [['project', WHOLE, true], ...rows, ...ops.filter(([id]) => !row(id)), ...out];
}

/**
 * The ids of rows that are new in a Replace: made from what the row says and where it is, not drawn at random. Two administrators bringing the
 * same file in at once then make the same rows, and what was linked to one's is linked to the other's. A row that says the
 * same as another one under its heading, or very little ("Ditto"), counts by its place in the file as well: a link must
 * never find another line than the one it was made on.
 */
function newIds(rows: ReadonlyMap<string, NewRow>, files: FilePlan[], taken: (id: string) => boolean): Map<string, string> {
  const out = new Map<string, string>(), key = new Map<string, string>(), used = new Set<string>();
  const says = (r: NewRow) => [r.f.get('type'), ...['ref', 'desc', 'unit'].map((f) => norm(text(r.f.get(f))))].join('|');
  const at = (r: NewRow) => text(r.f.get('src')).split(':').slice(1).map(Number);
  const count = new Map<string, number>(), before = new Map<string, string>();
  const last = new Map<string, string>();
  for (const r of rows.values()) {
    const k = (r.parent ?? '') + '|' + says(r);
    count.set(k, (count.get(k) ?? 0) + 1);
    before.set(r.id, last.get(r.parent ?? '') ?? '');
    last.set(r.parent ?? '', says(r));
  }
  for (const r of rows.values()) {
    const [fi, si, line] = at(r);
    const name = files.length > 1 ? files[fi].name : '';
    let k: string;
    if (si === undefined) k = ['file', fi, name].join('/');
    else if (line === undefined) k = ['sheet', name, si, files[fi].sheets[si].name].join('/');
    else {
      k = (key.get(r.parent!) ?? '') + '/' + says(r);
      if (count.get(r.parent + '|' + says(r))! > 1 || norm(text(r.f.get('desc'))).length < 12) k += `@${line}@${before.get(r.id)}`;
    }
    key.set(r.id, k);
    const pre = r.f.get('type') === 'group' ? 'g' : r.f.get('type') === 'note' ? 'n' : 'i';
    let id = '';
    for (let n = 0; !id || used.has(id) || taken(id); n++) id = pre + sha256Hex(k + (n ? '~' + n : '')).slice(0, 16);
    used.add(id);
    out.set(r.id, id);
  }
  return out;
}

/**
 * The change itself, for commitBoq, after a backup of the hub: matched lines take the new text, item letter, unit, quantity and page
 * and point at the new files; added lines go in at their place, under headings that are kept where they match; gone lines are
 * marked `del`, headings with nothing left under them too. A bill that is matched keeps its own name and place. A quantity typed
 * over the BOQ's (`qty` other than `q0`) stays; only `q0` follows. `by`: who, for the import record.
 * Throws when the BOQ is not the one the plan was made from: somebody changed it while the list was on screen.
 */
export function replaceOps(hub: Store, plan: ReplacePlan, by: string, o: { groupByFile?: boolean; admins?: PurgeCheck } = {}): Op[] {
  return changeOf(hub, plan, by, o).ops;
}
function changeOf(hub: Store, plan: ReplacePlan, by: string, o: { groupByFile?: boolean; admins?: PurgeCheck }): { ops: Op[]; counts: BuiltImport['counts'] } {
  if (sawNow(hub) !== plan.saw) throw new Error('The BOQ was changed meanwhile. Look at the list again, then go on.');
  const model = buildModel(hub, o.admins);
  const get = (id: string, f: string) => hub.get(id, f) ?? null;
  // the new files as rows (ids of their own), then each row that is there already under its old id
  const built = planToOps(plan.files, { withRates: false, groupByFile: o.groupByFile ?? true, by }, { afterOrd: null, beforeOrd: null });
  const rows = new Map<string, NewRow>();
  const record: Op[] = [];
  for (const [id, f, v] of built.ops) {
    if (id.startsWith('imp:')) { record.push([id, f, v]); continue; }
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { id, parent: null, ord: '', f: new Map(), kids: [] }));
    if (f === 'parent') r.parent = (v as string) ?? null; else if (f === 'ord') r.ord = String(v); else r.f.set(f, v);
  }
  for (const r of rows.values()) if (r.parent) rows.get(r.parent)!.kids.push(r.id);
  const srcOf = (r: NewRow) => text(r.f.get('src')).split(':').slice(1).join(':');
  const old = new Map<string, string>(), usedOld = new Set<string>();
  const same = (r: NewRow, id: string) => { old.set(r.id, id); usedOld.add(id); };
  const lineAt = new Map([...plan.kept, ...plan.changed].map((m) => [m.line.fi + ':' + m.line.si + ':' + m.line.row.r, m.node]));
  for (const r of rows.values()) if (r.f.get('type') !== 'group') { const n = lineAt.get(srcOf(r)); if (n) same(r, n.id); }

  const tops: NewRow[] = [], sheets: NewRow[] = [];
  for (const r of rows.values()) { const n = srcOf(r).split(':').length; if (n === 1) tops.push(r); else if (n === 2) sheets.push(r); }
  for (const r of sheets) { const id = plan.bills.get(srcOf(r)); if (id) same(r, id); }
  // a file's own heading: the one its bills are under now. A file whose bills stand by themselves gets none
  const noHeading = new Set<string>();
  for (const t of tops) {
    const there = t.kids.map((k) => old.get(k)).filter((x): x is string => !!x);
    if (!there.length) continue;
    const par = there.map((id) => get(id, 'parent') as string | null).find((p) => p && !usedOld.has(p));
    if (par) same(t, par); else noHeading.add(t.id);
  }
  // headings inside a bill: in order by their words, then by the lines they hold
  for (const sh of sheets) {
    const bill = old.get(sh.id);
    if (!bill) continue;
    const mine: NewRow[] = [], theirs: { id: string; words: string }[] = [];
    const down = (r: NewRow) => { for (const k of r.kids) { const x = rows.get(k)!; if (x.f.get('type') === 'group') { mine.push(x); down(x); } } };
    down(sh);
    const groups = groupsUnder(hub, bill, (id) => !model.byId.has(id));
    for (const id of groups) if (!usedOld.has(id)) theirs.push({ id, words: norm(text(get(id, 'desc'))) });
    for (const [i, j] of alignKeys(theirs.map((x) => x.words), mine.map((x) => norm(text(x.f.get('desc')))))) same(mine[j], theirs[i].id);
    const free = new Set(theirs.map((x) => x.id).filter((id) => !usedOld.has(id)));
    for (const h of mine) {
      if (old.has(h.id)) continue;
      const votes = new Map<string, number>();
      for (const k of h.kids) { const id = old.get(k), p = id ? (get(id, 'parent') as string | null) : null; if (p && free.has(p)) votes.set(p, (votes.get(p) ?? 0) + 1); }
      const best = [...votes].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0];
      if (best) { same(h, best[0]); free.delete(best[0]); }
    }
  }
  // ("Add bills…" keeps the ids drawn for them: two files added at once are two, whatever they have in common)
  const fresh = plan.opts.add ? null : newIds(rows, plan.files, (id) => hub.ents.has(id));
  const idOf = (r: NewRow) => old.get(r.id) ?? fresh?.get(r.id) ?? r.id;

  const ops: Op[] = [];
  const put = (id: string, f: string, v: Value) => { if (get(id, f) !== (v ?? null)) ops.push([id, f, v ?? null]); };
  const goingLines = new Set(plan.gone.map((n) => n.id));
  // ---- which headings go: those of the bills that were replaced, unless the new files have them or something is left under them
  const stay = new Set<string>([UNFILED]);
  const up = (id: string | null) => { for (let p = id, k = 0; p && !stay.has(p) && k < 200; k++) { stay.add(p); p = get(p, 'parent') as string | null; } };
  for (const r of rows.values()) {
    const id = old.get(r.id);
    if (!id || r.f.get('type') !== 'group') continue;
    // (a heading inside a bill goes where the new files have it: what it was under before is not kept for it)
    if (srcOf(r).split(':').length <= 2) up(id); else stay.add(id);
  }
  for (const n of plan.left) up(n.parent);
  const goingHeads = new Set<string>();
  if (!plan.opts.add) {
    const paired = new Set(plan.bills.values());
    const visit = (n: BoqNode, replaced: boolean) => {
      if (n.type !== 'group' || n.id === UNFILED) return;
      if (n.qa) return;
      const r = replaced || paired.has(n.id) || !plan.opts.keepOther;
      if (r && !stay.has(n.id)) goingHeads.add(n.id);
      for (const c of n.children) visit(c, r);
    };
    for (const r of model.roots) visit(r, false);
  }

  // ---- places. A row that is where it belongs is not written; the others go between their neighbours
  const nowAt = new Map<string | null, { id: string; ord: string; qa: boolean }[]>();
  for (const n of model.byId.values()) if (n.id !== UNFILED && !goingLines.has(n.id) && !goingHeads.has(n.id)) (nowAt.get(n.parent) ?? nowAt.set(n.parent, []).get(n.parent)!).push({ id: n.id, ord: n.ord, qa: !!n.qa });
  const arrange = (parent: string | null, seq: NewRow[]) => {
    if (!seq.length) return;
    const ids = seq.map(idOf), inSeq = new Set(ids);
    const others = (nowAt.get(parent) ?? []).filter((x) => !inSeq.has(x.id));
    // the longest run of rows already in this order under this heading stays
    const ordOf = ids.map((id) => (hub.ents.has(id) && (get(id, 'parent') as string | null) === parent ? text(get(id, 'ord')) : ''));
    const keep = longestRising(ordOf);
    const where = (list: { ord: string }[]) => list.map((x) => x.ord).sort();
    const all = where(others);
    const setOrd = (i: number, ord: string) => { const id = ids[i]; if (hub.ents.has(id)) { put(id, 'parent', parent); put(id, 'ord', ord); } else ops.push([id, 'parent', parent], [id, 'ord', ord]); };
    try {
      const todo: [number, string][] = [];
      for (let i = 0; i < ids.length; ) {
        if (keep.has(i)) { i++; continue; }
        let j = i;
        while (j < ids.length && !keep.has(j)) j++;
        let lo: string | null = i > 0 ? ordOf[i - 1] : null, hi: string | null = j < ids.length ? ordOf[j] : null;
        if (lo !== null) { const next = all.find((x) => x > lo!); if (next !== undefined && (hi === null || next < hi)) hi = next; }
        else if (hi !== null) lo = [...all].reverse().find((x) => x < hi!) ?? null;
        else {
          // nothing of it is here yet: at the end, before the additional items
          const qa = where(others.filter((x) => x.qa))[0] ?? null;
          lo = [...where(others.filter((x) => !x.qa))].pop() ?? null;
          hi = qa !== null && (lo === null || qa > lo) ? qa : null;
          if (qa !== null && hi === null) lo = all[all.length - 1];
        }
        generateNKeysBetween(lo, hi, j - i).forEach((k, n) => todo.push([i + n, k]));
        i = j;
      }
      for (const [i, k] of todo) setOrd(i, k);
    } catch {
      // (places this library didn't write, or two rows at one place with none between: all of them again, the others after)
      const list = [...ids.map((id) => id), ...others.sort((x, y) => (x.ord < y.ord ? -1 : 1)).map((x) => x.id)];
      const keys = generateNKeysBetween(null, null, list.length);
      ids.forEach((_id, i) => setOrd(i, keys[i]));
      list.slice(ids.length).forEach((id, i) => put(id, 'ord', keys[ids.length + i]));
    }
  };

  // ---- the rows
  const write = (r: NewRow) => {
    const id = idOf(r), isBill = srcOf(r).split(':').length <= 2, type = r.f.get('type')!;
    if (!hub.ents.has(id)) { for (const [f, v] of r.f) ops.push([id, f, v]); return; }
    put(id, 'type', type);
    if (get(id, 'del') === true) put(id, 'del', null);
    put(id, 'src', r.f.get('src') ?? null);
    if (isBill) return;
    for (const f of type === 'group' ? HEAD_F : LINE_F) put(id, f, r.f.get(f) ?? null);
    if (type !== 'item') return;
    if (!typed(id)) put(id, 'qty', r.f.get('qty') ?? null);
  };
  const typed = typedOver(hub);
  for (const r of rows.values()) if (!noHeading.has(r.id)) write(r);
  // a bill that comes back: the heading it is under as well
  for (const r of rows.values()) for (let p = old.has(r.id) ? (get(old.get(r.id)!, 'parent') as string | null) : null, k = 0; p && k < 200 && srcOf(r).split(':').length <= 2; k++) { if (get(p, 'del') === true && !isPurged(hub, p, o.admins)) put(p, 'del', null); p = get(p, 'parent') as string | null; }
  const childRows = (r: NewRow) => r.kids.map((k) => rows.get(k)!);
  for (const r of rows.values()) if (r.f.get('type') === 'group' && srcOf(r).split(':').length > 1) arrange(idOf(r), childRows(r));
  // bills and files: those that are here stay where they are, the new ones go beside those of their file, else to the end
  const fileOf = (r: NewRow) => srcOf(r).split(':')[0];
  const parentOfFile = new Map<string, string | null>();
  for (const r of sheets) { const id = old.get(r.id); if (id && !parentOfFile.has(fileOf(r))) parentOfFile.set(fileOf(r), get(id, 'parent') as string | null); }
  const root: NewRow[] = [];
  const beside = new Map<string | null, NewRow[]>();
  for (const r of rows.values()) {
    if (r.parent) continue;
    if (srcOf(r).split(':').length === 1) {
      const par = noHeading.has(r.id) ? null : idOf(r);
      if (noHeading.has(r.id)) root.push(...childRows(r));
      else { beside.set(par, childRows(r)); if (!old.has(r.id)) root.push(r); }
      continue;
    }
    root.push(r);
  }
  for (const [par, seq] of [[null, root] as const, ...beside]) {
    const by2 = new Map<string | null, NewRow[]>();
    for (const r of seq) { const id = old.get(r.id), p = id ? (get(id, 'parent') as string | null) : par === null && srcOf(r).includes(':') ? parentOfFile.get(fileOf(r)) ?? null : par; (by2.get(p) ?? by2.set(p, []).get(p)!).push(r); }
    for (const [p, list] of by2) {
      if (list.every((r) => old.has(r.id))) continue; // all here: not one is moved
      // (bills that are here keep their places, also when the files name them in another order)
      const here = list.filter((r) => old.has(r.id)).sort((x, y) => (text(get(idOf(x), 'ord')) < text(get(idOf(y), 'ord')) ? -1 : 1));
      let h = 0;
      arrange(p, list.map((r) => (old.has(r.id) ? here[h++] : r)));
    }
  }

  // ---- what goes
  for (const id of goingLines) put(id, 'del', true);
  for (const id of goingHeads) put(id, 'del', true);
  const named = new Set([...rows.values()].map(idOf));
  // (lines somebody brought in and another change hid without knowing, still asked about: they come back with their heading)
  if (plan.opts.add) for (const c of crossedChanges(hub, o.admins)) if (c.kind === 'gone' && !c.undo) for (const id of c.rows) named.add(id);
  ops.push(...stillAsleep(hub, ops, named, o.admins));
  ops.push(...rehomeOps(hub, model, goingHeads), ...record);
  if (!plan.opts.add) return { ops: wholeOps(hub, [...ops, [record[0][0], 'kind', 'replace']], o.admins), counts: built.counts };
  // beside what is there: its own rows, and the headings they are under
  const after = cloneStore(hub), mine = new Set<string>();
  applyLocal(after, ops);
  for (const r of rows.values()) if (!noHeading.has(r.id)) for (let id: string | null = idOf(r), k = 0; id && k < 200 && !mine.has(id); k++) { mine.add(id); id = (after.get(id, 'parent') as string | null) ?? null; }
  const out = writtenOut(after, mine), full = new Set(out.map(([e, f]) => e + '\u0000' + f));
  return { ops: [...ops.filter(([e, f]) => !full.has(e + '\u0000' + f)), ...out], counts: built.counts };
}

export interface ImportDone { counts: BuiltImport['counts']; /** lines that were deleted and came back, with their links */ back: number; undo: { importId: string; saw: string; ops: Op[] } }
/** "Import the BOQ…" and "Add bills…": the files' bills beside what is there, as one change. Deleted lines that are in the files come
 *  back instead of coming in a second time. Throws as commitBoq. */
export function importBoq(session: SyncProject, who: { username: string; isAdmin: boolean }, files: FilePlan[], o: { by: string; groupByFile: boolean; admins?: PurgeCheck }): ImportDone {
  const hub = session.store;
  const plan = planReplace(hub, [], files, o.admins, { add: true });
  const { ops, counts } = changeOf(hub, plan, o.by, o);
  // (what was not shown before, by itself or by its heading, goes again by itself: nobody else's change brings it out)
  const undo: Op[] = [], made = new Set<string>(), shown = buildModel(hub, o.admins).byId;
  for (const [e, f] of ops) {
    if (hub.ents.has(e)) undo.push(...(f === 'del' && !shown.has(e) ? outAgain(hub, [e]) : [[e, f, hub.get(e, f) ?? null] as Op]));
    else if (!made.has(e)) { made.add(e); undo.push(e.startsWith('imp:') ? [e, 'files', null] : [e, 'del', true]); }
  }
  commitBoq(session, who, ops, `Imported BOQ (${counts.items} items)`);
  return { counts, back: plan.kept.concat(plan.changed).filter((m) => m.back && m.node.type === 'item').length, undo: { importId: ops.find(([e]) => e.startsWith('imp:'))![0], saw: sawNow(hub), ops: undo } };
}
/** "Undo import", as long as it is the last thing done to the BOQ: by an administrator, and by the one who imported it when it is
 *  their take-off's (the only way back they have: with a BOQ in it, it is the administrators') */
export function undoImport(session: SyncProject, who: { username: string; isAdmin: boolean }, done: ImportDone): void {
  const hub = session.store;
  if (sawNow(hub) !== done.undo.saw) throw new Error('The BOQ was changed after this import: it can’t be undone any more.');
  const mine = hub.get('project', 'creator') === who.username && hub.cell(done.undo.importId, 'files')?.a === who.username;
  if (!who.isAdmin && !mine) throw new Error('Only an administrator can change the BOQ.');
  if (session.readOnly || !session.commit(boqChangeOps(hub, done.undo.ops), 'Undid BOQ import', { recordUndo: false })) throw new Error('The BOQ is view only here: nothing was changed.');
}

/** the headings under a bill in their order, with the deleted ones among them (`dead`) */
function groupsUnder(hub: Store, bill: string, dead: (id: string) => boolean): string[] {
  const kids = kidsOf(hub);
  const out: string[] = [], seen = new Set<string>([bill]);
  const walk = (id: string) => {
    for (const k of (kids.get(id) ?? []).sort((a, b) => (Number(dead(a.id)) - Number(dead(b.id))) || (a.ord < b.ord ? -1 : a.ord > b.ord ? 1 : a.id < b.id ? -1 : 1))) {
      if (seen.has(k.id)) continue;
      seen.add(k.id); out.push(k.id); walk(k.id);
    }
  };
  walk(bill);
  return out;
}
const kidCache = new WeakMap<Store, { v: number; map: Map<string, { id: string; ord: string }[]> }>();
function kidsOf(hub: Store) {
  const c = kidCache.get(hub);
  if (c && c.v === hub.version) return c.map;
  const map = new Map<string, { id: string; ord: string }[]>();
  for (const [id, ent] of hub.ents) {
    const p = ent.get('parent')?.v;
    if (ent.get('type')?.v === 'group' && !ent.get('qa')?.v && ent.get('purged')?.v !== true && typeof p === 'string') (map.get(p) ?? map.set(p, []).get(p)!).push({ id, ord: text(ent.get('ord')?.v) });
  }
  kidCache.set(hub, { v: hub.version, map });
  return map;
}

/** the places in a list that hold its longest strictly rising run ('' never) */
function longestRising(a: string[]): Set<number> {
  const tails: number[] = [], prev = new Array<number>(a.length).fill(-1);
  a.forEach((x, k) => {
    if (!x) return;
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (a[tails[m]] < x) lo = m + 1; else hi = m; }
    if (lo > 0) prev[k] = tails[lo - 1];
    tails[lo] = k;
  });
  const out = new Set<number>();
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) out.add(k);
  return out;
}

/** additional items in a bill that goes: to the ones at the end of the BOQ (they stay, and a line under a deleted heading is not
 *  shown). Written the way bridge.ts additionalOps moves them, so their take-off puts them back when the bill is there again. */
function rehomeOps(hub: Store, model: BoqModel, goingHeads: ReadonlySet<string>): Op[] {
  const moving: BoqNode[] = [];
  const visit = (n: BoqNode, going: boolean) => {
    const g = going || goingHeads.has(n.id);
    if (n.type === 'item' && n.qa && g) moving.push(n);
    for (const c of n.children) visit(c, g);
  };
  for (const r of model.roots) visit(r, false);
  if (!moving.length) return [];
  const end = qaGroupId(null), ops: Op[] = [];
  const last = (parent: string | null) => {
    let x: string | null = null;
    for (const n of model.byId.values()) if (n.id !== UNFILED && n.parent === parent && (!x || n.ord > x)) x = n.ord;
    return x;
  };
  const keys = (after: string | null, n: number) => { try { return generateNKeysBetween(after, null, n); } catch { return Array.from({ length: n }, (_x, i) => (after ?? 'a') + String(i).padStart(4, '0') + 'V'); } };
  if (!model.byId.has(end)) ops.push([end, 'type', 'group'], [end, 'parent', null], [end, 'ord', keys(last(null), 1)[0]], [end, 'ref', ''], [end, 'desc', QA_GROUP_DESC], [end, 'qa', 'g'], [end, 'del', null], [end, 'qdel', null]);
  const ords = keys(last(end), moving.length);
  moving.forEach((n, i) => {
    ops.push([n.id, 'parent', end], [n.id, 'ord', ords[i]]);
    try { const q = JSON.parse(text(hub.get(n.id, 'qs'))); if (q && q.p === n.parent) ops.push([n.id, 'qs', JSON.stringify({ ...q, p: end })]); } catch { /* none, or not readable: the estimator's */ }
  });
  return ops;
}

/**
 * `del` on every bill, section and line of the BOQ, for commitBoq, after a backup of the hub. Additional items stay. The import
 * records (`imp:`) stay as well: with them hasBoq is still true, so a deleted BOQ is not open to the take-off's maker again -
 * the next import is an administrator's.
 */
export function deleteBoqOps(hub: Store, admins?: PurgeCheck): Op[] {
  const model = buildModel(hub, admins);
  const ops: Op[] = [], heads = new Set<string>();
  for (const [id, ent] of hub.ents) {
    const t = ent.get('type')?.v;
    if ((t !== 'group' && t !== 'item' && t !== 'note') || ent.get('qa')?.v) continue;
    if (t === 'group') heads.add(id);
    if (ent.get('del')?.v !== true) ops.push([id, 'del', true]);
  }
  if (!ops.length) return [];
  return wholeOps(hub, [...ops, ...rehomeOps(hub, model, heads)], admins);
}
/** is there a line of the consultant's in it now? (hub.ts hasBoq is about rights: true for a deleted BOQ too) */
export const boqIsEmpty = (model: BoqModel) => { for (const n of model.byId.values()) if (n.type === 'item' && !n.qa) return false; return true; };

/** the backup made just before a replace, a delete or a put back: which file "Put the previous BOQ back" goes to. In the hub, so
 *  every administrator's PC knows it; the backup it goes back to holds the one before that. */
export interface PrevBoq { file: string; t: number; by: string; what: 'replaced' | 'deleted' | 'put back' | 'changed' }
export const prevBoqOp = (p: PrevBoq): Op => ['project', 'boqPrev', JSON.stringify(p)];
export function prevBoq(hub: Store): PrevBoq | null {
  try {
    const p = JSON.parse(text(hub.get('project', 'boqPrev')) || 'null');
    return p && typeof p.file === 'string' && /^m-[\d-]+\.json\.gz$/.test(p.file) ? { file: p.file, t: num(p.t), by: text(p.by), what: p.what } : null;
  } catch { return null; }
}
/** The BOQ as it was in a backup of the hub, for commitBoq (after a backup of how it is now): its lines, headings and import records.
 *  The take-offs' additional items and attach rows stay as they are. Nothing when it is like that already. */
export function putBackOps(hub: Store, b: BackupFile, admins?: PurgeCheck): Op[] {
  const ops = rollbackOps(hub, b, { skip: HUB_ROLLBACK_SKIP }).filter(([id]) => id !== 'project');
  if (!ops.length) return [];
  // (bills that go with it: the additional items in them)
  const heads = new Set(ops.filter(([, f, v]) => f === 'del' && v === true).map(([id]) => id));
  return wholeOps(hub, [...ops, ...rehomeOps(hub, buildModel(hub), heads)], admins);
}

/** a link of a take-off to a line that is not in the BOQ any more */
export interface LostLink {
  /** the link: lk: (a take-off or a door row), fl: (a Finishes portion), or dm: (a temporary line matched to it) */
  link: string;
  /** the take-off or door row it is from; '' for fl: and dm: */
  item: string;
  /** what is linked, in words: the take-off's name, the portion's label, the temporary line's description */
  name: string;
  /** the line's id, and its last text ("B · Porcelain floor tiles") as this take-off's copy still has it */
  line: string;
  text: string;
}
/**
 * "Links to lines no longer in the BOQ", for the BOQ tab: until each is linked again or taken off. Those of private take-offs of
 * others are not in the model, so not here. A temporary line never matched and an additional item's own line (qx_) are not lost.
 * `store`: the take-off's, because the model keeps of a deleted line only its id (boqGone), not its text.
 */
export function lostLinks(m: QtoModel, store: Store): LostLink[] {
  return allLinks(m).filter((l) => !m.boqById.has(l.line) && !l.line.startsWith('qx_')).map((l) => ({
    link: l.link, item: l.item, name: l.name, line: l.line,
    text: [text(store.get('b:' + l.line, 'ref')).trim(), text(store.get('b:' + l.line, 'desc')).trim()].filter(Boolean).join(' · '),
  }));
}

/** everything in a take-off that points at a line of the BOQ */
function allLinks(m: QtoModel): Omit<LostLink, 'text'>[] {
  const out: Omit<LostLink, 'text'>[] = [];
  for (const l of m.links) if (l.to.startsWith('b:')) out.push({ link: l.id, item: l.ti, name: m.itemById.get(l.ti)?.name ?? m.doorById.get(l.ti)?.tag ?? '', line: l.to.slice(2) });
  for (const l of m.fin.links) if (l.to.startsWith('b:')) out.push({ link: l.id, item: '', name: l.label || l.code, line: l.to.slice(2) });
  for (const d of m.dummies) if (d.map) out.push({ link: d.id, item: '', name: d.desc || d.ref, line: d.map });
  return out;
}
