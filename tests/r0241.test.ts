// v0.24.1: found by the Deep ritual on the released 0.24.0 (docs/r024/RITUAL.md). Real sessions and files; each failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { strToU8, zipSync } from 'fflate';
import { ProjectSession } from '../src/engine/session';
import { createProject } from '../src/engine/projects';
import { splitBytes } from '../src/engine/codec';
import { initAccounts } from '../src/engine/accounts';
import { checkNewTeamFolder, moveBackupSets, type CopyFs } from '../src/engine/teamfolder';
import { readXlsx } from '../src/engine/xlsx';
import { analyseSheet, parseNumber } from '../src/engine/boqimport';
import { parseNum } from '../src/ui/format';
import { pairOf, sizeOf } from '../src/engine/qto/doorsched';
import { analyseBeamSchedule, beamRows, planBeamImport } from '../src/engine/qto/beamsched';
import type { FsApi, Op } from '../src/engine/types';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { linkedQty } from '../src/engine/qto/rooms';
import { scaleFromRatio } from '../src/engine/qto/geometry';

const require = createRequire(import.meta.url);
const nodefs: CopyFs & FsApi = require('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'gt0241-'));
const until = async (ok: () => boolean, what: string) => { for (let i = 0; i < 400; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('not in time: ' + what); };

test('changes that this PC could not keep: said, and kept whole as soon as it can', async () => {
  const { dir } = await createProject(nodefs, tmp(), 'Tower', 'Boss', 'PC');
  const local = tmp();
  let away = false, full = false;
  const err = (c: string) => { throw Object.assign(new Error(c), { code: c }); };
  const share: FsApi = { ...nodefs, append: async (p, t) => (away ? err('ENETUNREACH') : nodefs.append(p, t)), readFrom: async (p, a, n) => (away ? err('ENETUNREACH') : nodefs.readFrom(p, a, n)) };
  // a full disk writes part of the line, then fails
  const pc: FsApi = { ...nodefs,
    append: async (p, t) => { if (full) { await nodefs.append(p, t.slice(0, 20)); err('ENOSPC'); } return nodefs.append(p, t); },
    writeAtomic: async (p, t) => (full ? err('ENOSPC') : nodefs.writeAtomic(p, t)) };
  const o = { projectDir: dir, localDir: local, user: 'me', account: 'me', host: 'PC-me', pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 };
  const s = new ProjectSession({ ...o, fs: share, localFs: pc });
  await s.open();
  s.commit([['a', 'v', 1]], 'x');
  await until(() => !s.pendingCount, 'the first change sent');
  away = true;
  s.commit([['b', 'v', 1]], 'x');
  await until(() => s.getStatus().state === 'offline', 'the share away');
  assert.ok(!s.getStatus().notKept, 'kept on this PC');
  full = true;
  s.commit([['c', 'v', 1]], 'x');
  await until(() => !!s.getStatus().notKept, 'said that it is not kept');
  s.commit([['d', 'v', 1]], 'x');
  full = false;
  s.commit([['e', 'v', 1]], 'x');
  await until(() => !s.getStatus().notKept, 'said that it is kept again');
  const ob = join(local, 'outbox');
  const logs = readdirSync(ob, { recursive: true }).map(String).filter((f) => f.endsWith('.log')).map((f) => readFileSync(join(ob, f)));
  const got = new Set(logs.flatMap((b) => splitBytes(new Uint8Array(b)).batches.flatMap((x) => x.o.map((op) => op[0]))));
  assert.deepEqual(['b', 'c', 'd', 'e'].filter((e) => !got.has(e)), [], 'every unsent change is on this PC');
  s.kill();
  away = false;
  const again = new ProjectSession({ ...o, fs: share, localFs: nodefs });
  await again.open();
  assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map((e) => again.store.get(e, 'v')), [1, 1, 1, 1, 1], 'after a crash too');
  await again.close();
});

test('a full disk that gets room again keeps the changes without a new one being made', async () => {
  const { dir } = await createProject(nodefs, tmp(), 'Tower', 'Boss', 'PC');
  let away = false, full = false;
  const err = (c: string) => { throw Object.assign(new Error(c), { code: c }); };
  const share: FsApi = { ...nodefs, append: async (p, t) => (away ? err('ENETUNREACH') : nodefs.append(p, t)) };
  const pc: FsApi = { ...nodefs, append: async (p, t) => (full ? err('ENOSPC') : nodefs.append(p, t)), writeAtomic: async (p, t) => (full ? err('ENOSPC') : nodefs.writeAtomic(p, t)) };
  const s = new ProjectSession({ fs: share, localFs: pc, projectDir: dir, localDir: tmp(), user: 'me', account: 'me', host: 'PC-me', pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 });
  await s.open();
  away = full = true;
  s.commit([['a', 'v', 1]], 'x');
  await until(() => !!s.getStatus().notKept, 'not kept');
  full = false;
  await until(() => !s.getStatus().notKept, 'kept at the next try');
  assert.equal(s.pendingCount, 1);
  s.kill();
});

/** a session of one whose share can be away and whose disk can be full (it writes half a line, then fails) */
async function poor(t: { after(f: () => void): void }) {
  const { dir } = await createProject(nodefs, tmp(), 'Tower', 'Boss', 'PC');
  const local = tmp(), st = { away: false, full: false, tries: 0, gate: null as Promise<void> | null, held: false };
  const err = (c: string) => { throw Object.assign(new Error(c), { code: c }); };
  const share: FsApi = { ...nodefs, append: async (p, t) => { st.tries++; return st.away ? err('ENETUNREACH') : nodefs.append(p, t); } };
  const pc: FsApi = { ...nodefs,
    append: async (p, t) => { if (st.full) { await nodefs.append(p, t.slice(0, 20)); err('ENOSPC'); } return nodefs.append(p, t); },
    writeAtomic: async (p, t) => { if (st.gate) { st.held = true; await st.gate; } return st.full ? err('ENOSPC') : nodefs.writeAtomic(p, t); } };
  const s = new ProjectSession({ fs: share, localFs: pc, projectDir: dir, localDir: local, user: 'me', account: 'me', host: 'PC-me', pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 });
  t.after(() => s.kill());
  await s.open();
  const ob = join(local, 'outbox');
  const kept = () => readdirSync(ob, { recursive: true }).map(String).filter((f) => f.endsWith('.log')).flatMap((f) => splitBytes(new Uint8Array(readFileSync(join(ob, f)))).batches.flatMap((x) => x.o.map((op) => op[0])));
  return { s, st, kept };
}

test('a change made while the sent queue is being cleared after a full disk: written afresh, not behind half a line', async (t) => {
  const { s, st, kept } = await poor(t);
  st.away = st.full = true;
  s.commit([['a', 'v', 1]], 'x');
  await until(() => !!s.getStatus().notKept, 'not kept');
  let open = () => {};
  st.gate = new Promise<void>((r) => { open = r; });
  st.away = st.full = false;
  await until(() => st.held && !s.pendingCount, 'sent, its mark being written');
  st.away = true;
  s.commit([['b', 'v', 1]], 'x');
  st.gate = null; open();
  await until(() => !s.getStatus().notKept, 'kept');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(s.pendingCount, 1);
  assert.deepEqual(kept(), ['b'], 'its line can be read');
  s.kill();
});

test('room made on the disk just before closing: the unsent changes are kept', async (t) => {
  const { s, st, kept } = await poor(t);
  st.away = st.full = true;
  s.commit([['a', 'v', 1]], 'x');
  await until(() => !!s.getStatus().notKept, 'not kept');
  while (st.tries < 4) await new Promise((r) => setTimeout(r, 50)); // (the next try is 8 seconds away)
  await new Promise((r) => setTimeout(r, 200));
  st.full = false;
  await s.close();
  assert.deepEqual(kept(), ['a']);
});

test('a team folder is not moved into one whose accounts can’t be read', async () => {
  const from = tmp(), to = tmp();
  await initAccounts(nodefs, from, 'PC1', { username: 'boss', name: 'Boss', password: 'admin-pass-1' });
  mkdirSync(join(to, '_accounts'), { recursive: true });
  for (const bad of ['{"format":', '', '[]', '"x"']) {
    writeFileSync(join(to, '_accounts', 'project.json'), bad);
    assert.match((await checkNewTeamFolder(nodefs, from, to)) ?? '', /can’t be read/, bad);
  }
});

test('an old backup that could not be looked at before it was copied is not removed', async () => {
  const from = tmp(), to = tmp();
  const set = join(from, 'P1');
  mkdirSync(set, { recursive: true });
  writeFileSync(join(set, 'about.json'), JSON.stringify({ kind: 'qto', id: 'P1', name: 'Tower' }));
  writeFileSync(join(set, '2026-12-01.gtbak'), 'old');
  let blind = true;
  const fs: CopyFs = { ...nodefs,
    stat: async (p: string) => { if (blind && p.endsWith('.gtbak')) throw new Error('EBUSY'); return nodefs.stat!(p); },
    copy: async (a: string, b: string) => { const n = await nodefs.copy!(a, b); if (a.endsWith('.gtbak')) { blind = false; writeFileSync(a, 'written again since'); } return n; } } as CopyFs;
  await moveBackupSets(fs, from, to, ['qto']);
  assert.ok(existsSync(join(to, 'P1', '2026-12-01.gtbak')), 'copied');
  assert.equal(readFileSync(join(set, '2026-12-01.gtbak'), 'utf8'), 'written again since', 'the newer one stays');
});

test('Excel: merged cells written with single quotes are read', () => {
  const x = zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8("<worksheet><sheetData><row r='1'><c r='A1' t='inlineStr'><is><t>Doors</t></is></c></row></sheetData><mergeCells count='1'><mergeCell ref='A1:C2'/></mergeCells></worksheet>"),
  });
  assert.equal(readXlsx(x).sheet('S').merges.length, 1);
});

