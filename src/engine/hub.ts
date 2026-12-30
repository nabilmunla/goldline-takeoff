// The BOQ hub: where a take-off's BOQ lives (Goldline Takeoff, replaces the estimation project's part).
//
// A hub is a small project of its own (format HUB_FORMAT, folder "BOQ-<id>" next to the take-offs) that holds
// only the BOQ: lines, headings, the import records - no prices. Every take-off made from it keeps a copy of
// the BOQ (the `b:<id>` rows, bridge.ts mirrorOps), written by the app that has the take-off OPEN: on opening
// and whenever the hub changes (pullOps). Several take-offs can share one hub; the combined filled BOQ adds
// them up (combinedTargets), worked out when asked - nothing is stored for it.
//
// Who writes the hub:
//   - the BOQ (import, a new issue, line edits): an administrator - or the person who made the take-off,
//     until a first BOQ is in it (canEditBoq). The app enforces it; each such commit bumps `project.rev`.
//   - additional items (a QS's line not in the BOQ): the take-off apps, as before (bridge.ts additionalOps,
//     each for its own take-off - pushAdditionalOps).
//   - attach rows (`qto:<id>`): whoever makes or attaches a take-off.
//
// Take-offs from before (linked to an estimate the take-off app can't read - `project.est`) are frozen: they
// keep the copy they hold. The first time an administrator updates their BOQ or asks for the combined copy,
// a hub is made from the freshest copy among them (legacySeedOps; same line ids, so every link stays) at a
// fixed place (legacyHubId), so two administrators doing it at once end up with one hub.
import type { FsApi, Op, ProjectMeta, Value } from './types';
import { Store } from './store';
import { changeStamp, encodeLine } from './codec';
import { crc32hex } from './crc32';
import { encodeStamp } from './hlc';
import { buildModel, type BoqModel, type PurgeCheck } from './boq';
import { mirrorOps, additionalOps, attachedQtos, takeoffTotals, takeoffPeople, type SyncTakeoff } from './qto/bridge';
import { DATA_FORMAT, FORMAT_HUB } from './version';
import { buildQtoModel, type Measure } from './qto/model';
import { otherUnits } from './qto/additional';
import { targetsFromBoq, type FillTarget } from './boqfill';
import { readProjectStore } from './projects';
import { sortBinned } from './projbin';

export const HUB_FORMAT = 'takeoff-boq';
export { FORMAT_HUB };
export const hubFolder = (hubId: string) => 'BOQ-' + hubId;
/** the hub of the take-offs that were linked to one estimate: the same for every PC */
export const legacyHubId = (estId: string) => 'est-' + String(estId).replace(/[^A-Za-z0-9_-]/g, '');
/** the hub made for a take-off that has none yet: the same for every PC (two clicks at once make one) */
export const ownHubId = (takeoffId: string) => 'q-' + String(takeoffId).replace(/[^A-Za-z0-9_-]/g, '');
/** what a hub's roll back leaves alone: the take-offs' additional items and attach rows (only the BOQ goes back) */
export const HUB_ROLLBACK_SKIP = ['qx_', 'qa_', 'qto:'];

