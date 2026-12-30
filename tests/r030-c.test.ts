// v0.30: sync, Undo, restored copies, and BOQ files (an outside review of 0.29).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { buildModel } from '../src/engine/boq';
import { crossedChanges } from '../src/engine/boqcross';
import { fillWorkbook, targetsFromBoq } from '../src/engine/boqfill';
import { analyseFile, planToOps, tidyFileTitles } from '../src/engine/boqimport';
import { importBoq, planReplace } from '../src/engine/boqwrite';
import { readXlsx } from '../src/engine/xlsx';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { ProjectSession } from '../src/engine/session';
import { createProject } from '../src/engine/projects';
import { buildQtoModel } from '../src/engine/qto/model';
import { Store } from '../src/engine/store';
import { Clock } from '../src/engine/hlc';
import { writeBackup } from '../src/engine/backups';
import { restoreTakeoff } from '../src/engine/restore';
import { FORMAT } from '../src/engine/legacy';
import { pageBreaks } from '../src/engine/pages';
import { scrubPaths } from '../src/engine/scrub';
import type { FsApi, Op } from '../src/engine/types';

const nodefs = createRequire(import.meta.url)('../electron/nodefs.cjs') as FsApi;
const tmp = () => mkdtempSync(join(tmpdir(), 'gt-r030c-'));
const open = async (dir: string, user: string, fs = nodefs) => {
  const s = new ProjectSession({ fs, localFs: nodefs, projectDir: dir, localDir: tmp(), user, account: user.toLowerCase(), host: 'PC-' + user, pollMs: 1e6, fullScanMs: 0, heartbeatMs: 1e6 });
  await s.open();
  return s;
};
const flush = async (s: ProjectSession) => { for (let i = 0; i < 300 && s.pendingCount; i++) await new Promise((r) => setTimeout(r, 10)); };
async function pair(first: Op[], run: (a: ProjectSession, b: ProjectSession, to: (from: ProjectSession, on: ProjectSession) => Promise<void>, dir: string) => Promise<void>, fsB = nodefs) {
  const { dir } = await createProject(nodefs, tmp(), 'X', 'Ana', 'PC1', first, undefined, 'takeoff');
  const a = await open(dir, 'Ana'), b = await open(dir, 'Badr', fsB);
  try { await run(a, b, async (from, on) => { await flush(from); await on.tick(); }, dir); } finally { await a.close(); await b.close(); }
}
const shape = (id: string, ti: string): Op[] => [[id, 'ti', ti], [id, 'dwg', 'dwg:a'], [id, 'pg', 0], [id, 'k', 'poly'], [id, 'p', '[0,0,10,0,10,10,0,10]']];
const base: Op[] = [['dwg:a', 'name', 'a.pdf'], ['dwg:a', 'pages', 1], ['pg:dwg:a.0', 'sc', 1], ['ti:t', 'name', 'T'], ['ti:t', 'kind', 'area'], ...shape('sh:0', 'ti:t')];
const off = (s: ProjectSession) => buildQtoModel(s.store, null).qty.get('ti:t')!.dedArea;

test('SYNC-01: Undo keeps the opening item a colleague has taken off a take-off since', async () => {
  await pair(base, async (a, b, to) => {
    a.commit([['ti:e', 'name', 'Door'], ['ti:e', 'kind', 'count'], ['ti:e', 'ow', 1], ['ti:e', 'oh', 2], ['sh:e', 'ti', 'ti:e'], ['sh:e', 'dwg', 'dwg:a'], ['sh:e', 'pg', 0], ['sh:e', 'k', 'pts'], ['sh:e', 'p', '[1,1]']], 'New opening item');
    await to(a, b);
    b.commit([['ti:t', 'ded', '["ti:e"]'], ['ti:t', 'dd:ti:e', true]], 'Openings');
    await to(b, a);
    const r = a.undo()!;
    assert.deepEqual(r.who, ['Badr']);
    assert.notEqual(a.store.get('ti:e', 'del'), true);
    assert.equal(a.store.get('ti:t', 'ded'), '["ti:e"]');
    assert.deepEqual([off(a), off(b)], [2, 2]);
    // taken off the list again by him: nothing of his names it any more
    b.commit([['ti:t', 'ded', '[]'], ['ti:t', 'dd:ti:e', false]], 'Openings');
    await to(b, a);
    a.undo();
    assert.equal(a.store.get('ti:e', 'del'), true);
  });
});

