// v0.24: sync and team folder findings of the 7 December report (A6-1, A6-2, A7-1, C2-1), and take-offs of a newer data format
// counted as "could not be read" (AUDIT 0). Real sessions and files; every test failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { ProjectSession } from '../src/engine/session';
import { Store } from '../src/engine/store';
import { createProject } from '../src/engine/projects';
import { accountsDir, getAccount, initAccounts, loadAccountStore, rootsOf } from '../src/engine/accounts';
import { clearOldTeamFolder, moveTeamFolder, type CopyFs } from '../src/engine/teamfolder';
import { backupDirOf } from '../src/engine/backups';
import { combinedTargets, readTakeoffsOn } from '../src/engine/hub';
import { DATA_FORMAT } from '../src/engine/version';
import { emptyList, isGone } from '../src/ui/startlist';
import type { FsApi, Op } from '../src/engine/types';

const require = createRequire(import.meta.url);
const nodefs: CopyFs = require('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'gtteam-'));
async function open(dir: string, who: string, fs: FsApi = nodefs, account = who, o: { fullScanMs?: number } = {}) {
  const s = new ProjectSession({ fs, localFs: nodefs, projectDir: dir, localDir: tmp(), user: who, account, host: 'PC-' + who, pollMs: 60000, fullScanMs: o.fullScanMs ?? 0, heartbeatMs: 60000 });
  await s.open();
  return s;
}
const sent = async (...ss: ProjectSession[]) => { for (let i = 0; i < 200 && ss.some((s) => s.pendingCount); i++) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 400)); };

test('A6-1: a journal that can\'t be read keeps nobody else\'s changes back, and the share is not called unreachable', async () => {
  for (const fullScanMs of [0, 3_600_000]) {
    const { dir } = await createProject(nodefs, tmp(), 'Tower', 'Boss', 'PC');
    const blocked = await open(dir, 'blocked'), fine = await open(dir, 'fine');
    let locked = '';
    const fs = { ...nodefs, readFrom: async (p: string, a: number, n: number) => { if (locked && p.endsWith(locked)) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); return nodefs.readFrom(p, a, n); } };
    const reader = await open(dir, 'reader', fs, 'reader', { fullScanMs });
    blocked.commit([['e1', 'v', 1]], 'x'); fine.commit([['e2', 'v', 1]], 'x');
    await sent(blocked, fine);
    await reader.tick();
    assert.deepEqual([reader.store.get('e1', 'v'), reader.store.get('e2', 'v')], [1, 1]);
    locked = blocked.currentSegment;
    for (let i = 2; i < 5; i++) {
      blocked.commit([['e1', 'v', i]], 'x'); fine.commit([['e2', 'v', i]], 'x');
      await sent(blocked, fine);
      await reader.tick();
      assert.equal(reader.store.get('e2', 'v'), i, 'the others are read');
      assert.notEqual(reader.getStatus().state, 'offline');
      assert.match(reader.getStatus().lastError ?? '', /could not be read.*permission denied/, 'and it is said');
    }
    locked = '';
    await reader.tick();
    assert.equal(reader.store.get('e1', 'v'), 4, 'read as soon as it can be');
    for (const s of [blocked, fine, reader]) await s.close();
  }
});

test('A6-1: none of them can be read: the share is out of reach, as before', async () => {
  const { dir } = await createProject(nodefs, tmp(), 'Tower', 'Boss', 'PC');
  const a = await open(dir, 'a'), b = await open(dir, 'b');
  a.commit([['e', 'v', 1]], 'x'); b.commit([['e', 'w', 1]], 'x');
  await sent(a, b);
  let down = false;
  const reader = await open(dir, 'reader', { ...nodefs, readFrom: async (p: string, x: number, n: number) => { if (down) throw new Error('gone'); return nodefs.readFrom(p, x, n); } }, 'reader');
  down = true;
  a.commit([['e', 'v', 2]], 'x'); b.commit([['e', 'w', 2]], 'x');
  await sent(a, b);
  await reader.tick();
  assert.equal(reader.getStatus().state, 'offline');
  for (const s of [a, b, reader]) await s.close();
});

