// The take-off's BOQ source (engine/hub.ts): the hub session kept open next to the take-off, the BOQ copy pulled
// from it, the take-off's additional items pushed to it, and the box at the top of the BOQ tab - import the first
// BOQ, and BOQ ▾ (administrators): replace it, add to it, delete it, put it back; the combined filled copy; making a take-off
// from before updatable.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { gt, type AppInfo } from '../api';
import type { Auth, OpenProject } from '../App';
import { ProjectSession } from '../../engine/session';
import { Store } from '../../engine/store';
import { buildModel } from '../../engine/boq';
import { listProjects, projectsRoot, readProjectStore } from '../../engine/projects';
import { DATA_FORMAT, BASE_FORMAT } from '../../engine/version';
import { FORMAT } from '../../engine/legacy';
import {
  hubOf, legacyEstOf, legacyHubId, hubFolder, pullOps, pushAdditionalOps, ensureAttachedOps, takeoffAttachOps, bumpRevOps,
  canEditBoq, hasBoq, combinedTargets, legacySeedOps, attachHubOps, takeoffsOn, readTakeoffsOn, createHub, FORMAT_HUB, ownHubId, HUB_ROLLBACK_SKIP,
} from '../../engine/hub';
import { useCombinedAsk } from './boqask';
import { getAcl } from '../../engine/access';
import type { Op } from '../../engine/types';
import type { BackupKeeper } from '../../engine/backups';
import { backupFs, keepBackedUp, closeWithBackup } from '../backup';
import { ImportDialog } from '../Import';
import { BoqAskDialog, ReplaceDialog } from '../ReplaceBoq';
import { Popover } from './Popover';
import { filledMenuOn, openFilledCopy, revealInBoq } from './boqnav';
import { shownName } from '../../engine/projbin';
import { boqIsEmpty, commitBoq, deleteBoqOps, prevBoq, prevBoqOp, putBackOps, replaceOps, wholeOps, type PrevBoq } from '../../engine/boqwrite';
import { backupDirOf, readBackup, writeManualBackup } from '../../engine/backups';
import { backupBase, listAccounts } from '../../engine/accounts';
import { FilledCopyDialog } from '../FilledCopy';
import { CrossedLines } from './CrossedBox';
import { crossedChanges, keepOps, putBackLostOps, removeOps, type Crossed } from '../../engine/boqcross';
import type { FillTarget } from '../../engine/boqfill';
import type { FilePlan } from '../../engine/boqimport';
import { ProjectBackupsDialog } from '../ProjectBackups';

export type HubStatus = 'none' | 'frozen' | 'opening' | 'ready' | 'missing';
export interface HubState { status: HubStatus; hub: ProjectSession | null; hubId: string | null; ver: number; }

const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
const hasMirror = (s: Store) => { for (const k of s.ents.keys()) if (k.startsWith('b:')) return true; return false; };
const PUSH_MS = 1500;
/** measuring more on a take-off linked to an additional item: its figure goes to the BOQ a little later */
const MEASURE_PUSH_MS = 8000;
/** does the take-off have additional items of its own (lines it adds to the BOQ)? */
const hasAdditional = (st: { ents: Map<string, Map<string, { v: unknown }>> }) => {
  for (const [id, ent] of st.ents) if (id.startsWith('dm:') && ent.get('add')?.v === true && ent.get('del')?.v !== true) return true;
  return false;
};

