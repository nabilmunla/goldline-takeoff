// Several finishes on the lines of one length (docs/r031/PLAN.md, A1 to A11, A14, A17, A19): each a take-off of its own that shares
// the first one's lines and follows its height, Times and openings until it has its own.
// Run: node --import tsx --test --test-force-exit tests/r031-linefins.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/engine/store';
import type { FsApi, Op } from '../src/engine/types';
import { makeBackup, restoreOps } from '../src/engine/backups';
import { createProject } from '../src/engine/projects';
import { ProjectSession } from '../src/engine/session';
import { BASE_FORMAT, DATA_FORMAT, FORMAT_LINE_FINS, FORMAT_V25 } from '../src/engine/version';
import { buildQtoModel, mainMeasure, shareLines, type QtoModel, type Shape } from '../src/engine/qto/model';
import { linkOps, openingOps } from '../src/engine/qto/ops';
import { addLineFinishOps, holdsLineFinFormat, needsLineFinFormat, ownLineOps, withLineFinishes } from '../src/engine/qto/linefins';

const nodefs: FsApi = createRequire(import.meta.url)('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'r031-linefins-'));
type Pt = [number, number];
const M = 20; // sheet points for 1 m
const P = (x: number, y: number): Pt => [x * M, y * M];
let n = 0;
const add = (s: Store, ...o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o });
const item = (id: string, kind: string, o: Record<string, unknown> = {}): Op[] => Object.entries({ kind, name: id, ord: 'a' + id, ...o }).map(([f, v]) => ['ti:' + id, f, v] as Op);
const shape = (id: string, ti: string, k: 'line' | 'pt', pts: Pt[], o: Record<string, unknown> = {}): Op[] =>
  Object.entries({ ti: 'ti:' + ti, dwg: 'dwg:d1', pg: 0, k, p: JSON.stringify(pts.flat()), ...o }).map(([f, v]) => ['sh:' + id, f, v] as Op);
const build = (s: Store, viewer: Parameters<typeof buildQtoModel>[1] = null) => buildQtoModel(s, viewer);
const door = openingOps({ sh: 'sh:a', x: 5 * M, y: 3 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }).ops;
const win = openingOps({ sh: 'sh:a', x: 9 * M, y: 3 * M, k: 'open', door: null, tag: '', w: 2, h: 1, lint: true, sill: 1 }).ops;

/** the finish the button makes; `h`: the height then typed on it */
function finish(s: Store, h?: number): string {
  const r = addLineFinishOps(build(s), 'ti:a', 'omar')!;
  add(s, ...r.ops);
  if (h) add(s, [r.id, 'h', h]);
  return r.id;
}
/** 10 m of Plaster, 3 m high, with P (nothing typed) and T (1.2 m high) on its line */
function base(...ops: Op[]): { s: Store; p: string; t: string } {
  const s = new Store();
  add(s, ['dwg:d1', 'title', 'A-101'], ['dwg:d1', 'name', 'A-101'], ['dwg:d1', 'pages', 1], ['pg:dwg:d1.0', 'w', 1000], ['pg:dwg:d1.0', 'h', 700], ['pg:dwg:d1.0', 'sc', 1 / M], ['pg:dwg:d1.0', 'scl', '1:100'],
    ['ds:1', 'tag', 'D01'], ['ds:1', 'sw', 1], ['ds:1', 'sh', 2.1]);
  add(s, ...item('a', 'line', { name: 'Plaster', h: 3, owner: 'omar' }), ...shape('a', 'a', 'line', [P(3, 3), P(13, 3)]));
  const p = finish(s), t = finish(s, 1.2);
  if (ops.length) add(s, ...ops);
  return { s, p, t };
}
const close = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) < 1e-6, `${what}: ${got} is not ${want}`);
/** Plaster, P and T in m² */
function areas(x: { s: Store; p: string; t: string }, want: [number, number, number], what: string): QtoModel {
  const m = build(x.s);
  ['ti:a', x.p, x.t].forEach((id, i) => close(m.qty.get(id)!.area, want[i], `${what} ${['Plaster', 'P', 'T'][i]}`));
  return m;
}