test('A6-2: an Undo that was refused is said; the next one goes past it to the change below, once, and the refused one stays', async () => {
  const { dir } = await createProject(nodefs, tmp(), 'Tower', 'Boss', 'PC');
  const me = await open(dir, 'me'), other = await open(dir, 'other');
  me.commit([['wall', 'name', 'Wall']], 'Draw');
  me.commit([['room', 'name', 'Lobby']], 'Name');
  me.commit([['wall', 'del', true], ['part1', 'name', 'P1'], ['part2', 'name', 'P2']], 'Split');
  await sent(me);
  await other.tick();
  other.commit([['part1', 'name', 'Measured by another']], 'x');
  await sent(other);
  await me.tick();
  assert.equal(me.undo()?.refused, true);
  assert.equal(me.store.get('room', 'name'), 'Lobby', 'nothing was changed');
  // (0.23.2 dropped the refused step without a word and this test, first written, had every later Undo refused as well)
  const r = me.undo();
  assert.deepEqual([r?.refused, r?.passed], [undefined, 1], 'the next one goes past it, and says so');
  assert.equal(me.store.get('room', 'del'), true, 'the change below it is undone');
  assert.equal(me.store.get('wall', 'del'), true, 'the split stands');
  assert.ok(me.canUndo(), 'and is not lost from the list');
  await me.close(); await other.close();
});

/** a team folder moved, the old one still there */
async function moved(latest?: (old: string) => void) {
  const old = tmp(), to = tmp();
  await initAccounts(nodefs, old, 'PC1', { username: 'boss', name: 'Boss', password: 'boss-pass-1' });
  latest?.(old);
  const s = await open(accountsDir(nodefs, old), 'Boss', nodefs, 'boss');
  await moveTeamFolder({ fs: nodefs, from: old, to, roots: rootsOf(s.store, old), by: { username: 'boss', name: 'Boss' } as never, host: 'PC1', oldStore: s.store, commitOld: (o, l) => !!s.commit(o, l) });
  return { old, to, s, jd: join(accountsDir(nodefs, old), 'journals') };
}

test('A7-1: a change written into an old journal while the old copy is cleared is never lost, whenever it lands', async () => {
  for (const when of ['before the size is read', 'before the removal', 'after the claim', 'before a claimed file goes'] as const) {
    const { old, to, s, jd } = await moved();
    const file = join(jd, s.currentSegment);
    let done = false;
    // (the PC still on the old folder writes the next line of its own journal, as its session does)
    const late = async () => { if (done) return; done = true; s.commit([['user:boss', 'lastHost', 'PC-LATE']], 'Signed in'); await sent(s); };
    let lists = 0;
    const fs: CopyFs = {
      ...nodefs,
      list: async (p) => { const r = await nodefs.list(p); if (p === jd && ++lists === 3 && when === 'before the size is read') await late(); return r; },
      remove: async (p) => { if (p.startsWith(jd) && (when === 'before the removal' || when === 'before a claimed file goes')) await late(); return nodefs.remove(p); },
      rename: async (a, b) => { await rename(a, b); if (a === file && when === 'after the claim') await late(); },
    };
    await clearOldTeamFolder(fs, old, to, backupDirOf(nodefs, to, 'accounts', '', ''));
    assert.ok(done, when);
    await s.close();
    // what a session of the old folder wrote after its file was taken is in a new file there: counted as left, copied next time
    await clearOldTeamFolder({ ...nodefs, rename }, old, to, backupDirOf(nodefs, to, 'accounts', '', ''));
    assert.equal(getAccount((await loadAccountStore(nodefs, to)).store, 'boss')?.lastHost, 'PC-LATE', when);
  }
});

test('A7-1: the old copy is gone after it, with and without a way to rename; a file somebody holds is left and counted', async () => {
  for (const fs of [{ ...nodefs, rename }, { ...nodefs, rename: undefined }] as CopyFs[]) {
    const { old, to, s, jd } = await moved();
    await s.close();
    const r = await clearOldTeamFolder(fs, old, to, backupDirOf(nodefs, to, 'accounts', '', ''));
    assert.equal(r.left, 0);
    assert.equal(await nodefs.exists(jd), false);
    assert.ok(getAccount((await loadAccountStore(nodefs, to)).store, 'boss'));
  }
  const { old, to, s, jd } = await moved();
  await s.close();
  const held: CopyFs = { ...nodefs, rename: async () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); }, remove: async (p) => { if (p.startsWith(jd)) throw new Error('EBUSY'); return nodefs.remove(p); } };
  const n = readdirSync(jd).length;
  assert.equal((await clearOldTeamFolder(held, old, to, backupDirOf(nodefs, to, 'accounts', '', ''))).left, n);
});

