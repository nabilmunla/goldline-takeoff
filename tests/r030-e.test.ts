// 0.30.0: paths out of the projects folder, accounts, backups, folders
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { Store } from '../src/engine/store';
import { ProjectSession } from '../src/engine/session';
import { attachHubOps, hubOf, pullOps, readTakeoffsOn } from '../src/engine/hub';
import { createProject } from '../src/engine/projects';
import { initAccounts, loadAccountStore, listAccounts, adminSet } from '../src/engine/accounts';
import { activityLog } from '../src/engine/access';
import { checkNewTeamFolder } from '../src/engine/teamfolder';
import { deleteFolderOps, listFolders } from '../src/engine/folders';
import { BackupKeeper, readBackup, listBackupDays, backupDirOf } from '../src/engine/backups';
import { unzipWorkbook, TooBigUnpacked } from '../src/engine/xlsx';
import { fillWorkbook } from '../src/engine/boqfill';
import type { Op } from '../src/engine/types';

const nodefs = createRequire(import.meta.url)('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'r030e-'));
let n = 0;
const put = (s: Store, ops: Op[], a = 'ann', m = 'x') => { s.apply({ s: String(++n).padStart(13, '0') + '-0000-' + a, w: a, u: a, a, t: n, o: ops, m }); return s; };

test('SEC-01/05: a hub id or a take-off folder never leads out of the projects folder, nor to another project', async () => {
  for (const id of ['est-ab1', 'q-ab_1', 'x.y']) assert.equal(hubOf(put(new Store(), [['project', 'hub', id]])), id);
  for (const id of ['/../Other', '..\\Other', '/../../Secret']) assert.equal(hubOf(put(new Store(), [['project', 'hub', id]])), null);
  const root = tmp(), inside = await createProject(nodefs, root, 'Tower', 'ann', 'PC1'), other = await createProject(nodefs, join(root, 'Projects'), 'Far', 'ann', 'PC1');
  const read = async (id: string, folder: string) => (await readTakeoffsOn(nodefs, join(root, 'Projects'), put(new Store(), attachHubOps({ id: 'h', name: 'H' }, { id, name: 'T', folder }).hub), new Store())).live[0].store;
  assert.ok(await read(inside.meta.id, 'Tower'));
  assert.equal(await read(other.meta.id, 'Projects/Far'), null);
  assert.equal(await read(other.meta.id, '..'), null);
  assert.equal(await read('gone', 'Tower'), null, 'another project has that folder name now');
});

test('SEC-04: a project id with a path in it touches no file outside the outbox', async () => {
  const root = tmp(), local = tmp();
  const { dir, meta } = await createProject(nodefs, root, 'Tower', 'ann', 'PC1');
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ ...meta, id: '../logs/app' }));
  mkdirSync(join(local, 'logs')); writeFileSync(join(local, 'logs', 'app.log'), 'a line\n');
  const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: local, user: 'ann', account: 'ann', host: 'PC1' });
  await s.open(); await s.close();
  assert.ok(existsSync(join(local, 'logs', 'app.log')));
});

test('SEC-07: the filled copy unpacks no more than the reader allows', () => {
  const z = zipSync({ 'xl/workbook.xml': new Uint8Array(10), 'xl/media/a.bin': new Uint8Array(5000) });
  assert.equal(Object.keys(unzipWorkbook(z)).length, 2);
  assert.throws(() => unzipWorkbook(z, undefined, { total: 4000, entry: 4000 }), TooBigUnpacked);
  // the size a part says it has: 0xF0000000 (in the zip's own list)
  const v = new DataView(z.buffer, z.byteOffset, z.length);
  for (let i = z.length - 4; i >= 0; i--) if (v.getUint32(i, true) === 0x02014b50) { v.setUint32(i + 24, 0xf0000000, true); break; }
  assert.throws(() => fillWorkbook(z, { file: { sheets: [] } } as any), TooBigUnpacked);
});

test('TEAM-01/03: a project read in part never replaces the day\'s backup; accounts wait for changes on their way', async () => {
  const root = tmp(), now = Date.now();
  let unread = 0, pending = 0, store = put(put(new Store(), [['a', 'v', 1]]), [['b', 'v', 2]]);
  const keeper = (kind: 'qto' | 'accounts') => new BackupKeeper({ fs: nodefs, root, kind, projectDir: root, folder: 'Tower', projectId: 'p1', projectName: 'Tower', by: 'ann', host: 'PC1', app: '0', now: () => now, every: 0, lines: kind === 'accounts' ? async () => ['x\n'] : undefined, session: { get store() { return store; }, getStatus: () => ({ unread, pending }) } });
  const saved = async (kind: 'qto' | 'accounts') => { const d = await listBackupDays(nodefs, backupDirOf(nodefs, root, kind, 'Tower', 'p1')); return d.length ? (await readBackup(nodefs, d[0].file)).ents.length : 0; };
  unread = 1; store = put(new Store(), [['a', 'v', 1]]);
  let k = keeper('qto'); await k.opened(); await k.closing();
  assert.equal(await saved('qto'), 1, 'better than none');
  unread = 0; store = put(put(new Store(), [['a', 'v', 1]]), [['b', 'v', 2]]);
  k = keeper('qto'); await k.opened(); put(store, [['c', 'v', 3]]); await k.closing();
  assert.equal(await saved('qto'), 3);
  unread = 1; store = put(new Store(), [['a', 'v', 1]]);
  k = keeper('qto'); await k.opened(); put(store, [['a', 'v', 5]]); await k.closing();
  assert.equal(await saved('qto'), 3, 'the whole one stays');
  unread = 0; pending = 1;
  k = keeper('accounts'); await k.opened();
  assert.equal(await saved('accounts'), 0);
  pending = 0; await k.closing();
  assert.equal(await saved('accounts'), 1);
});

