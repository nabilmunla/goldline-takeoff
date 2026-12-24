// 0.24.0, task 4.4 (6): backups of one version put back by the other, and a take-off with new things read, backed up and rolled back
// by 0.23.2. Both engines, the real functions, real folders.
//   GT_OLD_ROOT=<0.23.2 sources with node_modules> npx tsx --test --test-force-exit tests/r024-mixed-backup.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { batchesToStore, compare, loadEngine, recordModel, type GoldenProject } from './helpers/golden';
import { inventedProjects } from './helpers/golden-projects';

const REPO = resolve(import.meta.dirname, '..');
const OLD = process.env.GT_OLD_ROOT ?? join(REPO, '..', 'ref-0.23.2');
const skip = !existsSync(join(OLD, 'node_modules')) && 'the 0.23.2 sources are not here (GT_OLD_ROOT)';
const tmp = () => mkdtempSync(join(tmpdir(), 'r024-mixb-'));
type Op = [string, string, unknown];

async function app(root: string) {
  const imp = (f: string) => import(pathToFileURL(join(root, 'src/engine', f)).href);
  const E = await loadEngine(root), [backups, session, version] = [await imp('backups.ts'), await imp('session.ts'), await imp('version.ts')];
  const open = async (dir: string, user: string, v: string) => {
    const s = new session.ProjectSession({ fs: E.nodefs, localFs: E.nodefs, projectDir: dir, localDir: tmp(), user, account: user.toLowerCase(), host: 'PC-' + user, pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000, appVersion: v, dataFormat: version.DATA_FORMAT, markFormat: version.BASE_FORMAT });
    await s.open();
    return s;
  };
  return { E, backups, open, data: version.DATA_FORMAT as number };
}
const J = JSON.stringify;
/** everything that marks a take-off as 0.24's, on top of the invented project */
const NEWS: Op[] = [
  ['project', 'fmt', 15], ['project', 'fmtBy', '0.24.0'],
  ['ti:shaft', 'kind', 'area'], ['ti:shaft', 'name', 'Shaft walls'], ['ti:shaft', 'ah', 3.6],
  ['sh:shaft', 'ti', 'ti:shaft'], ['sh:shaft', 'dwg', 'd1'], ['sh:shaft', 'pg', 0], ['sh:shaft', 'k', 'poly'], ['sh:shaft', 'p', J([700, 700, 760, 700, 760, 790, 700, 790])],
  ['lk:shaft', 'ti', 'ti:shaft'], ['lk:shaft', 'to', 'b:L1'], ['lk:shaft', 'q', 'warea'], ['lk:shaft', 'f', 1],
  ['ds:1', 'sf', 'on'], ['lk:sf', 'ti', 'ds:1'], ['lk:sf', 'to', 'b:L2'], ['lk:sf', 'q', 'sfr'], ['lk:sf', 'f', 1],
];
const info = (at: number) => ({ kind: 'qto', project: 'Sample Building', projectName: 'Sample Building', projectId: 'p-sample', at, by: 'Omar', pc: 'PC-1', app: 'x' }) as any;
const fig = (E: any, store: any) => { const r = recordModel(E, store); return { name: 'x', batches: [], ...r } as GoldenProject; };
const same = (a: GoldenProject, b: GoldenProject) => compare(a, b, new Set(Object.keys(a.expect).map((k) => k.split(' · ').pop()!)));

