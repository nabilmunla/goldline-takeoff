// v0.24 (item 9): the BOQ replaced, deleted and put back. Links hang on line ids: a matched line keeps its id, a line that is not in
// the new BOQ is marked deleted, and wakes up with its links when it comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { Store } from '../src/engine/store';
import { ProjectSession } from '../src/engine/session';
import { createProject, projectsRoot, readProjectStore } from '../src/engine/projects';
import { buildModel, type BoqNode } from '../src/engine/boq';
import { analyseFile, planToOps, tidyFileTitles, type FilePlan, type SrcRow } from '../src/engine/boqimport';
import { readXlsx } from '../src/engine/xlsx';
import { createHub, hasBoq, hubFolder, pullOps, pushAdditionalOps } from '../src/engine/hub';
import { boqIsEmpty, commitBoq, deleteBoqOps, importBoq, lostLinks, planReplace, prevBoq, prevBoqOp, putBackOps, replaceOps, undoImport, type ReplacePlan } from '../src/engine/boqwrite';
import { backupDirOf, readBackup, writeManualBackup } from '../src/engine/backups';
import { buildQtoModel } from '../src/engine/qto/model';
import type { FsApi, Op } from '../src/engine/types';

const require = createRequire(import.meta.url);
const nodefs: FsApi = require('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'gtboq-'));
let stamp = 0;
const add = (s: Store, o: Op[]) => s.apply({ s: 'zz' + String(++stamp).padStart(9, '0') + '~t', w: 't', u: 't', a: 't', t: Date.now(), o });
const boss = { username: 'boss', isAdmin: true }, qs = { username: 'sara', isAdmin: false };

// ---- made-up BOQs
type L = { h?: string; ref?: string; desc?: string; unit?: string; qty?: number | null; note?: boolean };
const row = (l: L, r: number): SrcRow => ({ r, kind: l.h ? 'head' : l.note ? 'note' : 'item', ref: l.ref ?? '', desc: l.h ?? l.desc ?? '', unit: l.unit ?? '', qty: l.qty ?? null, rate: null, amt: null, st: null, stx: '', ro: false, ps: false, page: '', bold: !!l.h, level: 1 });
const file = (name: string, sheets: [string, L[]][], ref = '', title = name): FilePlan => ({
  name, ref, title,
  sheets: sheets.map(([n, ls]) => ({ name: n, include: true, reason: '', headerRow: 1, cols: { ref: 0, desc: 1, qty: 2, unit: 3 }, ref: '', title: n, rows: ls.map((l, i) => row(l, i + 2)), priced: false, collected: 0, carried: null, errCells: 0, pages: { method: 'none', count: 0, est: 0, pattern: null, listed: 0 } })) as FilePlan['sheets'],
});
const WORDS = ['Porcelain tiles', 'Marble threshold', 'Gypsum partition', 'Timber door', 'Steel lintel', 'Epoxy coating', 'Rubber skirting', 'Vinyl sheet', 'Glass balustrade', 'Acoustic panel', 'Cement screed', 'Metal ceiling'];
const PLACES = ['lobby', 'corridor', 'kitchen', 'bathroom', 'bedroom', 'gym', 'plant room', 'stair', 'office', 'store', 'terrace', 'garage', 'pool deck'];
/** 300 lines in two sheets of five sections, with "Ditto" lines among them */
function lines300(): L[][] {
  const out: L[][] = [[], []];
  for (let i = 0; i < 300; i++) {
    const s = out[i < 150 ? 0 : 1];
    if (i % 30 === 0) s.push({ h: `Section ${i / 30 + 1} ${WORDS[(i / 30) % 12]}` });
    s.push(i % 25 === 24 ? { ref: 'D' + i, desc: 'Ditto', unit: 'm2', qty: i + 1 }
      : { ref: 'R' + i, desc: `${WORDS[i % 12]} type ${i} to ${PLACES[i % 13]} including fixing`, unit: ['m2', 'm', 'nr'][i % 3], qty: i + 1 });
  }
  return out;
}
const fileOf = (s: L[][], name = 'Tower BOQ.xlsx') => file(name, [['Finishes', s[0]], ['Joinery', s[1]]]);
const importInto = (hub: Store, files: FilePlan[]) => add(hub, [['project', 'fmt', 14], ['project', 'creator', 'sara'], ...planToOps(files, { withRates: false, groupByFile: true, by: 'Boss' }, { afterOrd: null, beforeOrd: null }).ops, ['project', 'rev', 100]]);
const items = (s: Store) => [...buildModel(s).byId.values()].filter((n) => n.type === 'item');
const byDesc = (s: Store, d: string) => { const x = items(s).filter((n) => n.desc.startsWith(d)); assert.equal(x.length, 1, d); return x[0]; };
/** the BOQ as one reads it: headings and lines in order, without ids */
const read = (s: Store) => { const out: string[] = []; const walk = (l: BoqNode[], d: number) => { for (const n of l) { if (n.type === 'group') { out.push('#'.repeat(d + 1) + ' ' + n.desc + (n.qa ? ' (qa)' : '')); walk(n.children, d + 1); } else out.push([n.ref, n.desc, n.unit, n.qty].join('|')); } }; walk(buildModel(s).roots, 0); return out; };
/** a take-off with a square of `side` linked to each of these lines */
function takeoff(hub: Store, links: [string, string, number][]): Store {
  const q = new Store();
  add(q, pullOps(hub, q));
  add(q, linkOps(links));
  return q;
}
const linkOps = (links: [string, string, number][]): Op[] => [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1], ...links.flatMap(([n, line, side]): Op[] => [
  [`ti:${n}`, 'name', n], [`ti:${n}`, 'kind', 'area'], [`sh:${n}`, 'ti', `ti:${n}`], [`sh:${n}`, 'dwg', 'd1'], [`sh:${n}`, 'pg', 0], [`sh:${n}`, 'k', 'poly'],
  [`sh:${n}`, 'p', JSON.stringify([0, 0, side, 0, side, side, 0, side])], [`lk:${n}`, 'ti', `ti:${n}`], [`lk:${n}`, 'to', 'b:' + line], [`lk:${n}`, 'q', 'area']])];