test('SYNC-02: Undo keeps the item (and its group) under my own shape a colleague has moved since; without him all goes back', async () => {
  const day = (a: ProjectSession) => {
    a.commit([['ti:g', 'name', 'Group'], ['ti:g', 'kind', 'group']], 'New group');
    a.commit([['ti:n', 'name', 'New'], ['ti:n', 'kind', 'area'], ['ti:n', 'par', 'ti:g']], 'New item');
    a.commit(shape('sh:b', 'ti:n'), 'Shape');
    a.commit([['sh:0', 'ti', 'ti:n']], 'Move to item');
  };
  const gone = (a: ProjectSession) => ['ti:g', 'ti:n', 'sh:b'].map((id) => a.store.get(id, 'del') === true);
  await pair(base, async (a, b, to) => {
    day(a);
    await to(a, b);
    b.commit([['sh:b', 'p', '[0,0,20,0,20,10,0,10]'], ['sh:0', 'p', '[0,0,20,0,20,10,0,10]']], 'Move');
    await to(b, a);
    for (let i = 0; i < 6; i++) a.undo();
    assert.deepEqual(gone(a), [false, false, false]);
    assert.equal(a.store.get('sh:0', 'ti'), 'ti:t', 'the step he did not touch went back');
  });
  await pair(base, async (a) => {
    for (let k = 0; k < 2; k++) {
      if (!k) day(a); else for (let i = 0; i < 4; i++) assert.equal(a.redo()!.refused, undefined);
      for (let i = 0; i < 4; i++) assert.equal(a.undo()!.refused, undefined);
      assert.deepEqual(gone(a), [true, true, true]);
    }
  });
});

test('SYNC-03: a journal replaced by another one as long or longer is read again from its start', async () => {
  await pair(base, async (a, b, to, dir) => {
    a.commit([['e1', 'a', 'old']]);
    await to(a, b);
    const j = join(dir, 'journals'), f = join(j, readdirSync(j).find((n) => n.startsWith('j_ana'))!), old = readFileSync(f, 'utf8');
    const { dir: d2 } = await createProject(nodefs, tmp(), 'Y', 'Ana', 'PC1', [], undefined, 'takeoff');
    const c = await open(d2, 'Ana');
    c.commit([['e2', 'a', 'x'.repeat(old.length)]]); c.commit([['e3', 'a', 'three']]);
    await flush(c);
    const j2 = join(d2, 'journals');
    const text = readFileSync(join(j2, readdirSync(j2).find((n) => n.startsWith('j_ana'))!), 'utf8');
    await c.close();
    writeFileSync(f, text);
    await b.tick();
    assert.equal(String(b.store.get('e2', 'a')).length, old.length);
    assert.equal(b.store.get('e3', 'a'), 'three');
  });
});

test('SYNC-04: the end of a journal that could not be read yet is read later, also when nothing is added to it', async () => {
  let blind = false;
  const fs: FsApi = { ...nodefs, readFrom: async (p, o, m) => { const r = await nodefs.readFrom(p, o, m); return r && blind && /j_ana/.test(p) ? { size: r.size, data: new Uint8Array(r.data.length) } : r; } };
  await pair(base, async (a, b) => {
    a.commit([['e1', 'b', 2]]);
    await flush(a);
    blind = true;
    await b.tick(); await b.tick();
    assert.equal(b.store.get('e1', 'b'), undefined);
    blind = false;
    await b.tick();
    assert.equal(b.store.get('e1', 'b'), 2);
  }, fs);
});