test('TEAM-04: a line whose first journal can\'t be read here is not deleted in the copy', () => {
  const line: Op[] = [['l1', 'type', 'item'], ['l1', 'desc', 'Concrete'], ['l1', 'unit', 'm3'], ['l1', 'ord', 'a0']];
  const head: Op[] = [['project', 'fmt', 14], ['project', 'rev', 1]];
  const full = put(put(new Store(), head), line), q = put(new Store(), pullOps(full, new Store()));
  assert.equal(q.get('b:l1', 'bt'), 'item');
  const part = put(put(new Store(), head), [['l1', 'desc', 'Concrete C40'], ['project', 'rev', 2]]);
  assert.ok(!pullOps(part, q).some(([e, f]) => e === 'b:l1' && f === 'del'));
  put(full, [['l1', 'del', true], ['project', 'rev', 3]]);
  assert.ok(pullOps(full, q).some(([e, f, v]) => e === 'b:l1' && f === 'del' && v === true), 'one deleted there still goes');
});

const admin = (u: string) => ({ username: u, name: u, password: 'long enough 1' });
test('TEAM-05: accounts without their project.json are another team\'s accounts', async () => {
  const from = tmp(), to = tmp();
  await initAccounts(nodefs, from, 'PC1', admin('ann'));
  assert.equal(await checkNewTeamFolder(nodefs, from, to), null);
  await initAccounts(nodefs, to, 'PC2', admin('bob'));
  await nodefs.remove(join(to, '_accounts', 'project.json'));
  assert.match((await checkNewTeamFolder(nodefs, from, to)) ?? '', /accounts of its own/);
});

test('TEAM-06: of two first set-ups at once one makes the accounts, the other is told', async () => {
  const root = tmp();
  const r = await Promise.allSettled([initAccounts(nodefs, root, 'PC1', admin('ann')), initAccounts(nodefs, root, 'PC2', admin('bob'))]);
  assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.match(String((r.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason), /Sign in instead/);
  const { store } = await loadAccountStore(nodefs, root);
  assert.equal(listAccounts(store).length, 1); assert.equal(adminSet(store).size, 1);
  assert.deepEqual(readdirSync(join(root, '_accounts', 'claims')), []);
  // a claim left by a PC that stopped half way locks nobody out
  const half = tmp(); mkdirSync(join(half, '_accounts', 'claims', 'setup'), { recursive: true });
  assert.equal((await initAccounts(nodefs, half, 'PC1', admin('ann'))).role, 'admin');
});

test('TEAM-07: the activity log says which change of rights did not count', () => {
  const s = put(new Store(), [['user:ann', 'name', 'ann'], ['user:ann', 'role', 'admin'], ['user:ann', 'active', true]], 'ann', 'Accounts set up');
  put(s, [['user:bob', 'name', 'bob'], ['user:bob', 'role', 'qs'], ['user:bob', 'active', true]], 'ann', 'Add person');
  put(s, [['user:bob', 'role', 'admin']], 'bob', 'Made administrator');
  put(s, [['user:bob', 'role', 'admin']], 'ann', 'Made administrator');
  put(s, [['user:bob', 'pw', 'x']], 'bob', 'Password changed');
  assert.deepEqual(activityLog(s).map((e) => / \(did not count/.test(e.text)), [false, false, true, false, false]);
});

test('TEAM-08: the folders in a deleted folder come up in its place, in their order', () => {
  const s = new Store();
  const f = (id: string, par: string | null, ord: string) => put(s, [['pf:' + id, 'name', id], ['pf:' + id, 'par', par && 'pf:' + par], ['pf:' + id, 'ord', ord], ['pf:' + id, 'kind', 'qto']]);
  f('A', null, 'a0'); f('B', null, 'a1'); f('C', null, 'a2'); f('b1', 'B', 'a0'); f('b2', 'B', 'a5');
  put(s, deleteFolderOps(s, 'qto', 'pf:B', []));
  assert.deepEqual(listFolders(s, 'qto').map((x) => x.name), ['A', 'b1', 'b2', 'C']);
});