const measured = (q: Store, line: string) => buildQtoModel(q, null).boqQty.get(line)?.total ?? null;
/** a hub as the app has it open */
const door = (hub: Store, readOnly = false) => ({ store: hub, meta: {} as never, readOnly, commit: (o: Op[]) => { if (readOnly) return null; add(hub, o); return {} as never; } });

test('300 lines: 9 new, 4 gone, 6 changed, 2 with another unit: links on the same ids, the lists are right, the order is the file\'s', () => {
  const v1 = lines300(), hub = new Store();
  importInto(hub, [fileOf(v1)]);
  assert.equal(items(hub).length, 300);
  const before = new Map(items(hub).map((n) => [n.desc + n.ref, n.id]));
  const id = (i: number) => byDesc(hub, `${WORDS[i % 12]} type ${i} `).id;
  // a quantity typed over the BOQ's; links on lines that stay, go, change and get another unit
  add(hub, [[id(50), 'qty', 999]]);
  const gone = [3, 77, 160, 290], unit = [10, 200];
  const goneIds = gone.map(id), unitIds = unit.map(id);
  const q1 = takeoff(hub, [['Stays', id(0), 10], ['Goes A', goneIds[0], 5], ['Goes B', goneIds[1], 5], ['Unit', unitIds[0], 4], ['Reworded', id(20), 3]]);
  const q2 = takeoff(hub, [['Goes C', goneIds[0], 2], ['Goes D', goneIds[2], 2]]);

  const v2 = lines300().map((s) => s.filter((l) => !gone.some((g) => l.ref === 'R' + g)));
  const at = (ref: string) => { for (const s of v2) for (const l of s) if (l.ref === ref) return l; throw new Error(ref); };
  at('R20').desc = at('R20').desc!.replace('including fixing', 'including fixing complete'); at('R21').desc += ' and cleaning';
  at('R50').qty = 1234; at('R51').qty = 5; at('R110').qty = 6; at('R111').ref = 'R111a';
  at('R10').unit = 'm2'; at('R200').unit = 'm2';
  v2[0].splice(12, 0, ...[1, 2, 3, 4, 5].map((k) => ({ ref: 'N' + k, desc: `Brand new item ${k} of the consultant`, unit: 'm2', qty: k })));
  v2[1].push(...[6, 7, 8].map((k) => ({ ref: 'N' + k, desc: `Brand new item ${k} of the consultant`, unit: 'nr', qty: k })), { h: 'Section 11 Signage' }, { ref: 'N9', desc: 'Way finding signs', unit: 'nr', qty: 9 });

  const plan = planReplace(hub, [{ id: 'q1', name: 'Arch', store: q1 }, { id: 'q2', name: 'Extra', store: q2 }, { id: 'q3', name: 'Away', store: null }], [fileOf(v2, 'Tower BOQ rev 1.xlsx')]);
  assert.deepEqual([plan.added.length, plan.gone.length, plan.goneLinked.length, plan.kept.length, plan.unread, plan.otherBills.length], [9, 4, 3, 288, 1, 0]);
  assert.deepEqual(plan.changed.map((x) => [x.node.ref, x.diff.join(' ')]), [['R10', 'unit'], ['R200', 'unit'], ['R20', 'desc'], ['R21', 'desc'], ['R50', 'qty'], ['R51', 'qty'], ['R110', 'qty'], ['R111', 'ref']], 'another unit first, then in the BOQ\'s order');
  assert.deepEqual(plan.changed[0].links, [{ takeoff: 'q1', name: 'Arch', items: ['Unit'] }]);
  assert.deepEqual(plan.goneLinked.map((g) => [g.node.ref, g.links.map((l) => `${l.name}: ${l.items}`)]), [['R3', ['Arch: Goes A', 'Extra: Goes C']], ['R77', ['Arch: Goes B']], ['R160', ['Extra: Goes D']]]);

  const ops = replaceOps(hub, plan, 'Boss');
  // (every row is written whole, B4; few get another place)
  const moved = ops.filter(([e, f, v]) => f === 'ord' && hub.get(e, 'ord') !== v).length;
  commitBoq(door(hub), boss, ops, 'Replaced');
  // it reads like the new file, in its order
  const fresh = new Store(); importInto(fresh, [fileOf(v2)]);
  const typed = read(fresh).map((l) => (l.startsWith('R50|') ? l.replace(/\|1234$/, '|999') : l));
  assert.deepEqual(read(hub), typed, 'the same as an import into an empty BOQ, but for the quantity typed over');
  assert.equal(hub.get(id(50), 'q0'), 1234);
  for (const n of items(hub)) { const was = before.get(n.desc + n.ref); if (was) assert.equal(n.id, was, n.desc); }
  assert.equal(new Set([...before.values()].filter((x) => items(hub).some((n) => n.id === x))).size, 296, 'every line that is in both has its id');
  // few places are written: what is where it belongs is left alone
  assert.ok(moved < 20, String(moved));

  // the take-offs follow: links on the same ids; those of lines that went are listed and count nowhere
  add(q1, pullOps(hub, q1)); add(q2, pullOps(hub, q2));
  assert.equal(measured(q1, id(0)), 100);
  assert.equal(measured(q1, unitIds[0]), 16);
  const m1 = buildQtoModel(q1, null);
  assert.deepEqual(lostLinks(m1, q1).map((l) => [l.link, l.item, l.name, l.text]), [['lk:Goes A', 'ti:Goes A', 'Goes A', `R3 · ${WORDS[3]} type 3 to ${PLACES[3]} including fixing`], ['lk:Goes B', 'ti:Goes B', 'Goes B', `R77 · ${WORDS[5]} type 77 to ${PLACES[12]} including fixing`]]);

  // the same files again: nothing to change; the gone ones come back with the first issue, links and all
  const again = planReplace(hub, [], [fileOf(v2)]);
  assert.deepEqual([again.added.length, again.gone.length, again.changed.length], [0, 0, 0]);
  const first = planReplace(hub, [], [fileOf(v1)]);
  assert.deepEqual([first.added.length, first.gone.length, first.kept.concat(first.changed).filter((x) => x.back).length], [0, 9, 4]);
  commitBoq(door(hub), boss, replaceOps(hub, first, 'Boss'), 'Replaced');
  add(q1, pullOps(hub, q1));
  assert.deepEqual(lostLinks(buildQtoModel(q1, null), q1), []);
  assert.equal(measured(q1, goneIds[0]), 25);
});