/** the hub next to an open take-off: opened, backed up, pulled from and pushed to while the take-off is open */
export function useHub(o: { session: ProjectSession | null; project: OpenProject; auth: Auth; info: AppInfo; readOnly: boolean; closer?: { current: (() => Promise<void>) | null } }): HubState & { retry: () => void } {
  const { session, project, auth, info, readOnly } = o;
  const [tries, setTries] = useState(0);
  const fails = useRef(0);
  const authRef = useRef(auth); authRef.current = auth;
  const [hubId, setHubId] = useState<string | null>(null);
  const [est, setEst] = useState<string | null>(null);
  const [state, setState] = useState<HubState>({ status: 'opening', hub: null, hubId: null, ver: 0 });
  const roRef = useRef(readOnly); roRef.current = readOnly;
  /** brings the BOQ and the take-off up to date with each other, both ways */
  const catchUp = useRef<(() => void) | null>(null);
  const nameRef = useRef(project.name); nameRef.current = project.name;

  // which hub (the take-off says it; a take-off from before attaches itself once its group's hub exists)
  useEffect(() => {
    if (!session) return;
    const read = () => { setHubId(hubOf(session.store)); setEst(legacyEstOf(session.store)); };
    read();
    const off = session.onChange((ids) => { if (ids.has('project')) read(); });
    return () => { off(); };
  }, [session]);

  useEffect(() => {
    if (!session) return;
    // no hub and no estimate: a BOQ copy kept (a copy from a backup) is frozen like one from before; none at all: 'none'
    if (hubId || !est) { if (!hubId) setState({ status: hasMirror(session.store) ? 'frozen' : 'none', hub: null, hubId: null, ver: 0 }); return; }
    let alive = true;
    setState({ status: 'frozen', hub: null, hubId: null, ver: 0 });
    // (frozen: kept as it was at the switch, until an administrator makes the group updatable)
    const fs = gt().fs;
    const dir = fs.join(projectsRoot(fs, auth.roots.qto), hubFolder(legacyHubId(est)));
    void fs.exists(fs.join(dir, 'project.json')).then((ok) => {
      if (!alive || !ok || roRef.current || session.readOnly) return;
      const ops = takeoffAttachOps(session.store, { id: legacyHubId(est), name: String(session.store.get('project', 'estName') ?? project.name) });
      if (ops.length) { session.needFormat(FORMAT_HUB); session.commit(ops, 'BOQ made updatable', { recordUndo: false }); }
    }).catch(() => {});
    return () => { alive = false; };
  }, [session, hubId, est, readOnly]);

  // the hub session
  useEffect(() => {
    if (!session || !hubId) return;
    const fs = gt().fs;
    const dir = fs.join(projectsRoot(fs, auth.roots.qto), hubFolder(hubId));
    let alive = true;
    let hub: ProjectSession | null = null;
    let keeper: BackupKeeper | null = null;
    const offs: (() => void)[] = [];
    let pushT: ReturnType<typeof setTimeout> | null = null;
    let retryT: ReturnType<typeof setTimeout> | null = null;
    setState({ status: 'opening', hub: null, hubId, ver: 0 });
    const me = () => ({ id: project.id || session.meta.id, name: nameRef.current, folder: base(project.dir) });
    const pull = () => {
      if (!hub || session.readOnly) return;
      const ops = pullOps(hub.store, session.store, authRef.current.wasAdmin);
      if (ops.length) { session.needFormat(FORMAT_HUB); session.commit(ops, 'BOQ copy updated', { recordUndo: false }); }
    };
    const push = () => {
      pushT = null;
      if (!hub || hub.readOnly) return;
      const att = ensureAttachedOps(hub.store, me());
      if (att.length) hub.commit(att, 'Take-off attached', { recordUndo: false });
      const ops = pushAdditionalOps(hub.store, { id: me().id, store: session.store }, authRef.current.wasAdmin);
      if (ops.length) hub.commit(ops, 'Additional items from the take-off', { recordUndo: false });
    };
    const pushSoon = (ms = PUSH_MS) => { if (pushT) clearTimeout(pushT); pushT = setTimeout(push, ms); };
    void (async () => {
      if (!(await fs.exists(fs.join(dir, 'project.json')).catch(() => false))) {
        if (!alive) return;
        setState({ status: 'missing', hub: null, hubId, ver: 0 });
        // (late on the share, or a drive not there: looked for again every 15 s)
        retryT = setTimeout(() => alive && setTries((n) => n + 1), 15_000);
        return;
      }
      const h = new ProjectSession({ fs, localFs: fs, projectDir: dir, localDir: info.localDir, user: auth.account.name, account: auth.account.username, host: info.host, readOnly: session.readOnly, adoptQueued: !session.readOnly, appVersion: info.version, dataFormat: DATA_FORMAT, markFormat: BASE_FORMAT, quiet: true });
      try { await h.open(); } catch (e) { void h.close().catch(() => {}); throw e; }
      if (!alive) { void h.close(); return; }
      hub = h;
      keeper = keepBackedUp(h, { kind: 'qto', root: auth.roots.qto, projectDir: dir, by: auth.account.username, host: info.host, app: info.version });
      let ver = 0;
      offs.push(h.onChange(() => { pull(); setState((s) => ({ ...s, ver: ++ver })); }));
      // (a change made earlier on a PC that was offline can come in under later ones and alter nothing that is shown: it is said all the same)
      let read = h.store.batchCount;
      offs.push(h.onStatus(() => { if (h.store.batchCount !== read) { read = h.store.batchCount; setState((s) => ({ ...s, ver: ++ver })); } }));
      // (measuring more - shapes, a take-off's settings, a scale - changes what an additional item adds up to: it never
      // reached the BOQ until the take-off was closed - 0.23.2, DeepSeek #32. Only when there are additional items.)
      let adds = hasAdditional(session.store as never);
      offs.push(session.onChange((ids) => {
        let lines = false, measured = false;
        for (const id of ids) {
          if (id.startsWith('dm:') || id.startsWith('lk:')) { lines = true; break; }
          if (id.startsWith('sh:') || id.startsWith('ti:') || id.startsWith('op:') || id.startsWith('pg:') || id.startsWith('sr:')) measured = true;
        }
        if (lines) { adds = hasAdditional(session.store as never); pushSoon(); } else if (measured && adds) pushSoon(MEASURE_PUSH_MS);
      }));
      pull();
      push();
      catchUp.current = () => { pull(); push(); };
      fails.current = 0;
      setState({ status: 'ready', hub: h, hubId, ver: 0 });
      if (o.closer) o.closer.current = async () => { if (pushT) { clearTimeout(pushT); push(); } await closeWithBackup(h, keeper); };
    })().catch((e) => {
      gt().log('BOQ hub: ' + String(e?.message ?? e));
      if (!alive) return;
      setState({ status: 'missing', hub: null, hubId, ver: 0 });
      // looked for again too - 15 s, then longer while it keeps failing, up to 5 minutes (0.23.2, DeepSeek #7: a hub
      // that was there but could not be opened was never looked for again while the take-off stayed open)
      const wait = Math.min(300_000, 15_000 * 2 ** Math.min(fails.current++, 5));
      retryT = setTimeout(() => alive && setTries((n) => n + 1), wait);
    });
    return () => {
      alive = false;
      if (retryT) clearTimeout(retryT);
      if (pushT) { clearTimeout(pushT); push(); }
      for (const f of offs) f();
      catchUp.current = null;
      if (o.closer) o.closer.current = null;
      if (hub) void closeWithBackup(hub, keeper);
    };
  }, [session, hubId, tries]);

  // renamed while open: the BOQ's list of its take-offs follows
  useEffect(() => {
    const h = state.hub;
    if (!h || h.readOnly || !session) return;
    const att = ensureAttachedOps(h.store, { id: project.id || session.meta.id, name: project.name, folder: base(project.dir) });
    if (att.length) h.commit(att, 'Take-off renamed', { recordUndo: false });
  }, [project.name]);

  // view only changes while open: the hub follows the take-off
  useEffect(() => { state.hub?.setReadOnly(readOnly); }, [readOnly, state.hub]);
  // (what changed in the BOQ while this was view only reached no copy here: now it may)
  const wasRo = useRef(readOnly);
  useEffect(() => { if (wasRo.current && !readOnly) catchUp.current?.(); wasRo.current = readOnly; }, [readOnly]);
  return { ...state, retry: () => setTries((n) => n + 1) };
}