test('A1 to A4: each finish at its height, doors and windows up to it, the first height followed', () => {
  areas(base(), [30, 30, 12], 'A1');
  areas(base(...door), [27.9, 27.9, 10.8], 'A2');
  const x = base(...door, ...win);
  areas(x, [25.9, 25.9, 10.4], 'A3');
  add(x.s, ['ti:a', 'h', 2.8]);
  areas(x, [23.9, 23.9, 10.4], 'A4');
});

test('A5 to A7: openings left in and Times are the first one\'s until typed, waste is always its own', () => {
  const x = base(...door, ...win);
  add(x.s, ['ti:a', 'dmin', 0.5]);
  assert.equal(areas(x, [25.9, 25.9, 10.8], 'A5').qty.get(x.t)!.keptOpenings, 1);
  add(x.s, [x.t, 'dmin', 0]);
  areas(x, [25.9, 25.9, 10.4], 'A5, every opening off T');
  add(x.s, ['ti:a', 'dmin', null], [x.t, 'dmin', null], ['ti:a', 'x', 2]);
  areas(x, [51.8, 51.8, 20.8], 'A6');
  add(x.s, [x.t, 'x', 1]);
  areas(x, [51.8, 51.8, 10.4], 'A6, T with Times 1 of its own');
  add(x.s, ['ti:a', 'x', null], [x.t, 'x', null], [x.t, 'waste', 10]);
  areas(x, [25.9, 25.9, 11.44], 'A7');
  add(x.s, ['ti:a', 'waste', 5]);
  areas(x, [27.195, 25.9, 11.44], 'A7, waste on Plaster stays on Plaster');
});

test('A8: the first height emptied: P is a length too, T keeps its area', () => {
  const x = base(...door);
  add(x.s, ['ti:a', 'h', null]);
  const m = build(x.s);
  close(m.qty.get('ti:a')!.len, 9, 'Plaster');
  close(m.qty.get(x.p)!.len, 9, 'P');
  close(m.qty.get(x.t)!.area, 10.8, 'T');
  assert.deepEqual(['ti:a', x.p, x.t].map((id) => mainMeasure(m.itemById.get(id)!)), ['len', 'len', 'area']);
});

test('A9: openings counted elsewhere come off every finish, until one has a list of its own', () => {
  const x = base(...item('w', 'count', { ow: 1.5, oh: 1.5 }), ...shape('w1', 'w', 'pt', [P(4, 8)]), ...shape('w2', 'w', 'pt', [P(6, 8)]), ['ti:a', 'ded', '["ti:w"]']);
  assert.equal(areas(x, [25.5, 25.5, 7.5], 'A9').itemById.get(x.t)!.own!.ded, null);
  // (as the panel takes one off)
  add(x.s, [x.t, 'ded', '[]'], [x.t, 'dd:ti:w', false]);
  assert.deepEqual(areas(x, [25.5, 25.5, 12], 'A9, off the list of T').itemById.get(x.t)!.own!.ded, []);
  // (undone: as the first one again)
  add(x.s, [x.t, 'ded', null], [x.t, 'dd:ti:w', null]);
  areas(x, [25.5, 25.5, 7.5], 'A9, undone');
});

test('A10: a height emptied again follows the first one', () => {
  const x = base(...door, ...win);
  add(x.s, [x.t, 'h', null]);
  areas(x, [25.9, 25.9, 25.9], 'A10');
});

test('A11: no door is counted, the line is there once, each take-off is 10 m long', () => {
  const s = base().s, one = new Store();
  add(one, ...item('a', 'line', { h: 3 }), ...shape('a', 'a', 'line', [P(3, 3), P(13, 3)]), ...door);
  assert.equal(build(one).doorCount.size, 0);
  add(s, ...door);
  const m = build(s), fins = m.finsByLine.get('ti:a')!;
  assert.equal(m.doorCount.size, 0);
  assert.deepEqual([m.shapes.length, m.shapesByPage.get('dwg:d1.0')!.length], [1, 1]);
  assert.equal(m.shapes[0].ti, 'ti:a');
  for (const id of ['ti:a', ...fins]) { close(m.qty.get(id)!.len, 10, id); assert.equal(m.shapesByItem.get(id), m.shapesByItem.get('ti:a')); }
  // the shapes of a sheet, by take-off
  const by = new Map<string, Shape[]>([['ti:a', m.shapes]]);
  shareLines(m, by);
  assert.deepEqual([...by.keys()], ['ti:a', ...fins]);
  // (nothing of the first one there: nothing of its finishes)
  const none = new Map<string, Shape[]>();
  shareLines(m, none);
  assert.equal(none.size, 0);
});