test('a backup of a take-off with new things: put back by 0.23.2 it is view only there, whole, and 0.24 shows the same figures', { skip }, async () => {
  const O = await app(OLD), N = await app(REPO);
  const base = inventedProjects(O.E)[0].batches;
  // (0.23.2 marks a lower format after it: one that was away when the new thing was made)
  for (const late of [[], [['project', 'fmt', 14], ['project', 'fmtBy', '0.23.2']] as Op[]]) for (const by of [N, O]) {
    const who = by === N ? '0.24.0' : '0.23.2', batches = [...base, { s: '9999999990~a', w: 'a', u: 'a', t: 1, o: NEWS }, ...(late.length ? [{ s: '9999999991~a', w: 'a', u: 'a', t: 1, o: late }] : [])] as any;
    const st = batchesToStore(by.E, batches), was = fig(N.E, batchesToStore(N.E, batches));
    const file = by.backups.encodeBackup(by.backups.makeBackup(st, info(Date.now())));
    for (const to of [O, N]) {
      const ops = to.backups.restoreOps(to.backups.decodeBackup(file));
      const { dir } = await to.E.projects.createProject(to.E.nodefs, tmp(), 'Sample Building copy', 'Omar', 'PC1', ops);
      const what = `backup by ${who}, put back by ${to === N ? '0.24.0' : '0.23.2'}${late.length ? ', a lower mark written late' : ''}`;
      const o = await O.open(dir, 'Sara', '0.23.2');
      console.log(`${what}: on 0.23.2 ${o.readOnly ? 'view only (' + o.newerApp + ')' : 'CAN BE CHANGED'}`);
      // (0.23.2 loses the mark when it backs up and puts back by itself: until a 0.24 opens it)
      if (!(late.length && by === O && to === O)) assert.deepEqual([o.readOnly, o.newerApp], [true, '0.24.0'], what);
      await o.close();
      const n = await N.open(dir, 'Omar', '0.24.0');
      assert.deepEqual(same(was, fig(N.E, n.store)), [], what);
      assert.equal(n.readOnly, false);
      await n.close();
      const o2 = await O.open(dir, 'Sara', '0.23.2');
      assert.deepEqual([o2.readOnly, o2.newerApp], [true, '0.24.0'], what + ', once 0.24 had it open');
      await o2.close();
    }
  }
});

test('a backup by 0.23.2 put back by 0.24, and the other way round, of a take-off with nothing new: the same figures, nobody view only', { skip }, async () => {
  const O = await app(OLD), N = await app(REPO);
  for (const p of [inventedProjects(O.E)[0], inventedProjects(O.E)[2]]) for (const [by, to] of [[O, N], [N, O]]) {
    const was = fig(O.E, batchesToStore(O.E, p.batches));
    const ops = to.backups.restoreOps(to.backups.decodeBackup(by.backups.encodeBackup(by.backups.makeBackup(batchesToStore(by.E, p.batches), info(Date.now())))));
    const { dir } = await to.E.projects.createProject(to.E.nodefs, tmp(), 'Copy', 'Omar', 'PC1', ops);
    const o = await O.open(dir, 'Sara', '0.23.2');
    assert.equal(o.readOnly, false, p.name);
    assert.deepEqual(same(was, fig(O.E, o.store)), []);
    await o.close();
    const n = await N.open(dir, 'Omar', '0.24.0');
    assert.deepEqual(same(was, fig(N.E, n.store)), []);
    await n.close();
  }
});

test('going back to a day before the new things (0.24): the figures of that day, the new fields gone, still marked', { skip }, async () => {
  const O = await app(OLD), N = await app(REPO), p = inventedProjects(O.E)[0];
  const day = O.backups.makeBackup(batchesToStore(O.E, p.batches), info(Date.now()));
  const st = batchesToStore(N.E, [...p.batches, { s: '9999999990~a', w: 'a', u: 'a', t: 1, o: [...NEWS, ['ti:floor', 'ah', 2.5]] }] as any);
  const ops = N.backups.rollbackOps(st, day);
  st.apply({ s: '9999999995~a', w: 'a', u: 'a', t: 2, o: ops });
  assert.deepEqual(same(fig(O.E, batchesToStore(O.E, p.batches)), fig(N.E, st)), []);
  assert.equal(st.get('ti:floor', 'ah') ?? null, null);
  assert.equal(st.get('project', 'fmt'), 15);
});

test('a 0.23.2 PC reads the lines of one big change cut in several by 0.24, and its own clock goes on', { skip }, async () => {
  const O = await app(OLD), N = await app(REPO);
  const { dir } = await N.E.projects.createProject(N.E.nodefs, tmp(), 'Big', 'Omar', 'PC1', []);
  const n = await N.open(dir, 'Omar', '0.24.0');
  const big: Op[] = Array.from({ length: 30000 }, (_, i) => ['b:x' + i, 'desc', 'Line ' + i + ' ' + 'x'.repeat(150)]);
  n.commit(big, 'Imported');
  await n.close();
  const o = await O.open(dir, 'Sara', '0.23.2');
  assert.equal([...o.store.ents.keys()].filter((k: string) => k.startsWith('b:x')).length, 30000);
  o.commit([['b:x0', 'desc', 'changed on 0.23.2'], ['b:x29999', 'desc', 'changed on 0.23.2']], 'x');
  await o.close();
  const n2 = await N.open(dir, 'Omar', '0.24.0');
  assert.equal(n2.store.get('b:x0', 'desc'), 'changed on 0.23.2');
  assert.equal(n2.store.get('b:x29999', 'desc'), 'changed on 0.23.2');
  await n2.close();
});
