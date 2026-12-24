// Rename, delete and restore a take-off project (items 7 and 9): administrators only. The rules are in engine/projbin.ts - on every
// PC a change made any other way does not count - this is only what is asked and said.
import { useEffect, useMemo, useState } from 'react';
import { gt, type AppInfo } from './api';
import type { Auth } from './App';
import type { ProjectEntry } from '../engine/projects';
import { readProjectStore } from '../engine/projects';
import { deleteProject, isBinned, mustBeOneFolder, projectFacts, renameOps, restoreOps, shownName, type Binned, type ProjectFacts } from '../engine/projbin';
import { backupBase, listAccounts } from '../engine/accounts';
import { backupFs } from './backup';
import { projId } from '../engine/access';
import { ago } from './format';
import { useEscClose } from './escape';

const DAY = 24 * 3600 * 1000;
const LOCKED = 'The accounts are view only on this PC (or a newer version of the app wrote them): update the app first.';
const WAITS = 'Marked on this PC, it goes to the server when the connection is back.';
const lockedHere = (auth: Auth) => auth.accounts.readOnly || !!auth.accounts.newerApp;
const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

export function RenameDialog({ auth, project, others, onClose }: { auth: Auth; project: ProjectEntry; others: string[]; onClose: () => void }) {
  const esc = useEscClose(onClose);
  const was = shownName(auth.accounts.store, project.meta);
  const [name, setName] = useState(was);
  const [err, setErr] = useState<string | null>(null);
  const locked = lockedHere(auth);
  const twin = !same(name, was) && others.some((o) => same(o, name));
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!name.trim() || locked || busy) return;
    if (name.trim() === was) { onClose(); return; }
    setBusy(true); setErr(null);
    try {
      // (a folder copied in Explorer has the same id: both would get the name)
      await mustBeOneFolder(gt().fs, auth.roots.qto, project.meta.id, 'rename');
      const ops = renameOps(auth.accounts.store, auth.account.username, project.meta.id, name);
      if (!auth.accounts.commit(ops, `Renamed project ${was} to ${String(ops[0][2])}`, { recordUndo: false })) throw new Error(LOCKED);
      onClose();
    } catch (e: any) { setErr(String(e?.message ?? e)); setBusy(false); }
  };
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={esc.onKeyDown}>
      <div className="modal" data-rename ref={esc.box} tabIndex={-1}>
        <h2>Rename project</h2>
        <p className="sub">The name people see. The folder on the server keeps its name ({project.folder}).</p>
        <div className="row">
          <label>Name</label>
          <input className="input" autoFocus value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} />
        </div>
        {twin && <p className="hint warn24">Another project already has this name.</p>}
        {(err || locked) && <p className="err">{err ?? LOCKED}</p>}
        <div className="actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" data-rename-go disabled={!name.trim() || locked || busy} onClick={() => void go()}>Rename</button>
        </div>
      </div>
    </div>
  );
}

export function DeleteDialog({ auth, info, project, onClose, onDeleted }: { auth: Auth; info: AppInfo; project: ProjectEntry; onClose: () => void; onDeleted: (name: string) => void }) {
  const name = shownName(auth.accounts.store, project.meta);
  const [facts, setFacts] = useState<ProjectFacts | 'unread' | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** marked here, and not on the server after some seconds: not "deleted" yet */
  const [waits, setWaits] = useState(false);
  const esc = useEscClose(onClose, busy);
  const locked = lockedHere(auth);
  useEffect(() => {
    let alive = true;
    readProjectStore(gt().fs, project.dir, { whole: true }).then((s) => alive && setFacts(projectFacts(s)), () => alive && setFacts('unread'));
    return () => { alive = false; };
  }, [project.dir]);
  const open = project.activeUsers;
  const recent = facts && facts !== 'unread' && Date.now() - facts.changedAt < DAY;
  // (typed only where somebody could be at work in it: asked every time, it is typed without reading)
  const must = open.length > 0 || recent || facts === 'unread';
  const ok = !!facts && facts !== 'unread' && !locked && !busy && (!must || same(typed, name));
  const go = async () => {
    if (!ok) return;
    setBusy(true); setErr(null);
    try {
      const { store } = auth.accounts;
      const { sent } = await deleteProject({
        accounts: auth.accounts, who: auth.account.username,
        backup: { fs: backupFs(), root: auth.roots.qto, base: backupBase(auth.roots, 'qto'), projectDir: project.dir, folder: project.folder, projectId: project.meta.id, projectName: shownName(store, project.meta), by: auth.account.username, host: info.host, app: info.version, admins: auth.wasAdmin, like: project.meta },
      });
      if (sent) { onDeleted(name); return; }
      setBusy(false); setWaits(true);
    } catch (e: any) { setErr(String(e?.message ?? e)); setBusy(false); }
  };
  const takeBack = () => {
    try {
      if (!auth.accounts.commit(restoreOps(auth.accounts.store, auth.account.username, project.meta.id), `Not deleted after all: ${name}`, { recordUndo: false })) throw new Error(LOCKED);
      onClose();
    } catch (e: any) { setErr(String(e?.message ?? e)); }
  };
  if (waits) return (
    <div className="scrim" onKeyDown={esc.onKeyDown}>
      <div className="modal" data-delete-waits ref={esc.box} tabIndex={-1}>
        <h2>“{name}” is not deleted yet</h2>
        <p className="sub">{WAITS} Until then the others see it as before. The backup is made. You can take it back now, or later under Deleted projects at the foot of the list.</p>
        {err && <p className="err">{err}</p>}
        <div className="actions">
          <button className="btn ghost" data-delete-back onClick={takeBack}>Take it back</button>
          <button className="btn primary" autoFocus onClick={() => onDeleted(name)}>OK</button>
        </div>
      </div>
    </div>
  );
  const n = (k: number, one: string, many: string) => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()} onKeyDown={esc.onKeyDown}>
      <div className="modal" data-delete-project ref={esc.box} tabIndex={-1}>
        <h2>Delete “{name}”?</h2>
        <p className="sub">Moved to Deleted projects. Nothing is removed from the server; an administrator can restore it. A backup is made first.</p>
        <ul className="facts24">
          <li>{facts === null ? <span className="faint"><span className="dot busy" /> Reading the project…</span>
            : facts === 'unread' ? <span className="err">The project can’t be read from this PC right now, so no backup can be made. Try again when the server is reachable.</span>
            : <>{n(facts.drawings, 'drawing', 'drawings')}, {n(facts.takeoffs, 'take-off', 'take-offs')}{facts.changedAt ? <> · last changed {ago(facts.changedAt)}</> : null}</>}</li>
          <li>{open.length ? <><b>Open now:</b> {open.join(', ')}. It turns view only for them (not on a PC that still has version 0.23); changes they made are kept.</> : 'Nobody has it open now.'}</li>
        </ul>
        {must && facts !== 'unread' && (
          <div className="row">
            <label>{open.length ? 'Somebody is working in it' : 'It was changed in the last 24 hours'}. Type its name to delete it</label>
            <input className="input" autoFocus data-delete-name value={typed} placeholder={name} disabled={busy} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void go()} />
          </div>
        )}
        {(err || locked) && <p className="err">{err ?? LOCKED}</p>}
        <div className="actions">
          <button className="btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn dangerfill" data-delete-go disabled={!ok} onClick={() => void go()}>{busy ? 'Making the backup…' : 'Delete project'}</button>
        </div>
      </div>
    </div>
  );
}

