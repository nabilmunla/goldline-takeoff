// ProjectSession: one open project in one running app instance.
//
// Writing:  every change is (1) applied on screen immediately, (2) appended to a
//           local outbox on this PC, (3) appended to this instance's OWN journal
//           file in the shared project folder. Nobody else ever writes that file.
//           If the share is unreachable, changes wait in the outbox and are sent
//           when it comes back - even after an app restart.
// Reading:  every ~1 s the session reads the small presence files to learn which
//           journals grew, and reads only the new bytes. Every 10 s it does a full
//           scan as a safety net.
import { Clock } from './hlc';
import { batchesOf, encodeLine, splitBytes } from './codec';
import { crc32hex } from './crc32';
import { randomId, safeName, colorFor } from './ids';
import { Store, type Overwrite } from './store';
import { holdsFormat24 } from './qto/v24';
import { holdsFormat25 } from './qto/v25';
import { holdsLineFinFormat } from './qto/linefins';
import { FORMAT_LINE_FINS, FORMAT_V24, FORMAT_V25 } from './version';
import type { Batch, FsApi, Op, PresenceInfo, ProjectMeta, SyncStatus, Value } from './types';

export interface SessionOptions {
  fs: FsApi;
  /** Local (this PC) file access for the outbox. May be the same object as fs. */
  localFs: FsApi;
  /** Absolute path of the project folder on the share */
  projectDir: string;
  /** Absolute path of this instance's local data folder */
  localDir: string;
  user: string;
  /** signed-in account username, stamped on every change */
  account?: string;
  host: string;
  /** view only: commit() refuses every change (viewers, or no edit access) */
  readOnly?: boolean;
  /** this app's version: written next to the data format mark, so an older app can say which version it needs */
  appVersion?: string;
  /** the data format this app writes (see engine/version.ts); left out: no check (tests) */
  dataFormat?: number;
  /** what opening the project marks it with (default: dataFormat); higher formats are marked by needFormat */
  markFormat?: number;
  pollMs?: number;
  fullScanMs?: number;
  heartbeatMs?: number;
  now?: () => number;
  /** take over this person's changes queued on this PC (default: when not read-only) - also when
   *  the window is View only: they were made before and must still reach the share */
  adoptQueued?: boolean;
  /** a short background session (finishing a link request): nobody is shown this person in the
   *  project - its presence file only says how far its journal got (as a closed session's does) */
  quiet?: boolean;
}

export interface ConflictNotice {
  eid: string;
  field: string;
  byUser: string;
  value: Value;
  yourValue: Value;
}

type Listener<T> = (x: T) => void;

const MAX_READ = 8 * 1024 * 1024;
/** a journal line longer than this is split into several batches when written */
const CONFLICT_WINDOW_MS = 20000;
/** fields whose simultaneous changes are merged by the model, not lost: no "replaced" notice
 *  (a take-off's openings list: each opening added also has its own field, dd:<id>) */
const MERGED_FIELDS = new Set(['ded']);
const PRESENCE_STALE_MS = 12000;
/** presence files nobody has updated for this long (a crashed app) are removed */
const PRESENCE_DEAD_MS = 10 * 60 * 1000;
/** journal files this process is appending to (two sessions of one project must not share one) */
const SEGS_IN_USE = new Set<string>();
/**
 * Fields that are one thing, undone and redone together or not at all, whatever part of them a step wrote: a drawn shape's
 * outline (corners, arcs, cut-outs), and the scale of a sheet or a viewport (half a scale beside a colleague's half is a scale
 * nobody set, and every quantity on the sheet follows it).
 */
const OUTLINE = ['p', 'b', 'holes'], SCALE = ['sc', 'scl', 'scy', 'scyl', 'scy0', 'scyl0', 'w', 'h'];
const blockOf = (id: string, f: string): readonly string[] | null =>
  id.startsWith('sh:') && OUTLINE.includes(f) ? OUTLINE : (id.startsWith('pg:') || id.startsWith('sr:')) && SCALE.includes(f) ? SCALE : null;
/** a clock that never jumps (scheduling, presence ages); the wall clock is only for stamps */
const mono = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** a value as every other PC will read it back from the journal (NaN, Infinity, -0, undefined -> null / 0) */
function normValue(v: Value): Value {
  if (typeof v === 'number') return Number.isFinite(v) ? (Object.is(v, -0) ? 0 : v) : null;
  return v === undefined ? null : v;
}
const shortHash = (s: string) => crc32hex(s.toLowerCase()).slice(0, 6);
/** journal file names (a presence file is read from the share: never follow anything else) */
const SEG_RE = /^j_[A-Za-z0-9_-]+\.log$/;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** one field a step wrote: what it held before, and what the step left there. `beside`: not written by it, only the rest of a block */
interface Change { id: string; f: string; was: Value; did: Value; beside?: true }
interface UndoEntry {
  changes: Change[];
  /** entities this step created: undone by moving them to the recycle bin, not by blanking them */
  created: string[];
  /** the stamp of the change itself. It stays through Undo and Redo: what others did is asked from there on */
  made: string;
  label: string;
  /** said already that it cannot be done: the next one goes past it */
  refused?: boolean;
}

/** what one step back (or forward) would write, and the step that is then in the other list: only what is really done */
interface StepPlan { ops: Op[]; done: Pick<UndoEntry, 'changes' | 'created'>; skipped: number; scales: number; who: Set<string>; refused: boolean; replaced: boolean }

/** what Undo or Redo did */
export interface StepResult {
  /** values (or things, or whole sheet scales) left as they are, because they were changed since */
  skipped: number;
  /** of those, how many are the scale of a sheet */
  scales?: number;
  /** who changed them, where it was somebody else */
  who?: string[];
  /** nothing was changed: the step stays in the list, the next one goes past it */
  refused?: boolean;
  /** refused, because what it put in the place of something else was worked on */
  replaced?: boolean;
  /** steps refused before that this one went past, and who is behind that */
  passed?: number;
  passedWho?: string[];
  /** refused, and there is nothing left that can be done */
  end?: boolean;
}

/** what a person is told after Undo or Redo (null: nothing to tell, it was all done). `named` false: to a quantity surveyor,
 *  who is not told who else is at work (whoIsSeen) */