test('deleted, then the same file imported: every link awake; put back: as before', async () => {
  const dir = tmp(), hub = new Store();
  importInto(hub, [fileOf(lines300())]);
  const q = takeoff(hub, items(hub).filter((_n, i) => i % 7 === 0).map((n, i) => ['T' + i, n.id, i + 1]));
  // an additional item of the take-off, in the first bill
  const bill = buildModel(hub).roots[0].id;
  add(q, [['dm:x', 'desc', 'Extra niche'], ['dm:x', 'unit', 'nr'], ['dm:x', 'add', true], ['dm:x', 'bill', bill]]);
  add(hub, pushAdditionalOps(hub, { id: 'q', store: q }));
  const figures = () => { const m = buildQtoModel(q, null); return JSON.stringify([...m.boqQty].map(([k, v]) => [k, v.total]).sort()); };
  add(q, pullOps(hub, q));
  const was = read(hub), qty = figures(), ids = items(hub).map((n) => n.id).sort();
  const bk = await writeManualBackup({ fs: nodefs as any, root: dir, kind: 'qto', projectDir: dir, folder: 'BOQ-x', projectId: 'x', projectName: 'BOQ', store: hub, by: 'boss', host: 'PC', app: 't' });
  const name = bk.file.split(/[\\/]/).pop()!;

  commitBoq(door(hub), boss, [...deleteBoqOps(hub), prevBoqOp({ file: name, t: 5, by: 'boss', what: 'deleted' })], 'Deleted');
  assert.deepEqual(read(hub), ['# Additional items (QS) (qa)', '|Extra niche|nr|'], 'only the additional item is left, and in sight');
  assert.ok(boqIsEmpty(buildModel(hub)));
  assert.ok(hasBoq(hub), 'not open to the take-off\'s maker again');
  assert.throws(() => commitBoq(door(hub), qs, [['l', 'type', 'item']], 'x'), /Only an administrator/);
  add(q, pullOps(hub, q));
  assert.equal(lostLinks(buildQtoModel(q, null), q).length, 43);
  assert.deepEqual(deleteBoqOps(hub), [], 'nothing left to delete');

  const plan = planReplace(hub, [{ id: 'q', name: 'Q', store: q }], [fileOf(lines300(), 'The same under another name.xlsx')], undefined, { add: true });
  assert.deepEqual([plan.added.length, plan.kept.length, plan.kept.every((x) => x.back), plan.gone.length], [0, 300, true, 0]);
  commitBoq(door(hub), boss, replaceOps(hub, plan, 'Boss'), 'Imported');
  add(hub, pushAdditionalOps(hub, { id: 'q', store: q }));
  add(q, pullOps(hub, q));
  assert.deepEqual(items(hub).map((n) => n.id).sort(), ids);
  assert.deepEqual(read(hub), was);
  assert.equal(figures(), qty);

  // deleted again, and put back from the backup
  commitBoq(door(hub), boss, [...deleteBoqOps(hub), prevBoqOp({ file: name, t: 5, by: 'boss', what: 'deleted' })], 'Deleted');
  add(q, pullOps(hub, q));
  assert.equal(prevBoq(hub)!.file, name);
  const back = await readBackup(nodefs as any, nodefs.join(backupDirOf(nodefs, dir, 'qto', 'BOQ-x', 'x'), name));
  commitBoq(door(hub), boss, putBackOps(hub, back), 'Put back');
  add(hub, pushAdditionalOps(hub, { id: 'q', store: q }));
  add(q, pullOps(hub, q));
  assert.deepEqual(read(hub), was);
  assert.equal(figures(), qty);
  assert.deepEqual(putBackOps(hub, back), [], 'it is like that already');
});