test('A14: T deleted leaves the rest; Plaster deleted by an older PC takes its finishes out of the model, undone they are back', () => {
  const x = base(...door);
  const lk = linkOps(x.p, 'b:L1', 'area', 1).ops;
  add(x.s, ['b:L1', 'bt', 'item'], ['b:L1', 'desc', 'Paint'], ['b:L1', 'unit', 'm2'], ...lk);
  assert.equal(build(x.s).links.length, 1);
  add(x.s, [x.t, 'del', true]);
  let m = build(x.s);
  assert.deepEqual(m.items.map((i) => i.id), ['ti:a', x.p]);
  assert.deepEqual([m.shapes.length, m.roomOpenings.length], [1, 1]);
  close(m.qty.get(x.p)!.area, 27.9, 'P');
  add(x.s, [x.t, 'del', null], ['ti:a', 'del', true]);
  m = build(x.s);
  assert.deepEqual([m.items.length, m.itemById.size, m.qty.size, m.links.length, m.finsByLine.size, m.tree.get('')?.length ?? 0], [0, 0, 0, 0, 0, 0]);
  add(x.s, ['ti:a', 'del', null]);
  m = areas(x, [27.9, 27.9, 10.8], 'A14, back');
  assert.equal(m.links.length, 1);
});

test('a finish is one only on a plain length', () => {
  const x = base();
  add(x.s, ...item('b', 'area'), ...item('r', 'room'), ...item('c', 'line', { rm: 'ti:r', rk: 'add', rcat: 'wall' }));
  for (const bad of ['ti:b', 'ti:c', x.p, x.t, 'ti:gone']) {
    add(x.s, [x.t, 'lf', bad]);
    const m = build(x.s);
    assert.equal(m.itemById.has(x.t), false, bad);
    assert.equal(addLineFinishOps(m, bad, 'omar'), null, bad);
  }
  // (on another kind it is not read)
  add(x.s, ['ti:b', 'lf', 'ti:a']);
  assert.equal(build(x.s).itemById.get('ti:b')!.lf, undefined);
});

test('A17: the finishes are as private as Plaster, never on their own', () => {
  const x = base(...door);
  add(x.s, ['b:L1', 'bt', 'item'], ['b:L1', 'unit', 'm2'], ...linkOps(x.p, 'b:L1', 'area', 1).ops, ...linkOps(x.t, 'b:L1', 'area', 1).ops);
  const sara = { username: 'sara', seeAll: false }, omar = { username: 'omar', seeAll: false };
  add(x.s, [x.p, 'priv', true]);
  let m = build(x.s, sara);
  assert.equal(m.itemById.get(x.p)!.priv, false);
  close(m.boqQty.get('L1')!.total, 38.7, 'BOQ');
  add(x.s, ['ti:a', 'priv', true]);
  m = build(x.s, sara);
  assert.deepEqual([m.items.length, m.links.length, m.boqQty.size], [0, 0, 0]);
  m = build(x.s, omar);
  assert.deepEqual(m.items.map((i) => i.priv), [true, true, true]);
  assert.equal(m.boqQty.size, 0);
});

test('a new finish: its name, colour and place, no height; what moves with its first one', () => {
  const s = new Store();
  add(s, ['hd:h', 'name', 'Walls'], ['hd:h', 'ord', 'a0'], ...item('a', 'line', { par: 'hd:h', ord: 'a1', color: '#111' }), ...item('b', 'line', { par: 'hd:h', ord: 'a2' }));
  const one = finish(s), two = finish(s), three = finish(s);
  let m = build(s);
  assert.deepEqual(m.items.map((i) => i.id), ['ti:a', one, two, three, 'ti:b']);
  assert.deepEqual(m.finsByLine.get('ti:a'), [one, two, three]);
  assert.deepEqual([one, two, three].map((id) => m.itemById.get(id)!.name), ['Additional wall finish', 'Additional wall finish 2', 'Additional wall finish 3']);
  assert.equal(new Set(m.items.slice(0, 4).map((i) => i.color)).size, 4);
  assert.deepEqual(m.itemById.get(one)!.own, { h: null, x: null, dmin: null, ded: null });
  assert.deepEqual([m.itemById.get(one)!.par, m.itemById.get(one)!.owner], ['hd:h', 'omar']);
  // a name free again is used before a new number
  add(s, [one, 'name', 'Paint']);
  const four = finish(s);
  assert.equal(build(s).itemById.get(four)!.name, 'Additional wall finish');
  // moved together, those under another heading stay there
  add(s, [two, 'par', null]);
  m = build(s);
  assert.deepEqual(withLineFinishes(m, ['ti:a', 'ti:b']), ['ti:a', ...m.finsByLine.get('ti:a')!.filter((id) => id !== two), 'ti:b']);
  assert.deepEqual(withLineFinishes(m, [one, 'hd:h']), [one, 'hd:h']);
});