test('a decimal comma in a text cell is a decimal; thousands stay thousands', () => {
  const n: [string, number | null][] = [['1,5', 1.5], ['12,50', 12.5], ['0,900', 0.9], ['1,000', 1000], ['1,250.50', 1250.5], ['12,345,678', 12345678], ['1,50,000', 150000], ['(1,5)', -1.5], ['-2,75', -2.75], ['250', 250], ['2.5', 2.5]];
  for (const [t, v] of n) assert.equal(parseNumber(t), v, t);
  assert.deepEqual([parseNum('0,900'), parseNum('1,500'), parseNum('1,5')], [0.9, 1500, 1.5], 'typed in the app the same');
  assert.deepEqual([sizeOf('0,9'), sizeOf('2,100'), sizeOf('2,1 m'), sizeOf('900')], [0.9, 2.1, 2.1, 0.9]);
  assert.deepEqual([pairOf('0,9 x 2,1'), pairOf('1,000 x 2,100'), pairOf('900x2100')], [[0.9, 2.1], [1, 2.1], [0.9, 2.1]]);
});

test('a schedule of stairs: an empty cell leaves the figure in the app, as a missing column does', () => {
  const t = (r: string, v: string) => `<c r="${r}" t="inlineStr"><is><t>${v}</t></is></c>`, x = (r: string, v: number) => `<c r="${r}"><v>${v}</v></c>`;
  const wb = readXlsx(zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData><row r="1">${t('A1', 'Stair')}${t('B1', 'Tread (mm)')}${t('C1', 'Riser (mm)')}${t('D1', 'Width (mm)')}${t('E1', 'Waist (mm)')}</row>`
      + `<row r="2">${t('A2', 'ST1')}${x('B2', 300)}${x('C2', 150)}</row><row r="3">${t('A3', 'ST2')}${x('B3', 300)}${x('C3', 150)}${x('D3', 1500)}${x('E3', 200)}</row><row r="4">${t('A4', 'ST3')}${x('B4', 300)}${x('C4', 150)}${t('D4', '-')}${t('E4', 'TBC')}</row></sheetData></worksheet>`),
  }));
  const p = analyseBeamSchedule(wb, 'stair')!;
  const rows = beamRows(wb, p, 'stair');
  const has = (name: string) => ({ id: 'bt:' + name, name, w: 1.2, d: 0.15, t: null, tr: 0.3, ri: 0.15, r: null, cat: 'stair', ord: '' });
  const plan = planBeamImport({ beamTypes: [has('ST1'), has('ST2'), has('ST3')] as never }, rows, 'stair');
  const of = (k: string) => plan.rows.find((r) => r.row.name === k)?.ch.map((c) => c[0]) ?? [];
  assert.deepEqual([of('ST1'), of('ST2'), of('ST3')], [[], ['w', 'd'], []]);
});

test('a heading row picked by hand on a sheet whose rows are all hidden: said, no crash', () => {
  const wb = readXlsx(zipSync({
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1" hidden="1"><c r="A1" t="inlineStr"><is><t>Description</t></is></c></row></sheetData></worksheet>'),
  }));
  const p = analyseSheet(wb, 'S', { headerRow: 1, cols: { desc: 1, qty: 2, unit: 3 } });
  assert.match(p.reason ?? '', /no rows/);
});

const S1 = scaleFromRatio(100), at = (...m: number[]) => JSON.stringify(m.map((v) => v / S1));
const figures = (ops: Op[]) => { const st = new Store(); st.apply({ s: '0000000001~T', w: 'wT', u: 'T', t: 1, o: ops } as never); return buildQtoModel(st, null); };
const roomOps: Op[] = [['pg:d1.0', 'sc', S1], ['ti:r', 'kind', 'room'], ['ti:r', 'name', 'Lobby'], ['ti:r', 'ord', 'a0'], ['ti:r', 'hw', 3], ['ti:r', 'hs', 0.1],
  ['sh:r', 'ti', 'ti:r'], ['sh:r', 'dwg', 'd1'], ['sh:r', 'pg', 0], ['sh:r', 'k', 'poly'], ['sh:r', 'p', at(0, 0, 6, 0, 6, 4, 0, 4)]];

test('a high window on a length linked to a room’s wall: off by what of it is under the height, as on the take-off itself', () => {
  const v = (h: number | null, sill: number | null) => {
    const m = figures([...roomOps, ['ti:k', 'kind', 'line'], ['ti:k', 'name', 'Panelling'], ['ti:k', 'rm', 'ti:r'], ['ti:k', 'rk', 'link'], ['ti:k', 'rcat', 'wall'], ['ti:k', 'rh', 2.7], ['ti:k', 'fcode', 'WD-01'], ...(h ? [['ti:k', 'h', h] as Op] : []),
      ['sh:k', 'ti', 'ti:k'], ['sh:k', 'dwg', 'd1'], ['sh:k', 'pg', 0], ['sh:k', 'k', 'line'], ['sh:k', 'p', at(0, 20, 10, 20)],
      ['op:1', 'sh', 'sh:k'], ['op:1', 'k', 'open'], ['op:1', 'x', 5 / S1], ['op:1', 'y', 20 / S1], ['op:1', 'w', 1], ['op:1', 'h', 1.2], ['op:1', 'ln', true], ...(sill ? [['op:1', 'sill', sill] as Op] : [])]);
    return Math.round(linkedQty(m, m.fin.partsByRoom.get('ti:r')!.find((p) => p.id === 'ti:k')!, m.qty.get('ti:k')).v * 1000) / 1000;
  };
  assert.deepEqual([v(null, 2), v(2.7, 2)], [26.3, 26.3], 'from 2.00 to 2.70 of it: 0.70 m²');
  assert.deepEqual([v(null, 0.9), v(2.7, 0.9), v(null, null), v(2.7, 3)], [25.8, 25.8, 25.8, 27], 'whole; on the floor; above the height');
});

test('Repeat ×N of a skirting or wall finish drawn away from the room counts', () => {
  const v = (cat: string, n: number | null) => {
    const m = figures([...roomOps, ['ti:a', 'kind', 'line'], ['ti:a', 'name', 'Extra'], ['ti:a', 'rm', 'ti:r'], ['ti:a', 'rk', 'add'], ['ti:a', 'rcat', cat], ['ti:a', 'fcode', 'X-01'], ['ti:a', 'h', cat === 'wall' ? 2 : null],
      ['sh:a', 'ti', 'ti:a'], ['sh:a', 'dwg', 'd2'], ['pg:d2.0', 'sc', S1], ['sh:a', 'pg', 0], ['sh:a', 'k', 'line'], ['sh:a', 'p', at(50, 50, 55, 50)], ...(n ? [['sh:a', 'm', n] as Op] : [])]);
    return Math.round(m.fin.qty.get('ti:r')!.byKey.get('ti:a')!.qty * 1000) / 1000;
  };
  assert.deepEqual([v('skirting', null), v('skirting', 2), v('wall', null), v('wall', 3)], [5, 10, 10, 30]);
});