test('put back after a replacement: the new lines go, the old ones are as they were; and back again', async () => {
  const dir = tmp(), hub = new Store();
  importInto(hub, [fileOf(lines300())]);
  const backup = async () => readBackup(nodefs as any, (await writeManualBackup({ fs: nodefs as any, root: dir, kind: 'qto', projectDir: dir, folder: 'BOQ-x', projectId: 'x', projectName: 'BOQ', store: hub, by: 'boss', host: 'PC', app: 't' })).file);
  const a = await backup(), was = read(hub);
  const other = file('Another job.xlsx', [['External works', [{ h: 'Paving' }, { ref: 'A', desc: 'Interlock paving to walkways', unit: 'm2', qty: 40 }, { ref: 'B', desc: 'Kerb stones', unit: 'm', qty: 12 }]]]);
  const plan = planReplace(hub, [], [other]);
  assert.deepEqual([plan.added.length, plan.gone.length, plan.otherBills.length], [2, 300, 2], 'the wrong file: everything goes, said before it does');
  commitBoq(door(hub), boss, replaceOps(hub, plan, 'Boss'), 'Replaced');
  assert.deepEqual(read(hub), ['# External works', '## Paving', 'A|Interlock paving to walkways|m2|40', 'B|Kerb stones|m|12']);
  const b = await backup(), now = read(hub);
  commitBoq(door(hub), boss, putBackOps(hub, a), 'Put back');
  assert.deepEqual(read(hub), was);
  commitBoq(door(hub), boss, putBackOps(hub, b), 'Put back');
  assert.deepEqual(read(hub), now);
});

test('one bill\'s new issue: the other bills are named, and stay or go as asked; a new bill goes beside those of its file', () => {
  const one = (k: number, more: L[] = []): L[] => [{ h: 'Works ' + k }, ...[1, 2, 3, 4].map((i) => ({ ref: String(i), desc: `Item ${i} of the works of part ${k}`, unit: 'm2', qty: i })), ...more];
  const f = (n: number, sheets: [string, L[]][]) => file(`Bill 0${n} - Part.xlsx`, sheets, `Bill 0${n}`, `Part ${n}`);
  const make = () => { const hub = new Store(); importInto(hub, [f(1, [['A', one(1)], ['B', one(2)]]), f(2, [['A', one(3)], ['B', one(4)]]), f(3, [['A', one(5)]])]); return hub; };
  const files = [f(2, [['A', one(3, [{ ref: '5', desc: 'Something added here', unit: 'm', qty: 5 }])], ['New', one(9)], ['B', one(4)]])];
  const hub = make(), ids = new Map(items(hub).map((n) => [n.desc, n.id]));
  let plan = planReplace(hub, [], files, undefined, { keepOther: true });
  assert.deepEqual([plan.otherBills.map((x) => x.items), plan.left.length, plan.gone.length, plan.added.length], [[4, 4, 4], 12, 0, 5]);
  add(hub, replaceOps(hub, plan, 'Boss'));
  assert.deepEqual(read(hub).filter((x) => x.startsWith('#')), ['# Part 1', '## A', '### Works 1', '## B', '### Works 2', '# Part 2', '## A', '### Works 3', '## New', '### Works 9', '## B', '### Works 4', '# Part 3', '## Works 5']);
  for (const n of items(hub)) if (ids.has(n.desc)) assert.equal(n.id, ids.get(n.desc));
  const hub2 = make();
  plan = planReplace(hub2, [], files);
  assert.deepEqual([plan.otherBills.length, plan.left.length, plan.gone.length], [3, 0, 12]);
  add(hub2, replaceOps(hub2, plan, 'Boss'));
  assert.deepEqual(read(hub2).filter((x) => x.startsWith('#')), ['# Part 2', '## A', '### Works 3', '## New', '### Works 9', '## B', '### Works 4']);
});