const str = (v: Value | undefined) => (typeof v === 'string' ? v : null);
const num = (v: Value | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** the hub a take-off pulls its BOQ from (null: none - frozen, or not made yet; an id with a path in it, which would
 *  lead into another folder, is none) */
export const hubOf = (qto: Store): string | null => { const id = str(qto.get('project', 'hub')); return id && !/[\\/]/.test(id) ? id : null; };
/** the estimate a take-off from before was linked to (its group, for the legacy hub) */
export const legacyEstOf = (qto: Store): string | null => str(qto.get('project', 'est'));

/** the rows that tie a take-off to a hub, on both sides */
export function attachHubOps(hub: { id: string; name: string }, qto: { id: string; name: string; folder: string }): { hub: Op[]; qto: Op[] } {
  return {
    hub: [['qto:' + qto.id, 'name', qto.name], ['qto:' + qto.id, 'folder', qto.folder], ['qto:' + qto.id, 'del', null]],
    qto: [['project', 'hub', hub.id], ['project', 'hubName', hub.name]],
  };
}
export const attachedTakeoffs = (hub: Store) => attachedQtos(hub);
/** the hub's row for this take-off, where it is missing or out of date (written by the take-off's app on opening) */
export function ensureAttachedOps(hub: Store, qto: { id: string; name: string; folder: string }): Op[] {
  const want = attachHubOps({ id: '', name: '' }, qto).hub;
  return want.filter(([e, f, v]) => (hub.get(e, f) ?? null) !== (v ?? null));
}
/** the take-off's side: which hub it pulls from (empty when it already says so) */
export function takeoffAttachOps(qto: Store, hub: { id: string; name: string }): Op[] {
  return attachHubOps(hub, { id: '', name: '', folder: '' }).qto.filter(([e, f, v]) => (qto.get(e, f) ?? null) !== (v ?? null));
}

/** a BOQ change in the hub (an administrator's): bumps the hub's revision so a PC with an older view of it
 *  doesn't put an older copy back into a take-off (pullOps) */
export function bumpRevOps(hub: Store, now = Date.now()): Op[] {
  return [['project', 'rev', Math.max(boqRev(hub) + 1, now)]];
}
/** the highest revision any change of the BOQ has given it. Not what the field holds now: of two changes made at the same time the later
 *  one can have the lower number (a PC whose clock is behind), and the take-offs that had the other one then waited for ever */
function boqRev(hub: Store): number {
  let rev = 0;
  for (const h of hub.hist.get('project') ?? []) if (h.f === 'rev') rev = Math.max(rev, num(h.v));
  return rev;
}

// ---- which change of the BOQ knew of which (boqcross.ts says what follows from it; nothing is settled by itself)
/** `boqSaw` at the start of every change: its revision, then the changes this PC knew of (the last SAW_MAX, as short hashes). The
 *  revision itself ends the change: with only the start here, a part of it is still on its way. `boqWhole`: it replaced, deleted or
 *  put back the whole BOQ. Other versions pass both by; a value one of them copied (0.23.2 going back to a backup) names a revision
 *  that is not its own, and does not count */
const SAW = 'boqSaw';
export const WHOLE = 'boqWhole';
const SAW_MAX = 200;
const short = (s: string) => crc32hex(s);
export interface BoqChange { s: string; t: number; u: string; whole: boolean; /** null: another version's, which does not say */ saw: ReadonlySet<string> | null; /** "Undo import" pressed on 0.23 (its label): it takes out the headings it had brought, whatever has happened to them since */ undo?: boolean }
interface BoqChanges { done: readonly BoqChange[]; open: readonly BoqChange[] }
interface Part { t: number; u: string; cut: boolean; rev?: number; of?: string; saw?: ReadonlySet<string>; whole?: boolean; undo?: boolean }
const read = new WeakMap<Store, { n: number; by: Map<string, Part>; out: BoqChanges }>();
/** the changes of the BOQ in their order: complete here (`done`), and those of which only a part has arrived (`open`). The same object as
 *  long as nothing is new: the history only grows, so only what came since the last look is read */
export function boqChanges(hub: Store): BoqChanges {
  const l = hub.hist.get('project') ?? [], have = read.get(hub), by = have?.by ?? new Map<string, Part>();
  if (have?.n === l.length) return have.out;
  let news = !have;
  for (let i = have?.n ?? 0; i < l.length; i++) {
    const h = l[i];
    if (h.f !== 'rev' && h.f !== SAW && h.f !== WHOLE) continue;
    const s = changeStamp(h.s), c = by.get(s) ?? by.set(s, { t: h.t, u: h.u, cut: h.s !== s }).get(s)!;
    if (h.f === 'rev') { c.rev = num(h.v); c.undo = h.m === 'Undid BOQ import'; } else if (h.f === SAW) { const [rev, list] = str(h.v)?.split(':') ?? []; c.of = rev; c.saw = new Set((list ?? '').split(' ').filter(Boolean)); } else c.whole = h.v === true;
    news = true;
  }
  if (!news) { have!.n = l.length; return have!.out; }
  const done: BoqChange[] = [], open: BoqChange[] = [];
  for (const [s, c] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const own = c.of !== undefined && (c.rev === undefined || c.of === String(c.rev));
    const x: BoqChange = { s, t: c.t, u: c.u, whole: own && !!c.whole, saw: own ? c.saw! : null, ...(c.undo && !own ? { undo: true } : {}) };
    if (c.rev !== undefined) done.push(x); else if (own && c.cut) open.push(x);
  }
  const out = { done, open };
  read.set(hub, { n: l.length, by, out });
  return out;
}
/** what a change made now says it knew of */
export const sawNow = (hub: Store): string => boqChanges(hub).done.slice(-SAW_MAX).map((c) => short(c.s)).join(' ');
/** the pairs of changes of which the later one was made without knowing of the earlier. Between two of another version: not known,
 *  and not said */
export function unseenPairs(done: readonly BoqChange[]): [BoqChange, BoqChange][] {
  const out: [BoqChange, BoqChange][] = [], names = done.map((c) => short(c.s));
  done.forEach((y, j) => {
    // (older than all it names, when it names as many as it can: known, as far as anybody can tell)
    const from = y.saw && y.saw.size >= SAW_MAX ? Math.max(0, names.findIndex((n) => y.saw!.has(n))) : 0;
    for (let i = from; i < j; i++) if (y.saw ? !y.saw.has(names[i]) : done[i].saw) out.push([done[i], y]);
  });
  return out;
}
/** a change of the BOQ as it is written: what it knew of first, its revision last */
export function boqChangeOps(hub: Store, ops: readonly Op[]): Op[] {
  const rev = ops.find(([e, f]) => e === 'project' && f === 'rev') ?? bumpRevOps(hub)[0];
  return [['project', SAW, `${rev[2]}:${sawNow(hub)}`], ...ops.filter(([e, f]) => !(e === 'project' && (f === 'rev' || f === SAW))), rev];
}

/**
 * What a take-off needs to match its hub: the BOQ copy brought up to date and the hub revision it now holds.
 * Empty when it already matches - or when this PC's view of the hub is older than what the take-off already
 * got from another PC (a later look at the hub catches up).
 */
export function pullOps(hub: Store, qto: Store, admins?: PurgeCheck): Op[] {
  // a hub not read yet (its project.json can reach a PC before its journals) gives nothing - it never empties a copy
  if (hub.get('project', 'fmt') === undefined) return [];
  const rev = boqRev(hub);
  const brev = num(qto.get('project', 'brev'));
  if (rev < brev) return [];
  // a line is marked deleted in the copy only when the hub says so (deleted or emptied from the bin there) - never
  // because this PC's view of the hub doesn't know it (yet), or only a later change of it (no type: the journal that
  // made the line could not be read)
  const ops = mirrorOps(buildModel(hub, admins), qto).filter(([e, f, v]) => !(f === 'del' && v === true && e.startsWith('b:') && hub.get(e.slice(2), 'type') === undefined));
  if (rev !== brev) ops.push(['project', 'brev', rev]);
  return ops;
}

/** this take-off's additional items and temporary lines, as the hub's lines (bridge.ts additionalOps, for one take-off) */
export function pushAdditionalOps(hub: Store, qto: { id: string; store: Store }, admins?: PurgeCheck): Op[] {
  const side: SyncTakeoff[] = [{ id: qto.id, model: buildQtoModel(qto.store, null) }];
  return additionalOps(buildModel(hub, admins), hub, side, takeoffTotals(side), false);
}

/** who may change the BOQ: an administrator; the person who made the take-off while no BOQ is in it yet */
export function canEditBoq(hub: Store, who: { username: string; isAdmin: boolean }): boolean {
  if (who.isAdmin) return true;
  return !hasBoq(hub) && str(hub.get('project', 'creator')) === who.username;
}
export function hasBoq(hub: Store): boolean {
  for (const [id, ent] of hub.ents) {
    if (id.startsWith('imp:') && typeof ent.get('files')?.v === 'string') return true;
    if (ent.get('type')?.v === 'item' && ent.get('del')?.v !== true && !ent.get('qa')?.v) return true;
  }
  return false;
}

/** the take-offs on a hub, without those an administrator deleted (projbin.ts): these are counted nowhere, and every
 *  place that adds up or counts take-offs says how many it leaves out */
export function takeoffsOn(hub: Store, accounts: Store) {
  return sortBinned(accounts, attachedTakeoffs(hub), (x) => x.id);
}
/** does this project hold something this version would misread? (the highest mark ever made, as ProjectSession.formatSeen) */
const newerFormat = (s: Store) => (s.hist.get('project') ?? []).some((h) => h.f === 'fmt' && typeof h.v === 'number' && h.v > DATA_FORMAT);
export interface AttachedState { id: string; name: string; store: Store | null }
/** the state of the take-offs on a hub (store null: it could not be read). `own`: the open one, as it is here */
export async function readTakeoffsOn(fs: FsApi, projectsDir: string, hub: Store, accounts: Store, own?: { id: string; store: Store }): Promise<{ live: AttachedState[]; binned: string[] }> {
  const { live, binned } = takeoffsOn(hub, accounts);
  const read = async (x: { id: string; folder: string }): Promise<Store | null> => {
    if (own && x.id === own.id) return own.store;
    // (a folder of the projects folder itself, never a path out of it)
    if (!x.folder || /[\\/]|^\.+$/.test(x.folder)) return null;
    const dir = fs.join(projectsDir, x.folder);
    try {
      // (a folder that isn't there lists as empty: that is "could not be read", never "measured nothing")
      const meta = await fs.readText(fs.join(dir, 'project.json'));
      if (!meta) return null;
      // (another project under that folder name now: its figures are not this take-off's)
      let id: unknown;
      try { id = JSON.parse(meta)?.id; } catch { /* damaged: the journals still say what was measured */ }
      if (typeof id === 'string' && id !== x.id) return null;
      const s = await readProjectStore(fs, dir, { whole: true });
      // (written by a newer version: this one would leave out what it doesn't know, and the total would be short in silence)
      return newerFormat(s) ? null : s;
    } catch { return null; }
  };
  return { live: await Promise.all(live.map(async (x) => ({ id: x.id, name: x.name, store: await read(x) }))), binned: binned.map((x) => x.id) };
}

/**
 * The combined filled BOQ: the hub's lines with what every attached take-off measured, per person, and their additional
 * items - worked out on a copy, nothing written. `qtos`: every take-off attached to the hub, with its state
 * (null: could not be read - its figures are missing, `unread` says how many). `binned`: the deleted ones - nothing of
 * them is in it, not even the additional items they sent to the hub.
 */
export function combinedTargets(hub: Store, qtos: { id: string; store: Store | null }[], admins?: PurgeCheck, binned: readonly string[] = []): { targets: FillTarget[]; model: BoqModel; unread: number; others: Map<string, Map<Measure, number>> } {
  const side: SyncTakeoff[] = qtos.filter((q) => q.store).map((q) => ({ id: q.id, model: buildQtoModel(q.store!, null) }));
  const unread = qtos.length - side.length;
  for (const id of binned) side.push({ id, model: buildQtoModel(new Store(), null) });
  const totals = takeoffTotals(side);
  // (what goes into a line of another unit, of all of them together)
  const others = new Map<string, Map<Measure, number>>();
  for (const x of side) for (const [id, of] of otherUnits(x.model)) {
    const to = others.get(id) ?? others.set(id, new Map()).get(id)!;
    for (const [ms, v] of of) to.set(ms, (to.get(ms) ?? 0) + v);
  }
  const copy = cloneStore(hub);
  // a line with a figure is never dropped, nor the headings over it (a deleted line hides what is under it): a deleted
  // take-off's additional item that another take-off measured on stays
  const before = buildModel(copy, admins), keep = new Set<string>();
  for (const id of totals.keys()) for (let n = before.byId.get(id); n && !keep.has(n.id); n = before.byId.get(n.parent ?? '')) keep.add(n.id);
  const add = additionalOps(before, copy, side, totals, unread === 0).filter(([e, f, v]) => !((f === 'del' || f === 'qdel') && v === true && keep.has(e)));
  if (add.length) applyLocal(copy, add);
  const model = buildModel(copy, admins, { tq: totals });
  return { targets: targetsFromBoq(model, takeoffPeople(side)), model, unread, others };
}

/** the BOQ copy kept in a take-off -> the hub's own rows (same ids). Lines that came from additional items
 *  are left out: the take-off apps put them back from the take-offs themselves (pushAdditionalOps). */
const BACK: Record<string, string> = { bt: 'type', par: 'parent', ord: 'ord', ref: 'ref', desc: 'desc', unit: 'unit', qty: 'qty', page: 'page', src: 'src', q0: 'q0' };
export function legacySeedOps(mirrors: Store[]): Op[] {
  const fresh = freshest(mirrors);
  if (!fresh) return [];
  const ops: Op[] = [];
  for (const [eid, ent] of fresh.ents) {
    if (eid.startsWith('bi:')) {
      const f = ent.get('files')?.v;
      if (typeof f === 'string') ops.push(['imp:' + eid.slice(3), 'files', f]);
      continue;
    }
    if (!eid.startsWith('b:') || !ent.has('bt')) continue;
    const qa = ent.get('qa')?.v;
    if (qa === 'a' || qa === 'n' || qa === 'g') continue;
    const id = eid.slice(2);
    for (const [mf, hf] of Object.entries(BACK)) {
      const v = ent.get(mf)?.v;
      if (v !== undefined && v !== null) ops.push([id, hf, v]);
    }
    if (ent.get('del')?.v === true) ops.push([id, 'del', true]);
  }
  return ops;
}
/** the copy changed last (the take-offs stopped being updated at different moments) */
export function freshest(mirrors: Store[]): Store | null {
  let best: Store | null = null, bestS = '';
  for (const m of mirrors) {
    let s = '';
    for (const [eid, ent] of m.ents) {
      if (!eid.startsWith('b:') && !eid.startsWith('bi:')) continue;
      for (const c of ent.values()) if (c.s > s) s = c.s;
    }
    if (s && (!best || s > bestS)) { best = m; bestS = s; }
  }
  return best;
}

// ---------------------------------------------------------------- files

/**
 * Makes the hub's folder (or finds it, when another PC made it first: `existed`). The folder is claimed in one
 * step, so two PCs making the same legacy hub end up with one.
 */
export async function createHub(fs: FsApi, projectsDir: string, o: { hubId: string; name: string; user: string; account: string; initialOps?: Op[]; waitTries?: number }): Promise<{ dir: string; existed: boolean; meta: ProjectMeta | null }> {
  await fs.mkdirp(projectsDir);
  const dir = fs.join(projectsDir, hubFolder(o.hubId));
  const claimed = fs.mkdirExcl ? await fs.mkdirExcl(dir) : !(await fs.exists(dir));
  if (!claimed) {
    // made by another PC: wait for its project.json (written last)
    for (let i = 0; i < (o.waitTries ?? 20); i++) {
      const t = await fs.readText(fs.join(dir, 'project.json')).catch(() => null);
      if (t) { try { return { dir, existed: true, meta: JSON.parse(t) as ProjectMeta }; } catch { /* half written: wait */ } }
      await new Promise((r) => setTimeout(r, 250));
    }
    // still none: the PC that claimed the folder stopped half way - finish it here (same id, so a late
    // finish by that PC only adds its own journal: one hub either way)
  }
  await fs.mkdirp(fs.join(dir, 'journals'));
  await fs.mkdirp(fs.join(dir, 'presence'));
  const now = Date.now();
  const meta: ProjectMeta = { format: HUB_FORMAT, formatVersion: 1, id: o.hubId, name: o.name, created: now, createdBy: o.user, owner: o.account };
  const ops: Op[] = [['project', 'name', o.name], ['project', 'creator', o.account], ['project', 'fmt', FORMAT_HUB], ...(o.initialOps ?? [])];
  const writer = 'hub@' + o.account.replace(/[^A-Za-z0-9_-]/g, '') + '~' + now.toString(36) + Math.random().toString(36).slice(2, 6);
  const lines: string[] = [];
  for (let k = 0, c = 0; k < ops.length; k += 4000, c++) {
    lines.push(encodeLine({ s: encodeStamp(now, c, writer), w: writer, u: o.user, a: o.account, t: now, o: ops.slice(k, k + 4000), m: 'BOQ made' }));
  }
  await fs.append(fs.join(dir, 'journals', 'j_hub_' + writer.split('~')[1] + '_init.log'), lines.join(''));
  await fs.writeAtomic(fs.join(dir, 'project.json'), JSON.stringify(meta, null, 2));
  return { dir, existed: false, meta };
}

// ---------------------------------------------------------------- helpers

export function cloneStore(s: Store): Store {
  const c = new Store();
  // one batch per writer/stamp is not needed: a copy only has to read the same
  const ops: Op[] = [];
  for (const [eid, ent] of s.ents) for (const [f, cell] of ent) ops.push([eid, f, cell.v]);
  c.apply({ s: '0000000000~copy', w: 'copy', u: 'copy', t: 0, o: ops });
  // the cells keep who set them where buildModel needs it (purge checks): copy them over
  for (const [eid, ent] of s.ents) {
    const ce = c.ents.get(eid);
    if (!ce) continue;
    for (const [f, cell] of ent) { const x = ce.get(f); if (x) Object.assign(x, { s: cell.s, u: cell.u, w: cell.w, a: cell.a }); }
  }
  return c;
}
let localN = 0;
/** ops on such a copy (never on a project's own store) */
export function applyLocal(s: Store, ops: Op[]) {
  s.apply({ s: 'zzzzzzzzzz' + String(++localN).padStart(6, '0') + '~local', w: 'local', u: 'local', t: 0, o: ops });
}