test('C2-1: a release folder named ".." or "." in latest.json copies nothing of the team folder', async () => {
  for (const folder of ['..', '.', '...', '0.13.0']) {
    const { to } = await moved((old) => {
      require('node:fs').mkdirSync(join(old, '_releases', '0.13.0'), { recursive: true });
      writeFileSync(join(old, '_releases', '0.13.0', 'app.txt'), 'x');
      writeFileSync(join(old, '_releases', 'latest.json'), JSON.stringify({ version: '0.13.0', folder }));
      require('node:fs').mkdirSync(join(old, 'Projects', 'Tower'), { recursive: true });
      writeFileSync(join(old, 'Projects', 'Tower', 'drawing.pdf'), 'big');
    }).then(async (m) => { await m.s.close(); return m; });
    assert.equal(await nodefs.exists(join(to, 'Projects')), false, folder);
    assert.deepEqual(readdirSync(join(to, '_releases')).sort(), folder === '0.13.0' ? ['0.13.0', 'latest.json'] : ['latest.json'], folder);
  }
});

test('a take-off of a newer data format counts as "could not be read" in the combined copy, never as less than it is', async () => {
  const data = tmp();
  const area: Op[] = [['dwg:d1', 'name', 'x'], ['pg:d1.0', 'sc', 1], ['b:l1', 'bt', 'item'], ['b:l1', 'desc', 'Tiles'], ['ti:a', 'name', 'A'], ['ti:a', 'kind', 'area'], ['sh:a', 'ti', 'ti:a'], ['sh:a', 'dwg', 'd1'], ['sh:a', 'pg', 0], ['sh:a', 'k', 'poly'], ['sh:a', 'p', '[0,0,2,0,2,2,0,2]'], ['lk:a', 'ti', 'ti:a'], ['lk:a', 'to', 'b:l1'], ['lk:a', 'q', 'area']];
  const now = await createProject(nodefs, data, 'Now', 'Q', 'PC', [...area, ['project', 'fmt', DATA_FORMAT]]);
  const next = await createProject(nodefs, data, 'Next', 'Q', 'PC', [...area, ['project', 'fmt', DATA_FORMAT + 1], ['project', 'fmtBy', '0.99.0']]);
  const hub = new Store();
  hub.apply({ s: '1~t', w: 't', u: 't', t: 0, o: [['project', 'fmt', 14], ['l1', 'type', 'item'], ['l1', 'desc', 'Tiles'], ['l1', 'ord', 'a0'], ['l1', 'unit', 'm2'], ...[now, next].flatMap((p): Op[] => [['qto:' + p.meta.id, 'name', p.meta.name], ['qto:' + p.meta.id, 'folder', p.dir.split(/[\\/]/).pop()!]])] });
  const r = await readTakeoffsOn(nodefs, join(data, 'Projects'), hub, new Store());
  const c = combinedTargets(hub, r.live);
  assert.deepEqual([c.unread, c.model.byId.get('l1')!.tq], [1, 4]);
});

test('B5-2, B5-3: an empty folder is not "no projects"; no project is called gone before the list was read', () => {
  const at = (o: Partial<Parameters<typeof emptyList>[0]>) => emptyList({ read: true, all: 5, shown: 0, search: '', where: 'all', ...o });
  assert.deepEqual([at({ where: 'f1' }), at({ where: 'none' }), at({ all: 0 }), at({ all: 0, where: 'f1' }), at({ search: 'x' }), at({ shown: 3 }), at({ read: false, all: 0 })], ['folder', 'unfiled', 'none', 'none', 'search', null, null]);
  const p = [{ meta: { id: 'a' } }] as never;
  assert.deepEqual([isGone(null, 'b'), isGone(p, 'b'), isGone(p, 'a'), isGone(p, undefined)], [false, true, false, false]);
});