test('a heading moved, renamed, added: the lines go under it with their ids; an additional item stays at the end of its bill', () => {
  const t = (k: string): L => ({ ref: k, desc: `Line ${k} with words of its own ${k}${k}`, unit: 'm2', qty: 1 });
  const hub = new Store();
  importInto(hub, [file('X.xlsx', [['Bill', [{ h: 'Ground floor' }, t('a'), t('b'), { h: 'First floor' }, t('c'), t('d')]]])]);
  const bill = buildModel(hub).roots[0].id, id = (k: string) => byDesc(hub, 'Line ' + k).id, was = 'abcd'.split('').map(id);
  const q = new Store(); add(q, [['dm:x', 'desc', 'Extra'], ['dm:x', 'unit', 'nr'], ['dm:x', 'add', true], ['dm:x', 'bill', bill]]);
  add(hub, pushAdditionalOps(hub, { id: 'q', store: q }));
  const v2 = [file('X2.xlsx', [['Bill', [{ h: 'First floor' }, t('d'), t('c'), { h: 'Ground level' }, t('a'), t('b'), { h: 'Roof' }, t('e')]]])];
  add(hub, replaceOps(hub, planReplace(hub, [], v2), 'Boss'));
  assert.deepEqual(read(hub), ['# Bill', '## First floor', ...['d', 'c'].map((k) => `${k}|${t(k).desc}|m2|1`), '## Ground level', ...['a', 'b'].map((k) => `${k}|${t(k).desc}|m2|1`), '## Roof', `e|${t('e').desc}|m2|1`, '## Additional items (QS) (qa)', '|Extra|nr|']);
  // (two lines that changed places: one of them is a new line for the matching, the other keeps its id)
  assert.ok('abcd'.split('').map(id).filter((x) => was.includes(x)).length >= 3);
});

test('the first import is one change, so the take-off\'s maker gets it in whole; he can undo that import and no more', () => {
  const hub = new Store(); add(hub, [['project', 'fmt', 14], ['project', 'creator', 'sara']]);
  const s = door(hub); let n = 0;
  const session = { ...s, commit: (o: Op[]) => { n++; hub.apply({ s: 'zz' + String(++stamp).padStart(9, '0') + '~t', w: 't', u: 'sara', a: 'sara', t: Date.now(), o }); return {} as never; } };
  assert.throws(() => importBoq(session, { username: 'omar', isAdmin: false }, [fileOf(lines300())], { by: 'x', groupByFile: true }), /Only an administrator/);
  // (more rows than went into one part before)
  const big = file('Big.xlsx', [['Bill', Array.from({ length: 4000 }, (_x, i) => ({ ref: String(i), desc: 'Line number ' + i, unit: 'm2', qty: i }))]]);
  const done = importBoq(session, qs, [big], { by: 'Sara', groupByFile: true });
  assert.deepEqual([n, done.counts.items, done.back, items(hub).length], [1, 4000, 0, 4000]);
  assert.throws(() => importBoq(session, qs, [big], { by: 'Sara', groupByFile: true }), /Only an administrator/);
  undoImport(session, qs, done);
  assert.deepEqual([items(hub).length, hasBoq(hub)], [0, false]);
  // the right file this time; undone after somebody else changed the BOQ: no
  const again = importBoq(session, qs, [fileOf(lines300())], { by: 'Sara', groupByFile: true });
  assert.throws(() => undoImport(session, { username: 'omar', isAdmin: false }, again), /Only an administrator/);
  commitBoq(door(hub), boss, [[items(hub)[0].id, 'desc', 'x']], 'x');
  assert.throws(() => undoImport(session, qs, again), /changed after this import/);
  // a line that came back with an import is deleted again by its undo
  commitBoq(door(hub), boss, deleteBoqOps(hub), 'x');
  const woke = importBoq(door(hub), boss, [fileOf(lines300())], { by: 'Boss', groupByFile: true });
  assert.ok(woke.back >= 299);
  undoImport(door(hub), boss, woke);
  assert.equal(items(hub).length, 0);
});

