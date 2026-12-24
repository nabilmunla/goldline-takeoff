// v0.24, review 4.7b (B3, B4) and 4.7a (A5): what a new BOQ file does to lines an older version left behind, and two
// administrators changing the BOQ at once or offline. Every test failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Store } from '../src/engine/store';
import { buildModel, UNFILED, type BoqNode } from '../src/engine/boq';
import { planToOps, type FilePlan, type SrcRow } from '../src/engine/boqimport';
import { importBoq, planReplace, prevBoqOp, putBackOps, replaceOps, commitBoq, deleteBoqOps, undoImport, wholeOps } from '../src/engine/boqwrite';
import { combinedTargets, HUB_ROLLBACK_SKIP, legacySeedOps, pullOps, pushAdditionalOps } from '../src/engine/hub';
import { arrivingChanges, arrivingText, crossedChanges, crossedText, keepOps, lineIn, putBackLostOps, removeOps } from '../src/engine/boqcross';
import { batchesOf, changeStamp } from '../src/engine/codec';
import { Clock, encodeStamp } from '../src/engine/hlc';
import { makeBackup, rollbackOps, storeFromBackup, type BackupFile } from '../src/engine/backups';
import { mirrorOps } from '../src/engine/qto/bridge';
import { buildQtoModel } from '../src/engine/qto/model';
import type { Batch, Op } from '../src/engine/types';

const boss = { username: 'boss', isAdmin: true };
type L = { h?: string; ref?: string; desc?: string; unit?: string; qty?: number | null; note?: boolean; page?: string };
const row = (l: L, r: number): SrcRow => ({ r, kind: l.h ? 'head' : l.note ? 'note' : 'item', ref: l.ref ?? '', desc: l.h ?? l.desc ?? '', unit: l.unit ?? '', qty: l.qty ?? null, rate: null, amt: null, st: null, stx: '', ro: false, ps: false, page: l.page ?? '', bold: !!l.h, level: 1 }) as unknown as SrcRow;
const file = (name: string, sheets: [string, L[]][]): FilePlan => ({ name, ref: '', title: name, sheets: sheets.map(([n, ls]) => ({ name: n, include: true, reason: '', headerRow: 1, cols: { ref: 0, desc: 1, qty: 2, unit: 3 }, ref: '', title: n, rows: ls.map((l, i) => row(l, i + 2)), priced: false, collected: 0, carried: null, errCells: 0, pages: { method: 'none' } })) }) as unknown as FilePlan;
const built = (files: FilePlan[]) => planToOps(files, { withRates: false, groupByFile: true, by: 'x' }, { afterOrd: null, beforeOrd: null });
/** the BOQ as one reads it: headings and lines in order, without ids */
const read = (s: Store, model: typeof buildModel = buildModel) => {
  const out: string[] = [];
  const walk = (l: BoqNode[]) => { for (const n of l) { if (n.type === 'group') { out.push('#'.repeat(n.depth + 1) + ' ' + n.desc + (n.qa ? ' (qa)' : '')); walk(n.children); } else out.push([n.ref, n.desc, n.unit, n.qty].join('|')); } };
  walk(model(s).roots);
  return out;
};
const line = (s: Store, desc: string) => { const x = [...buildModel(s).byId.values()].filter((n) => n.desc === desc); assert.equal(x.length, 1, desc); return x[0]; };

/** a PC with the hub open, with a clock of its own (`off`: ms wrong): what it writes is kept in `log` for the others to read, in any
 *  order and by pieces (`max`: how long a journal line may get), and is stamped and cut by the app's own code */
let clock = 1e12;
/** what the BOQ window notes with every change of the whole BOQ */
const noted = (what: 'replaced' | 'deleted' | 'put back') => prevBoqOp({ file: 'm-1.json.gz', t: 1, by: 'x', what });
class Pc {
  store = new Store();
  log: Batch[] = [];
  got: Batch[] = [];
  meta = {} as never;
  readOnly = false;
  off = 0;
  max = 2 * 1024 * 1024;
  clock: Clock;
  constructor(readonly name: string) { this.clock = new Clock(`${name}@pc~${name}`, () => clock + this.off); }
  /** `old`: as 0.23.2 writes a big change, every line with a stamp of its own */
  commit(o: Op[], label?: string, _o?: unknown, old = false) {
    clock += 1000;
    const m = new Map(o.map((x) => [x[0] + '\u0000' + x[1], x])), head = { s: this.clock.tick(), w: this.clock.writer, u: this.name, a: this.name, t: clock, m: label };
    const l = batchesOf([...m.values()], head, this.max).map((b, i) => (old ? { ...b, s: i ? this.clock.tick() : head.s } : b));
    for (const b of l) this.store.apply(b);
    this.log.push(...l);
    return l[l.length - 1] as never;
  }
  replace(files: FilePlan[], opts = {}) { const p = planReplace(this.store, [], files, undefined, opts); commitBoq(this, boss, [...replaceOps(this.store, p, 'Boss'), noted('replaced')], 'r'); return p; }
  reads(...l: Batch[]) { for (const b of l) { this.clock.observe(b.s); this.store.apply(b); this.got.push(b); } }
}
const A: L = { ref: 'A', desc: 'Porcelain tiles to lobby', unit: 'm2', qty: 1 }, B: L = { ref: 'B', desc: 'Marble threshold to doors', unit: 'm', qty: 2 };
const C: L = { ref: 'C', desc: 'Gypsum partition in the wrong office', unit: 'nr', qty: 3 }, D: L = { ref: 'D', desc: 'Epoxy coating to plant room', unit: 'm2', qty: 9 };
const T = (...ls: L[]) => file('T.xlsx', [['Finishes', ls]]);

test('B3: an import undone by 0.23.2, then the right file: a line that is not in it does not come back with its old quantity', () => {
  for (const how of ['import', 'replace', 'replace beside another bill'] as const) {
    const pc = new Pc('a');
    const b = built([T({ h: 'Section A' }, A, B, { h: 'Section B' }, C)]);
    pc.commit([['project', 'fmt', 14], ...b.ops, ['project', 'rev', 100]]);
    // 0.23.2 Import.tsx undoImport: only the top headings are marked
    pc.commit([...b.top.map((id): Op => [id, 'del', true]), ['project', 'rev', 101]]);
    assert.deepEqual(read(pc.store), []);
    if (how === 'replace beside another bill') pc.commit([...built([file('U.xlsx', [['Other', [D]]])]).ops, ['project', 'rev', 102]]);
    if (how === 'import') importBoq(pc, boss, [T({ h: 'Section A' }, A, B)], { by: 'Boss', groupByFile: true });
    else pc.replace([T({ h: 'Section A' }, A, B)]);
    assert.deepEqual(read(pc.store), ['# Finishes', '## Section A', 'A|Porcelain tiles to lobby|m2|1', 'B|Marble threshold to doors|m|2'], how);
    // the line with its links is only asleep: a file that has it wakes it up
    pc.replace([T({ h: 'Section A' }, A, B, { h: 'Section B' }, { ...C, qty: 5 })]);
    assert.equal(line(pc.store, C.desc!).id, b.ops.find((o) => o[1] === 'desc' && o[2] === C.desc)![0], how);
  }
});

test('B3: the import that woke the bill up, undone: all of it is away again', () => {
  const pc = new Pc('a'), b = built([T({ h: 'Section A' }, A, C)]);
  pc.commit([['project', 'fmt', 14], ...b.ops, ['project', 'rev', 100]]);
  pc.commit([...b.top.map((id): Op => [id, 'del', true]), ['project', 'rev', 101]]);
  const done = importBoq(pc, boss, [T({ h: 'Section A' }, A, B)], { by: 'Boss', groupByFile: true });
  undoImport(pc, boss, done);
  assert.deepEqual(read(pc.store), []);
});

test('A5: a BOQ from before 0.16.3 (no consultant quantity kept): Replace takes the new file\'s quantities', () => {
  const est = new Pc('e');
  est.commit(built([T({ h: 'Section A' }, A, B, C)]).ops);
  const seed = (keep: boolean) => { const q = new Pc('q'); q.commit(mirrorOps(buildModel(est.store), new Store()).filter((o) => keep || o[1] !== 'q0')); return legacySeedOps([q.store]); };
  for (const keep of [true, false]) {
    const pc = new Pc('a');
    pc.commit([['project', 'fmt', 14], ...seed(keep), ['project', 'rev', 1]]);
    const p = pc.replace([T({ h: 'Section A' }, { ...A, qty: 11 }, B, { ...C, qty: null })]);
    assert.deepEqual(read(pc.store).slice(2), ['A|Porcelain tiles to lobby|m2|11', 'B|Marble threshold to doors|m|2', 'C|Gypsum partition in the wrong office|nr|'], 'q0 ' + keep);
    assert.deepEqual(p.changed.map((m) => m.diff), [['qty'], ['qty']], 'and the list says which change');
    assert.equal(line(pc.store, A.desc!).q0, 11);
  }
});