test('SYNC-05/06: a restored take-off is open to those who could open the original, its owner too, and to nobody else', async () => {
  const root = tmp(), st = new Store();
  const add = (s: Store, w: string, o: Op[]) => s.apply({ s: new Clock(w).tick(), w, u: w, a: w, t: 1, o });
  add(st, 'x', [['project', 'name', 'Tower']]);
  const { file } = await writeBackup({ fs: nodefs, root, kind: 'qto', projectDir: join(root, 'Projects', 'Tower'), folder: 'Tower', projectId: 'p1', projectName: 'Tower', store: st, by: 'boss', host: 'PC1', app: '0.29.0' } as never);
  const restored = async (first: Op[], n: number) => {
    const s = new Store();
    add(s, 'boss', [['user:boss', 'role', 'admin'], ['user:boss', 'active', true], ...first]);
    let ops: Op[] = [];
    await restoreTakeoff({ fs: nodefs, bfs: nodefs as never, root, file, name: 'Tower ' + n, me: { name: 'Boss', username: 'boss' }, host: 'PC1', accounts: { store: s, readOnly: false, meta: { format: FORMAT.accounts }, commit: (o: Op[]) => { ops = o; return {}; } } });
    return ops.filter((o) => o[1] === 'everyone' || o[1].startsWith('u:')).map((o) => o[1] + '=' + o[2]).sort();
  };
  assert.deepEqual(await restored([['proj:p1', 'owner', 'sara']], 1), ['u:sara=edit']);
  assert.deepEqual(await restored([['proj:p1', 'owner', 'sara'], ['proj:p1', 'u:omar', 'view']], 2), ['u:omar=view', 'u:sara=edit']);
  assert.deepEqual(await restored([['proj:p1', 'owner', 'boss'], ['proj:p1', 'everyone', 'view']], 3), ['everyone=view']);
  assert.deepEqual(await restored([], 4), ['everyone=edit'], 'not in the accounts: as a new one');
});

test('SYNC-07: fit to 1 or 2 pages high with repeated heading rows stays on 1 or 2 pages', () => {
  const sheet = (rows: number, fitH: number, titles: { r1: number; r2: number } | null) => ({ maxRow: rows, maxCol: 4, hiddenRows: new Set(), print: { area: null, titles, breaks: [], rowHt: new Map(), defaultHt: 15, colW: new Map(), defaultColW: 9, digitPx: 7, paper: 9, landscape: false, margins: { l: 0.7, r: 0.7, t: 0.75, b: 0.75 }, scale: 100, fitToPage: true, fitW: 1, fitH } }) as unknown as Parameters<typeof pageBreaks>[0];
  for (const t of [null, { r1: 1, r2: 2 }]) {
    for (let n = 50; n < 200; n++) assert.deepEqual(pageBreaks(sheet(n, 1, t)).starts, [1], n + ' rows');
    assert.equal(pageBreaks(sheet(100, 2, t)).starts.length, 2);
  }
});

test('SYNC-08: a folder beside a known one, its name starting the same, leaves a report whole', () => {
  const B = '\\', k = ['S:' + B + 'Tenders'];
  for (const [n, rest] of [['2', ''], [' 2', ''], ['-old', ''], ['', ''], ['2', '/']] as const) {
    const s = rest || B;
    assert.equal(scrubPaths(`opened S:${B}Tenders${n}${s}Projects${s}Tower${s}BOQ.xlsx at 10:00`, k), 'opened <path> at 10:00', n);
  }
  assert.equal(scrubPaths(`S:${B}Tenders: 3 / 4 read, S:${B}Tenders not found`, k), '<path>: 3 / 4 read, <path> not found');
});