test('somebody changed the BOQ while the list was on screen: nothing is written', () => {
  const hub = new Store(); importInto(hub, [fileOf(lines300())]);
  const plan = planReplace(hub, [], [fileOf(lines300())]);
  commitBoq(door(hub), boss, [[items(hub)[0].id, 'desc', 'Changed']], 'x');
  assert.throws(() => replaceOps(hub, plan, 'Boss'), /changed meanwhile/);
});

test('two take-offs open on two PCs, one offline: both follow; a surveyor can\'t, and nothing is written', async () => {
  const data = tmp(), pdir = projectsRoot(nodefs, data);
  await nodefs.mkdirp(pdir);
  await createHub(nodefs, pdir, { hubId: 'h', name: 'Tower', user: 'Boss', account: 'boss' });
  const state = { down: false };
  const flaky = { ...(nodefs as any) } as FsApi;
  for (const k of ['list', 'readText', 'readFrom', 'append', 'writeAtomic', 'exists', 'mkdirp', 'remove'] as const) (flaky as any)[k] = async (...a: any[]) => { if (state.down) throw new Error('network path not found'); return (nodefs as any)[k](...a); };
  const open = async (dir: string, who: string, fs = nodefs) => { const s = new ProjectSession({ fs, localFs: nodefs, projectDir: dir, localDir: tmp(), user: who, account: who, host: 'PC-' + who, pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000 }); await s.open(); return s; };
  const hubDir = nodefs.join(pdir, hubFolder('h'));
  const one = await createProject(nodefs, data, 'One', 'Boss', 'PC', [['project', 'hub', 'h']], 'boss'), two = await createProject(nodefs, data, 'Two', 'Sara', 'PC', [['project', 'hub', 'h']], 'sara');
  const hubA = await open(hubDir, 'boss'), hubB = await open(hubDir, 'sara', flaky), a = await open(one.dir, 'boss'), b = await open(two.dir, 'sara', flaky);
  const settle = async () => { for (let i = 0; i < 200 && [hubA, a, ...(state.down ? [] : [hubB, b])].some((s) => s.pendingCount); i++) await new Promise((r) => setTimeout(r, 20)); for (let k = 0; k < 2; k++) for (const s of [hubA, hubB, a, b]) await s.tick(); };
  const follow = () => { for (const [h, s] of [[hubA, a], [hubB, b]] as const) { const o = pullOps(h.store, s.store); if (o.length) s.commit(o, 'BOQ copy updated', { recordUndo: false }); } };

  const v1 = lines300();
  const imp = (hub: ProjectSession, files: FilePlan[], o = {}) => replaceOps(hub.store, planReplace(hub.store, [], files, undefined, o), 'x');
  commitBoq(hubA, boss, imp(hubA, [fileOf(v1)], { add: true }), 'Imported BOQ');
  await settle(); follow(); await settle();
  const id = byDesc(hubB.store, `${WORDS[3]} type 3 `).id, stays = byDesc(hubB.store, `${WORDS[5]} type 5 `).id;
  a.commit(linkOps([['A', id, 2], ['A2', stays, 3]]), 'x'); b.commit(linkOps([['B', id, 4], ['B2', stays, 5]]), 'x');
  await settle();

  // the surveyor: refused before anything is written, on his PC's hub too
  const sent = hubB.pendingCount, print = hubB.store.fingerprint();
  assert.throws(() => commitBoq(hubB, qs, deleteBoqOps(hubB.store), 'x'), /Only an administrator/);
  assert.throws(() => commitBoq(hubB, qs, imp(hubB, [fileOf(v1)]), 'x'), /Only an administrator/);
  assert.deepEqual([hubB.pendingCount, hubB.store.fingerprint()], [sent, print]);

  // the BOQ is replaced while the surveyor's PC is offline and he measures on
  state.down = true;
  b.commit([['ti:B', 'name', 'Measured offline']], 'x');
  const v2 = lines300().map((s) => s.filter((l) => l.ref !== 'R3'));
  commitBoq(hubA, boss, imp(hubA, [fileOf(v2)]), 'Replaced');
  await settle(); follow();
  assert.equal(lostLinks(buildQtoModel(a.store, null), a.store).length, 1);
  assert.equal(lostLinks(buildQtoModel(b.store, null), b.store).length, 0, 'he has not heard of it');
  state.down = false;
  for (let i = 0; i < 300 && b.pendingCount; i++) await new Promise((r) => setTimeout(r, 20));
  await settle(); follow(); await settle();
  for (const s of [a, b]) {
    const m = buildQtoModel(s.store, null);
    assert.deepEqual(lostLinks(m, s.store).map((l) => l.line), [id]);
    assert.equal(m.boqById.size, buildModel(hubA.store).byId.size);
  }
  assert.equal(measured(b.store, stays), 25);
  assert.equal(b.store.get('ti:B', 'name'), 'Measured offline');
  // an older view of the hub never undoes it: a third PC with the hub as it was before
  const late = new Store(); add(late, [['project', 'fmt', 14], ['project', 'rev', 1]]);
  assert.deepEqual(pullOps(late, a.store), []);

  // and with the first issue back, all of it is
  commitBoq(hubA, boss, imp(hubA, [fileOf(v1)]), 'Replaced');
  await settle(); follow(); await settle();
  for (const [s, v] of [[a, 4], [b, 16]] as const) { assert.equal(measured(s.store, id), v); assert.deepEqual(lostLinks(buildQtoModel(s.store, null), s.store), []); }
  for (const s of [hubA, hubB, a, b]) await s.close();
  assert.equal(items(await readProjectStore(nodefs, hubDir)).length, 300);
});

