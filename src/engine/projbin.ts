// v0.24 (items 7 and 9) the name a take-off is shown under, and the bin for deleted ones. Both are fields of the
// project's row in the accounts store ("proj:<id>", access.ts projId): nothing in the project's folder is renamed, moved or
// removed, because other PCs hold it open and backups, BOQ hubs and access rows point at it.
//
//   nm   the name shown instead of project.json's; null = that one
//   bin  '{"t":<when>,"by":"<username>"}' (values in a store are text, numbers, yes / no); null = not deleted
//
// ADMINISTRATORS ONLY, the project's owner too gets no exception. Said twice: the functions here throw, and accounts.ts
// trustedValues does not count a change made any other way (an old or tampered copy) on any PC. Read them only through
// shownName and isBinned, never from the store.
import type { Store } from './store';
import type { FsApi, Op, ProjectMeta } from './types';
import { adminSet, trustedGet, type Account } from './accounts';
import { accessFor, projId, type Access, type ProjectRef } from './access';
import { listProjects, readProjectStore } from './projects';
import { readBackup, writeManualBackup, type WriteBackupOpts } from './backups';
import type { ProjectSession } from './session';

/** the name to show, everywhere a project is named: lists, titles, the BOQ box, backups, People. */
export function shownName(accounts: Store, meta: Pick<ProjectMeta, 'id' | 'name'>): string {
  const v = trustedGet(accounts, projId(meta.id), 'nm');
  return typeof v === 'string' && v.trim() ? v : meta.name;
}
/** what the open project itself has to take over of its new name (['project','name']: its exports and the BOQ hub's list go by
 *  that): nothing for a project nobody renamed. Written by whoever has it open and may change it. */
export function ownNameOps(accounts: Store, meta: Pick<ProjectMeta, 'id' | 'name'>, project: Store): Op[] {
  if (trustedGet(accounts, projId(meta.id), 'nm') === undefined) return [];
  const name = shownName(accounts, meta);
  return (project.get('project', 'name') ?? meta.name) === name ? [] : [['project', 'name', name]];
}

export interface Binned { t: number; by: string }
/** when and by whom (username) it was deleted; null = it was not. A deleted project is left out of every list, of the combined
 *  copy and of "shared by n take-offs" - which say how many they leave out; one that is open turns view only. */
export function isBinned(accounts: Store, id: string): Binned | null {
  const v = trustedGet(accounts, projId(id), 'bin');
  if (typeof v !== 'string' || !v) return null;
  // (an administrator put something there: deleted, also when what it says can't be read)
  try {
    const b = JSON.parse(v);
    return { t: Number.isFinite(b?.t) ? Number(b.t) : 0, by: typeof b?.by === 'string' ? b.by : '' };
  } catch { return { t: 0, by: '' }; }
}
/** a list of projects without the deleted ones, and those apart */
export function sortBinned<T>(accounts: Store, list: readonly T[], idOf: (x: T) => string): { live: T[]; binned: T[] } {
  const live: T[] = [], binned: T[] = [];
  for (const x of list) (isBinned(accounts, idOf(x)) ? binned : live).push(x);
  return { live, binned };
}
/** what this person may do with a project that is open: a deleted one can only be looked at, whoever it is */
export function openAccess(accounts: Store, admins: Set<string>, acc: Account, p: ProjectRef): Access {
  const a = accessFor(accounts, admins, acc, p);
  return a === 'edit' && isBinned(accounts, p.id) ? 'view' : a;
}

function mustBeAdmin(accounts: Store, who: string, what: string) {
  if (!adminSet(accounts).has(who)) throw new Error(`Only an administrator can ${what}.`);
}

/** Ops for the ACCOUNTS store; `who` is a username, looked up there: throws unless an administrator now. An empty name goes back
 *  to project.json's. (The caller also writes ['project','name', name] into the project itself when it can, so the
 *  hub's list and exports follow.) */
export function renameOps(accounts: Store, who: string, id: string, name: string): Op[] {
  mustBeAdmin(accounts, who, 'rename a project');
  return [[projId(id), 'nm', name.trim().replace(/\s+/g, ' ') || null]];
}
/** Ops for the accounts store; throws as renameOps. Only to be committed after backups.ts writeManualBackup has written a backup of
 *  the project: no backup, no deletion. */
export function binOps(accounts: Store, who: string, id: string, now = Date.now()): Op[] {
  mustBeAdmin(accounts, who, 'delete a project');
  return [[projId(id), 'bin', JSON.stringify({ t: now, by: who } satisfies Binned)]];
}
/** Ops for the accounts store; throws as renameOps. The project is back as it is in its folder, with what other PCs wrote to it
 *  meanwhile. */