/** the foot of the start list: what was deleted, and Restore (administrators; nobody else is told) */
export function DeletedProjects({ auth, projects, onLook }: { auth: Auth; projects: ProjectEntry[]; onLook: (p: ProjectEntry) => void }) {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const store = auth.accounts.store;
  const list = useMemo(() => projects.map((p) => ({ p, b: isBinned(store, p.meta.id) })).filter((x): x is { p: ProjectEntry; b: Binned } => !!x.b).sort((a, b) => b.b.t - a.b.t), [projects, store.version]);
  // (one whose mark has not reached the server: said, and looked at again until it has)
  const waiting = list.filter(({ p }) => auth.accounts.waiting(projId(p.meta.id), 'bin')).map(({ p }) => p.meta.id);
  const [, again] = useState(0);
  useEffect(() => {
    if (!waiting.length) return;
    const t = setInterval(() => again((n) => n + 1), 2000);
    return () => clearInterval(t);
  }, [waiting.length > 0]);
  if (!auth.isAdmin || !list.length) return null;
  const accounts = listAccounts(store);
  const restore = (p: ProjectEntry) => {
    setErr(null);
    try {
      if (!auth.accounts.commit(restoreOps(store, auth.account.username, p.meta.id), `Restored project ${shownName(store, p.meta)}`, { recordUndo: false })) throw new Error(LOCKED);
    } catch (e: any) { setErr(String(e?.message ?? e)); }
  };
  return (
    <div className="bin24" data-bin={list.length}>
      <button className="btn sm ghost" data-bin-toggle aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} Deleted projects ({list.length})</button>
      {open && list.map(({ p, b }) => (
        <div className="bin24-row" key={p.dir} data-bin-row>
          <b>{shownName(store, p.meta)}</b>
          <span className="muted">deleted {b.t ? ago(b.t) : ''}{b.by ? ` by ${accounts.find((a) => a.username === b.by)?.name ?? b.by}` : ''}</span>
          {waiting.includes(p.meta.id) && <span className="hint warn24" data-bin-waits>{WAITS}</span>}
          <span className="grow" />
          <button className="btn sm ghost" title="Open it view only: look and copy, change nothing" onClick={() => onLook(p)}>Open view only</button>
          <button className="btn sm" data-bin-restore onClick={() => restore(p)}>Restore</button>
        </div>
      ))}
      {err && <p className="err">{err}</p>}
    </div>
  );
}

/** over a project that was deleted while it is open here */
export function DeletedBar({ auth, binned }: { auth: Auth; binned: Binned }) {
  // (v0.25.0 a quantity surveyor is not told which administrator)
  const by = (auth.isAdmin && (listAccounts(auth.accounts.store).find((a) => a.username === binned.by)?.name ?? binned.by)) || 'an administrator';
  const d = new Date(binned.t), today = d.toDateString() === new Date().toDateString();
  const at = binned.t ? `${today ? '' : ' on ' + d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}` : '';
  return (
    <div className="revbar verbar" data-deleted-bar role="status">
      <span><b>This project was deleted by {by}{at}.</b> You can look and copy, not change. Changes you made offline are kept.</span>
    </div>
  );
}