// ---- the real ones (local only)
// (real BOQs, on this PC only: a folder each, the one of the most files and the next; never named here)
const SAMPLES = process.env.GT_BOQ_SAMPLES ?? '';
const [BOQ_A, BOQ_B] = SAMPLES && existsSync(SAMPLES) ? readdirSync(SAMPLES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ d: d.name, n: readdirSync(join(SAMPLES, d.name)).length })).sort((a, b) => b.n - a.n).map((x) => x.d) : [];
test('a real BOQ of many files: a made-up second issue, then another project\'s BOQ, then back', { skip: !BOQ_B && 'samples not present' }, () => {
  const load = (d: string) => { const f = readdirSync(join(SAMPLES, d)).filter((n) => n.endsWith('.xlsx') && !n.startsWith('~')).sort().map((n) => analyseFile(n, readXlsx(new Uint8Array(readFileSync(join(SAMPLES, d, n)))))); tidyFileTitles(f); return f; };
  const hub = new Store(); importInto(hub, load(BOQ_A));
  const all = items(hub), was = read(hub);
  assert.ok(all.length > 500, String(all.length));
  const t0 = Date.now();
  // the same again
  let plan = planReplace(hub, [], load(BOQ_A));
  const counts = (p: ReplacePlan) => ({ added: p.added.length, gone: p.gone.length, changed: p.changed.length, back: p.kept.concat(p.changed).filter((x) => x.back).length, other: p.otherBills.length });
  assert.deepEqual(counts(plan), { added: 0, gone: 0, changed: 0, back: 0, other: 0 });
  assert.ok(replaceOps(hub, plan, 'x').every(([e, f, v]) => f === 'src' || e.startsWith('imp:') || e === 'project' || (hub.get(e, f) ?? null) === v), 'nothing but where the lines are from');
  // a second issue: in every sheet one line out, one unit, one quantity, one line in
  const v2 = load(BOQ_A);
  let sheets = 0;
  for (const f of v2) for (const s of f.sheets) {
    if (!s.include || !s.cols) continue;
    const it = s.rows.filter((r) => r.kind === 'item' && r.desc.length > 25 && r.unit && s.rows.filter((x) => x.desc === r.desc).length === 1);
    if (it.length < 12) continue;
    sheets++;
    it[2].unit = it[2].unit === 'zz' ? 'yy' : 'zz'; it[5].qty = (it[5].qty ?? 0) + 7;
    s.rows.splice(s.rows.indexOf(it[8]), 1, { ...it[8], desc: `Entirely different matter ${sheets} xylophone`, r: it[8].r });
  }
  plan = planReplace(hub, [], v2);
  assert.deepEqual([plan.changed.filter((x) => x.diff[0] === 'unit').length, plan.changed.filter((x) => x.diff.includes('qty')).length, plan.added.length, plan.gone.length], [sheets, sheets, sheets, sheets]);
  add(hub, replaceOps(hub, plan, 'x'));
  assert.equal(items(hub).length, all.length);
  // the wrong BOQ, then the first one again: every line under its own id
  plan = planReplace(hub, [], load(BOQ_B));
  assert.ok(plan.added.length > 100 && plan.kept.length + plan.changed.length < plan.added.length / 5, JSON.stringify(counts(plan)));
  add(hub, [...replaceOps(hub, plan, 'x'), ['project', 'rev', 101]]);
  plan = planReplace(hub, [], load(BOQ_A));
  add(hub, replaceOps(hub, plan, 'x'));
  assert.deepEqual(read(hub), was);
  const ids = new Set(items(hub).map((n) => n.id));
  console.log(`# real BOQ: ${all.length} items, ${sheets} sheets changed, ${all.filter((n) => !ids.has(n.id)).length} ids lost, ${Date.now() - t0} ms`);
  assert.equal(all.filter((n) => !ids.has(n.id)).length, 0);
});

