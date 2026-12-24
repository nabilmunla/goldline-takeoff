// 0.24.0, what the lanes build on (docs/r024/PLAN.md, Contracts): the parts that are final from the start - sharing a figure
// exactly, rounding it, what a thing is, the sign's words, who may write - and that the rest leaves every figure as it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { summarize, summarizeByType, miscSummary } from '../src/engine/qto/finishes';
import { takeoffTotals } from '../src/engine/qto/bridge';
import { shareOut, round3, splitItem, splitFinish, splitAtom, splitTargets, type Split } from '../src/engine/qto/peoplesplit';
import { NO_FILTER, WHAT_KEYS, WHAT_LABEL, filterWords, isOn, shapeShown, shownAtoms, shownFinish, shownQty, shownTarget, whatOf, whatOfFinish, whatsHere, whatsOf, type ShowFilter } from '../src/engine/qto/showfilter';
import { coverageOf } from '../src/engine/qto/coverage';
import { alignBetween, ghostsOn, nearlyWhole, placeOf, toOutline } from '../src/engine/qto/crosssheet';
import { binOps, isBinned, renameOps, restoreOps, shownName } from '../src/engine/projbin';
import { commitBoq, deleteBoqOps, planReplace } from '../src/engine/boqwrite';

let stamp = 0;
const store = (ops: Op[], who = 'nabil') => { const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: who, a: who, t: 0, o: ops }); return s; };
const J = (v: unknown) => JSON.stringify(v);
const sum = (s: Split) => { let t = 0; for (const v of s.values()) t += v; return t; };
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: string, p: number[], f: Record<string, string | number> = {}): Op[] => [[id, 'ti', ti], [id, 'dwg', 'd1'], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p)], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];

/** (1 point = 1 m) a room of Sara's 6 × 4 with a soffit and a false ceiling Ahmed drew, a wall, a slab, a count of openings */
function job(): QtoModel {
  return buildQtoModel(store([
    ['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1], ['dwg:d2', 'name', 'A-201.pdf'], ['pg:d2.0', 'sc', 1],
    ['dh:g', 'name', 'x'],
    ...item('ti:room', 'room', { owner: 'sara', cs: true, rmh: 3, fc: 'FT-01', wc: 'PT-01', kc: 'SK-01', cc: 'PT-05', hs: 0.1 }), ...shape('sh:r', 'ti:room', 'poly', [0, 0, 6, 0, 6, 4, 0, 4], { by: 'sara' }),
    ...item('ti:ceil', 'area', { owner: 'ahmed', rm: 'ti:room', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }), ...shape('sh:c', 'ti:ceil', 'poly', [0, 0, 3, 0, 3, 4, 0, 4], { by: 'ahmed' }),
    ...item('ti:wall', 'wall', { owner: 'ahmed', h: 3 }), ...shape('sh:w', 'ti:wall', 'line', [0, 9, 10, 9], { by: 'ahmed' }),
    ...item('ti:slab', 'area', { sk: 'slab', d: 0.2 }), ...item('ti:win', 'count', { ow: 1.2, oh: 1.5 }), ...item('ti:paint', 'area', { fcode: 'PT-09' }), ...shape('sh:p', 'ti:paint', 'poly', [20, 0, 22, 0, 22, 2, 20, 2]),
    ['b:l1', 'bt', 'item'], ['b:l1', 'desc', 'Block wall'], ['b:l1', 'unit', 'm2'], ['lk:1', 'ti', 'ti:wall'], ['lk:1', 'to', 'b:l1'], ['lk:1', 'q', 'area'],
    ['dm:t', 'desc', 'Paint'], ['dm:t', 'unit', 'm2'], ['lk:2', 'ti', 'ti:paint'], ['lk:2', 'to', 'dm:t'], ['lk:2', 'q', 'area'],
  ]), null);
}

test('shareOut: the shares add up to the figure to the last bit, in proportion, none of the other sign', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < 50000; k++) {
    const total = (rnd() - 0.3) * 10 ** (rnd() * 12 - 5), g = new Map<string, number>();
    for (let i = 0; i < 1 + rnd() * 7; i++) g.set('u' + i, rnd() < 0.15 ? 0 : rnd() * 10 ** (rnd() * 8 - 4));
    const s = shareOut(total, g, 'x');
    assert.equal(sum(s), total, J([...g]) + ' of ' + total);
    for (const v of s.values()) assert.ok(v * total >= 0, 'no share of the other sign');
  }
  const s = shareOut(66, new Map([['sara', 20], ['ahmed', 10], ['omar', 0], ['off', -3]]), 'x');
  assert.deepEqual([...s], [['ahmed', 22], ['sara', 44]], 'nothing measured: no share');
  assert.deepEqual([...shareOut(5, new Map(), 'sara')], [['sara', 5]], 'a typed quantity: its owner');
  assert.deepEqual([...shareOut(5, new Map([['a', 0]]), '')], [['', 5]]);
});

