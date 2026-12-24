// v0.24, review 4.7b (B5, B6, B7): deleting and renaming a project whose folder was copied in Explorer, "deleted" said only when the
// others know it, and the format mark of a backup. Every test failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createRequire } from 'node:module';
import { ProjectSession } from '../src/engine/session';
import { Store } from '../src/engine/store';
import { createProject, listProjects } from '../src/engine/projects';
import { accountsDir, initAccounts, loadAccountStore } from '../src/engine/accounts';
import { deleteProject, isBinned, mustBeOneFolder, restoreOps } from '../src/engine/projbin';
import { backupDirOf, makeBackup, restoreOps as backupOps, storeFromBackup } from '../src/engine/backups';
import type { FsApi, Op } from '../src/engine/types';

const nodefs: FsApi = createRequire(import.meta.url)('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'gt-g3b-'));
async function office() {
  const data = tmp(), net = { down: false };
  // the folder is there and can be read, but what is written to the accounts does not get through (held, read only, a line that drops)
  const fs = { ...nodefs, append: async (f: string, t: string) => { if (net.down && f.includes('_accounts')) throw Object.assign(new Error('EACCES: held'), { code: 'EACCES' }); return nodefs.append(f, t); } } as FsApi;
  await initAccounts(nodefs, data, 'PC', { name: 'Boss', username: 'boss', password: 'password1' });
  const p = await createProject(nodefs, data, 'Tower', 'Boss', 'PC', [['ti:t', 'name', 'T']], 'boss', 'takeoff');
  const accounts = new ProjectSession({ fs, localFs: nodefs, projectDir: accountsDir(nodefs, data), localDir: tmp(), user: 'Boss', account: 'boss', host: 'PC', pollMs: 1e6, fullScanMs: 0, heartbeatMs: 1e6 });
  await accounts.open();
  const del = (dir = p.dir) => deleteProject({ accounts, who: 'boss', waitMs: 300, backup: { fs: nodefs as never, root: data, projectDir: dir, folder: basename(dir), projectId: p.meta.id, projectName: 'Tower', by: 'boss', host: 'PC', app: '0.24.0' } as never });
  return { data, net, p, id: p.meta.id, accounts, del };
}
const sent = async (s: ProjectSession) => { for (let i = 0; i < 700 && s.pendingCount; i++) await new Promise((r) => setTimeout(r, 20)); assert.equal(s.pendingCount, 0); };

test('B5: a project folder copied in Explorer: neither is deleted or renamed, both are named and what to do; then it works; Restore always', async () => {
  const { data, p, id, accounts, del } = await office();
  const copy = p.dir + ' - Copy';
  cpSync(p.dir, copy, { recursive: true });
  for (const dir of [p.dir, copy]) {
    await assert.rejects(del(dir), (e: Error) => e.message.includes('“' + basename(p.dir) + '”') && e.message.includes('“' + basename(copy) + '”') && /nothing was deleted/.test(e.message) && /Projects folder/.test(e.message));
    await assert.rejects(mustBeOneFolder(nodefs, data, id, 'rename'), /both.*was not renamed/s);
  }
  assert.equal(isBinned(accounts.store, id), null);
  assert.equal(accounts.pendingCount, 0, 'no mark is on its way either');
  assert.equal(existsSync(backupDirOf(nodefs, data, 'qto', basename(p.dir), id)), false, 'no backup of nothing');
  // out of the way: now it goes
  renameSync(copy, join(data, 'Tower old'));
  await mustBeOneFolder(nodefs, data, id, 'rename');
  assert.equal((await del()).sent, true);
  // copied while it is deleted (a mark for both): Restore brings it back
  cpSync(p.dir, copy, { recursive: true });
  assert.ok(accounts.commit(restoreOps(accounts.store, 'boss', id), 'Restored'));
  const list = await listProjects(nodefs, data);
  assert.deepEqual([list.length, list.filter((x) => isBinned(accounts.store, x.meta.id)).length], [2, 0]);
  await accounts.close();
});

test('B6: "deleted" only when the mark is on the server; else it waits on this PC, and goes when the way is back', async () => {
  const { data, net, id, accounts, del } = await office();
  const others = async () => !!isBinned((await loadAccountStore(nodefs, data)).store, id);
  net.down = true;
  const r = await del();
  assert.ok(r.file, 'the backup is there');
  assert.equal(r.sent, false);
  assert.equal(accounts.waiting('proj:' + id, 'bin'), true);
  assert.equal(await others(), false, 'nobody else has it');
  net.down = false;
  await sent(accounts);
  assert.equal(accounts.waiting('proj:' + id, 'bin'), false);
  assert.equal(await others(), true, 'gone to the server, as was said');
  await accounts.close();
});

test('B6: taken back while it waits: nobody ever finds the project deleted', async () => {
  const { data, net, id, accounts, del } = await office();
  net.down = true;
  assert.equal((await del()).sent, false);
  assert.ok(accounts.commit(restoreOps(accounts.store, 'boss', id), 'Not deleted after all'));
  net.down = false;
  await sent(accounts);
  assert.equal(isBinned((await loadAccountStore(nodefs, data)).store, id), null);
  // and with the way open it is deleted at once
  const r = await del();
  assert.deepEqual([r.sent, !!isBinned((await loadAccountStore(nodefs, data)).store, id)], [true, true]);
  await accounts.close();
});

test('B7: a backup holds the highest format mark ever made, also when an older version wrote a lower one after it', () => {
  const s = new Store();
  let n = 0;
  const add = (...o: Op[]) => s.apply({ s: 'a' + ++n + '~x', w: 'x', u: 'x', t: n, o });
  add(['project', 'fmt', 14], ['project', 'fmtBy', '0.23.2']);
  add(['project', 'fmt', 15], ['project', 'fmtBy', '0.24.0'], ['ti:a', 'name', 'A']);
  add(['project', 'fmt', 14], ['project', 'fmtBy', '0.23.2']);
  const b = makeBackup(s, { kind: 'qto', projectId: 'p', projectName: 'P', folder: 'P', by: 'x', host: 'h', app: '1', at: 5 } as never);
  const back = storeFromBackup(b);
  assert.deepEqual([back.get('project', 'fmt'), back.get('project', 'fmtBy')], [15, '0.24.0']);
  const fresh = backupOps(b).filter(([e, f]) => e === 'project' && (f === 'fmt' || f === 'fmtBy')).map(([, f, v]) => [f, v]);
  assert.deepEqual(fresh.sort(), [['fmt', 15], ['fmtBy', '0.24.0']], 'and so does the project made from it');
  // none at all stays none
  const old = new Store(); old.apply({ s: 'a~x', w: 'x', u: 'x', t: 1, o: [['ti:a', 'name', 'A']] });
  assert.equal(storeFromBackup(makeBackup(old, { kind: 'qto', projectId: 'p', at: 5 } as never)).get('project', 'fmt'), undefined);
});