test('fuzz: whatever the two issues are, the BOQ reads like the new one, no line is in two lists, and back is back', () => {
  let r = 7;
  const rnd = (n: number) => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r % n; };
  const desc = () => (rnd(6) === 0 ? 'Ditto' : `${WORDS[rnd(12)]} to ${PLACES[rnd(13)]} ${rnd(3) ? 'as drawing' : 'including fixing ' + rnd(20)}`);
  const fresh = (): L => (rnd(9) === 0 ? { desc: 'Note: ' + desc(), note: true } : { ref: 'ABCDEFGH'[rnd(8)], desc: desc(), unit: ['m2', 'm', 'nr'][rnd(3)], qty: rnd(50) });
  const sheet = (): L[] => Array.from({ length: 1 + rnd(5) }, () => [{ h: `${['Floor', 'Wall', 'Roof'][rnd(3)]} works ${rnd(4)}` }, ...Array.from({ length: rnd(8) }, fresh)]).flat();
  const change = (ls: L[]): L[] => ls.flatMap((l) => {
    const k = rnd(14);
    if (k === 0) return [];
    if (k === 1) return [l, fresh()];
    if (k === 2 && !l.h) return [{ ...l, qty: rnd(99) }];
    if (k === 3 && !l.h) return [{ ...l, unit: 'nr' }];
    if (k === 4) return l.h ? [{ h: l.h + ' (cont.)x' }] : [{ ...l, desc: l.desc + ' complete' }];
    if (k === 5) return [{ h: 'Another heading ' + rnd(5) }, l];
    return [l];
  });
  type Book = { n: number; sheets: [string, L[]][] }[];
  const files = (b: Book) => b.map((x) => file(`Bill 0${x.n}.xlsx`, x.sheets, `Bill 0${x.n}`, 'Part ' + x.n));
  for (let round = 0; round < 150; round++) {
    const v1: Book = Array.from({ length: 1 + rnd(3) }, (_x, i) => ({ n: i + 1, sheets: Array.from({ length: 1 + rnd(3) }, (_y, k) => ['Sheet ' + 'ABC'[k], sheet()] as [string, L[]]) }));
    let v2: Book = v1.map((b) => ({ n: b.n, sheets: b.sheets.filter(() => rnd(8) > 0).map(([n, l]) => [n, change(l)] as [string, L[]]) })).filter((b) => b.sheets.length);
    if (!v2.length) v2 = v1;
    const hub = new Store(); importInto(hub, files(v1));
    const was = items(hub), rows1 = read(hub).filter((x) => !x.startsWith('#')).sort();
    const go = (v: Book) => {
      const plan = planReplace(hub, [], files(v));
      const now = new Set([...buildModel(hub).byId.values()].filter((n) => n.type !== 'group').map((n) => n.id));
      const listed = [...plan.kept, ...plan.changed].filter((x) => !x.back).map((x) => x.node.id).concat(plan.gone.map((n) => n.id));
      assert.deepEqual([...listed].sort(), [...now].sort(), 'every line in exactly one list, round ' + round);
      const inFiles = files(v).reduce((a, f) => a + f.sheets.reduce((b, s) => b + s.rows.filter((x) => x.kind !== 'head').length, 0), 0);
      assert.equal(plan.kept.length + plan.changed.length + plan.added.length, inFiles);
      add(hub, replaceOps(hub, plan, 'x'));
    };
    const lines = (s: Store) => read(s).filter((x) => !x.startsWith('#'));
    go(v2);
    const f2 = new Store(); importInto(f2, files(v2));
    // (bills keep their places and names; inside them everything is in the file's order)
    assert.deepEqual(lines(hub).sort(), lines(f2).sort(), 'round ' + round);
    if (v2.length === v1.length && v2.every((b, i) => b.sheets.length === v1[i].sheets.length)) assert.deepEqual(read(hub).map((x) => x.replace(/^#+/, '#')), read(f2).map((x) => x.replace(/^#+/, '#')), 'in order, round ' + round);
    go(v1);
    assert.deepEqual(lines(hub).sort(), rows1, 'back, round ' + round);
    assert.equal(items(hub).length, was.length);
    assert.equal([...buildModel(hub).byId.values()].filter((n) => n.type === 'group' && !n.children.length && n.depth > 0).length, [...buildModel((() => { const s = new Store(); importInto(s, files(v1)); return s; })()).byId.values()].filter((n) => n.type === 'group' && !n.children.length && n.depth > 0).length, 'no empty heading is left over');
  }
});