test('a copy of a finish writes what is its own, not what it follows', () => {
  const x = base(['ti:a', 'dmin', 0.5], ['ti:a', 'x', 2], ['ti:a', 'ded', '["ti:w"]']);
  let m = build(x.s);
  assert.deepEqual(ownLineOps('ti:n', m.itemById.get(x.p)!, 'ti:a'), [['ti:n', 'lf', 'ti:a']]);
  assert.deepEqual(ownLineOps('ti:n', m.itemById.get(x.t)!, 'ti:z'), [['ti:n', 'lf', 'ti:z'], ['ti:n', 'h', 1.2]]);
  add(x.s, [x.t, 'x', 1], [x.t, 'dmin', 0], [x.t, 'ded', '["ti:w","ti:v"]']);
  m = build(x.s);
  assert.deepEqual(ownLineOps('ti:n', m.itemById.get(x.t)!, 'ti:z', new Map([['ti:w', 'ti:w2']])),
    [['ti:n', 'lf', 'ti:z'], ['ti:n', 'h', 1.2], ['ti:n', 'x', 1], ['ti:n', 'dmin', 0], ['ti:n', 'ded', '["ti:w2","ti:v"]']]);
});

test('A19: only a finish marks 17; the version before opens it view only; a mark that was lost is made again', async () => {
  assert.deepEqual([FORMAT_LINE_FINS, DATA_FORMAT], [17, 17]);
  assert.equal(needsLineFinFormat([['ti:p', 'name', 'Paint'], ['ti:p', 'lf', 'ti:a']]), true);
  assert.equal(needsLineFinFormat([['ti:p', 'lf', null], ['ti:a', 'h', 3], ['sh:p', 'lf', 'ti:a']]), false);
  const { dir } = await createProject(nodefs, tmp(), 'Walls', 'Omar', 'PC1', []);
  const open = async (user: string, appVersion: string, dataFormat: number) => {
    const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: tmp(), user, account: user.toLowerCase(), host: 'PC-' + user, pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000, appVersion, dataFormat, markFormat: BASE_FORMAT });
    await s.open();
    return s;
  };
  const a = await open('Omar', '0.99.0', DATA_FORMAT);
  a.commit([...item('a', 'line', { h: 3 }), ...shape('a', 'a', 'line', [P(3, 3), P(13, 3)])], 'test');
  assert.equal(holdsLineFinFormat(a.store), false);
  assert.equal(a.formatSeen().fmt, BASE_FORMAT);
  await a.close();
  const b = await open('Sara', '0.29.2', FORMAT_V25);
  assert.equal(b.readOnly, false, 'no finish in it yet');
  await b.close();
  // (the mark lost: the finish written without it, as a copy put back by an older version has it)
  const c = await open('Omar', '0.99.0', DATA_FORMAT);
  c.commit(addLineFinishOps(build(c.store), 'ti:a', 'omar')!.ops, 'test');
  assert.equal(holdsLineFinFormat(c.store), true);
  const back = restoreOps(makeBackup(c.store, { kind: 'qto', projectName: 'Walls', projectId: 'p', folder: 'Walls', dir, at: 1, by: 'Omar', host: 'PC1', app: 'x' }));
  assert.deepEqual(back.filter(([e, f]) => e === 'project' && f === 'fmt'), [['project', 'fmt', 17]]);
  await c.close();
  const d = await open('Omar', '0.99.0', DATA_FORMAT);
  assert.deepEqual([d.formatSeen().fmt, d.readOnly], [17, false]);
  await d.close();
  const e = await open('Sara', '0.29.2', FORMAT_V25);
  assert.deepEqual([e.readOnly, e.newerApp], [true, '0.99.0']);
  await e.close();
});