test('round3: three decimals that add up to the figure, digit for digit, the same on every PC', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < 20000; k++) {
    const total = (rnd() - 0.3) * 10 ** (rnd() * 6 - 2), g = new Map<string, number>();
    for (let i = 0; i < 1 + rnd() * 9; i++) g.set('u' + i, rnd() ** 3);
    const s = shareOut(total, g, ''), r = round3(s, total);
    const mm = [...r.values()].reduce((t, v) => t + Math.round(v * 1000), 0);
    assert.equal(mm, Math.sign(total) * Math.round(Math.abs(total) * 1000) + 0);
    for (const [u, v] of r) assert.ok(Math.abs(v - s.get(u)!) < 0.001 + 1e-9, 'never a whole step away');
  }
  assert.deepEqual([...round3(new Map([['b', 1 / 3], ['c', 1 / 3], ['a', 1 / 3]]), 1)], [['b', 0.333], ['c', 0.333], ['a', 0.334]], 'even: by username');
  assert.deepEqual([...round3(new Map(), 0)], []);
});

test('every split is whole; the filter hides what it leaves out and changes no figure', () => {
  const m = job(), some: ShowFilter = { people: new Set(['ahmed']), what: new Set(['ceiling']), only: new Set(['ti:ceil']), heads: [''] };
  assert.equal(sum(splitItem(m, 'ti:wall', 'area')), 30);
  assert.equal(splitItem(m, 'ti:none', 'area').size, 0);
  assert.ok(m.fin.atoms.length >= 5);
  for (const a of m.fin.atoms) assert.equal(sum(splitAtom(m, a)), a.qty, a.id);
  for (const f of m.fin.qty.get('ti:room')!.finishes) assert.equal(sum(splitFinish(m, 'ti:room', f.key)), f.qty, f.key);
  const totals = takeoffTotals([{ id: 'q', model: m }]);
  assert.deepEqual([...splitTargets(m)].map(([id, s]) => [id, sum(s)]), [...totals], 'the same lines and totals as the sync writes');
  assert.deepEqual([...totals.keys()], ['l1', 'qx_t']);
  {
    const f = NO_FILTER;
    assert.deepEqual(shownAtoms(m, f).map((x) => x.qty), m.fin.atoms.map((a) => a.qty));
    assert.deepEqual(shownQty(m, 'ti:wall', 'area', f), { shown: 30, all: 30 });
    assert.deepEqual(shownFinish(m, 'ti:room', 'floor', f), { shown: 24, all: 24 });
    assert.deepEqual(shownTarget(m, 'l1', f), { shown: 30, all: 30 });
    assert.deepEqual(shownTarget(m, 'qx_t', f), { shown: 4, all: 4 });
    assert.equal(coverageOf(m, 'd1', 0, f).rooms, 0);
  }
  // Ahmed's, a false ceiling, that one only: nothing else is left (people alone: r024-filter.test.ts)
  assert.deepEqual(shownAtoms(m, some).map((x) => [x.atom.id, x.qty]), [['ti:room/ti:ceil', 12]]);
  assert.deepEqual(shownQty(m, 'ti:wall', 'area', some), { shown: 0, all: 30 });
  assert.deepEqual(shownFinish(m, 'ti:room', 'floor', some), { shown: 0, all: 24 });
  assert.deepEqual(shownTarget(m, 'l1', some), { shown: 30, all: 30 }, 'the BOQ tab: people only');
  assert.deepEqual(shownTarget(m, 'qx_t', some), { shown: 4, all: 4 }, 'nobody known: always there');
  assert.equal(coverageOf(m, 'd1', 0, some).rooms, 1);
  assert.deepEqual(m.shapes.filter((s) => shapeShown(m, s, some)).map((s) => s.id), ['sh:c']);
  assert.deepEqual(m.shapes.filter((s) => shapeShown(m, s, { ...NO_FILTER, people: some.people })).map((s) => s.id), ['sh:c', 'sh:p', 'sh:w']);
  assert.equal(m.shapes.every((s) => shapeShown(m, s, NO_FILTER)), true);
  // the summaries made from the shown atoms: with nothing filtered, the same as ever
  const shown = shownAtoms(m, NO_FILTER).map((x) => ({ ...x.atom, qty: x.qty }));
  assert.deepEqual(summarize(m, ['room'], undefined, shown), summarize(m, ['room']));
  assert.deepEqual(summarizeByType(m, undefined, shown), summarizeByType(m));
  assert.deepEqual(miscSummary(m, undefined, shown), miscSummary(m));
});