export function restoreOps(accounts: Store, who: string, id: string): Op[] {
  mustBeAdmin(accounts, who, 'restore a project');
  return [[projId(id), 'bin', null]];
}

/** what the question before a deletion says of the project: how much is in it, when it was last worked on */
export interface ProjectFacts { drawings: number; takeoffs: number; changedAt: number }
export function projectFacts(project: Store): ProjectFacts {
  const f: ProjectFacts = { drawings: 0, takeoffs: 0, changedAt: 0 };
  for (const [id, ent] of project.ents) {
    for (const c of ent.values()) if (c.t > f.changedAt) f.changedAt = c.t;
    if (ent.get('del')?.v === true) continue;
    if (id.startsWith('dwg:') && (ent.has('name') || ent.has('path'))) f.drawings++;
    else if (id.startsWith('ti:') && ent.has('name')) f.takeoffs++;
  }
  return f;
}

/**
 * Throws, naming the folders, when more than one folder in the list holds the project with this id: a folder copied in Explorer
 * brings its id along, and the name and the "deleted" mark go by the id - both would be renamed, both would be gone.
 * To be called before renameOps and by deleteProject; Restore works for both and needs no such look.
 */
export async function mustBeOneFolder(fs: FsApi, dataRoot: string, id: string, what: 'delete' | 'rename'): Promise<void> {
  const twins = (await listProjects(fs, dataRoot, Date.now(), 'takeoff', { presence: false })).filter((p) => p.meta.id === id).map((p) => `“${p.folder}”`).sort();
  if (twins.length < 2) return;
  const all = twins.slice(0, -1).join(', ') + ' and ' + twins[twins.length - 1], both = twins.length === 2 ? 'both' : 'all of them';
  throw new Error(`The folders ${all} are one and the same project for the app: one was probably copied in Explorer. It would ${what} ${both}, so ${what === 'delete' ? 'nothing was deleted' : 'it was not renamed'}. In Explorer, move the folder that isn’t needed out of the Projects folder, then try again. (To have a second project with the same content: Backups › Restore as a new project.)`);
}

/**
 * Deletes a project: a backup of it first, read back; then the mark. No backup, no deletion; and nothing in the project's own
 * folder is written, renamed or removed. Throws, with the reason in words, when it was not deleted. `accounts` must be
 * reachable now. `sent`: the mark is on the server, everybody has it. When it does not get there within `waitMs` (the
 * connection went that very moment) it is false: the mark waits on this PC and goes as soon as it can - say that, not
 * "deleted"; restoreOps takes it back (ProjectSession.waiting tells which it is, later).
 */
export async function deleteProject(o: {
  accounts: ProjectSession;
  who: string;
  backup: Omit<WriteBackupOpts, 'store' | 'kind'> & { note?: string };
  waitMs?: number;
}): Promise<{ file: string; sent: boolean }> {
  const { accounts, who, backup } = o;
  binOps(accounts.store, who, backup.projectId);
  const reachable = async () => accounts.getStatus().state !== 'offline' && (await backup.fs.exists(accounts.projectDir).catch(() => false));
  if (accounts.readOnly || !(await reachable())) throw new Error('The team folder can’t be reached: nothing was deleted.');
  await mustBeOneFolder(backup.fs, backup.root, backup.projectId, 'delete');
  let file: string;
  try {
    const meta = JSON.parse((await backup.fs.readText(backup.fs.join(backup.projectDir, 'project.json'))) ?? 'null');
    if (meta?.id !== backup.projectId) throw new Error('its folder can’t be read');
    const store = await readProjectStore(backup.fs, backup.projectDir, { whole: true });
    ({ file } = await writeManualBackup({ ...backup, kind: 'qto', store, like: backup.like ?? meta, note: backup.note ?? 'Before the project was deleted' }));
    if ((await readBackup(backup.fs, file)).projectId !== backup.projectId) throw new Error('the backup can’t be read back');
  } catch (e) {
    throw new Error('No backup could be made, so nothing was deleted: ' + String((e as Error)?.message ?? e));
  }
  // (rights and reach looked at again: the backup of a big project takes a while)
  const ops = binOps(accounts.store, who, backup.projectId);
  if (!(await reachable()) || !accounts.commit(ops, `Deleted project ${backup.projectName}`, { recordUndo: false })) throw new Error('The team folder can’t be reached: nothing was deleted.');
  const till = Date.now() + (o.waitMs ?? 6000);
  const waits = () => accounts.waiting(projId(backup.projectId), 'bin');
  while (waits() && Date.now() < till) await new Promise((r) => setTimeout(r, 50));
  return { file, sent: !waits() };
}
