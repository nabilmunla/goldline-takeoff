// v0.24 (items 7 and 9): a project is renamed, deleted and restored by administrators only, on every PC, whatever order it read
// the journals in; a deletion is a mark in the accounts, made after a backup, and touches nothing in the project's folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { Store } from '../src/engine/store';
import { splitBytes } from '../src/engine/codec';
import { ProjectSession } from '../src/engine/session';
import { createProject, listProjects, readProjectStore } from '../src/engine/projects';
import { accountsDir, adminSet, getAccount, initAccounts, newAccountOps } from '../src/engine/accounts';
import { newProjectAclOps, setEveryoneOps } from '../src/engine/access';
import { binOps, deleteProject, isBinned, openAccess, ownNameOps, projectFacts, renameOps, restoreOps, shownName, sortBinned } from '../src/engine/projbin';
import { combinedTargets, pushAdditionalOps, readTakeoffsOn } from '../src/engine/hub';
import { storeFromBackup, readBackup } from '../src/engine/backups';
import type { Batch, FsApi, Op } from '../src/engine/types';

const require = createRequire(import.meta.url);
const nodefs: FsApi = require('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'gtbin-'));

/** this PC's access to the share: off, or without writing in the backups */
function pcFs() {
  const state = { down: false, noBackups: false, noRead: '' };
  const fs = { ...(nodefs as any) };
  for (const k of ['mkdirp', 'mkdirExcl', 'list', 'readText', 'readFrom', 'readBytes', 'append', 'writeAtomic', 'writeBytes', 'remove', 'exists', 'stat']) {
    const f = (nodefs as any)[k];
    if (!f) continue;
    fs[k] = async (...a: any[]) => {
      if (state.down) throw Object.assign(new Error('network path not found'), { code: 'ENETUNREACH' });
      if (state.noBackups && k === 'writeBytes' && String(a[0]).includes('_backups')) throw new Error('disk full');
      if (state.noRead && k === 'readFrom' && String(a[0]).includes(state.noRead)) throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      return f(...a);
    };
  }
  return { fs, state };
}
async function open(dir: string, who: string, fs: FsApi = nodefs, local = tmp()) {
  const s = new ProjectSession({ fs, localFs: nodefs, projectDir: dir, localDir: local, user: who, account: who, host: 'PC-' + who, pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 });
  await s.open();
  return s;
}
const settle = async (...ss: ProjectSession[]) => {
  for (let i = 0; i < 100 && ss.some((s) => s.pendingCount); i++) await new Promise((r) => setTimeout(r, 20));
  for (let k = 0; k < 2; k++) for (const s of ss) await s.tick();
};
/** every file under a folder with a hash of what is in it */
function tree(dir: string): string[] {
  return (readdirSync(dir, { recursive: true, withFileTypes: true }) as any[]).filter((e) => e.isFile())
    .map((e) => { const p = join(e.parentPath ?? e.path, e.name); return p + ' ' + createHash('sha256').update(readFileSync(p)).digest('hex'); }).sort();
}

/** a team folder: the administrator, two surveyors, a project of the first one's that everybody may change */
async function team() {
  const data = tmp();
  await initAccounts(nodefs, data, 'PC1', { username: 'boss', name: 'Boss Person', password: 'boss-pass-1' });
  const boss = await open(accountsDir(nodefs, data), 'boss');
  for (const u of ['sara', 'omar']) boss.commit((await newAccountOps('boss', { username: u, name: u, role: 'qs' })).ops, 'Add person');
  const { dir, meta } = await createProject(nodefs, data, 'Tower A', 'sara', 'PC2', [['dwg:d1', 'name', 'A-101.pdf'], ['ti:a', 'name', 'Tiles'], ['ti:b', 'name', 'Old'], ['ti:b', 'del', true]], 'sara');
  await settle(boss);
  const sara = await open(accountsDir(nodefs, data), 'sara');
  sara.commit([...newProjectAclOps(meta, 'sara', 'qto'), ...setEveryoneOps(meta.id, 'edit')], 'Created take-off');
  await settle(boss, sara);
  const backup = (fs: FsApi = nodefs) => ({ fs: fs as any, root: data, projectDir: dir, folder: 'Tower-A', projectId: meta.id, projectName: 'Tower A', by: 'boss', host: 'PC1', app: '0.24.0' });
  return { data, dir, meta, boss, sara, backup };
}
const batchesOf = (dir: string): Batch[] => readdirSync(join(dir, 'journals')).flatMap((n) => splitBytes(new Uint8Array(readFileSync(join(dir, 'journals', n)))).batches);
/** the accounts as a PC has them that read the changes in this order */
const readIn = (bs: Batch[]) => { const s = new Store(); for (const b of bs) s.apply(b); return s; };
const shuffled = <T,>(a: T[], seed: number) => { const x = [...a]; let r = seed; for (let i = x.length - 1; i > 0; i--) { r = (r * 1103515245 + 12345) & 0x7fffffff; const j = r % (i + 1); [x[i], x[j]] = [x[j], x[i]]; } return x; };

test('written by a quantity surveyor or by the project\'s owner: ignored on every PC, in any reading order; by an administrator: it holds', async () => {
  const { data, meta, boss, sara } = await team();
  const omar = await open(accountsDir(nodefs, data), 'omar');
  const e = 'proj:' + meta.id;
  const everywhere = async (name: string, binned: boolean, what: string) => {
    await settle(boss, sara, omar);
    const bs = batchesOf(accountsDir(nodefs, data));
    const stores = [boss.store, sara.store, omar.store, ...Array.from({ length: 12 }, (_x, i) => readIn(shuffled(bs, i + 1)))];
    for (const s of stores) { assert.equal(shownName(s, meta), name, what); assert.equal(!!isBinned(s, meta.id), binned, what); }
  };
  // an app that was changed, or a copy of the engine: the change is written past the rules (the owner sara, and omar)
  const forged = (who: string): Op[] => [[e, 'nm', 'Mine now'], [e, 'bin', JSON.stringify({ t: 1, by: who })]];
  sara.commit(forged('sara'), 'x');
  await everywhere('Tower A', false, 'the owner');
  omar.commit(forged('omar'), 'x');
  await everywhere('Tower A', false, 'another surveyor');
  // (signed with somebody else\'s name in it: the account of the change counts, not what it says)
  omar.commit([[e, 'bin', JSON.stringify({ t: 1, by: 'boss' })]], 'x');
  await everywhere('Tower A', false, 'by: is not who wrote it');

  boss.commit(renameOps(boss.store, 'boss', meta.id, 'Tower A - Phase 1'), 'Renamed');
  boss.commit(binOps(boss.store, 'boss', meta.id, 1234), 'Deleted');
  await everywhere('Tower A - Phase 1', true, 'an administrator');
  assert.deepEqual(isBinned(omar.store, meta.id), { t: 1234, by: 'boss' });
  // a surveyor's later change doesn't take the administrator's away
  sara.commit([[e, 'nm', null], [e, 'bin', null]], 'x');
  await everywhere('Tower A - Phase 1', true, 'the owner cannot restore it');
  boss.commit(restoreOps(boss.store, 'boss', meta.id), 'Restored');
  await everywhere('Tower A - Phase 1', false, 'restored');
  boss.commit(renameOps(boss.store, 'boss', meta.id, ''), 'Renamed');
  await everywhere('Tower A', false, 'an empty name: the first one again');
  // the owner's own right is as it was: sharing
  sara.commit([[e, 'everyone', 'view']], 'Access');
  await settle(boss, sara);
  assert.equal(openAccess(boss.store, adminSet(boss.store), getAccount(boss.store, 'omar')!, meta), 'view');
  for (const s of [boss, sara, omar]) await s.close();
});

test('an administrator who is one no more: what he did stays, what he does next does not count', async () => {
  const { data, meta, boss, sara } = await team();
  boss.commit([['user:sara', 'role', 'admin']], 'Made administrator');
  await settle(boss, sara);
  sara.commit(renameOps(sara.store, 'sara', meta.id, 'By Sara'), 'Renamed');
  await settle(boss, sara);
  boss.commit([['user:sara', 'role', 'qs']], 'Made quantity surveyor');
  await settle(boss, sara);
  sara.commit([['proj:' + meta.id, 'nm', 'Again']], 'x');
  await settle(boss, sara);
  for (let i = 1; i < 9; i++) assert.equal(shownName(readIn(shuffled(batchesOf(accountsDir(nodefs, data)), i)), meta), 'By Sara');
  assert.throws(() => renameOps(sara.store, 'sara', meta.id, 'X'), /Only an administrator/);
  await boss.close(); await sara.close();
});

test('delete: a backup first, nothing in the project folder changes; everyone\'s list is without it; what a PC wrote meanwhile is there after restore', async () => {
  const { data, dir, meta, boss, sara, backup } = await team();
  // omar has the take-off open and loses the network
  const pc = pcFs();
  const work = await open(dir, 'omar', pc.fs);
  await settle(work);
  pc.state.down = true;
  work.commit([['ti:c', 'name', 'Measured offline']], 'Take-off');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(work.pendingCount, 1);

  const before = tree(dir);
  await assert.rejects(deleteProject({ accounts: sara, who: 'sara', backup: backup() }), /Only an administrator/);
  const { file } = await deleteProject({ accounts: boss, who: 'boss', backup: backup() });
  assert.deepEqual(tree(dir), before, 'not one file of the project was written, renamed or removed');
  const kept = await readBackup(nodefs as any, file);
  assert.equal(storeFromBackup(kept).get('ti:a', 'name'), 'Tiles');
  await settle(boss, sara);
  const list = await listProjects(nodefs, data);
  for (const s of [boss.store, sara.store]) {
    const { live, binned } = sortBinned(s, list, (x) => x.meta.id);
    assert.deepEqual([live.length, binned.length], [0, 1]);
  }
  // open somewhere: view only, for the administrator too
  assert.equal(openAccess(sara.store, adminSet(sara.store), getAccount(sara.store, 'omar')!, meta), 'view');
  assert.equal(openAccess(boss.store, adminSet(boss.store), getAccount(boss.store, 'boss')!, meta), 'view');
  work.setReadOnly(true);
  assert.equal(work.commit([['ti:d', 'name', 'Too late']], 'x'), null);
  // the network is back: what was waiting arrives, deleted or not
  pc.state.down = false;
  for (let i = 0; i < 300 && work.pendingCount; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(work.pendingCount, 0, 'the change made offline was sent');
  await work.close();

  boss.commit(restoreOps(boss.store, 'boss', meta.id), 'Restored');
  await settle(boss, sara);
  assert.equal(sortBinned(sara.store, list, (x) => x.meta.id).live.length, 1);
  assert.equal(openAccess(sara.store, adminSet(sara.store), getAccount(sara.store, 'omar')!, meta), 'edit');
  const back = await readProjectStore(nodefs, dir);
  assert.deepEqual([back.get('ti:a', 'name'), back.get('ti:c', 'name'), back.get('ti:d', 'name')], ['Tiles', 'Measured offline', undefined]);
  await boss.close(); await sara.close();
});

test('no backup, no deletion: a full disk, a journal that can\'t be read, a folder that isn\'t there, no way to the team folder', async () => {
  const { data, dir, meta, boss, sara, backup } = await team();
  const pc = pcFs();
  const admin = await open(accountsDir(nodefs, data), 'boss', pc.fs);
  const wrote = () => batchesOf(accountsDir(nodefs, data)).some((b) => b.o.some((o) => o[1] === 'bin'));
  const never = async (o: Parameters<typeof deleteProject>[0], why: RegExp) => {
    await assert.rejects(deleteProject(o), why);
    assert.equal(isBinned(admin.store, meta.id), null);
    assert.equal(admin.pendingCount, 0, 'nor is it waiting to be sent');
    assert.equal(wrote(), false);
  };
  pc.state.noBackups = true;
  await never({ accounts: admin, who: 'boss', backup: backup(pc.fs) }, /No backup could be made, so nothing was deleted: .*disk full/);
  pc.state.noBackups = false; pc.state.noRead = join(dir, 'journals');
  await never({ accounts: admin, who: 'boss', backup: backup(pc.fs) }, /No backup .*permission denied/);
  pc.state.noRead = '';
  await never({ accounts: admin, who: 'boss', backup: { ...backup(pc.fs), projectDir: join(data, 'Projects', 'Not there') } }, /No backup .*folder can’t be read/);
  await never({ accounts: admin, who: 'boss', backup: { ...backup(pc.fs), base: join(data, 'no such backups folder') } }, /No backup .*not reachable/);
  pc.state.down = true;
  await never({ accounts: admin, who: 'boss', backup: backup(pc.fs) }, /team folder can’t be reached/);
  pc.state.down = false;
  await deleteProject({ accounts: admin, who: 'boss', backup: backup(pc.fs) });
  await settle(admin, boss);
  assert.ok(isBinned(boss.store, meta.id));
  await admin.close(); await boss.close(); await sara.close();
});

test('the open project takes its new name over (its exports go by it); what the question says of it', async () => {
  const { dir, meta, boss, sara } = await team();
  const s = await open(dir, 'sara');
  assert.deepEqual(ownNameOps(boss.store, meta, s.store), [], 'never renamed: nothing written');
  boss.commit(renameOps(boss.store, 'boss', meta.id, 'Tower B'), 'Renamed');
  s.commit(ownNameOps(boss.store, meta, s.store), 'Renamed');
  assert.equal(s.store.get('project', 'name'), 'Tower B');
  assert.deepEqual(ownNameOps(boss.store, meta, s.store), [], 'once');
  boss.commit(renameOps(boss.store, 'boss', meta.id, ''), 'Renamed');
  assert.deepEqual(ownNameOps(boss.store, meta, s.store), [['project', 'name', 'Tower A']]);
  const f = projectFacts(s.store);
  assert.deepEqual([f.drawings, f.takeoffs], [1, 1]);
  assert.ok(Date.now() - f.changedAt < 60_000);
  await settle(boss);
  for (const x of [s, boss, sara]) await x.close();
});

test('something unreadable where the mark is: deleted all the same (an administrator put it there)', async () => {
  const { meta, boss, sara } = await team();
  boss.commit([['proj:' + meta.id, 'bin', 'yes']], 'x');
  assert.deepEqual(isBinned(boss.store, meta.id), { t: 0, by: '' });
  await boss.close(); await sara.close();
});

test('a deleted take-off is out of the combined copy, with the additional items it sent, and it is said how many', async () => {
  const { data, dir, meta, boss, sara, backup } = await team();
  const hub = new Store();
  let n = 0;
  const add = (s: Store, o: Op[]) => s.apply({ s: 'zzz' + String(++n).padStart(6, '0') + '~t', w: 't', u: 't', a: 't', t: 0, o });
  add(hub, [
    ['project', 'fmt', 14], ['g1', 'type', 'group'], ['g1', 'ord', 'a0'], ['g1', 'desc', 'Finishes'],
    ['l1', 'type', 'item'], ['l1', 'parent', 'g1'], ['l1', 'ord', 'a0'], ['l1', 'desc', 'Tiles'], ['l1', 'unit', 'm2'], ['l1', 'qty', 9], ['l1', 'q0', 9],
    [`qto:${meta.id}`, 'name', 'Tower A'], [`qto:${meta.id}`, 'folder', 'Tower-A'], ['qto:q2', 'name', 'Two'], ['qto:q2', 'folder', 'Two'], ['qto:q3', 'name', 'Not there'], ['qto:q3', 'folder', 'Not there'],
  ]);
  const s = await open(dir, 'sara');
  const area = (id: string, side: number, line: string): Op[] => [
    [`pg:d1.0`, 'sc', 1], [`ti:${id}`, 'name', id], [`ti:${id}`, 'kind', 'area'], [`sh:${id}`, 'ti', `ti:${id}`], [`sh:${id}`, 'dwg', 'd1'], [`sh:${id}`, 'pg', 0], [`sh:${id}`, 'k', 'poly'],
    [`sh:${id}`, 'p', JSON.stringify([0, 0, side, 0, side, side, 0, side])], [`lk:${id}`, 'ti', `ti:${id}`], [`lk:${id}`, 'to', line], [`lk:${id}`, 'q', 'area']];
  s.commit([...area('x', 10, 'b:l1'), ['b:l1', 'bt', 'item'], ['b:l1', 'desc', 'Tiles'], ['dm:d', 'desc', 'Extra'], ['dm:d', 'unit', 'm2'], ['dm:d', 'add', true]], 'x');
  await settle(s);
  add(hub, pushAdditionalOps(hub, { id: meta.id, store: s.store }));
  const two = new Store();
  add(two, [...area('y', 3, 'b:l1'), ['b:l1', 'bt', 'item'], ['b:l1', 'desc', 'Tiles'], ['dwg:d1', 'name', 'x']]);
  const see = async (who: Store) => {
    const r = await readTakeoffsOn(nodefs, join(data, 'Projects'), hub, who, { id: 'q2', store: two });
    const c = combinedTargets(hub, r.live, undefined, r.binned);
    return { live: r.live.length, binned: r.binned.length, unread: c.unread, tiles: c.model.byId.get('l1')!.tq, extra: [...c.model.byId.values()].filter((x) => x.desc === 'Extra').length };
  };
  assert.deepEqual(await see(boss.store), { live: 3, binned: 0, unread: 1, tiles: 109, extra: 1 });
  await deleteProject({ accounts: boss, who: 'boss', backup: backup() });
  assert.deepEqual(await see(boss.store), { live: 2, binned: 1, unread: 1, tiles: 9, extra: 0 });
  await settle(boss, sara);
  assert.deepEqual(await see(sara.store), { live: 2, binned: 1, unread: 1, tiles: 9, extra: 0 });
  for (const x of [s, boss, sara]) await x.close();
});