test('v0.25.0 the Show menu offers what is there: blockwork with doors placed on it is not "Walls: none yet, Doors: none"', () => {
  const m = job(), only = (kinds: string[], doors: boolean) => whatsHere({ ...m, items: m.items.filter((i) => kinds.includes(i.kind)), openingsByShape: new Map(doors ? [['sh:w', [{ id: 'do:1' }]]] : []) } as unknown as typeof m);
  assert.deepEqual(only(['wall'], true).offer, ['block', 'door']);
  assert.deepEqual(only(['wall'], false).offer, ['block']);
  // with a room, every finish of rooms can be asked for: the rooms without it are hatched
  assert.ok(whatsHere(m).offer.includes('bulkhead') && !whatsHere(m).has.has('bulkhead'));
});

test('what a thing is; the sign says it in the same words everywhere', () => {
  const m = job(), I = (id: string) => m.itemById.get(id)!;
  assert.deepEqual(['ti:room', 'ti:ceil', 'ti:wall', 'ti:slab', 'ti:win', 'ti:paint'].map((id) => whatOf(m, I(id))), [null, 'ceiling', 'block', 'struct', 'door', 'other']);
  assert.deepEqual([...whatsOf(m, I('ti:room'))].sort(), ['ceiling', 'floor', 'skirting', 'soffit', 'wall']);
  assert.deepEqual(new Set(m.fin.atoms.map((a) => a.id + '=' + whatOf(m, a))), new Set(['ti:room/floor=floor', 'ti:room/wall=wall', 'ti:room/skirting=skirting', 'ti:room/ceiling=soffit', 'ti:room/ti:ceil=ceiling', 'ti:paint=other']));
  assert.equal(whatOfFinish(m, 'ti:room', { key: 'ti:ceil>above', type: 'Ceiling' }), 'soffit');
  assert.equal(WHAT_KEYS.length, Object.keys(WHAT_LABEL).length);
  const names: Record<string, string> = { sara: 'Sara Khan', ahmed: 'Ahmed Ali' }, w = (f: Partial<ShowFilter>, me = '') => filterWords(m, { ...NO_FILTER, ...f }, (u) => names[u] ?? u, me);
  assert.equal(isOn(NO_FILTER), false); assert.equal(w({}), '');
  assert.equal(w({ people: new Set(['ahmed']), what: new Set(['ceiling']) }), 'Showing only: Ahmed Ali · False ceilings');
  assert.equal(w({ people: new Set(['sara', 'ahmed']), what: new Set(['ceiling', 'floor']) }), 'Showing only: Ahmed Ali, Sara Khan · Floors, False ceilings');
  assert.equal(w({ people: new Set(['sara']) }, 'sara'), 'Showing only: yours');
  assert.equal(w({ people: new Set(['a', 'b', 'c', 'd']) }), 'Showing only: 4 people');
  assert.equal(w({ only: new Set(['ti:room/floor']), heads: [''] }), 'Showing only: room – Floor finish · (no heading)');
});

test('another sheet: 2 % or 0.1 m² is the whole room; nothing is placed yet', () => {
  for (const [a, r, yes] of [[20.4, 20, true], [19.6, 20, true], [20.41, 20, false], [2.1, 2, true], [1.89, 2, false], [0, 0, false]] as const) assert.equal(nearlyWhole(a, r), yes, `${a} of ${r}`);
  const m = job(), s = m.shapes.find((x) => x.id === 'sh:c')!;
  assert.equal(placeOf(m, s), 'here');
  assert.equal(placeOf(m, { ...s, dwg: 'd2' }), 'old');
  assert.equal(toOutline(m, { ...s, dwg: 'd2' }), null);
  assert.equal(alignBetween(m, { dwg: 'd1', pg: 0 }, { dwg: 'd2', pg: 0 }), null);
  assert.deepEqual(ghostsOn(m, 'd2', 0), []);
});