// ---- BOQ files
type Cell = string | number;
const HEADS: Cell[] = ['Item', 'Description', 'Qty', 'Unit'];
const xlsx = (rows: Cell[][]) => writeXlsx([{ name: 'Bill 08', rows }]);
const read = (rows: Cell[][], name = 'Bill 08.xlsx') => { const f = analyseFile(name, readXlsx(xlsx([HEADS, ...rows]))); tidyFileTitles([f]); return f; };
const put = (st: Store, clock: Clock, o: Op[]) => st.apply({ s: clock.tick(), w: 't', u: 'T', t: 0, o });
/** the lines imported, each measured as 1000 + its quantity; the filled copy of `now`: measured per line, and the lines not written */
function fill(rows: Cell[][], now: Cell[][], change = (b: Uint8Array) => b) {
  const st = new Store(), c = new Clock('t@t~0');
  put(st, c, planToOps([read(rows)], { withRates: false, groupByFile: false, by: 't' }, { afterOrd: null, beforeOrd: null }).ops);
  put(st, c, [...buildModel(st).byId.values()].filter((n) => n.type === 'item').map((n) => [n.id, 'tq', 1000 + n.qty!]));
  const r = fillWorkbook(change(xlsx([HEADS, ...now])), targetsFromBoq(buildModel(st))[0]);
  const ws = readXlsx(r.bytes).sheet('Bill 08');
  return { got: now.map((_, i) => ws.rows.get(i + 2)?.[5]?.v ?? null), skipped: r.skipped.map((s) => s.ref) };
}
const BILL: Cell[][] = [['A', 'Porcelain tiles to the lobby floor', 10, 'm2'], ['B', 'Ditto', 5, 'm2'], ['C', 'Ditto', 7, 'm2'], ['D', 'Marble threshold to the doors', 3, 'm'], ['E', 'Rubber skirting to the gym', 4, 'm']];

test('BOQ-02: two "Ditto" lines that changed places do not get each other\'s quantity; letters alone changed: as before', () => {
  const [A, B, C, D, E] = BILL;
  assert.deepEqual(fill(BILL, BILL), { got: [1010, 1005, 1007, 1003, 1004], skipped: [] });
  assert.throws(() => fill(BILL, [A, C, B, D, E]), /: 2 lines are no longer in the rows they were read from, so no copy was made/);
  const lettered = BILL.map((r, i): Cell[] => ['BCDEF'[i], ...r.slice(1)]);
  assert.deepEqual(fill(BILL, lettered), { got: [1010, 1005, 1007, 1003, 1004], skipped: [] });
});

test('BOQ-03: a workbook with single quotes in its list of parts is filled as any other', () => {
  const single = (b: Uint8Array) => { const f = unzipSync(b), p = 'xl/_rels/workbook.xml.rels'; f[p] = strToU8(strFromU8(f[p]).replace(/ (Id|Type|Target)="([^"]*)"/g, " $1='$2'")); return zipSync(f); };
  assert.deepEqual(fill(BILL, BILL, single), { got: [1010, 1005, 1007, 1003, 1004], skipped: [] });
});

test('BOQ-04: a bill deleted before that comes back with a Replace is shown as that bill, not as a new one', () => {
  const st = new Store(), c = new Clock('t@t~0'), a = read(BILL.slice(0, 3), 'Bill 1 Floors.xlsx'), b = read(BILL.slice(3), 'Bill 2 Doors.xlsx');
  put(st, c, planToOps([a, b], { withRates: false, groupByFile: true, by: 't' }, { afterOrd: null, beforeOrd: null }).ops);
  const bill = [...buildModel(st).byId.values()].find((n) => n.type === 'group' && n.children.some((x) => x.ref === 'D'))!;
  put(st, c, [bill, ...bill.children].map((n) => [n.id, 'del', true]));
  const plan = planReplace(st, [], [b], undefined, { keepOther: true });
  assert.deepEqual(plan.update.pairs.map((p) => p.bill?.id), [bill.id]);
  assert.equal(plan.otherBills.length, 1);
});

test('BOQ-05: the same bill added twice, with two lines that say the same: every line counts, and other quantities are said', async () => {
  const boss = { username: 'boss', isAdmin: true }, o = { by: 'x', groupByFile: true };
  for (const [his, figures] of [[6, true], [5, false]] as const) await pair([], async (a, b, to) => {
    const bill = (q: number) => read([['A', 'Ditto', q, 'm2'], ['A', 'Ditto', 7, 'm2'], ['C', 'Concrete to the plant room', 2, 'm3']], 'Bill 9 Works.xlsx');
    importBoq(a, boss, [bill(5)], o);
    importBoq(b, boss, [bill(his)], o);
    await to(b, a);
    assert.deepEqual(crossedChanges(a.store).map((x) => [x.kind, x.lines, x.figures]), [['twice', 3, figures]]);
  });
});