export function undoText(all: StepResult | null, dir: 'undo' | 'redo', named = true): string | null {
  if (!all) return null;
  const some = (l?: string[]) => (named || !l?.length ? l : ['somebody else']);
  const r = { ...all, who: some(all.who), passedWho: some(all.passedWho) };
  const undo = dir === 'undo', key = undo ? 'Ctrl+Z' : 'Ctrl+Y', done = undo ? 'Undone' : 'Redone';
  const by = (who?: string[]) => (who?.length ? (who.length > 1 ? who.slice(0, -1).join(', ') + ' and ' + who[who.length - 1] : who[0]) : '');
  const who = by(r.who), several = (r.who?.length ?? 0) > 1;
  if (r.refused) {
    if (r.end) return `Nothing more to ${dir}: what is left was changed${who ? ' by ' + who : ''} since. Nothing was changed.`;
    const what = r.replaced
      ? who ? `${who} ${several ? 'have' : 'has'} worked on what ${undo ? 'it made' : 'it takes away'} since (${undo ? 'a part of the split, the joined length' : 'the original of the split or join'})` : 'what it made was replaced since'
      : r.scales === r.skipped ? `${who || 'a later step'} ${several ? 'have' : 'has'} changed the scale of ${r.scales === 1 ? 'the sheet' : 'these sheets'} since`
        : who ? `${who} ${several ? 'have' : 'has'} changed the same thing since` : 'the same thing was changed since';
    return `Not ${done.toLowerCase()}: ${what}. Nothing was changed. ${key} again goes to the step ${undo ? 'before' : 'after'}.`;
  }
  const out: string[] = [];
  const sc = r.scales ?? 0, vals = r.skipped - sc;
  if (sc) out.push(`The scale of ${sc === 1 ? 'one sheet was' : sc + ' sheets was'} left as it is`);
  if (vals) out.push(`${vals} value${vals > 1 ? 's were' : ' was'} left alone`);
  if (out.length) out[out.length - 1] += `, because ${who || 'someone'} changed ${r.skipped > 1 ? 'them' : 'it'} since`;
  if (r.passed) {
    const one = undo ? 'A later step was' : 'An earlier step was', many = `${r.passed} ${undo ? 'later' : 'earlier'} steps were`;
    out.unshift(`${r.passed === 1 ? one : many} passed over, because ${by(r.passedWho) || 'something'} changed what ${r.passed === 1 ? 'it' : 'they'} made`);
  }
  return out.length ? `${done}. ${out.join('. ')}.` : null;
}

export class ProjectSession {
  readonly store = new Store();
  readonly writer: string;
  /** the project is in a newer data format than this app writes (the version that wrote it): open view-only */
  newerApp: string | null = null;
  readonly color: string;
  meta!: ProjectMeta;

  private fs: FsApi;
  private local: FsApi;
  private clock: Clock;
  private now: () => number;
  private pollMs: number;
  private fullScanMs: number;
  private heartbeatMs: number;

  private journalsDir: string;
  private presenceDir: string;
  private segName = '';
  private segBytes = 0;
  private outboxPath = '';
  /**
   * This PC's own journal file for this project (reused by its later sessions) and, kept on this PC
   * next to the outbox, how far it wrote it: see open(). Empty while the session writes a file of
   * the moment (after a torn line, a failed write).
   */
  private markName = '';
  private markPath = '';
  private markQueued = false;

  private pending: string[] = [];
  private pumping = false;
  private localChain: Promise<void> = Promise.resolve();
  /**
   * per journal file: bytes read so far; lines that couldn't be read when first seen (a write still
   * landing: tried again a few times, only those bytes); size of a torn tail (a write that never
   * finished: not read again until the file changes)
   */
  private segs = new Map<string, { consumed: number; bad?: [number, number][]; badTries?: number; tornAt?: number; tornTries?: number; tail?: Uint8Array }>();
  private lastFullScan = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hbTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private closing = false;
  private ticking = false;

  private status: SyncStatus = { state: 'connecting', pending: 0, lastError: null, lastSyncAt: 0, corruptLines: 0, segments: 0 };
  private focus: Pick<PresenceInfo, 'sel' | 'col' | 'editing' | 'detail' | 'sheet' | 'cx' | 'cy'> = { sel: null, col: null, editing: false, detail: null };
  private presSeq = 0;
  private presDirty = true;
  private presWriting = false;
  private others = new Map<string, { info: PresenceInfo; lastSeq: number; changedAt: number; seenAt: number; file: string }>();