/** the box at the top of the BOQ tab */
export function HubBox(p: { st: HubState & { retry?: () => void }; session: ProjectSession; project: OpenProject; auth: Auth; info: AppInfo; readOnly: boolean; toast: (t: ReactNode) => void }) {
  const { st, session, auth, project } = p;
  const [dialog, setDialog] = useState<'import' | 'replace' | 'delete' | 'back' | 'backups' | null>(null);
  /** the new issue's files, chosen: what they change is shown over the choice */
  const [issue, setIssue] = useState<{ plans: FilePlan[]; groupByFile: boolean } | null>(null);
  const [menu, setMenu] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const [combined, setCombined] = useState<(Pick<ReturnType<typeof combinedTargets>, 'targets' | 'unread' | 'others'> & { binned: number }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const hub = st.hub;
  const who = { username: auth.account.username, isAdmin: auth.isAdmin };
  const model = useMemo(() => (hub ? buildModel(hub.store, auth.wasAdmin) : null), [hub, st.ver]);
  const has = hub ? hasBoq(hub.store) : false;
  const mayEdit = !!hub && !p.readOnly && !hub.readOnly && canEditBoq(hub.store, who);
  // (a deleted BOQ: rights stay as they were, but there is nothing to replace)
  const empty = !model || boqIsEmpty(model);
  const prev = hub ? prevBoq(hub.store) : null;
  const on = hub ? takeoffsOn(hub.store, auth.accounts.store) : { live: [], binned: [] };
  const fs = gt().fs;
  const pdir = projectsRoot(fs, auth.roots.qto);
  // (a BOQ made with its take-off has the take-off's name: renamed with it)
  const hubName = hub ? (hub.meta.name === session.meta.name ? project.name : hub.meta.name) : '';

  /** an administrator's BOQ change carries the hub's new revision in the same change (pullOps' guard) */
  const rev = () => (hub ? bumpRevOps(hub.store) : []);
  const meId = project.id || session.meta.id;
  const isOwner = getAcl(auth.accounts.store, { ...session.meta, id: meId }).owner === auth.account.username;

  /** a take-off with no BOQ yet (made before this version, or its BOQ folder was never made): make one */
  const makeHub = async (seed = false) => {
    setBusy('Making the BOQ…');
    try {
      // (the same id on every PC: two clicks at once make one hub)
      const id = st.hubId ?? ownHubId(meId);
      const made = await createHub(fs, pdir, { hubId: id, name: project.name, user: auth.account.name, account: auth.account.username, initialOps: [...(seed ? [...legacySeedOps([session.store]), ['project', 'rev', Date.now()] as Op] : []), ...attachHubOps({ id, name: project.name }, { id: meId, name: project.name, folder: base(project.dir) }).hub] });
      if (!made.meta) throw new Error('its folder on the share could not be finished');
      session.needFormat(FORMAT_HUB);
      if (takeoffAttachOps(session.store, { id, name: project.name }).length && !session.commit(takeoffAttachOps(session.store, { id, name: project.name }), 'BOQ made', { recordUndo: false })) throw new Error('this take-off is view only here');
      p.st.retry?.();
      if (!seed && !made.existed) setDialog('import');
    } catch (e: any) { p.toast('The BOQ could not be made: ' + String(e?.message ?? e)); }
    finally { setBusy(null); }
  };

  /** take-offs from before, linked to one estimate: a hub made from the freshest copy among them */
  const makeUpdatable = async () => {
    const est = legacyEstOf(session.store);
    if (!est) return makeHub(true);
    setBusy('Reading the take-offs of this BOQ…');
    try {
      const all = await listProjects(fs, auth.roots.qto, Date.now(), FORMAT.takeoff);
      const sibs: { id: string; name: string; folder: string; store: Store }[] = [];
      for (const x of all) {
        const s = x.dir === project.dir ? session.store : await readProjectStore(fs, x.dir).catch(() => null);
        // (one that can't be read could be the group's freshest copy: nothing is made until every take-off is read)
        if (!s) throw new Error(`“${x.meta.name}” can't be read from this PC right now — try again when the share is reachable`);
        if (legacyEstOf(s) === est) sibs.push({ id: x.meta.id, name: x.meta.name, folder: base(x.dir), store: s });
      }
      const name = String(session.store.get('project', 'estName') ?? project.name);
      const id = legacyHubId(est);
      const ops: Op[] = [...legacySeedOps(sibs.map((x) => x.store)), ...sibs.flatMap((x) => attachHubOps({ id, name }, x).hub), ['project', 'rev', Date.now()]];
      const made = await createHub(fs, pdir, { hubId: id, name, user: auth.account.name, account: auth.account.username, initialOps: ops });
      if (!made.meta) throw new Error('its folder on the share could not be finished');
      session.needFormat(FORMAT_HUB);
      if (!session.commit(takeoffAttachOps(session.store, { id, name }), 'BOQ made updatable', { recordUndo: false })) throw new Error('this take-off is view only here');
      p.toast(`The BOQ is updatable now — ${sibs.length} take-off${sibs.length === 1 ? '' : 's'} share it (each follows when it is next opened).`);
    } catch (e: any) { p.toast('Could not make the BOQ updatable: ' + String(e?.message ?? e)); }
    finally { setBusy(null); }
  };

  const loadTakeoffs = () => readTakeoffsOn(fs, pdir, hub!.store, auth.accounts.store, { id: meId, store: session.store });
  /** a deleted take-off by the name "Deleted projects" has for it */
  const binName = (x: { id: string; name: string }) => shownName(auth.accounts.store, x);
  /** for the windows that say which deleted take-offs are not counted: names there, not the ids the adding up goes by */
  const loadNamed = async () => ({ ...(await loadTakeoffs()), binned: takeoffsOn(hub!.store, auth.accounts.store).binned.map(binName) });
  const nameOf = (u: string) => listAccounts(auth.accounts.store).find((a) => a.username === u)?.name ?? (u || 'an administrator');
  const hubBackup = () => ({ fs: backupFs(), root: auth.roots.qto, base: backupBase(auth.roots, 'qto'), kind: 'qto' as const, projectDir: hub!.projectDir, folder: base(hub!.projectDir), projectId: hub!.meta.id, projectName: hubName, store: hub!.store, by: auth.account.username, host: p.info.host, app: p.info.version, admins: auth.wasAdmin, like: hub!.meta });
  /** a change of the whole BOQ: how it is now goes into a backup, read back, and is what "Put the previous BOQ back" goes to; then
   *  the change, worked out after the backup, as one (every take-off on it follows). Throws in words. */
  const changeBoq = async (what: PrevBoq['what'], label: string, opsNow: () => Op[]) => {
    let file: string;
    try {
      ({ file } = await writeManualBackup({ ...hubBackup(), note: `Before the BOQ was ${what}` }));
      if ((await readBackup(backupFs(), file)).projectId !== hub!.meta.id) throw new Error('it can’t be read back');
    } catch (e: any) { throw new Error('no backup could be made (' + String(e?.message ?? e) + ')'); }
    // (what another administrator did meanwhile is looked for once more: a list made before it is refused, not carried out)
    await hub!.tick();
    commitBoq(hub!, who, [...opsNow(), prevBoqOp({ file: base(file), t: Date.now(), by: who.username, what })], label);
  };
  const putBack = async () => {
    if (!prev) return;
    const b = backupBase(auth.roots, 'qto'), folder = base(hub!.projectDir), id = hub!.meta.id;
    const at = [backupDirOf(fs, auth.roots.qto, 'qto', folder, id, b), backupDirOf(fs, auth.roots.qto, 'qto', folder, id)].map((d) => fs.join(d, prev.file));
    let file: string | null = null;
    for (const x of at) if (!file && (await fs.exists(x).catch(() => false))) file = x;
    if (!file) throw new Error('the backup of the previous BOQ is not there any more. Another day can be put back under BOQ ▾ › Backups…');
    const backup = await readBackup(backupFs(), file);
    if (backup.projectId !== id) throw new Error('the backup is of another BOQ');
    if (!putBackOps(hub!.store, backup, auth.wasAdmin).length) throw new Error('the BOQ is already as it was then');
    await changeBoq('put back', 'Put the previous BOQ back', () => putBackOps(hub!.store, backup, auth.wasAdmin));
    p.toast('The previous BOQ is back.');
  };
  /** two changes of the BOQ that did not know of each other: what the administrator answers (looked for again after the backup) */
  const actOn = async (c: Crossed) => {
    const now = () => crossedChanges(hub!.store, auth.wasAdmin).find((x) => x.key === c.key && x.rows.join() === c.rows.join());
    const n = c.lines ? `${c.lines} line${c.lines === 1 ? '' : 's'}` : 'headings', back = c.kind === 'gone';
    await changeBoq('changed', back ? `Put back ${n} of ${c.by.user}'s` : `Removed ${n} of ${c.by.user}'s`, () => { const x = now(); if (!x) throw new Error('The BOQ was changed meanwhile. Look at the lines again.'); return back ? putBackLostOps(hub!.store, x, auth.wasAdmin) : removeOps(hub!.store, x, auth.wasAdmin); });
    p.toast(`${n[0].toUpperCase()}${n.slice(1)} ${back ? 'put back' : 'removed'}. BOQ ▾ › Put the previous BOQ back undoes it.`);
  };
  /** the backups window writes through the same door as every other change of the BOQ (rights, one revision) */
  const hubDoor = useMemo(() => (hub ? Object.create(hub, { commit: { value: (ops: Op[], label: string) => { commitBoq(hub, who, wholeOps(hub.store, ops, auth.wasAdmin), label); return {}; } } }) as ProjectSession : null), [hub, who.username, who.isAdmin]);

  const openCombined = async () => {
    if (!hub) return;
    setBusy('Adding up the take-offs…');
    try {
      const { live, binned } = await loadTakeoffs();
      const r = combinedTargets(hub.store, live, auth.wasAdmin, binned);
      setCombined({ targets: r.targets, unread: r.unread, others: r.others, binned: binned.length });
    } catch (e: any) { p.toast('The take-offs could not be added up: ' + String(e?.message ?? e));
    } finally { setBusy(null); }
  };

  const filled = has && !empty && (model?.imports?.size ?? 0) > 0;
  useEffect(() => (filled ? filledMenuOn(session.meta.id) : undefined), [filled, session.meta.id]);
  // (what an “Undo import” of 0.23 took out comes back from its own line; this entry goes to the BOQ before the last change made here)
  const undone = useMemo(() => !!hub && !!prev && auth.isAdmin && crossedChanges(hub.store, auth.wasAdmin).some((c) => c.undo), [hub, st.ver, !!prev, auth.isAdmin, auth.wasAdmin]);
  type Entry = { k: string; label: string; title: string; run: () => void; danger?: boolean } | null;
  const change: Entry[] = !auth.isAdmin ? [] : [
    ...(empty || !mayEdit ? [] : [
      { k: 'issue', label: 'Replace with a new issue…', title: 'Lines that match keep what is linked to them; you see what changes first', run: () => { setIssue(null); setDialog('replace'); } },
      { k: 'addmore', label: 'Add bills…', title: 'More bills from other files, beside the ones here', run: () => setDialog('import') },
    ]),
    ...(prev && mayEdit ? [{ k: 'back', label: undone ? `Put the BOQ back as before it was ${prev.what}…` : 'Put the previous BOQ back…', title: `As it was before it was ${prev.what} by ${nameOf(prev.by)}`, run: () => setDialog('back') }] : []),
    { k: 'backups', label: 'Backups…', title: 'The BOQ’s own backups: roll it back (every take-off on it follows)', run: () => setDialog('backups') },
  ];
  const more: Entry[] = filled ? [{ k: 'filled', label: 'Filled copy…', title: 'A new copy of the consultant’s Excel BOQ with what this take-off measured (their file is never changed)', run: () => openFilledCopy(session.meta.id) }, { k: 'combined', label: 'Combined filled copy…', title: 'The consultant’s Excel BOQ with every take-off on this BOQ added up (their file is never changed)', run: () => void openCombined() }] : [];
  const drop: Entry[] = auth.isAdmin && mayEdit && !empty ? [{ k: 'delete', label: 'Delete the BOQ…', title: 'What is measured stays; the links wake when it comes back', danger: true, run: () => setDialog('delete') }] : [];
  const items: Entry[] = [change, more, drop].filter((x) => x.length).flatMap((x, i) => (i ? [null, ...x] : x));

  useCombinedAsk(more.length && !busy ? () => void openCombined() : null);

  let body: ReactNode = null;
  if (st.status === 'frozen') {
    body = <>
      <span>{legacyEstOf(session.store) ? 'BOQ from an earlier version, kept as it was.' : 'BOQ copy kept as it was (no BOQ to update it from).'}</span>
      {auth.isAdmin && !p.readOnly && <button className="btn sm" data-hub-updatable disabled={!!busy} onClick={makeUpdatable}>Make it updatable…</button>}
    </>;
  } else if (st.status === 'none') {
    body = <div className="hubhead24">
      <span className="hubname24" title="No BOQ yet — temporary lines work meanwhile.">No BOQ yet — temporary lines work meanwhile.</span>
      {!p.readOnly && (auth.isAdmin || isOwner) && <button className="btn sm" data-hub-make disabled={!!busy} onClick={() => makeHub()}>Import the BOQ…</button>}
    </div>;
  } else if (st.status === 'missing') {
    body = <>
      <span className="warn">The BOQ’s folder can’t be reached from this PC — the copy here is used meanwhile (looked for again by itself).</span>
      {(auth.isAdmin || isOwner) && !p.readOnly && <button className="btn sm ghost" data-hub-remake disabled={!!busy} title="Only if the BOQ's folder is really gone (not just an unreachable drive)" onClick={() => makeHub(true)}>Make it again…</button>}
    </>;
  } else if (st.status === 'opening') {
    body = <span className="faint">Opening the BOQ…</span>;
  } else if (hub) {
    // (one line: the name gives way first, and says the whole of it and who updates it when pointed at)
    const shared = on.live.length > 1 ? `shared by ${on.live.length} take-offs` : '';
    const about = [`BOQ: ${hubName}`, shared, on.binned.length ? 'Left out of the combined copy: ' + on.binned.map(binName).join(', ') : '', has && !auth.isAdmin ? 'BOQ updates are made by an administrator' : ''].filter(Boolean).join('\n');
    body = <>
      <div className="hubhead24">
      <span className="hubname24" title={about}><b>{hubName}</b></span>
      {(shared || on.binned.length > 0) && <span className="hubmeta24" title={about}>{shared && '· ' + shared}{on.binned.length ? <span className="faint"> ({on.binned.length} deleted)</span> : null}</span>}
      {mayEdit && empty && <button className="btn sm primary" data-hub-import onClick={() => setDialog('import')}>Import the BOQ…</button>}
      {items.length > 0 && <button ref={menuBtn} className="btn sm" data-hub-menu aria-haspopup="menu" aria-expanded={menu} disabled={!!busy} onClick={() => setMenu(!menu)}>BOQ ▾</button>}
      </div>
      <Popover anchor={menuBtn} open={menu && items.length > 0} onClose={() => setMenu(false)} width={290} align="end" className="boqmenu24">
        {items.map((x, k) => (x ? <button key={x.k} role="menuitem" className={x.danger ? 'danger' : ''} {...{ ['data-hub-' + x.k]: true }} title={x.title} onClick={() => { setMenu(false); x.run(); }}>{x.label}</button> : <hr key={k} />))}
      </Popover>
    </>;
  }
  return (
    <div className="qto-hubbox" data-hub={st.status}>
      {body}
      {busy && <span className="faint"><span className="dot busy" /> {busy}</span>}
      {hub && st.status === 'ready' && <CrossedLines hub={hub.store} ver={st.ver} admins={auth.wasAdmin} isAdmin={auth.isAdmin} mayEdit={mayEdit} load={loadNamed} act={actOn}
        keep={(c) => { if (!hub.commit(keepOps(c), 'Kept both changes of the BOQ', { recordUndo: false })) p.toast('The BOQ is view only here: nothing was changed.'); }} />}
      {dialog === 'import' && hub && model && (
        <ImportDialog session={hub} who={who} admins={auth.wasAdmin} user={auth.account.name} toast={(t) => p.toast(t)} onClose={() => setDialog(null)} />
      )}
      {dialog === 'replace' && hub && (
        <ImportDialog session={hub} who={who} admins={auth.wasAdmin} user={auth.account.name} toast={(t) => p.toast(t)} onNext={(plans, groupByFile) => setIssue({ plans, groupByFile })} onClose={() => setDialog(null)} />
      )}
      {dialog === 'replace' && hub && issue && (
        <ReplaceDialog plans={issue.plans} onBack={() => setIssue(null)} hub={hub.store} ver={st.ver} admins={auth.wasAdmin} load={loadNamed}
          apply={async (plan) => {
            const n = plan.kept.length + plan.changed.length;
            await changeBoq('replaced', `Replaced the BOQ (${n} lines kept, ${plan.added.length} new, ${plan.gone.length} gone)`, () => replaceOps(hub.store, plan, auth.account.name, { groupByFile: issue.groupByFile, admins: auth.wasAdmin }));
            p.toast('The BOQ was replaced. BOQ ▾ › Put the previous BOQ back undoes it.');
          }}
          onReveal={(id) => { setDialog(null); revealInBoq(meId, 'b:' + id); }} onClose={() => setDialog(null)} />
      )}
      {(dialog === 'delete' || (dialog === 'back' && prev)) && hub && (
        <BoqAskDialog what={dialog === 'delete' ? 'delete' : 'back'} hub={hub.store} ver={st.ver} admins={auth.wasAdmin} prev={prev} nameOf={nameOf} load={loadNamed}
          apply={dialog === 'delete' ? async () => { await changeBoq('deleted', 'Deleted the BOQ', () => deleteBoqOps(hub.store, auth.wasAdmin)); p.toast('The BOQ was deleted. BOQ ▾ › Put the previous BOQ back undoes it.'); } : putBack}
          onClose={() => setDialog(null)} />
      )}
      {dialog === 'backups' && hub && hubDoor && (
        <ProjectBackupsDialog title="Backups of this BOQ" session={hubDoor} project={{ dir: hub.projectDir, name: hubName, id: hub.meta.id, readOnly: false, kind: 'qto' }} auth={auth} info={p.info} readOnly={p.readOnly || hub.readOnly} toast={(t) => p.toast(t)} skip={HUB_ROLLBACK_SKIP} alsoOps={rev} onClose={() => setDialog(null)} />
      )}
      {combined && (
        <FilledCopyDialog targets={combined.targets} from="combined" others={combined.others} nameOf={nameOf} note={[combined.unread ? `${combined.unread} take-off${combined.unread === 1 ? '' : 's'} on this BOQ could not be read: their quantities are missing.` : '', combined.binned ? `${combined.binned} deleted take-off${combined.binned === 1 ? ' is' : 's are'} left out.` : ''].filter(Boolean).join(' ') || undefined} onClose={() => setCombined(null)} />
      )}
    </div>
  );
}