test('names and the bin: administrators only', () => {
  const acc = store([['user:boss', 'name', 'Boss'], ['user:boss', 'role', 'admin'], ['user:boss', 'active', true], ['user:qs', 'name', 'Q'], ['user:qs', 'role', 'qs'], ['user:qs', 'active', true], ['proj:p1', 'owner', 'qs']], 'boss');
  for (const f of [() => renameOps(acc, 'qs', 'p1', 'X'), () => binOps(acc, 'qs', 'p1'), () => restoreOps(acc, 'qs', 'p1'), () => binOps(acc, '', 'p1')]) assert.throws(f, /Only an administrator/);
  assert.deepEqual(renameOps(acc, 'boss', 'p1', '  Tower   B '), [['proj:p1', 'nm', 'Tower B']]);
  assert.deepEqual(renameOps(acc, 'boss', 'p1', ' '), [['proj:p1', 'nm', null]]);
  assert.deepEqual(binOps(acc, 'boss', 'p1', 5), [['proj:p1', 'bin', '{"t":5,"by":"boss"}']]);
  assert.deepEqual(restoreOps(acc, 'boss', 'p1'), [['proj:p1', 'bin', null]]);
  assert.equal(shownName(acc, { id: 'p1', name: 'Tower' }), 'Tower');
  assert.equal(isBinned(acc, 'p1'), null);
});

test('commitBoq: the door to a hub', () => {
  const hub = store([['project', 'creator', 'qs'], ['project', 'fmt', 14], ['project', 'rev', 7]]);
  const wrote: Op[][] = [], said: unknown[] = [];
  const session = (readOnly = false) => ({ store: hub, meta: {} as never, readOnly, commit: (ops: Op[], label?: string, o?: { recordUndo?: boolean }) => { if (readOnly) return null; wrote.push(ops); said.push([label, o]); hub.apply({ s: 'z' + String(++stamp).padStart(9, '0') + '~t', w: 't', u: 't', a: 't', t: 0, o: ops }); return {} as never; } });
  const line: Op[] = [['l1', 'type', 'item'], ['l1', 'desc', 'Tiles'], ['l1', 'ord', 'a0']], qs = { username: 'qs', isAdmin: false }, boss = { username: 'boss', isAdmin: true };
  assert.throws(() => commitBoq(session(), { username: 'other', isAdmin: false }, line, 'x'), /Only an administrator/);
  assert.throws(() => commitBoq(session(true), boss, line, 'x'), /view only/);
  assert.equal(wrote.length, 0, 'nothing written');
  commitBoq(session(), qs, line, 'Imported BOQ');
  assert.equal(wrote.length, 1, 'the take-off\'s maker brings the first BOQ in');
  assert.ok(Number(wrote[0].find(([e, f]) => e === 'project' && f === 'rev')![2]) > 7, 'with a new revision');
  assert.deepEqual(said, [['Imported BOQ', { recordUndo: false }]]);
  assert.throws(() => commitBoq(session(), qs, [['l1', 'desc', 'Y']], 'x'), /Only an administrator/, 'later ones: administrators');
  commitBoq(session(), boss, [['l1', 'desc', 'Marble'], ['project', 'rev', 99999999999999]], 'Changed');
  // (review C2, C6: what it knew of goes first, its revision last: a PC that has only a part of it can tell)
  assert.deepEqual([wrote[1][0].slice(0, 2), wrote[1].slice(1)], [['project', 'boqSaw'], [['l1', 'desc', 'Marble'], ['project', 'rev', 99999999999999]]], 'a revision given is kept');
  commitBoq(session(), boss, [], 'nothing');
  assert.equal(wrote.length, 2);
  const del = deleteBoqOps(hub);
  assert.deepEqual(del.filter(([e]) => e !== 'project'), [['l1', 'del', true]]);
  assert.deepEqual(del[0], ['project', 'boqWhole', true], 'a change of the whole BOQ says so (hub.ts boqChanges)');
  const plan = planReplace(hub, [{ id: 'q', name: 'Q', store: null }], []);
  assert.deepEqual([plan.kept.length, plan.changed.length, plan.added.length, plan.unread], [0, 0, 0, 1]);
});