test('A5: a quantity somebody typed stays: over the BOQ\'s, on a line the BOQ had blank, and in a BOQ from before 0.16.3', () => {
  const pc = new Pc('a');
  pc.commit([['project', 'fmt', 14], ...built([T(A, B, { ...C, qty: null })]).ops, ['project', 'rev', 1]]);
  pc.commit([[line(pc.store, A.desc!).id, 'qty', 77], [line(pc.store, C.desc!).id, 'qty', 88]]);
  pc.replace([T({ ...A, qty: 5 }, B, C)]);
  assert.deepEqual(read(pc.store).slice(1), ['A|Porcelain tiles to lobby|m2|77', 'B|Marble threshold to doors|m|2', 'C|Gypsum partition in the wrong office|nr|88']);
  const old = new Pc('b');
  old.commit([['project', 'fmt', 14], ...built([T(A, B)]).ops.filter((o) => o[1] !== 'q0'), ['project', 'rev', 1]]);
  old.commit([[line(old.store, A.desc!).id, 'qty', 77]]);
  old.replace([T({ ...A, qty: 5 }, { ...B, qty: 6 })]);
  assert.deepEqual(read(old.store).slice(1), ['A|Porcelain tiles to lobby|m2|77', 'B|Marble threshold to doors|m|6']);
});