  private undoStack: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];

  private changeL = new Set<Listener<Set<string>>>();
  private statusL = new Set<Listener<SyncStatus>>();
  private presenceL = new Set<Listener<PresenceInfo[]>>();
  private conflictL = new Set<Listener<ConflictNotice>>();

  constructor(private opts: SessionOptions) {
    this.fs = opts.fs;
    this.local = opts.localFs;
    this.now = opts.now ?? Date.now;
    this.pollMs = opts.pollMs ?? 1000;
    this.fullScanMs = opts.fullScanMs ?? 5000;
    this.heartbeatMs = opts.heartbeatMs ?? 3000;
    this.writer = safeName(opts.user) + '@' + safeName(opts.host) + '~' + randomId(6);
    this.color = colorFor(opts.user);
    this.clock = new Clock(this.writer, this.now);
    this.journalsDir = this.fs.join(opts.projectDir, 'journals');
    this.presenceDir = this.fs.join(opts.projectDir, 'presence');
  }

  // ---------- events ----------
  onChange(f: Listener<Set<string>>) { this.changeL.add(f); return () => this.changeL.delete(f); }
  onStatus(f: Listener<SyncStatus>) { this.statusL.add(f); f(this.status); return () => this.statusL.delete(f); }
  onPresence(f: Listener<PresenceInfo[]>) { this.presenceL.add(f); return () => this.presenceL.delete(f); }
  onConflict(f: Listener<ConflictNotice>) { this.conflictL.add(f); return () => this.conflictL.delete(f); }
  getStatus() { return this.status; }

  private emitChange(ids: Set<string>) { if (ids.size) for (const f of this.changeL) f(ids); }
  private setStatus(p: Partial<SyncStatus>) {
    this.status = { ...this.status, ...p, pending: this.pending.length, segments: this.segs.size };
    for (const f of this.statusL) f(this.status);
  }

  // ---------- open / close ----------
  async open(): Promise<void> {
    try {
      await this.openInner();
    } catch (e) {
      // a failed open leaves nothing claimed: this PC's journal file is free for the next try
      if (this.segName) SEGS_IN_USE.delete(this.fs.join(this.journalsDir, this.segName));
      throw e;
    }
  }

  private async openInner(): Promise<void> {
    const metaText = await this.fs.readText(this.fs.join(this.opts.projectDir, 'project.json'));
    if (!metaText) throw new Error('project.json not found in ' + this.opts.projectDir);
    let meta: unknown;
    try { meta = JSON.parse(metaText); } catch { meta = null; }
    if (!meta || typeof meta !== 'object' || typeof (meta as ProjectMeta).id !== 'string' || !(meta as ProjectMeta).id) {
      throw new Error(`This project's description file (project.json in ${this.opts.projectDir}) is damaged, so it can't be opened. Its journals are untouched: an administrator can restore project.json from a backup.`);
    }
    this.meta = meta as ProjectMeta;
    await this.fs.mkdirp(this.journalsDir);
    await this.fs.mkdirp(this.presenceDir);
    // The outbox is per project FOLDER (a copied folder has the same id but is another project),
    // per PC (a roaming profile can be shared by two PCs) and per session (two sessions never
    // empty each other's queue).
    const obDir = this.local.join(this.opts.localDir, 'outbox', safeName(this.meta.id) + '_' + shortHash(this.opts.projectDir.replace(/[\\/]+$/, '')));
    await this.local.mkdirp(obDir);
    // which project this queue belongs to: so the app can send what was left here even before
    // that project is opened again (sign-in flushes every queue of this PC)
    // (also when the window starts View only: the person may turn it off and work)
    if (this.opts.adoptQueued ?? !this.opts.readOnly) await this.local.writeAtomic(this.local.join(obDir, 'target.json'), JSON.stringify({ projectDir: this.opts.projectDir, id: this.meta.id, format: this.meta.format })).catch(() => {});
    const hostKey = safeName(this.opts.host).slice(0, 24);
    this.outboxPath = this.local.join(obDir, hostKey + '~' + this.writer.slice(this.writer.lastIndexOf('~') + 1) + '.log');
    // one journal file per person and PC, reused by their later sessions (not a new file per sign-in)
    const fixed = 'j_' + safeName(this.opts.account || this.opts.user).slice(0, 24) + '_' + hostKey + '_' + shortHash(this.opts.localDir) + '.log';
    // How far this PC's earlier sessions wrote it, kept on this PC. Other PCs read a journal from where
    // they got to, so a file that is now shorter than that (deleted, emptied or replaced by an older
    // copy while this app was closed) must never be written again from the start: what is appended
    // there would sit below where the others read from, unseen. This PC then goes on in a file of a
    // new name, and its later sessions use that one (BH-013).
    this.markPath = this.local.join(obDir, 'seg-' + fixed + '.json');
    const mark = await this.readMark();
    this.segName = mark && mark.name !== fixed && SEG_RE.test(mark.name) ? mark.name : fixed;
    this.markName = this.segName;
    const segPath = this.fs.join(this.journalsDir, this.segName);
    if (SEGS_IN_USE.has(segPath)) { this.segName = ''; this.newSegment(); this.markName = ''; }
    else SEGS_IN_USE.add(segPath);

    // 1. Everything already on the share (my own journal file too: earlier sessions wrote it)
    await this.fullScan(true);
    {
      const mine = this.segs.get(this.segName);
      const r = await this.fs.readFrom(this.fs.join(this.journalsDir, this.segName), mine?.consumed ?? 0, 1).catch(() => null);
      const wrote = this.markName && mark?.name === this.markName ? mark.size : 0;
      // a torn last line (crash mid-write): never append after it, start a new file
      if (r && r.size > (mine?.consumed ?? 0)) this.newSegment();
      else if (wrote > (r?.size ?? 0)) {
        // gone, or shorter than this PC left it: a new name from now on
        SEGS_IN_USE.delete(this.fs.join(this.journalsDir, this.segName));
        this.segName = fixed.replace(/\.log$/, '_' + this.now().toString(36) + '.log');
        SEGS_IN_USE.add(this.fs.join(this.journalsDir, this.segName));
        this.markName = this.segName;
        this.segBytes = 0;
      } else this.segBytes = r?.size ?? 0;
      if (this.markName === this.segName) this.saveMark();
    }
    // 2. Anything this PC wrote but never got onto the share (crash / network loss) - also what a
    // newer version on this PC queued (after going back to this one): it is sent as it was made
    await this.adoptOutboxes(obDir);
    // a project written in a newer data format (the highest mark ever made counts): view only
    let own = this.opts.markFormat ?? this.opts.dataFormat;
    this.checkFormat();
    const seen = this.formatSeen().fmt;
    // (what is in it counts too: a copy made on 0.23.2 from its own backup can have lost the mark)
    if (own && seen < FORMAT_V24 && (this.opts.dataFormat ?? 0) >= FORMAT_V24 && holdsFormat24(this.store)) own = Math.max(own, FORMAT_V24);
    if (own && seen < FORMAT_V25 && (this.opts.dataFormat ?? 0) >= FORMAT_V25 && holdsFormat25(this.store)) own = Math.max(own, FORMAT_V25);
    if (own && seen < FORMAT_LINE_FINS && (this.opts.dataFormat ?? 0) >= FORMAT_LINE_FINS && holdsLineFinFormat(this.store)) own = Math.max(own, FORMAT_LINE_FINS);
    if (own && !this.opts.readOnly && seen < own) {
      this.commit([['project', 'fmt', own], ['project', 'fmtBy', this.opts.appVersion ?? null]], undefined, { recordUndo: false });
    }
    this.setStatus({ state: 'online', lastSyncAt: this.now() });
    this.pump();
    this.writePresence();
    this.schedule();
    this.heartbeat();
  }

  /**
   * Edits queued on this PC by earlier sessions (crash, share down) are taken over by this one:
   * written into its own outbox, queued for the share, and the old files removed. Edits made under
   * another account stay where they are, for that person's next session; a view-only session
   * takes none. A torn last line in an old outbox is dropped (only complete, checked lines move).
   */
  private async adoptOutboxes(obDir: string) {
    const files: string[] = [];
    // the outbox of versions before 0.10 (one file per project id)
    const legacy = this.local.join(this.opts.localDir, 'outbox', this.meta.id + '.log');
    // (an id with a path in it would name a file outside the outbox: no version made one)
    if (!/[\\/]/.test(this.meta.id) && (await this.local.exists(legacy))) files.push(legacy);
    // every queue in this project's outbox folder (this PC's own data since 0.12: a PC renamed since
    // still sends what it left). Also one of a session still closing: what it can't send stays
    // queued here, sent twice at worst (the same stamp counts once)
    for (const e of await this.local.list(obDir).catch(() => [])) {
      const p = this.local.join(obDir, e.name);
      if (!e.isDir && e.name.endsWith('.log') && p !== this.outboxPath) files.push(p);
    }
    const changed = new Set<string>();
    for (const f of files) {
      // a queue that can't be read now stays for the next time (never removed unread)
      let text: string | null;
      try { text = await this.local.readText(f); } catch { continue; }
      if (!text) { await this.local.remove(f).catch(() => {}); continue; }
      const { batches } = splitBytes(new TextEncoder().encode(text.endsWith('\n') ? text : text.slice(0, text.lastIndexOf('\n') + 1)));
      const take: string[] = [], keep: string[] = [];
      for (const b of batches) {
        const mine = (this.opts.adoptQueued ?? !this.opts.readOnly) && (!b.a || !this.opts.account || b.a === this.opts.account);
        (mine ? take : keep).push(encodeLine(b));
        if (!mine) continue;
        this.clock.observe(b.s);
        const r = this.store.apply(b);
        r.changed.forEach((x) => changed.add(x));
        this.pending.push(encodeLine(b));
      }
      if (take.length) await this.local.append(this.outboxPath, take.join(''));
      if (keep.length) await this.local.writeAtomic(f, keep.join(''));
      else await this.local.remove(f).catch(() => {});
    }
    if (changed.size) this.emitChange(changed);
  }

  /** the highest data format any app has marked this project with, and which app (max wins: a
   *  lower mark written later, by an older app, never lowers it) */
  formatSeen(): { fmt: number; by: string | null } {
    let fmt = 0, stamp = '';
    for (const h of this.store.hist.get('project') ?? []) {
      if (h.f === 'fmt' && typeof h.v === 'number' && h.v > fmt) { fmt = h.v; stamp = h.s; }
    }
    let by: string | null = null;
    for (const h of this.store.hist.get('project') ?? []) if (h.f === 'fmtBy' && h.s === stamp && typeof h.v === 'string') by = h.v;
    return { fmt, by };
  }

  /**
   * This project now holds something older apps would misread (format `fmt`): it is marked, so they
   * open it view only. Never lowered (the highest mark ever made counts, an undo included).
   */
  needFormat(fmt: number): void {
    if (this.opts.readOnly || this.formatSeen().fmt >= fmt) return;
    this.commit([['project', 'fmt', fmt], ['project', 'fmtBy', this.opts.appVersion ?? null]], undefined, { recordUndo: false });
  }

  /** a newer data format (seen at open, or arriving while open): view only from now on */
  private checkFormat() {
    const own = this.opts.dataFormat;
    if (!own || this.newerApp) return;
    const s = this.formatSeen();
    if (s.fmt > own) {
      this.newerApp = s.by || 'a newer version';
      this.opts.readOnly = true;
      this.setStatus({});
    }
  }

  /** a second call (the closer and the view going away both close it) waits for the first - sweep B 17 */
  close(): Promise<void> {
    this.closeRun ??= this.closeOnce();
    return this.closeRun;
  }
  private closeRun: Promise<void> | null = null;
  private async closeOnce(): Promise<void> {
    if (this.closed) return;
    this.closing = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.hbTimer) clearTimeout(this.hbTimer);
    if (this.presSoon) clearTimeout(this.presSoon);
    // give pending writes a short chance to land (they stay in the outbox regardless)
    for (let i = 0; i < 30 && (this.pending.length || this.pumping); i++) {
      if (!this.pumping) this.pump();
      await sleep(100);
    }
    this.closed = true;
    if (!this.pumping) SEGS_IN_USE.delete(this.fs.join(this.journalsDir, this.segName));
    // (room made on the disk since the last try: the queue is kept now, not lost)
    if (this.status.notKept && this.pending.length) this.localChain = this.localChain.then(() => this.keepAll()).catch((e) => this.notKept(e));
    await this.localChain;
    if (!this.pending.length) await this.local.remove(this.outboxPath).catch(() => {});
    for (let i = 0; i < 30 && this.presWriting; i++) await sleep(50);
    // the last word: how far this journal got (others read the last lines now, not at their next
    // full scan); marked gone, so nobody is shown as here. Readers remove it later.
    try {
      if (this.segBytes > 0) {
        const info: PresenceInfo = { w: this.writer, u: this.opts.user, a: this.opts.account, host: this.opts.host, color: this.color, seq: ++this.presSeq, ts: this.now(), seg: this.segName, size: this.segBytes, ...this.focus, gone: true };
        await this.fs.writeAtomic(this.presencePath(), JSON.stringify(info));
      } else {
        await this.fs.remove(this.presencePath());
      }
    } catch { /* ignore */ }
  }

  /** Test helper: stop without flushing or cleanup (simulates a crash) */
  kill(): void {
    this.closed = true;
    SEGS_IN_USE.delete(this.fs.join(this.journalsDir, this.segName));
    if (this.presSoon) clearTimeout(this.presSoon);
    if (this.timer) clearTimeout(this.timer);
    if (this.hbTimer) clearTimeout(this.hbTimer);
  }

  /** how far this PC wrote its own journal file of this project (see open) */
  private async readMark(): Promise<{ name: string; size: number } | null> {
    try {
      const j = JSON.parse((await this.local.readText(this.markPath)) ?? 'null');
      return j && typeof j.name === 'string' && Number.isFinite(j.size) ? { name: j.name, size: Number(j.size) } : null;
    } catch {
      return null;
    }
  }
  /** written after the write that made it grow (one at a time: the latest size is what is written) */
  private saveMark() {
    if (this.markQueued || !this.markName || this.segName !== this.markName) return;
    this.markQueued = true;
    this.localChain = this.localChain
      .then(async () => {
        this.markQueued = false;
        if (this.segName !== this.markName) return;
        await this.local.writeAtomic(this.markPath, JSON.stringify({ name: this.markName, size: this.segBytes }));
      })
      .catch(() => { this.markQueued = false; });
  }

  private newSegment() {
    if (this.segName) SEGS_IN_USE.delete(this.fs.join(this.journalsDir, this.segName));
    this.segName = 'j_' + safeName(this.opts.account || this.opts.user).slice(0, 24) + '_' + this.now().toString(36) + '_' + randomId(6) + '.log';
    SEGS_IN_USE.add(this.fs.join(this.journalsDir, this.segName));
    this.segBytes = 0;
    // the session that keeps this PC's mark: it follows to the new file (else the mark keeps naming the
    // file left - after a torn line every later start would leave it again for yet another new file, BH-040).
    // Written with the next append (at open: at once).
    if (this.markName) this.markName = this.segName;
  }

  get currentSegment() { return this.segName; }
  get projectDir() { return this.opts.projectDir; }
  get pendingCount() { return this.pending.length; }
  /** is what a field holds now still on this PC only (written here, not on the server yet)? */
  waiting(id: string, field: string): boolean {
    const c = this.store.cell(id, field);
    return !!c && this.pending.some((l) => l.includes(c.s));
  }

  // ---------- writing ----------
  /** Apply a change locally and queue it for the share. Returns the batch. */
  get readOnly(): boolean { return !!this.opts.readOnly; }
  /** Access can change while the project is open (an admin shares or un-shares it). */
  setReadOnly(v: boolean) { this.opts.readOnly = v || !!this.newerApp; }

  commit(ops: Op[], label?: string, opts: { recordUndo?: boolean } = {}): Batch | null {
    if (this.closed || this.opts.readOnly) return null;
    // de-duplicate fields within the batch (last one wins); values exactly as others will read them
    const m = new Map<string, Op>();
    for (const op of ops) m.set(op[0] + '\u0000' + op[1], [op[0], op[1], normValue(op[2])]);
    const clean = [...m.values()];
    if (!clean.length) return null;

    // (a sheet's page is not made by its first change: undone, it was left deleted and its scale stayed - 0.24.0)
    const created = [...new Set(clean.map((o) => o[0]))].filter((e) => !this.store.ents.has(e) && !e.startsWith('pg:'));
    const changes = opts.recordUndo === false ? [] : this.changesOf(clean, new Set(created));
    const changed = new Set<string>();
    const batches = batchesOf(clean, { s: this.clock.tick(), w: this.writer, u: this.opts.user, t: this.now(), ...(label ? { m: label } : {}), ...(this.opts.account ? { a: this.opts.account } : {}) });
    for (const b of batches) {
      this.store.apply(b).changed.forEach((x) => changed.add(x));
      const line = encodeLine(b);
      this.pending.push(line);
      this.localChain = this.localChain.then(() => (this.status.notKept ? this.keepAll() : this.local.append(this.outboxPath, line))).catch((e) => this.notKept(e));
    }
    if (opts.recordUndo !== false) {
      this.undoStack.push({ changes, created, made: batches[0].s, label: label ?? 'Edit' });
      if (this.undoStack.length > 500) this.undoStack.shift();
      this.redoStack = [];
    }
    this.setStatus({ state: this.status.state === 'offline' ? 'offline' : 'saving' });
    this.emitChange(changed);
    this.pump();
    return batches[batches.length - 1];
  }

  /** a change could not be written on this PC (a full disk): it is in memory only, and the queue's file may end in half
   *  a line. Said (`notKept`); from here the whole queue is written afresh, at the next change and at every try to send */
  private notKept(e: unknown) {
    this.setStatus({ notKept: true, lastError: 'Local outbox: ' + String((e as Error)?.message ?? e) });
  }
  private async keepAll() {
    await this.local.writeAtomic(this.outboxPath, this.pending.join(''));
    this.setStatus({ notKept: false });
  }

  canUndo() { return this.undoStack.length > 0; }
  /** the step on top of the undo list: an "Undo" button in a message undoes exactly that step */
  undoMark(): object | null { return this.undoStack[this.undoStack.length - 1] ?? null; }
  /** undo, but only if `mark` is still the last step ('moved' when something else was done since). Never goes past it */
  undoIfTop(mark: object | null | undefined): StepResult | 'moved' | null {
    if (!mark || this.undoStack[this.undoStack.length - 1] !== mark) return 'moved';
    return this.step('undo', true);
  }
  canRedo() { return this.redoStack.length > 0; }

  /**
   * Undo my last change. Fields someone else has changed since are left alone. Something this
   * change created goes to the recycle bin (restorable), and stays if someone else has worked on it.
   * A step that cannot be undone at all is refused, and said; it stays in the list, and the next Undo
   * goes past it to the step before (unless it can be undone by then).
   */
  undo(): StepResult | null { return this.step('undo'); }
  /** the same the other way: what cannot be done again is refused first, and passed by the next Redo */
  redo(): StepResult | null { return this.step('redo'); }

  private step(dir: 'undo' | 'redo', onlyTop = false): StepResult | null {
    if (this.closed || this.opts.readOnly) return null;
    const from = dir === 'undo' ? this.undoStack : this.redoStack, to = dir === 'undo' ? this.redoStack : this.undoStack;
    if (!from.length) return null;
    let passed = 0, last: StepPlan | null = null;
    for (let i = from.length - 1; i >= 0; i--) {
      const e = from[i];
      const p = this.plan(e, dir === 'undo');
      const said = { skipped: p.skipped, ...(p.scales ? { scales: p.scales } : {}), ...(p.who.size ? { who: [...p.who] } : {}) };
      if (p.refused) {
        // said once: the next time the step before it is tried
        if (!e.refused || onlyTop) { e.refused = true; return { ...said, refused: true, ...(p.replaced ? { replaced: true } : {}) }; }
        passed++;
        last = p;
        continue;
      }
      const b = this.commit(p.ops, dir === 'undo' ? 'Undo' : 'Redo', { recordUndo: false });
      if (!b) return said; // not written (closed / view only): it stays where it is
      from.splice(i, 1);
      to.push({ ...p.done, made: e.made, label: e.label });
      return { ...said, ...(passed ? { passed, passedWho: [...last!.who] } : {}) };
    }
    return { skipped: last!.skipped, refused: true, end: true, ...(last!.who.size ? { who: [...last!.who] } : {}) };
  }

  /** what a step writes, with the rest of each block it writes a part of (created things apart: they go and come back whole) */
  private changesOf(ops: Op[], created: ReadonlySet<string>): Change[] {
    const at = new Map(ops.map((o) => [o[0] + '\u0000' + o[1], o[2]])), out: Change[] = [], blocks = new Set<string>();
    for (const [id, f] of ops) {
      if (created.has(id)) continue;
      const block = blockOf(id, f);
      if (block) { const k = id + '\u0000' + block[0]; if (blocks.has(k)) continue; blocks.add(k); }
      for (const g of block ?? [f]) {
        const was = this.store.get(id, g) ?? null, did = at.get(id + '\u0000' + g);
        out.push(did === undefined ? { id, f: g, was, did: was, beside: true } : { id, f: g, was, did });
      }
    }
    return out;
  }

  /**
   * THE question before anything is undone or redone: who else has written here since the step was made? The history answers, not
   * what the fields hold now - a change of theirs may be under a later one of mine. `fields`: null for the whole thing, which
   * then also counts as used where somebody has put it into something of theirs (measured on an item, say).
   */
  private othersSince(made: string, id: string, fields: readonly string[] | null, used?: ReadonlyMap<string, Set<string>>): Set<string> {
    const who = new Set<string>(fields ? [] : used?.get(id));
    for (const h of this.store.hist.get(id) ?? []) if (h.s > made && h.w !== this.writer && (!fields || fields.includes(h.f))) who.add(h.u);
    return who;
  }
  /** who has used these things in something of theirs since: a field of theirs that names it (an opening taken off: in the list
   *  'ded', and in a field of its own, 'dd:<id>'). `mine`: made by the step to undo - then something of mine that names it counts
   *  too when somebody else has worked on that since (its own step was refused: it stays, and what it stands on with it). Not the
   *  fields the step itself puts back (`back`) */
  private usedSince(made: string, ids: ReadonlySet<string>, mine: ReadonlySet<string>, back: readonly Change[], seen = new Set<string>()): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>(), kept = new Map<string, Set<string>>(), off = new Set<string>();
    const add = (id: string, who: Iterable<string>) => { const s = out.get(id) ?? out.set(id, new Set()).get(id)!; for (const w of who) s.add(w); };
    if (ids.size) for (const [e, ent] of this.store.ents) {
      if (ent.get('del')?.v === true) continue;
      for (const [f, c] of ent) {
        const names = f.startsWith('dd:') ? (c.v === true ? [f.slice(3)] : []) : typeof c.v !== 'string' ? [] : f !== 'ded' ? [c.v]
          : [...ids].filter((id) => (c.v as string).includes(JSON.stringify(id)) && ent.get('dd:' + id)?.v !== false);
        for (const id of names) {
          if (e === id || !ids.has(id)) continue;
          if (c.w !== this.writer) { if (c.s > made) { add(id, [c.u]); if (f === 'ded' || f.startsWith('dd:')) off.add(id); } }
          else if (mine.has(id) && !back.some((x) => x.id === e && x.f === f && x.did === c.v)) (kept.get(e) ?? kept.set(e, new Set()).get(e)!).add(id);
        }
      }
    }
    // (the openings the same step drew stay with their item: without them nothing is taken off where he put it)
    if (off.size) for (const id of mine) { const ti = this.store.get(id, 'ti'); if (typeof ti === 'string' && off.has(ti)) add(id, out.get(ti)!); }
    if (!kept.size) return out;
    for (const id of ids) seen.add(id);
    const next = new Set([...kept.keys()].filter((e) => !seen.has(e)));
    const used = this.usedSince(made, next, next, back, seen);
    for (const [e, on] of kept) { const who = this.othersSince(made, e, null, used); if (who.size) for (const id of on) add(id, who); }
    return out;
  }

  /**
   * One step back (`undo`) or forward again. It is done thing by thing: a created thing, a block (outline, scale), a single field.
   * Each only if nobody else has written it since the step was made, and it still is as the step left it (a later step of mine
   * that was refused may have changed it). A step that puts new things in the place of others, or cuts them (a split, a join), is
   * done whole or not at all: one half would stand beside the other and be counted twice.
   */
  /** the step draws or takes back a cut-out of this room, and the room has others that stay */
  private cutOutsStay(room: string, e: UndoEntry, ops: Op[]): boolean {
    if (!e.changes.some((c) => c.f === 'holes' && this.store.get(c.id, 'ti') === room)) return false;
    for (const id of this.store.ents.keys()) {
      if (!id.startsWith('sh:') || this.store.get(id, 'ti') !== room || this.store.get(id, 'del') === true) continue;
      // (the one this step draws or takes back is its own)
      if (ops.some((x) => x[0] === id && x[1] === 'holes')) continue;
      const h = this.store.get(id, 'holes');
      if (typeof h === 'string' && h !== '[]') return true;
    }
    return false;
  }
  private plan(e: UndoEntry, undo: boolean): StepPlan {
    const p: StepPlan = { ops: [], done: { changes: [], created: [] }, skipped: 0, scales: 0, who: new Set(), refused: false, replaced: false };
    const from = (c: Change) => (undo ? c.did : c.was), to = (c: Change) => (undo ? c.was : c.did);
    const goes = (c: Change) => c.f === 'del' && to(c) === true;
    const mine = new Set(undo ? e.created : []);
    const used = this.usedSince(e.made, new Set([...mine, ...e.changes.filter(goes).map((c) => c.id)]), mine, e.changes);
    let half = false; // a part of what makes up a split or a join can't be done
    const skip = (who: Iterable<string>) => { p.skipped++; for (const w of who) p.who.add(w); };
    for (const id of e.created) {
      const who = this.othersSince(e.made, id, null, used);
      // (gone, or back, already: by a later step of mine that was refused, by "Restore")
      if (who.size || (this.store.get(id, 'del') === true) === undo) { half = true; skip(who); continue; }
      p.ops.push([id, 'del', undo ? true : null]);
      p.done.created.push(id);
    }
    for (let i = 0; i < e.changes.length; ) {
      const c = e.changes[i], block = blockOf(c.id, c.f), part = block ? e.changes.slice(i, i + block.length) : [c];
      i += part.length;
      const who = this.othersSince(e.made, c.id, goes(c) ? null : c.f === 'del' ? ['del', 'purged'] : block === OUTLINE ? [...OUTLINE, 'del'] : block ?? [c.f], used);
      const other = part.filter((x) => (this.store.get(x.id, x.f) ?? null) !== from(x));
      if (who.size || other.length) {
        for (const x of other) { const cell = this.store.cell(x.id, x.f); if (cell && cell.w !== this.writer) who.add(cell.u); }
        if (block === SCALE) p.scales++;
        if (c.f === 'del' || block === OUTLINE) half = true;
        skip(who);
        continue;
      }
      // (v0.27.2 a room's cut-outs being walls, set by the first of them: it stays while other cut-outs of the room stay - a colleague's
      // columns fell out of the walls with one Ctrl+Z)
      if (c.f === 'cfw' && this.cutOutsStay(c.id, e, p.ops)) continue;
      for (const x of part) if (!x.beside) p.ops.push([x.id, x.f, to(x)]);
      p.done.changes.push(...part);
    }
    const inPlace = e.created.length > 0 && e.changes.some((c) => (c.f === 'del' && c.did === true) || blockOf(c.id, c.f) === OUTLINE);
    if (inPlace && half) return { ...p, ops: [], refused: true, replaced: true };
    if (!p.ops.length) p.refused = true;
    return p;
  }

  private async pump(): Promise<void> {
    if (this.pumping || this.closed) return;
    this.pumping = true;
    let backoff = 1000;
    try {
      while (this.pending.length && !this.closed) {
        const n = Math.min(this.pending.length, 200);
        const chunk = this.pending.slice(0, n).join('');
        try {
          // the file must end where this session's last line ended: anything else (an append of an
          // earlier session of this PC that landed late, half a line) and a line written now would
          // be glued to it - start a fresh file instead
          const path = this.fs.join(this.journalsDir, this.segName);
          const probe = await this.fs.readFrom(path, this.segBytes, 1);
          // (a file of this session that is gone from the share: a new one, never writing at 0 of
          // a name others have read past)
          if (probe ? probe.size !== this.segBytes : this.segBytes > 0) { this.newSegment(); continue; }
          const bytes = new TextEncoder().encode(chunk).length;
          await this.fs.append(path, chunk);
          // what landed: the file must now end exactly after these lines. Not all there (a write the
          // share said was done), or more (a late piece of an earlier write glued on): the same lines
          // again in a fresh file - a line that did land is read once (same stamp)
          const after = await this.fs.readFrom(path, this.segBytes + bytes, 1);
          if (!after || after.size !== this.segBytes + bytes) { this.newSegment(); continue; }
          this.pending.splice(0, n);
          this.segBytes += bytes;
          this.saveMark();
          backoff = 1000;
          this.presDirty = true;
          this.writePresenceSoon(); // tell others promptly that this journal grew
          this.setStatus({ state: this.pending.length ? 'saving' : 'online', lastError: null, lastSyncAt: this.now() });
        } catch (e: any) {
          // A failed append may have left a partial line. Never write after it:
          // start a fresh journal segment for the retry.
          this.newSegment();
          this.setStatus({ state: 'offline', lastError: String(e?.message ?? e) });
          if (this.status.notKept) this.localChain = this.localChain.then(() => (this.status.notKept ? this.keepAll() : undefined)).catch((x) => this.notKept(x));
          await sleep(backoff);
          backoff = Math.min(backoff * 2, 10000);
        }
      }
    } finally {
      this.pumping = false;
      // closed while a write was still on its way: only now may another session use this file
      if (this.closed) SEGS_IN_USE.delete(this.fs.join(this.journalsDir, this.segName));
    }
    if (!this.pending.length) {
      this.writePresence();
      this.localChain = this.localChain
        .then(async () => {
          if (this.pending.length) return; // (a change made meanwhile: its own step writes on - the whole queue afresh if some of it was not kept)
          await this.local.writeAtomic(this.outboxPath, '');
          if (this.status.notKept) this.setStatus({ notKept: false });
        })
        .catch(() => {});
    }
  }

  // ---------- reading ----------
  private schedule() {
    if (this.closed || this.closing) return;
    this.timer = setTimeout(async () => {
      await this.tick();
      this.schedule();
    }, this.pollMs);
  }

  /** One sync cycle. Public so tests can drive it. */
  async tick(): Promise<void> {
    if (this.ticking || this.closed || this.closing) return;
    this.ticking = true;
    const changed = new Set<string>();
    const overwrites: Overwrite[] = [];
    try {
      const pres = await this.readPresence();
      for (const p of pres) {
        if (!p.seg || p.w === this.writer || !SEG_RE.test(p.seg)) continue;
        const known = this.segs.get(p.seg);
        // (one that can't be read - no right to it, held by a scanner - is tried again next time; the others, and the
        // full scan, go on: it kept everybody's changes back and called the share unreachable, A6-1)
        if (!known || p.size > known.consumed) await this.tryRead(p.seg, changed, overwrites);
      }
      // the full scan opens every journal file: with a long history, less often (the presence
      // files above bring active writers' changes within a second anyway)
      const every = this.fullScanMs + (this.segs.size > 100 ? Math.min(55000, (this.segs.size - 100) * 20) : 0);
      if (mono() - this.lastFullScan >= every) await this.fullScan(false, changed, overwrites);
      this.checkFormat();
      const was = this.saidUnread;
      this.saidUnread = this.unread.size ? `${this.unread.size} journal file${this.unread.size > 1 ? 's' : ''} could not be read: ${[...this.unread.values()].pop()}` : null;
      const said = this.saidUnread !== null || was !== null ? { lastError: this.saidUnread, unread: this.unread.size } : {};
      if (this.status.state === 'offline' && !this.pending.length) this.setStatus({ state: 'online', ...said });
      else this.setStatus({ lastSyncAt: this.now(), ...said });
    } catch (e: any) {
      this.setStatus({ state: 'offline', lastError: String(e?.message ?? e) });
    } finally {
      // what was applied before an error must still reach the screen (and its conflict notices)
      this.afterApply(changed, overwrites);
      this.ticking = false;
    }
  }

  /** journal files that could not be read the last time they were tried, and why */
  private unread = new Map<string, string>();
  private saidUnread: string | null = null;
  /** readSeg; what went wrong instead of throwing */
  private async tryRead(name: string, changed: Set<string>, overwrites: Overwrite[]): Promise<unknown> {
    try { await this.readSeg(name, changed, overwrites); this.unread.delete(name); return null; } catch (e: any) { this.unread.set(name, String(e?.message ?? e)); return e ?? new Error('not read'); }
  }

  private async fullScan(initial: boolean, changed = new Set<string>(), overwrites: Overwrite[] = []) {
    this.lastFullScan = mono();
    const ents = await this.fs.list(this.journalsDir);
    const names = ents.filter((e) => !e.isDir && e.name.endsWith('.log')).map((e) => e.name).sort();
    // one file that can't be read (a permission, a lock) must not stop the others: it is tried
    // again next time; only when none can be read is the share out of reach
    let failed = 0, lastErr: unknown = null;
    for (const n of [...this.unread.keys()]) if (!names.includes(n)) this.unread.delete(n);
    for (const n of names) {
      if (n === this.segName && !initial) continue;
      const e = await this.tryRead(n, changed, overwrites);
      if (e) { failed++; lastErr = e; }
    }
    if (failed && failed >= names.length) throw lastErr;
    if (failed && initial) this.setStatus({ unread: failed, lastError: `${failed} journal file${failed > 1 ? 's' : ''} could not be read: ${String((lastErr as any)?.message ?? lastErr)}` });
    // lines that were unreadable when first read (a write still landing): read them again a few times
    if (!initial) {
      for (const [n, st] of this.segs) {
        if (!st.bad?.length) continue;
        // a line still unreadable after the first 20 scans (a write landing very late on a slow share)
        // is tried now and then from there on (every 12th scan), never given up: the read position has
        // moved past it, so nothing else would ever read it again (BH-015)
        st.badTries = (st.badTries ?? 0) + 1;
        if (st.badTries > 20 && st.badTries % 12 !== 0) continue;
        const still: [number, number][] = [];
        for (const [a, b] of st.bad) {
          const r = await this.fs.readFrom(this.fs.join(this.journalsDir, n), a, b - a).catch(() => null);
          if (!r) { still.push([a, b]); continue; }
          const sp = splitBytes(r.data);
          for (const x of sp.batches) this.applyRead(x, changed, overwrites);
          if (sp.bad) still.push([a, b]);
        }
        st.bad = still.length ? still : undefined;
        if (!st.bad) st.badTries = 0;
      }
    }
    if (initial) this.emitChange(changed);
  }

  private applyRead(b: Batch, changed: Set<string>, overwrites: Overwrite[]) {
    this.clock.observe(b.s);
    const res = this.store.apply(b);
    res.changed.forEach((x) => changed.add(x));
    if (b.w !== this.writer) overwrites.push(...res.overwrites);
  }

  private async readSeg(name: string, changed: Set<string>, overwrites: Overwrite[]) {
    let st = this.segs.get(name);
    if (!st) {
      st = { consumed: 0 };
      this.segs.set(name, st);
    }
    const path = this.fs.join(this.journalsDir, name);
    // a torn tail seen before: while the file keeps its size it is read again 20 times, then every 12th time (a share can
    // say the new size before the bytes are there, and the writer may add nothing after); a very long one only when it changes
    if (st.tornAt !== undefined) {
      const probe = await this.fs.readFrom(path, st.consumed, 1);
      if (!probe) return;
      if (probe.size !== st.tornAt) st.tornTries = 0;
      else {
        st.tornTries = (st.tornTries ?? 0) + 1;
        if (st.tornAt - st.consumed > MAX_READ || (st.tornTries > 20 && st.tornTries % 12 !== 0)) return;
      }
      st.tornAt = undefined;
    }
    let max = MAX_READ;
    for (;;) {
      const r = await this.fs.readFrom(path, st.consumed, max);
      // the file is shorter than what was read of it, or has grown but no longer holds what was read last: it was
      // replaced (an older copy put back, emptied and written again). Read again from the start - a line read twice
      // counts once (same stamp)
      const was = r?.data.length && st.tail ? await this.fs.readFrom(path, st.consumed - st.tail.length, st.tail.length) : null;
      if (r && (r.size < st.consumed || (was && (was.data.length !== st.tail!.length || was.data.some((x, i) => x !== st.tail![i]))))) {
        st.consumed = 0;
        st.tail = undefined;
        st.bad = undefined;
        st.badTries = 0;
        st.tornAt = undefined;
        continue;
      }
      if (!r || !r.data.length) return;
      const { batches, consumed, badRanges } = splitBytes(r.data);
      // one line longer than the read window (written by an older version): read a bigger window
      if (consumed === 0 && r.data.length >= max && max < 512 * 1024 * 1024) { max *= 4; continue; }
      if (badRanges.length) {
        this.status.corruptLines += badRanges.length;
        const base = st.consumed;
        st.bad = [...(st.bad ?? []), ...badRanges.map(([a, b]) => [base + a, base + b] as [number, number])].slice(-200);
        st.badTries = 0;
      }
      for (const b of batches) this.applyRead(b, changed, overwrites);
      st.consumed += consumed;
      if (consumed) st.tail = r.data.slice(Math.max(0, consumed - 256), consumed);
      // what is left after the last full line: a write still landing, or one that never will
      if (r.data.length < max && consumed < r.data.length) st.tornAt = r.size;
      // a "line" bigger than the largest window (damaged, or not ours): left alone until the file changes,
      // not read again every second
      else if (consumed === 0 && r.data.length >= max) st.tornAt = r.size;
      if (consumed === 0 || r.data.length < max) return;
      max = MAX_READ;
    }
  }

  private afterApply(changed: Set<string>, overwrites: Overwrite[]) {
    const t = this.now();
    for (const o of overwrites) {
      if (o.prev.w === this.writer && o.next.w !== this.writer && t - o.prev.t < CONFLICT_WINDOW_MS && o.prev.v !== o.next.v && !MERGED_FIELDS.has(o.field)) {
        const n: ConflictNotice = { eid: o.eid, field: o.field, byUser: o.next.u, value: o.next.v, yourValue: o.prev.v };
        for (const f of this.conflictL) f(n);
      }
    }
    this.emitChange(changed);
  }

  // ---------- presence ----------
  private presencePath() {
    // the whole writer id matters (two sessions of one person on one PC): name + a hash of it
    return this.fs.join(this.presenceDir, safeName(this.opts.user).slice(0, 24) + '-' + crc32hex(this.writer) + '.json');
  }

  setFocus(f: Partial<Pick<PresenceInfo, 'sel' | 'col' | 'editing' | 'detail' | 'sheet' | 'cx' | 'cy'>>) {
    const next = { ...this.focus, ...f };
    if (JSON.stringify(next) === JSON.stringify(this.focus)) return;
    this.focus = next;
    this.presDirty = true;
    this.writePresenceSoon();
  }

  private presSoon: ReturnType<typeof setTimeout> | null = null;
  private writePresenceSoon() {
    if (this.presSoon || this.closed || this.closing) return;
    this.presSoon = setTimeout(() => {
      this.presSoon = null;
      this.writePresence();
    }, 250);
  }

  private heartbeat() {
    if (this.closed || this.closing) return;
    this.hbTimer = setTimeout(() => {
      this.presDirty = true;
      this.writePresence();
      this.heartbeat();
    }, this.heartbeatMs);
  }

  private async writePresence() {
    if (this.closed || this.closing || this.presWriting || !this.presDirty) return;
    this.presWriting = true;
    this.presDirty = false;
    try {
      const info: PresenceInfo = {
        w: this.writer, u: this.opts.user, a: this.opts.account, host: this.opts.host, color: this.color,
        seq: ++this.presSeq, ts: this.now(),
        seg: this.segBytes > 0 ? this.segName : null, size: this.segBytes,
        ...this.focus,
        ...(this.opts.quiet ? { gone: true } : {}),
      };
      await this.fs.writeAtomic(this.presencePath(), JSON.stringify(info));
    } catch {
      this.presDirty = true;
    } finally {
      this.presWriting = false;
    }
  }

  private async readPresence(): Promise<PresenceInfo[]> {
    const ents = await this.fs.list(this.presenceDir);
    // an empty list because the folder is gone (the shared drive dropped, the folder was moved)
    // is not "nobody here": the screen must say the server is out of reach
    if (!ents.length && !(await this.fs.exists(this.opts.projectDir))) throw new Error('The project folder is not reachable.');
    const t = mono();
    const wall = this.now();
    const seen = new Set<string>();
    for (const e of ents) {
      if (e.isDir || !e.name.endsWith('.json')) continue;
      const txt = await this.fs.readText(this.fs.join(this.presenceDir, e.name)).catch(() => null);
      if (!txt) continue;
      let info: PresenceInfo;
      try { info = JSON.parse(txt); } catch { continue; }
      if (!info || info.w === this.writer) continue;
      seen.add(info.w);
      const prev = this.others.get(info.w);
      const file = this.fs.join(this.presenceDir, e.name);
      if (!prev) {
        // first sight: trust its clock roughly, then rely on seq changes ("not seen changing" is
        // -Infinity: the monotonic clock starts near 0 when the window opens)
        const fresh = !info.gone && Math.abs(wall - info.ts) < 60000;
        this.others.set(info.w, { info, lastSeq: info.seq, changedAt: fresh ? t : -Infinity, seenAt: t, file });
      } else if (info.seq !== prev.lastSeq) {
        this.others.set(info.w, { info, lastSeq: info.seq, changedAt: info.gone ? -Infinity : t, seenAt: prev.seenAt, file });
      } else {
        prev.info = info;
      }
    }
    for (const k of [...this.others.keys()]) if (!seen.has(k)) this.others.delete(k);
    // presence files of apps that crashed long ago: remove them (anyone may)
    for (const [w, x] of this.others) {
      if (t - Math.max(x.changedAt, x.seenAt) > PRESENCE_DEAD_MS) { this.fs.remove(x.file).catch(() => {}); this.others.delete(w); }
    }
    const list = this.activeUsers();
    for (const f of this.presenceL) f(list);
    return [...this.others.values()].map((x) => x.info);
  }

  activeUsers(): PresenceInfo[] {
    const t = mono();
    return [...this.others.values()].filter((x) => t - x.changedAt < PRESENCE_STALE_MS).map((x) => x.info);
  }
}