// ---- B4, C1-C6: two administrators at once, or one offline. Nothing is taken out by itself; what is there too much is said
const start: Batch = { s: encodeStamp(8e11, 0, 'i@i~0'), w: 'i@i~0', u: 'i', a: 'i', t: 8e11, o: [['project', 'fmt', 14], ...built([T({ h: 'Section A' }, A, B, C)]).ops, ['project', 'rev', 100]] };
/** the same hub open on some PCs */
const office = (...names: string[]) => names.map((n) => { const p = new Pc(n); p.reads(start); return p; });
const orders = <X,>(l: X[]): X[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
const mix = <X,>(l: X[], rnd: (n: number) => number): X[] => l.map((b) => [rnd(1e9), b] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
const endOf = (list: Batch[]) => { const pc = new Pc('z'); pc.reads(...list); return pc.store; };
const read232 = async (s: Store) => {
  const ref = join(fileURLToPath(new URL('.', import.meta.url)), '../../ref-0.23.2/src/engine/boq.ts');
  return existsSync(ref) ? read(s, (await import(pathToFileURL(ref).href)).buildModel) : null;
};
/** what the administrators are told, in short: kind, who, against whom, the lines, the lines that differ */
const told = (s: Store) => crossedChanges(s).map((c) => [c.kind, c.by.user, c.over.user, c.rows.filter((id) => s.get(id, 'type') === 'item').map((id) => String(s.get(id, 'ref'))).sort().join(''), c.other.map((id) => String(s.get(id, 'ref'))).sort().join('')].join(' ').trim());
/** every order of reading gives `want`, for 0.23.2 too, and every PC is told the same */
async function everyOrder(pcs: Pc[], want: string[], tell: string[], what: string, sorted = false) {
  const sort = (l: string[]) => (sorted ? [...l].sort() : l);
  const all = [start, ...pcs.flatMap((p) => p.log)];
  assert.ok(all.length <= 6, 'orders to try');
  for (const [i, order] of orders(all).entries()) {
    const end = endOf(order);
    assert.deepEqual(sort(read(end)), sort(want), what);
    assert.deepEqual(told(end), tell, what);
    if (i % 35 === 0) { const old = await read232(end); if (old) assert.deepEqual(sort(old), sort(want), what + ', as 0.23.2 reads it'); }
  }
  return endOf(all);
}
const said = (...ls: L[]) => ['# Finishes', ...ls.map((l) => (l.h ? '## ' + l.h : [l.ref, l.desc, l.unit, l.qty].join('|')))];
const SA: L = { h: 'Section A' }, E: L = { ref: 'E', desc: 'Rubber skirting to the gym', unit: 'm', qty: 4 };
const OTHER = [file('U.xlsx', [['Other', [E]]])], other = ['# Other', 'E|Rubber skirting to the gym|m|4'];
const add = (p: Pc, files: FilePlan[]) => importBoq(p, boss, files, { by: 'x', groupByFile: true });
const wipe = (p: Pc) => { const o = deleteBoqOps(p.store); if (o.length) commitBoq(p, boss, [...o, noted('deleted')], 'd'); };

test('B4: the same file replaced on two PCs at once: every line once, a link made on either is on it, and nobody is told anything', async () => {
  const [a, b] = office('a', 'b'), v2 = [T(SA, A, B, D)];
  a.replace(v2); b.replace(v2);
  assert.equal(line(b.store, D.desc!).id, line(a.store, D.desc!).id, 'the new line is the same line');
  await everyOrder([a, b], said(SA, A, B, D), [], 'same file');
  // two lines of the file that are really equal stay two, also when it is read twice
  const [c, d] = office('c', 'd'), twice = [T(SA, A, D, D, { desc: 'Ditto', unit: 'm2', qty: 1 }, { desc: 'Ditto', unit: 'm2', qty: 1 })];
  c.replace(twice); d.replace(twice);
  await everyOrder([c, d], said(SA, A, D, D, { ref: '', desc: 'Ditto', unit: 'm2', qty: 1 }, { ref: '', desc: 'Ditto', unit: 'm2', qty: 1 }), [], 'equal lines');
});

test('B4: two different files at once: the later Replace stands in what both have, the other one\'s own lines are there as well, and it is said', async () => {
  { const [a, b] = office('a', 'b'); a.replace([T(SA, { ...A, qty: 50, page: '7' }, D)]); b.replace([T(SA, A, B, E)]);
    const end = await everyOrder([a, b], said(SA, A, B, D, E), ['changed a b D AB'], 'two files', true);
    const c = crossedChanges(end)[0], t = crossedText(c, () => 'then');
    assert.equal(t, '1 line came in from another change of the BOQ at about the same time, by a (then). The later one, by b (then), was made without knowing of it. 2 lines are as in the later one, not as a had them.');
    assert.deepEqual([line(end, A.desc!).qty, line(end, A.desc!).page], [1, ''], 'also what the later one left as it was');
    assert.deepEqual(lineIn(end, c, line(end, A.desc!).id).was, { desc: A.desc, unit: 'm2', qty: 50 });
    assert.equal(lineIn(end, c, line(end, B.desc!).id).was, null); }
  { const [a, b] = office('a', 'b'); wipe(b); a.replace([T(SA, A, B, D)]);
    await everyOrder([a, b], said(SA, A, B, D), ['changed b a  AB'], 'deleted, then replaced'); }
  { const [a, b] = office('a', 'b'); a.replace([T(SA, { ...A, qty: 7 })]); b.replace([T(SA, A)]);
    const end = await everyOrder([a, b], said(SA, A), ['changed a b  A'], 'only a figure is another one');
    assert.equal(crossedText(crossedChanges(end)[0], () => 'then'), 'The BOQ was changed twice at about the same time: by a (then), and by b (then). The later one stands: 1 line is as in the later one, not as a had it.'); }
  { const [a, b] = office('a', 'b'); a.replace([T(SA, A, D)]); b.replace([T(SA, B)]); b.reads(...a.log); b.replace([T(SA, C, D, E)]);
    await everyOrder([a, b], said(SA, C, D, E), [], 'one of them again, now knowing of both'); }
});

test('C6: a Delete while another replaced: his lines are there, and said; Remove takes them out, Put the previous BOQ back brings them back, Keep asks nobody again', () => {
  const [a, b] = office('a', 'b');
  a.replace([T(SA, A, B, D)]); wipe(b);
  const pc = new Pc('z'); pc.reads(start, ...a.log, ...b.log);
  assert.deepEqual(told(pc.store), ['changed a b  ABD'], 'all of it under a heading that was deleted: said, line by line');
  const [c, d] = office('c', 'd');
  c.replace([T(SA, A, B), ...OTHER]); d.replace([T(SA, A)]);
  const other = ['# U.xlsx', 'E|Rubber skirting to the gym|m|4'];
  const z = new Pc('z2'); z.reads(start, ...c.log, ...d.log);
  assert.deepEqual([read(z.store), told(z.store)], [[...said(SA, A), ...other], ['changed c d E B']]);
  const before = makeBackup(z.store, { projectId: 'h', projectName: 'H', day: '2026-12-23', at: 1, by: 'x' } as never);
  const y = new Pc('y'); y.reads(...z.got);
  y.commit(keepOps(crossedChanges(y.store)[0]));
  assert.deepEqual([read(y.store), told(y.store)], [[...said(SA, A), ...other], []], 'kept');
  commitBoq(z, boss, removeOps(z.store, crossedChanges(z.store)[0]), 'Removed');
  assert.deepEqual([read(z.store), told(z.store)], [said(SA, A), []], 'removed, with the headings of it');
  commitBoq(z, boss, putBackOps(z.store, before), 'Put back');
  assert.deepEqual([read(z.store), told(z.store)], [[...said(SA, A), ...other], []], 'and back');
  commitBoq(z, boss, wholeOps(z.store, rollbackOps(z.store, makeBackup(a.store, { projectId: 'h', projectName: 'H', day: '2026-12-23', at: 1, by: 'x' } as never), { skip: HUB_ROLLBACK_SKIP })), 'Rolled back');
  assert.deepEqual([read(z.store), told(z.store)], [said(SA, A, B, D), []], 'rolled back to another day: nobody is asked again');
  assert.deepEqual(told(storeFromBackup(before)), [], 'a copy made from a backup asks nothing');
});

test('C1: two different files added at once under the same sheet name and headings: both are there, whole', async () => {
  const X = [file('X.xlsx', [['Bill 2', [SA, D]]])], Y = [file('Y.xlsx', [['Bill 2', [SA, E]]])];
  const [a, b] = office('a', 'b');
  const one = add(a, X); add(b, Y);
  const end = await everyOrder([a, b], [...said(SA, A, B, C), '# Bill 2', '## Section A', 'D|Epoxy coating to plant room|m2|9', '# Bill 2', '## Section A', 'E|Rubber skirting to the gym|m|4'], [], 'two bills', true);
  assert.equal(line(end, D.desc!).qty, 9);
  // and one of them undone leaves the other
  undoImport(a, boss, one);
  assert.ok(read(endOf([start, ...a.log, ...b.log])).includes('E|Rubber skirting to the gym|m|4'));
});

test('C1: the same bill added by both, or replaced in by one and added by the other: there twice, no figure gone, and said', async () => {
  { const [a, b] = office('a', 'b');
    const one = add(a, OTHER); add(b, OTHER);
    const end = await everyOrder([a, b], [...said(SA, A, B, C), ...other, ...other], ['twice a b'], 'the same bill added twice');
    assert.equal(crossedText(crossedChanges(end)[0], () => 'then'), 'The bill “Other” is there twice: added by a (then) and by b (then), without knowing of each other.');
    const k = new Pc('k'); k.reads(...[start, ...a.log, ...b.log]); k.commit(keepOps(crossedChanges(k.store)[0]));
    assert.deepEqual(told(k.store), []);
    undoImport(a, boss, one);
    assert.deepEqual(read(endOf([start, ...a.log, ...b.log])), [...said(SA, A, B, C), ...other], 'hers undone: his is there'); }
  { const [a, b] = office('a', 'b'); const u = (qty: number) => file('U.xlsx', [['Other', [{ ...E, qty }, D, { ref: 'F', desc: 'Glass balustrade to the stair', unit: 'm', qty: 8 }]]]), rest = ['D|Epoxy coating to plant room|m2|9', 'F|Glass balustrade to the stair|m|8'];
    add(b, [u(700)]); a.replace([T(SA, A, B, C), u(55)]);
    await everyOrder([a, b], [...said(SA, A, B, C), '# Other', 'E|Rubber skirting to the gym|m|700', ...rest, '# U.xlsx', 'E|Rubber skirting to the gym|m|55', ...rest], ['twice b a'], 'added 700, replaced in 55', true); }
  // added again with the first one in view: that is what somebody wanted
  { const [a, b] = office('a', 'b'); add(a, OTHER); b.reads(...a.log); add(b, OTHER);
    assert.deepEqual(told(endOf([start, ...a.log, ...b.log])), []); }
});

test('C3: an addendum added offline is there after a Replace or a Delete that never saw it, and is never offered for removal', async () => {
  for (const run of [(p: Pc) => p.replace([T(SA, A)]), wipe]) for (const addFirst of [true, false]) {
    const [a, b] = office('a', 'b');
    if (addFirst) { add(b, OTHER); run(a); } else { run(a); add(b, OTHER); }
    await everyOrder([a, b], [...(run === wipe ? [] : said(SA, A)), ...other], run === wipe ? ['beside b a E'] : [], 'the addendum'); // (review D4, E1: said beside a Delete; nothing is doubled beside the Replace)
  }
});

test('C3: lines an addendum woke up, under a heading that a change made without knowing took out: not shown, said, and Put back shows them', () => {
  const [a, b] = office('a', 'b');
  // both know the BOQ with the Other bill; it is deleted by b, who then adds it again: the old lines wake. a, offline, replaces everything
  add(a, OTHER); b.reads(...a.log); const a0 = a.log.length;
  wipe(b); add(b, OTHER);
  a.replace([T(SA, A)], { keepOther: false });
  const pc = new Pc('z'); pc.reads(start, ...b.log, ...a.log.slice(0, a0), ...a.log.slice(a0));
  assert.deepEqual(read(pc.store), said(SA, A));
  assert.ok(told(pc.store).includes('gone b a E'), told(pc.store).join(' / '));
  const c = crossedChanges(pc.store).find((x) => x.kind === 'gone')!;
  assert.match(crossedText(c, () => 'then'), /^1 line brought in by b \(then\) is not shown: a \(then\) took it out/);
  commitBoq(pc, boss, putBackLostOps(pc.store, c), 'Put back');
  assert.deepEqual(read(pc.store), [...said(SA, A), ...other]);
  assert.equal(told(pc.store).filter((x) => x.startsWith('gone')).length, 0);
});

test('C6: a big Replace of which only the first journal lines are here: every line is still there, it is said, and the end is right', () => {
  const [a] = office('a'); a.max = 150;
  a.replace([T(SA, A, { ...D, qty: 12 })]);
  const lines = a.log, seen = new Pc('z'); seen.reads(start);
  assert.ok(lines.length > 8, 'cut: ' + lines.length);
  for (const [i, b] of lines.entries()) {
    seen.reads(b);
    const all = i === lines.length - 1, now = read(seen.store).join('\n');
    for (const l of [A, B, C]) if (!all) assert.ok(i > lines.length - 4 || now.includes(l.desc!), `${l.ref} after ${i + 1} of ${lines.length}`);
    assert.deepEqual(arrivingChanges(seen.store).map((x) => [x.by.user, x.whole]), all ? [] : [['a', i > 0 || seen.store.get('project', 'boqWhole') === true]], `part ${i + 1}`);
    assert.deepEqual(told(seen.store), []);
  }
  assert.deepEqual(read(seen.store), said(SA, A, { ...D, qty: 12 }));
  assert.match(arrivingText({ by: { user: 'a', t: 0, s: '' }, whole: true }, () => 'then'), /has arrived in part/);
  // the PC never comes back with the rest: a whole change made since ends the message
  const half = new Pc('y'); half.reads(start, ...lines.slice(0, 3)); half.replace([T(SA, B)]);
  assert.deepEqual([read(half.store), arrivingChanges(half.store)], [said(SA, B), []]);
});

test('B4: take-offs beside it: what is linked and measured stays, additional items too, whichever Replace is the later one', () => {
  const shape = (n: string, to: string, side: number): Op[] => [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1], ['ti:' + n, 'name', n], ['ti:' + n, 'kind', 'area'], ['sh:' + n, 'ti', 'ti:' + n], ['sh:' + n, 'dwg', 'd1'], ['sh:' + n, 'pg', 0], ['sh:' + n, 'k', 'poly'], ['sh:' + n, 'p', JSON.stringify([0, 0, side, 0, side, side, 0, side])], ['lk:' + n, 'ti', 'ti:' + n], ['lk:' + n, 'to', to], ['lk:' + n, 'q', 'area']];
  for (const later of ['a', 'b']) {
    const [a, b] = office('a', 'b');
    const run = { a: () => a.replace([T(SA, A, B, D)]), b: () => b.replace([T(SA, { ...A, qty: 3 }, D, E)]) };
    (later === 'a' ? [run.b, run.a] : [run.a, run.b]).forEach((f) => f());
    // each one's take-off measures on the new line at once, and has an additional item in that bill
    const q = [a, b].map((p, i) => { const t = new Pc('q' + i); t.commit(pullOps(p.store, t.store)); t.commit([...shape('n' + i, 'b:' + line(p.store, D.desc!).id, 10 + i), ['dm:x' + i, 'ti', 'ti:n' + i], ['dm:x' + i, 'desc', 'Extra ' + i], ['dm:x' + i, 'unit', 'm2'], ['dm:x' + i, 'add', true], ['dm:x' + i, 'ord', 'a0'], ...shape('e' + i, 'dm:x' + i, 2)]); p.commit(pushAdditionalOps(p.store, { id: 'q' + i, store: t.store })); return t; });
    const hub = endOf([...a.log, start, ...b.log]);
    const r = combinedTargets(hub, q.map((t, i) => ({ id: 'q' + i, store: t.store })));
    assert.equal(r.targets.flatMap((t) => t.lines).find((x) => x.desc === D.desc)!.qs, 100 + 121, 'both measured on it');
    assert.deepEqual([...r.model.byId.values()].filter((n) => n.type === 'item' && !n.qa).map((n) => n.desc).sort(), (later === 'a' ? [A, B, D, E] : [A, D, E]).map((x) => x.desc!).sort(), 'what is stored, all of it');
    for (const [i, t] of q.entries()) {
      t.commit(pullOps(hub, t.store));
      assert.equal(buildQtoModel(t.store, null).boqQty.get(line(hub, D.desc!).id)?.total, (10 + i) ** 2);
      assert.deepEqual(pullOps(hub, t.store), []);
      assert.ok(pushAdditionalOps(hub, { id: 'q' + i, store: t.store }).every(([e]) => e.startsWith('q')), 'only its own additional items');
    }
  }
});

test('B4: the later change has the lower revision number (a PC whose clock is behind): the take-offs follow all the same', () => {
  const [a, b] = office('a', 'b'), t = new Pc('q');
  a.replace([T(SA, A, D)]); a.commit([['project', 'rev', 5e12]]);
  t.commit(pullOps(a.store, t.store));
  b.clock.observe(a.log[a.log.length - 1].s);
  b.replace([T(SA, A, E)]);
  a.reads(...b.log);
  t.commit(pullOps(a.store, t.store));
  assert.ok([...t.store.ents].some(([, e]) => e.get('desc')?.v === E.desc && e.get('del')?.v !== true));
});

test('B5-5: a change made earlier by a PC that was offline comes in while a new issue is on screen: the list is old, and Replace says so', () => {
  const [a, b] = office('a', 'b');
  a.replace([T(SA, A, D)]); b.replace([T(SA, A, B)]);
  const plan = planReplace(b.store, [], [T(SA, A)]);
  b.reads(...a.log);
  assert.throws(() => replaceOps(b.store, plan, 'x'), /changed meanwhile/);
});

/** the reviewer's days: three PCs, clocks hours wrong, big changes in tiny journal lines, journals read late and in part, one PC on 0.23.2 */
test('C7: 500 made-up days: nothing an addendum brought is lost in silence, the last whole change stands, and what is too much is said', async (t0) => {
  const OLD = join(fileURLToPath(new URL('.', import.meta.url)), '../../ref-0.23.2/src/engine/'), has = existsSync(OLD);
  const old = has ? { boq: await import(pathToFileURL(OLD + 'boq.ts').href), imp: await import(pathToFileURL(OLD + 'boqimport.ts').href) } : null;
  let st = 7;
  const rnd = (n: number) => { st = (st + 0x6d2b79f5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; }; // mulberry32
  // (the ids too: a day that goes wrong goes wrong again)
  t0.mock.method(globalThis.crypto, 'getRandomValues', (b: Uint8Array) => { for (let i = 0; i < b.length; i++) b[i] = rnd(256); return b; });
  const pool: L[] = [A, B, C, D, E, { desc: 'Ditto', unit: 'm', qty: 1 }, { ref: 'F', desc: 'Glass balustrade to the stair', unit: 'm', qty: 8 }, { h: 'Section B' }, { h: 'Section C' }];
  const count = { days: 0, told: 0, gone: 0, twice: 0, beside: 0, changed: 0, quiet: 0 };
  for (let day = 0; day < 500; day++) {
    const pcs = office('a', 'b', 'c'), seenOf = new Map(pcs.map((p) => [p, new Set<string>()])), got = pcs.map(() => [0, 0, 0]);
    // (day % 4: 1 clocks wrong, 2 tiny lines, 3 both; every third day c is on 0.23.2)
    if (day % 2) for (const p of pcs) p.off = [0, 5, -4, 11][rnd(4)] * 3600e3;
    if (day % 4 > 1) for (const p of pcs) p.max = 120 + rnd(600);
    const c23 = !!old && day % 3 === 0;
    interface Did { pc: Pc; kind: string; replace: boolean; knew: Set<string>; /** its first journal line, and the stamp it is known by */ s0: string; s: string; rows: Map<string, string>; view: Map<string, string> }
    const did: Did[] = [], bks: BackupFile[] = [];
    // (review D6: what is kept from one look to the next never gives another answer than a PC that has just read everything)
    const looks = (p: Pc) => {
      const s = new Store(), all = mix([...p.got, ...p.log], rnd);
      for (const b of all) s.apply(b);
      // (read in any order, with a look now and then, as the window does)
      const often = new Store();
      for (const b of mix(all, rnd)) { often.apply(b); if (!rnd(3)) crossedChanges(often); }
      for (const x of [p.store, often]) { assert.deepEqual(crossedChanges(x), crossedChanges(s), `day ${day}: ${p.name} is told something old`); assert.deepEqual(arrivingChanges(x), arrivingChanges(s)); }
    };
    const by = (d: Did, h: { s: string }) => { const s = changeStamp(h.s); return s >= d.s0 && s <= d.s && s.includes(`.${d.pc.name}@`); }; // (0.23.2: a stamp per journal line)
    const reads = (i: number, j: number, part: boolean) => {
      const from = got[i][j], to = part ? from + rnd(pcs[j].log.length - from + 1) : pcs[j].log.length;
      pcs[i].reads(...pcs[j].log.slice(from, to)); got[i][j] = to;
      for (const d of did) if (d.pc === pcs[j]) { const last = [...d.pc.log].reverse().find((b) => changeStamp(b.s) === d.s)!; if (d.pc.log.indexOf(last) < to) seenOf.get(pcs[i])!.add(d.s); }
    };
    const view = (s: Store) => new Map([...buildModel(s).byId.values()].filter((n) => n.type === 'item' && !n.qa).map((n) => [n.id, [n.desc, n.unit, n.qty].join('|')]));
    for (let k = 0; k < 9; k++) {
      const i = rnd(3), p = pcs[i];
      if (rnd(3)) { reads(i, (i + 1 + rnd(2)) % 3, !rnd(3)); if (rnd(2)) continue; }
      // (people's additional items come in all the time, under a line's heading or a new one)
      if (!rnd(3)) { const up = [...p.store.ents].filter(([, e]) => e.get('type')?.v === 'group').map(([id]) => id), g = !rnd(4), q = (g ? 'qa_' : 'qx_') + rnd(3); p.commit([[q, 'type', g ? 'group' : 'item'], [q, 'parent', up.length ? up[rnd(up.length)] : null], [q, 'qa', g ? 'g' : 'a'], [q, 'del', rnd(3) ? null : true]]); }
      if (rnd(2)) looks(p);
      const n0 = p.log.length, was = view(p.store);
      const ls = [SA, ...pool.filter(() => rnd(2)).map((l) => (l.h || rnd(3) ? l : { ...l, qty: rnd(50) }))], r = rnd(8);
      let kind = 'add';
      if (c23 && i === 2) {
        const roots = old!.boq.buildModel(p.store).roots.filter((x: BoqNode) => x.id !== old!.boq.UNFILED);
        const o = old!.imp.planToOps([file('V.xlsx', [[rnd(2) ? 'Finishes' : 'Other', ls]])], { withRates: false, groupByFile: true, by: 'c' }, { afterOrd: roots.length ? roots[roots.length - 1].ord : null, beforeOrd: null }).ops;
        p.commit([...o, ['project', 'rev', Math.max(Number(p.store.get('project', 'rev')) + 1, 1e12)]], undefined, undefined, true);
      } else if (r < 4) { kind = 'whole'; p.replace([T(...ls)]); }
      else if (r === 4) { kind = 'whole'; const b = bks[rnd(bks.length || 1)]; if (b && rnd(2)) { const o = putBackOps(p.store, b); if (o.length) commitBoq(p, boss, [...o, noted('put back')], 'pb'); } else wipe(p); }
      else { const name = ['Other', 'Finishes', 'S' + rnd(3)][rnd(3)]; const one = add(p, [file(`U${rnd(3)}.xlsx`, [[name, ls]])]); if (!rnd(5)) { undoImport(p, boss, one); kind = 'none'; } }
      if (p.log.length === n0) continue;
      if (rnd(3)) bks.push(makeBackup(p.store, { projectId: 'h', projectName: 'H', day: '2026-12-23', at: 1, by: 'x' } as never));
      const now = view(p.store), rows = new Map([...now].filter(([id]) => !was.has(id) && p.store.hist.get(id)!.some((h) => p.log.slice(n0).some((b) => b.s === h.s)))); // (not what only came back with its heading)
      did.push({ pc: p, kind, replace: r < 4, knew: new Set(seenOf.get(p)), s0: changeStamp(p.log[n0].s), s: changeStamp(p.log[p.log.length - 1].s), rows, view: now });
      if (kind === 'none') did.push({ ...did[did.length - 1], s: changeStamp(p.log[n0].s) });
      for (const d of did) if (d.pc === p) seenOf.get(p)!.add(d.s);
    }
    count.days++;
    const all = [start, ...pcs.flatMap((p) => p.log)], ends = [0, 1, 2].map(() => endOf(mix(all, rnd))), end = ends[0];
    for (const e of ends) { assert.equal(e.fingerprint(), end.fingerprint()); assert.deepEqual(crossedChanges(e), crossedChanges(end)); }
    if (old && day % 10 === 0) assert.deepEqual(read(end, old.boq.buildModel), read(end), 'as 0.23.2 reads it');
    const say = crossedChanges(end), shown = view(end), in_ = (kind: string, f: 'rows' | 'other') => new Set(say.filter((c) => c.kind === kind).flatMap((c) => c[f]));
    const extra = in_('changed', 'rows'), gone = in_('gone', 'rows'), differ = in_('changed', 'other');
    did.sort((x, y) => (x.s < y.s ? -1 : 1));
    const dump = (id: string) => ['', id, ...did.map((d) => `${d.pc.name} ${d.kind} ${d.s} knew [${[...d.knew].map((k) => did.findIndex((x) => x.s === k))}] ${[...d.view].map((x) => x.join(' '))}`), ...(end.hist.get(id) ?? []).filter((h) => h.f === 'del' || h.f === 'type').map((h) => [h.s, h.f, h.v].join(' ')).sort(), ...told(end)].join('\n');
    // 1. nothing an Add brought is lost in silence: it is shown, or somebody who knew of it took it out, or it is said
    for (const d of did) if (d.kind === 'add') for (const [id, v] of d.rows) {
      if (shown.get(id) === v || gone.has(id) || differ.has(id)) continue;
      assert.ok(did.some((x) => x !== d && x.knew.has(d.s)), `day ${day}: ${v} of ${d.pc.name} is gone, and nobody who knew of it did that` + dump(id));
    }
    // ... and never offered for Remove (review C3), nor what an Add woke again after the change that is offered
    for (const c of say) if (c.kind === 'changed') for (const id of c.rows) {
      const h = end.hist.get(id) ?? [], out = h.filter((e) => e.f === 'del' && e.v === true && e.s < c.by.s);
      for (const d of did) if (d.kind === 'add') for (const e of h) if (by(d, e) && (e.f === 'type' || (e.f === 'del' && e.v !== true))) assert.ok(out.some((o) => o.s > e.s), `day ${day}: ${shown.get(id)}, which ${d.pc.name} added, is offered for Remove` + dump(id));
    }
    // 2. the last whole change stands: every line it showed is there as it had it (unless it was changed after it)
    const last = did.filter((d) => d.kind === 'whole').pop();
    if (last) for (const [id, v] of last.view) {
      if (shown.get(id) === v || gone.has(id)) continue;
      assert.ok((end.hist.get(id) ?? []).some((h) => changeStamp(h.s) > last.s) || did.some((d) => d.s > last.s), `day ${day}: ${v} is not as the last whole change has it (${shown.get(id)})` + dump(id));
    }
    // 3. a line that is there although the last whole change does not have it: an addendum's, one made later, or it is said
    if (last) for (const id of shown.keys()) {
      if (last.view.has(id) || extra.has(id)) continue;
      const born = did.find((d) => d.rows.has(id));
      assert.ok(born && (born.kind === 'add' || born.s > last.s || end.hist.get(id)!.some((h) => changeStamp(h.s) > last.s || did.some((d) => d.kind === 'add' && by(d, h)))), `day ${day}: ${shown.get(id)} is too much, and nobody is told` + dump(id));
    }
    // 4. what is offered for removal is only ever a whole change's
    for (const id of extra) assert.ok(did.some((d) => d.kind === 'whole' && d.rows.has(id)) || end.hist.get(id)!.some((h) => did.some((d) => d.kind === 'whole' && by(d, h))), 'only of a whole change');
    // ... and what was added beside the last whole change, neither knowing of the other, is said: once, as that or as a bill that is there twice (review D4)
    const doubled = new Set<string>(), under = (n: BoqNode) => { doubled.add(n.id); n.children.forEach(under); }, m = buildModel(end), beside = say.filter((c) => c.kind === 'beside');
    for (const c of say) if (c.kind === 'twice') for (const id of c.rows) under(m.byId.get(id)!);
    assert.equal(new Set(beside.map((c) => c.by.s)).size, beside.length, 'once');
    // (beside a Replace only when enough of its lines are in that one too: review E1)
    const words = (id: string) => shown.get(id)!.split('|').slice(0, 2).join('|'), enough = (d: Did) => {
      if (!last!.replace) return true;
      const l = [...d.rows.keys()].filter((id) => shown.has(id) && !doubled.has(id) && words(id).split('|')[0].length >= 12), theirs = [...last!.view.keys()].filter((id) => shown.has(id) && !d.rows.has(id));
      // (a line others have written since is not surely this Add's any more)
      const t = l.filter((id) => end.hist.get(id)!.every((h) => h.f !== 'type' || by(d, h)) && theirs.some((x) => words(x) === words(id)));
      return t.length * 2 >= l.length && t.length > 0 || t.some((id) => theirs.some((x) => shown.get(x) === shown.get(id)));
    };
    for (const c of beside) { const d = did.find((x) => x.s === c.by.s)!; assert.ok(c.over.s === last!.s && d.kind === 'add' && !last!.knew.has(d.s) && !d.knew.has(last!.s), `day ${day}: said of an Add that is not beside it`); assert.ok(!last!.replace || c.rows.some((id) => m.byId.get(id)!.type === 'item' && [...last!.view.keys()].some((x) => shown.has(x) && !c.rows.includes(x) && words(x) === words(id))), `day ${day}: said beside a Replace, and nothing is doubled`); }
    if (last) for (const d of did) if (d.kind === 'add' && !last.knew.has(d.s) && !d.knew.has(last.s) && (d.s < last.s || !(c23 && d.pc === pcs[2]))) for (const id of d.rows.keys()) {
      if (!shown.has(id) || doubled.has(id) || !enough(d) || !end.hist.get(id)!.every((h) => h.f !== 'type' || by(d, h))) continue;
      assert.ok(beside.some((c) => c.by.s === d.s && c.rows.includes(id)), `day ${day}: ${shown.get(id)}, added beside the last whole change, is not said` + dump(id));
    }
    // 5. a figure of a whole change that is another one now, by a whole change that did not know of it, is said
    if (last) for (const d of did) if (d.kind === 'whole' && d !== last && !last.knew.has(d.s)) for (const [id, v] of d.view) {
      const w = last.view.get(id);
      if (w !== undefined && w !== v) assert.ok(differ.has(id), `day ${day}: ${v} of ${d.pc.name} is ${w} now, and nobody is told` + dump(id));
    }
    // 6. everything in turn: nothing to say
    if (did.every((d, i) => did.slice(0, i).every((x) => d.knew.has(x.s))) && !c23) { count.quiet++; assert.deepEqual(say, []); }
    // 7. answered, whatever the answer: nobody is asked again, on any PC
    const z = new Pc('z'); z.reads(...mix(all, rnd));
    for (let n = 0; n < 20 && crossedChanges(z.store).length; n++) {
      const c = crossedChanges(z.store)[0]; count[c.kind]++; count.told++;
      if (c.kind === 'changed' && c.rows.length && rnd(2)) commitBoq(z, boss, removeOps(z.store, c), 'r');
      else if (c.kind === 'gone' && rnd(2)) {
        // (review D5: what it names and nothing else, and the others are still asked about)
        const v0 = view(z.store), rest = new Set(crossedChanges(z.store).filter((x) => x.kind === 'gone' && x.key !== c.key).flatMap((x) => x.rows).filter((id) => !c.rows.includes(id)));
        commitBoq(z, boss, putBackLostOps(z.store, c), 'p');
        const v1 = view(z.store), still = new Set(crossedChanges(z.store).filter((x) => x.kind === 'gone').flatMap((x) => x.rows));
        for (const id of v1.keys()) assert.ok(v0.has(id) || c.rows.includes(id), `day ${day}: Put back woke ${v1.get(id)}, which it did not name` + dump(id));
        for (const id of rest) assert.ok(still.has(id) || v1.has(id) || z.store.get(id, 'type') !== 'item', `day ${day}: ${z.store.get(id, 'desc')} is not asked about any more` + dump(id));
      } else z.commit(keepOps(c));
      looks(z);
    }
    assert.deepEqual(crossedChanges(z.store), [], 'answered');
    assert.deepEqual(crossedChanges(endOf(mix([...all, ...z.log], rnd))), [], 'answered on every PC');
  }
  assert.ok(count.changed > 50 && count.twice > 10 && count.quiet > 5, JSON.stringify(count));
});

// ---- the reviewer's second look (REVIEW-C.md, D1-D7)
const two = [{ ref: 'A', desc: 'Waterproofing to the podium slab', unit: 'm2', qty: 700 }, { ref: 'B', desc: 'Protection screed over waterproofing', unit: 'm2', qty: 700 }];
const bill = (sheet: string, ...ls: L[]) => file(sheet + '.xlsx', [[sheet, ls]]);
const texts = (s: Store) => crossedChanges(s).map((c) => crossedText(c, () => 'then'));
const kinds = (s: Store) => crossedChanges(s).map((c) => c.kind);
const from = (a: Pc, ...ps: Pc[]) => { for (const p of ps) a.reads(...p.log); };

test('D1: kept, then a third Replace that knew of neither: what both had is said again, against that one', () => {
  const [a, b, c] = office('a', 'b', 'c');
  a.replace([T(SA, A, B, D)]);
  b.replace([T(SA, A, B, E)]);
  from(b, a);
  b.commit(keepOps(crossedChanges(b.store)[0]));
  assert.deepEqual(told(b.store), []);
  c.replace([T(SA, A, B)]);
  from(b, c);
  assert.deepEqual(told(b.store), ['changed a c D', 'changed b c E']);
});

test('D1: two questions about the same two changes: the answer to one is not the answer to the other', () => {
  // b takes out what a woke with one figure changed, not knowing of it, and has another line otherwise
  const [a, b] = office('a', 'b');
  const o: Op[] = [];
  for (const [id, e] of a.store.ents) if (e.get('desc')?.v === C.desc) o.push([id, 'type', 'item'], [id, 'desc', C.desc!], [id, 'qty', 33], [id, 'del', null]); else if (e.get('desc')?.v === B.desc) o.push([id, 'qty', 44]);
  commitBoq(a, boss, o, 'x');
  commitBoq(b, boss, o.filter(([, f]) => f === 'qty').map(([id, , v]): Op => (v === 33 ? [id, 'del', true] : [id, 'qty', 45])), 'x');
  from(a, b);
  assert.deepEqual(kinds(a.store), ['changed', 'gone']);
  a.commit(keepOps(crossedChanges(a.store)[0]));
  assert.deepEqual(kinds(a.store), ['gone']);
});

test('D2: lines that are not shown, and said: "Add bills…" that wakes the heading over them does not put them away for good', () => {
  const [a, c] = office('a', 'c');
  from(c, a); a.replace([T(SA, A)]); from(c, a);
  wipe(a); from(c, a);
  const one = add(c, [T(SA, A)]);
  add(a, [T(SA, A, B)]);
  undoImport(c, boss, one);
  from(a, c);
  assert.deepEqual([read(a.store), kinds(a.store)], [[], ['gone']]);
  const n = a.log.length, again = add(a, [T(SA, A)]);
  assert.deepEqual(read(a.store), ['# Finishes', '## Section A', 'A|' + A.desc + '|m2|1', 'B|' + B.desc + '|m|2'], 'they come back with their heading');
  assert.ok(a.log.length > n);
  undoImport(a, boss, again);
  assert.deepEqual([read(a.store), kinds(a.store)], [[], ['gone']], 'undone: away as before, and still said');
});

test('D3: an import of 0.23.2 may have known what was there: nothing is claimed about it', () => {
  for (const reads of [true, false]) {
    const [a, o] = office('a', 'o');
    add(a, [bill('BOQ', ...two)]);
    if (reads) from(o, a);
    o.commit([...built([bill('BOQ', ...two.map((l) => ({ ...l, qty: 9 })))]).ops, ['project', 'rev', 2e12]], undefined, undefined, true);
    from(a, o);
    assert.deepEqual(told(a.store), []);
  }
  // the other way round it is certain
  const [a, o] = office('a', 'o');
  o.commit([...built([bill('BOQ', ...two)]).ops, ['project', 'rev', 2e12]], undefined, undefined, true);
  add(a, [bill('BOQ', ...two)]);
  from(a, o);
  assert.deepEqual(kinds(a.store), ['twice']);
});

test('D4: an Add beside a Replace that did not know of it: said once, with Keep and without Remove', async () => {
  for (const first of ['add', 'replace']) {
    const [a, b, c] = office('Ana', 'Badr', 'Carl');
    const doAdd = () => add(b, [bill('Add 3', ...two)]);
    if (first === 'add') doAdd();
    a.replace([T(SA, A, B, ...two)]);
    if (first !== 'add') doAdd();
    for (const order of [[a, b], [b, a]]) { const s = endOf([start, ...order.flatMap((p) => p.log)]); assert.deepEqual(texts(s), ['Badr\'s Add 3 (2 lines) came in beside Ana\'s Replace, which did not know of it. 2 of its 2 lines are in Ana\'s Replace too.'], first); }
    from(c, a, b);
    const [x] = crossedChanges(c.store);
    assert.deepEqual([x.kind, x.lines, x.rows.filter((id) => c.store.get(id, 'type') === 'item').length, removeOps(c.store, x).length], ['beside', 2, 2, 1], 'nothing to remove, whatever asks');
    c.commit(keepOps(x));
    assert.deepEqual(told(c.store), []);
    // a second Replace that knew of nothing: the Add was answered, and is not asked about again
    const [d] = office('Dina'); clock += 1e6; d.replace([T(SA, A, C)]); from(c, d);
    assert.ok(!kinds(c.store).includes('beside'));
  }
});

test('D4: not said of an Add the Replace knew of, nor twice of one bill, nor of what 0.23.2 may have known', () => {
  { const [a, b] = office('a', 'b'); add(b, [bill('Add 3', ...two)]); from(a, b); a.replace([T(SA, A)]); assert.deepEqual(told(a.store), []); }
  { const [a, b] = office('a', 'b'), three = bill('Add 3', ...two, D); add(b, [three]); a.replace([T(SA, A), three]); from(a, b); assert.deepEqual(kinds(a.store), ['twice']); a.commit(keepOps(crossedChanges(a.store)[0])); assert.deepEqual(told(a.store), []); }
  { const [a, o] = office('a', 'o'); a.replace([T(SA, A)]); clock += 1e4; o.commit([...built([bill('BOQ', ...two)]).ops, ['project', 'rev', 2e12]], undefined, undefined, true); from(a, o); assert.deepEqual(told(a.store), []); }
  // two Replaces, one Add: one line
  { const [a, b, c] = office('a', 'b', 'c'); add(b, [bill('Add 3', ...two)]); a.replace([T(SA, A, ...two)]); from(c, a); c.replace([T(SA, A, ...two)]); from(a, b, c); assert.deepEqual(kinds(a.store), ['beside']); }
});

test('E1: beside a Replace it is said only when lines are really doubled, with their count; beside a Delete or a Put back always', () => {
  const some = (n: number, t: string): L[] => [...Array(n)].map((_, i) => ({ ref: String(i + 1), desc: `${t} item number ${i + 1} as specified`, unit: 'm2', qty: 10 + i }));
  const main = some(12, 'Main works'), ad = some(6, 'Addendum'), ditto: L = { ref: 'x', desc: 'Ditto', unit: 'm2', qty: 10 }, twice_ = (l: L[]) => l.map((x) => ({ ...x, qty: x.qty! * 2 }));
  const one = (lines: L[], change: (a: Pc) => void, o: { addLast?: boolean; knew?: boolean } = {}) => {
    const [a, b] = office('Ana', 'Badr'), doAdd = () => add(b, [bill('Add 3', ...lines)]);
    a.replace([T(...main)]); from(b, a);
    if (!o.addLast) doAdd();
    if (o.knew) from(a, b);
    clock += 6e5; change(a);
    if (o.addLast) { clock += 6e5; doAdd(); }
    const said_ = [[a, b], [b, a]].map((l) => texts(endOf([start, ...l.flatMap((p) => p.log)])));
    assert.deepEqual(said_[0], said_[1]);
    return said_[0];
  };
  const issue = (...l: L[]) => (a: Pc) => { a.replace([T(...main, ...l)]); };
  const line = (n: number, what: string, count = '') => [`Badr's Add 3 (${n} line${n === 1 ? '' : 's'}) came in beside Ana's ${what}, which did not know of it.${count && ` ${count} in Ana's ${what} too.`}`];
  for (const addLast of [false, true]) {
    const beside = (l: L[], c: (a: Pc) => void) => one(l, c, { addLast });
    // nothing is doubled: nothing is said
    assert.deepEqual(beside(ad, issue(A)), [], 'the issue does not have it');
    assert.deepEqual(beside([...ad, ditto], issue(ditto)), [], 'a Ditto is no line of its own');
    assert.deepEqual(beside(ad, issue({ ...ad[0], unit: 'nr' })), [], 'another unit');
    assert.deepEqual(beside(ad, issue({ ...ad[0], qty: 99 }, { ...ad[1], qty: 99 })), [], 'less than half, and other figures');
    // it is
    assert.deepEqual(beside(ad, issue(...ad)), line(6, 'Replace', '6 of its 6 lines are'));
    assert.deepEqual(beside(ad, issue(ad[0])), line(6, 'Replace', '1 of its 6 lines is'), 'one with the same quantity');
    assert.deepEqual(beside(ad, issue(...ad.map((x, i) => ({ ...x, ref: 'Z' + i })))), line(6, 'Replace', '6 of its 6 lines are'), 'other item letters');
    assert.deepEqual(beside(ad, issue(...twice_(ad))), line(6, 'Replace', '6 of its 6 lines are'), 'other quantities');
    assert.deepEqual(beside(ad, issue(...twice_(ad.slice(0, 3)))), line(6, 'Replace', '3 of its 6 lines are'), 'half of it');
    assert.deepEqual(beside([ad[0]], issue(ad[0])), line(1, 'Replace', 'Its line is'));
    const arabic = [{ ref: 'A', desc: 'توريد وتركيب بلاط بورسلين', unit: 'م٢', qty: 5 }, { ref: 'B', desc: 'أعمال العزل المائي للأسطح', unit: 'م٢', qty: 7 }];
    assert.deepEqual(beside([arabic[0]], issue(arabic[0])), line(1, 'Replace', 'Its line is'), 'in any letters');
    assert.deepEqual(beside([arabic[0]], issue({ ...arabic[1], qty: 5 })), [], 'two different lines');
    // beside a Delete and a Put back always
    assert.deepEqual(beside(ad, wipe), line(6, 'Delete'));
    const back = (then: L[]) => (a: Pc) => {
      const [p] = office('p'); p.replace([T(...then)]);
      commitBoq(a, boss, [...putBackOps(a.store, makeBackup(p.store, { projectId: 'h', projectName: 'H', day: '2026-12-23', at: 1, by: 'x' } as never)), noted('put back')], 'p');
    };
    assert.deepEqual(beside(ad, back([A])), line(6, 'Put back'));
    assert.deepEqual(beside(ad, back([A, ...ad])), line(6, 'Put back', '6 of its 6 lines are'));
  }
  for (const c of [issue(...ad), wipe]) assert.deepEqual(one(ad, c, { knew: true }), [], 'it knew of the Add');
  // not doubled any more: the line goes by itself; and what was silent beside one Replace is said beside the next that does double it
  const [a, b, c] = office('Ana', 'Badr', 'Carl');
  add(b, [bill('Add 3', ...ad)]); a.replace([T(...main)]); from(a, b);
  assert.deepEqual(texts(a.store), []);
  clock += 6e5; c.replace([T(...main, ...ad)]); from(a, c);
  assert.ok(crossedChanges(a.store).some((x) => x.kind === 'beside' && x.over.user === 'Carl'));
  from(c, a, b); c.replace([T(...main, ...ad)]); from(a, c);
  assert.ok(!kinds(a.store).includes('beside'));
});

/** 0.23.2: the first import or "Add bills…", and "Undo import" in the report that is still open (its Import.tsx: the top headings go) */
const add23 = (p: Pc, files: FilePlan[]) => {
  const roots = buildModel(p.store).roots, b = planToOps(files, { withRates: false, groupByFile: true, by: 'x' }, { afterOrd: roots.length ? roots[roots.length - 1].ord : null, beforeOrd: null });
  const rev = (): Op => ['project', 'rev', Math.max(Number(p.store.get('project', 'rev') ?? 0) + 1, 1e12)];
  p.commit([...b.ops, rev()], 'Imported BOQ', undefined, true);
  return () => { p.commit([...b.top.map((id): Op => [id, 'del', true]), rev()], 'Undid BOQ import'); };
};
test('mixed 1: "Undo import" of 0.23.2 after somebody changed the BOQ: said by whom and when, and Put back gives what stood just before', async () => {
  const none = () => { const p = new Pc('init'); p.commit([['project', 'fmt', 14], ['project', 'rev', 100]]); return p; };
  const v1 = [file('F.xlsx', [['Floors', [SA, A, B]], ['Walls', [C, D]]])], v2 = [file('F.xlsx', [['Floors', [SA, { ...A, qty: 11 }, two[0]]], ['Walls', [C, { ...D, qty: 90 }]]])];
  const made = (...names: string[]) => { const s = none(), l = names.map((n) => { const p = new Pc(n); p.reads(...s.log); return p; }); return { s, l }; };
  { // the exact case: the window left open while 0.24 replaced the BOQ, whether that PC had read it or not
    for (const had of [true, false]) {
      const { s, l: [old, ana, carl] } = made('Badr', 'Ana', 'Carl'), undo = add23(old, v1);
      from(ana, old); ana.replace(v2);
      const stood = read(ana.store), ids = [...buildModel(ana.store).byId.keys()].sort();
      if (had) from(old, ana);
      clock += 6e5; undo(); from(ana, old);
      assert.deepEqual(read(ana.store), []);
      const both = [[old, ana], [ana, old]].map((o) => crossedChanges(endOf([...s.log, ...o.flatMap((p) => p.log)])));
      assert.deepEqual(both[0], both[1]);
      assert.deepEqual(texts(ana.store), ['The whole BOQ (4 lines) was taken out by Badr (then) with “Undo import” in version 0.23, after Ana (then) had changed it. Put back brings it back as it stood just before.']);
      const [x] = crossedChanges(ana.store);
      assert.deepEqual([x.kind, x.lines, x.by.user, x.over.user, x.other], ['gone', 4, 'Ana', 'Badr', []]);
      assert.ok(x.by.t < x.over.t);
      // left out: nobody is asked again
      from(carl, old, ana); carl.commit(keepOps(x)); assert.deepEqual([read(carl.store), told(carl.store)], [[], []]);
      commitBoq(ana, boss, putBackLostOps(ana.store, x), 'p');
      assert.deepEqual([read(ana.store), [...buildModel(ana.store).byId.keys()].sort(), told(ana.store)], [stood, ids, []], 'the lines, their quantities, and the ids the links go to');
      const o = await read232(ana.store); if (o) assert.deepEqual(o, stood);
    }
  }
  { // only a part: the bills of that import, changed since, beside others
    const { l: [old, ana] } = made('Badr', 'Ana');
    from(old, ana); add(ana, OTHER); from(old, ana);
    const undo = add23(old, v1); from(ana, old);
    ana.replace([...v2, ...OTHER]);
    const stood = read(ana.store);
    from(old, ana); undo(); from(ana, old);
    assert.deepEqual(read(ana.store).filter((l) => l.includes('|')), ['E|Rubber skirting to the gym|m|4']);
    assert.deepEqual(texts(ana.store), ['4 lines were taken out by Badr (then) with “Undo import” in version 0.23, after Ana (then) had changed them. Put back brings them back as they stood just before.']);
    commitBoq(ana, boss, putBackLostOps(ana.store, crossedChanges(ana.store)[0]), 'p');
    assert.deepEqual([read(ana.store), told(ana.store)], [stood, []]);
  }
  { // a line that was out before stays out, and only an issue imported since comes back with its lines alone
    const { l: [old, ana] } = made('Badr', 'Ana'), undo = add23(old, v1);
    from(ana, old); ana.replace(v2); from(old, ana); undo(); from(ana, old);
    add(ana, [file('F.xlsx', [['Floors', [SA, two[0]]]])]);
    assert.deepEqual(read(ana.store).filter((l) => l.includes('|')), ['A|Waterproofing to the podium slab|m2|700'], 'nothing it did not bring');
    assert.deepEqual(crossedChanges(ana.store).map((c) => [c.kind, c.lines]), [['gone', 3]], 'and the others are still asked about');
    ana.replace(v1);
    assert.deepEqual(told(ana.store), [], 'the whole BOQ was changed since, with that in front of her');
  }
});

test('mixed 1: 400 made-up days that end with "Undo import" on 0.23.2: said exactly when 0.24 had changed what went, and Put back gives what stood', () => {
  let st = 11;
  const rnd = (n: number) => { st = (st + 0x6D2B79F5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; };
  const pool = [A, B, C, D, E, ...two], count = { said: 0, all: 0, part: 0, silent: 0 };
  for (let day = 0; day < 400; day++) {
    const s = new Pc('init'); s.commit([['project', 'fmt', 14], ['project', 'rev', 100]]);
    const [old, ana, carl] = ['Badr', 'Ana', 'Carl'].map((n) => { const p = new Pc(n); p.reads(...s.log); return p; });
    const files = (n: string) => [file(n + '.xlsx', ['Floors', 'Walls'].slice(0, 1 + rnd(2)).map((b) => [b, [SA, ...pool.filter(() => rnd(2)).map((l) => ({ ...l, qty: rnd(3) ? l.qty : rnd(50) }))]]))];
    if (rnd(2)) { add(carl, files('G')); from(old, carl); from(ana, carl); }
    const undo = add23(old, files('F'));
    from(ana, old); if (rnd(2)) from(carl, old);
    for (let k = rnd(4); k > 0; k--) {
      const p = rnd(3) ? ana : carl, r = rnd(6), to = p === ana ? carl : ana;
      if (r < 3) p.replace([...files('F'), ...(rnd(2) ? files('G') : [])]); else if (r === 3) wipe(p); else add(p, files(rnd(2) ? 'F' : 'H'));
      if (rnd(3)) from(to, p);
      crossedChanges(to.store);
      if (rnd(2)) from(old, p);
    }
    from(ana, carl, old); from(carl, ana, old); clock += 1e6; if (rnd(2)) from(old, ana, carl);
    const before = read(ana.store), was = new Map([...buildModel(ana.store).byId]), n0 = old.log.length;
    undo(); from(ana, old); from(carl, old);
    const now = buildModel(ana.store).byId, went = [...was.values()].filter((n) => n.type === 'item' && !now.has(n.id)), u = old.log[n0].s;
    // (an undo that was made without knowing can have the lower stamp: then it took nothing)
    const touched = went.some((n) => { for (let x: string | null = n.id; x && x !== UNFILED; x = ana.store.get(x, 'parent') as string | null) if (!now.has(x) && ana.store.hist.get(x)!.some((h) => h.w !== old.clock.writer && h.s < u)) return true; return false; });
    const x = crossedChanges(ana.store).filter((c) => c.undo);
    assert.deepEqual(crossedChanges(carl.store).filter((c) => c.undo), x);
    assert.equal(x.length, touched ? 1 : 0, `day ${day}`);
    if (!touched) { count.silent++; continue; }
    count.said++; if (x[0].all) count.all++; else count.part++;
    assert.deepEqual(x[0].rows.filter((id) => ana.store.get(id, 'type') === 'item').sort(), went.map((n) => n.id).sort(), `day ${day}`);
    commitBoq(ana, boss, putBackLostOps(ana.store, x[0]), 'p');
    assert.deepEqual(read(ana.store), before, `day ${day}`);
    assert.ok(!crossedChanges(ana.store).some((c) => c.undo));
  }
  assert.ok(count.all > 20 && count.part > 20 && count.silent > 20, JSON.stringify(count));
});

test('mixed 1: nothing is said of an undone import nobody touched, nor of Delete, Undo and changes that are 0.24.0\'s, nor of 0.23.2 alone', () => {
  const start_ = () => { const s = new Pc('init'); s.commit([['project', 'fmt', 14], ['project', 'rev', 100]]); return ['Badr', 'Ana'].map((n) => { const p = new Pc(n); p.reads(...s.log); return p; }); };
  const v1 = [file('F.xlsx', [['Floors', [SA, A, B]]])];
  { const [old, ana] = start_(), undo = add23(old, v1); from(ana, old); undo(); from(ana, old); assert.deepEqual([read(ana.store), told(ana.store)], [[], []]); }
  { // other bills came in meanwhile: nobody touched these
    const [old, ana] = start_(), undo = add23(old, v1); from(ana, old); add(ana, OTHER); from(old, ana); undo(); from(ana, old);
    assert.deepEqual([read(ana.store).length, told(ana.store)], [2 + 0, []]); }
  { // she had deleted it herself
    const [old, ana] = start_(), undo = add23(old, v1); from(ana, old); wipe(ana); from(old, ana); undo(); from(ana, old); assert.deepEqual(told(ana.store), []); }
  { // the Replace came after the undo, without knowing of it: it stands
    const [old, ana] = start_(), undo = add23(old, v1); from(ana, old); undo(); clock += 6e5; ana.replace([file('F.xlsx', [['Floors', [SA, A]]])]); from(ana, old);
    assert.deepEqual([read(ana.store).filter((l) => l.includes('|')).length, told(ana.store)], [1, []]); }
  { // 0.24's own: the import undone, the BOQ replaced and deleted
    const [, ana] = start_(), one = add(ana, v1); undoImport(ana, boss, one); assert.deepEqual(told(ana.store), []);
    add(ana, v1); ana.replace(OTHER); wipe(ana); assert.deepEqual(told(ana.store), []); }
  { // all by 0.23.2, long before anybody had 0.24: another one's change of a quantity, then the undo
    const [old, o2] = start_(), undo = add23(old, v1); from(o2, old);
    const line_ = [...buildModel(o2.store).byId.values()].find((n) => n.desc === A.desc)!;
    o2.commit([[line_.id, 'qty', 77], ['project', 'rev', 1.1e12]], 'New issue'); from(old, o2); undo(); from(o2, old); assert.deepEqual(told(o2.store), []);
    const c = new Pc('c'); from(c, o2, old); add(c, OTHER); assert.deepEqual(told(c.store), []); }
});

test('D4: what an administrator put back is answered: it is not asked about again as lines beside that change', () => {
  const [a, b] = office('a', 'b');
  from(b, a); wipe(a); from(b, a);
  add(b, [T(SA, C, D)]);
  a.replace([T({ h: 'Section B' }, B)]); wipe(a);
  from(a, b);
  const gone = crossedChanges(a.store).filter((c) => c.kind === 'gone');
  assert.deepEqual([kinds(a.store), gone[0]?.lines], [['gone'], 2]);
  commitBoq(a, boss, putBackLostOps(a.store, gone[0]), 'p');
  assert.equal(read(a.store).filter((l) => !l.startsWith('#')).length, 2);
  assert.deepEqual(told(a.store), []);
});

test('D5: Put back brings back what it names, and nothing else: the other lines under that heading keep their own line', async () => {
  const [a, b, c] = office('a', 'b', 'c');
  wipe(a); from(b, a); from(c, a);
  const one = add(c, [T(SA, A)]);
  add(a, [T(SA, B)]);
  add(b, [T(SA, C, D)]);
  undoImport(c, boss, one);
  from(a, b, c);
  const list = () => crossedChanges(a.store).map((x) => [x.kind, x.by.user, x.lines].join(' ')).sort();
  assert.deepEqual(list(), ['gone a 1', 'gone b 2']);
  commitBoq(a, boss, putBackLostOps(a.store, crossedChanges(a.store).find((x) => x.by.user === 'b')!), 'p');
  assert.deepEqual(read(a.store).filter((l) => !l.startsWith('#')), ['C', 'D'].map((r) => { const l = r === 'C' ? C : D; return [r, l.desc, l.unit, l.qty].join('|'); }));
  assert.deepEqual(list(), ['gone a 1'], 'the third one is still asleep, and still said');
  const old = await read232(a.store); if (old) assert.deepEqual(old, read(a.store));
  commitBoq(a, boss, putBackLostOps(a.store, crossedChanges(a.store)[0]), 'p');
  assert.deepEqual([read(a.store).filter((l) => !l.startsWith('#')).length, list()], [3, []]);
});

test('D7: 200 changes are named: a change made by a PC that was away for 150 others is still said', () => {
  const [a, z] = office('a', 'z');
  z.replace([T(SA, A, D)]);
  const size = () => JSON.stringify(a.log[a.log.length - 1].o.filter(([e]) => e === 'project')).length;
  for (let k = 0; k < 150; k++) a.replace([T(SA, { ...A, qty: k })]);
  from(a, z);
  assert.deepEqual(told(a.store), ['changed z a D A']);
  for (let k = 0; k < 60; k++) a.replace([T(SA, { ...A, qty: k })]);
  assert.ok(size() < 2000, `${size()} characters more in a change of the BOQ`);
});

test('D6: people draw meanwhile: with nothing new to find a look takes a moment, whatever crossed before', () => {
  const big = (v: number) => file('T.xlsx', [...Array(20)].map((_, b) => ['Bill ' + b, [...Array(200)].map((_, i) => ({ ref: String(i), desc: `line ${b}.${i} supply and install complete`, unit: 'm2', qty: i + v }))]));
  const [a, b] = office('a', 'b');
  for (let v = 0; v < 5; v++) a.replace([big(v)]);
  from(b, a); a.replace([big(7)]); b.replace([big(8)]); from(a, b);
  let n = 0;
  const look = (what: string, kinds_: string[], change = () => { a.commit([['qx_1', 'type', 'item'], ['qx_1', 'qa', 'a'], ['qx_1', 'desc', 'x' + n++]]); }) => {
    assert.deepEqual(kinds(a.store), kinds_, what);
    const ms = [...Array(9)].map(() => { change(); const t = performance.now(); crossedChanges(a.store); return performance.now() - t; }).sort((x, y) => x - y);
    assert.ok(ms[4] < 10, `${what}: ${ms.map((x) => x.toFixed(1)).join(' ')} ms`);
  };
  const one = () => { add(a, [bill('Zed ' + n++, { ref: 'A', desc: 'extra ' + n, unit: 'm', qty: n })]); };
  look('open', ['changed']);
  a.commit(keepOps(crossedChanges(a.store)[0]));
  look('kept', []);
  look('kept, and bills added', [], one);
  from(b, a); one(); add(b, [bill('Yot', A)]); from(a, b);
  look('two Adds that did not know of each other, nothing to say', []);
  look('the same, and bills added', [], one);
});
