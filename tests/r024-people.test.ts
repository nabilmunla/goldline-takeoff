// 0.24.0, items 3 and 8: who measured what (qto/peoplesplit.ts). Every line of the rule "who measured", then random
// projects: what the people have adds up to the figure the app shows, to the last bit and again at 3 decimals.
import { test } from 'node:test';
import { subframeTotal } from '../src/engine/qto/subframe';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, measureOf, type Measure, type QtoModel } from '../src/engine/qto/model';
import { round3, shareOut, splitAtom, splitFinish, splitItem, splitTargets, type Split } from '../src/engine/qto/peoplesplit';
import { takeoffPeople, takeoffTotals } from '../src/engine/qto/bridge';
import { lineTotals } from '../src/engine/qto/additional';

let stamp = 0;
const store = (ops: Op[]) => { const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
type F = Record<string, string | number | boolean>;
const J = (v: unknown) => JSON.stringify(v);
const item = (id: string, kind: string, f: F = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: string, p: number[], by: string, f: F = {}): Op[] => [[id, 'ti', ti], [id, 'dwg', 'd1'], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p)], ...(by ? [[id, 'by', by] as Op] : []), ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const SHEET: Op[] = [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1]];
const model = (...ops: Op[][]) => buildQtoModel(store([...SHEET, ...ops.flat()]), null);
const line = (id: string, unit: string): Op[] => [['b:' + id, 'bt', 'item'], ['b:' + id, 'desc', id], ['b:' + id, 'unit', unit]];
const link = (id: string, ti: string, to: string, q: string, f = 1): Op[] => [['lk:' + id, 'ti', ti], ['lk:' + id, 'to', to], ['lk:' + id, 'q', q], ['lk:' + id, 'f', f]];
const O = (s: Split) => Object.fromEntries([...s].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([u, v]) => [u, Math.round(v * 1e6) / 1e6]));
const sum = (s: Split) => { let t = 0; for (const v of s.values()) t += v; return t; };

test('a shape counts for who drew it; who moved a corner later is not a measurer; a copy counts for who made it', () => {
  const m = model(item('ti:a', 'area', { owner: 'omar' }),
    shape('sh:1', 'ti:a', 'poly', box(0, 0, 3, 2), 'ahmed', { 'co:sara': true }), shape('sh:2', 'ti:a', 'poly', box(9, 0, 3, 2), 'sara'));
  assert.deepEqual(O(splitItem(m, 'ti:a', 'area')), { ahmed: 6, sara: 6 });
});

test('waste, Times and openings of another take-off are shared, not worked out per person', () => {
  const m = model(item('ti:w', 'wall', { h: 3, x: 2, waste: 10, ded: J(['ti:o']) }), item('ti:o', 'count', { ow: 1, oh: 2 }), shape('sh:o', 'ti:o', 'pt', [1, 50], 'omar'),
    shape('sh:1', 'ti:w', 'line', [0, 0, 10, 0], 'ahmed'), shape('sh:2', 'ti:w', 'line', [0, 9, 20, 9], 'sara'));
  const all = measureOf(m.qty.get('ti:w')!, 'area');
  assert.ok(Math.abs(all - (90 - 2) * 2 * 1.1) < 1e-9);
  assert.deepEqual(O(splitItem(m, 'ti:w', 'area')), O(new Map([['ahmed', all / 3], ['sara', (all * 2) / 3]])));
  assert.deepEqual(O(splitItem(m, 'ti:w', 'len')), { ahmed: 22, sara: 44 });
});

test('the measure of the link decides: the longer room edge is not the larger area', () => {
  const m = model(item('ti:a', 'area'), shape('sh:1', 'ti:a', 'poly', box(0, 0, 10, 1), 'ahmed'), shape('sh:2', 'ti:a', 'poly', box(0, 9, 5, 4), 'sara'),
    line('p', 'm'), line('a', 'sqft'), link('1', 'ti:a', 'b:p', 'perim', 2), link('2', 'ti:a', 'b:a', 'area'));
  const t = splitTargets(m);
  assert.deepEqual(O(t.get('p')!), { ahmed: 44, sara: 36 });
  assert.deepEqual(O(t.get('a')!), O(new Map([['ahmed', 107.63910416709722], ['sara', 215.27820833419444]])));
});

test('doors in a wall count for who drew the wall, a door counter\'s point for who put it', () => {
  const m = model([['ds:d', 'tag', 'D1'], ['ds:d', 'sw', 1], ['ds:d', 'sh', 2]], item('ti:w', 'wall', { h: 3 }), shape('sh:1', 'ti:w', 'line', [0, 0, 10, 0], 'ahmed', { m: 2 }), shape('sh:2', 'ti:w', 'line', [0, 9, 10, 9], 'sara'),
    [['op:1', 'sh', 'sh:1'], ['op:1', 'x', 5], ['op:1', 'y', 0], ['op:1', 'k', 'door'], ['op:1', 'door', 'ds:d'], ['op:2', 'sh', 'sh:2'], ['op:2', 'x', 5], ['op:2', 'y', 9], ['op:2', 'k', 'door'], ['op:2', 'door', 'ds:d']],
    item('ti:c', 'count', { dc: true }), shape('sh:3', 'ti:c', 'pt', [50, 50], 'omar', { door: 'ds:d' }), line('d', 'nr'), link('1', 'ds:d', 'b:d', 'cnt'));
  assert.equal(m.doorCount.get('ds:d'), 4);
  assert.deepEqual(O(splitItem(m, 'ds:d', 'cnt')), { ahmed: 2, omar: 1, sara: 1 });
  assert.deepEqual(O(splitTargets(m).get('d')!), { ahmed: 2, omar: 1, sara: 1 });
  // (each wall alone has its own doors off it)
  assert.deepEqual(O(splitItem(m, 'ti:w', 'area')), { ahmed: 56, sara: 28 });
});

const ROOM: F = { owner: 'owner', cs: true, rmh: 3, fc: 'FT-01', wc: 'PT-01', kc: 'SK-01', cc: 'PT-05', hs: 0.1, gm: 'all', gc: 'SG-01', pm: 'up', pu: 0.3, pc: 'WP-01' };
test('a room: its floor, skirting, walls, soffit and waterproofing by the outlines\' areas; each part by who drew it', () => {
  const m = model(item('ti:r', 'room', ROOM), shape('sh:1', 'ti:r', 'poly', box(0, 0, 6, 4), 'sara'), shape('sh:2', 'ti:r', 'poly', box(20, 0, 4, 2), 'omar'),
    item('ti:c', 'area', { owner: 'owner', rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }), shape('sh:c', 'ti:c', 'poly', box(0, 0, 3, 4), 'ahmed'), shape('sh:d', 'ti:c', 'poly', box(20, 0, 2, 2), 'ziad'),
    item('ti:b', 'line', { owner: 'owner', rm: 'ti:r', rk: 'add', rcat: 'ceiling', ak: 'bh', bh: 2.4 }), shape('sh:b', 'ti:b', 'line', [3, 0, 3, 4], 'ahmed'));
  const fin = (k: string) => O(splitFinish(m, 'ti:r', k));
  for (const k of ['floor', 'skirting', 'wall', 'ceiling', 'wph', 'wpv', 'band']) {
    const q = m.fin.qty.get('ti:r')!.byKey.get(k)!.qty;
    assert.ok(q > 0, k);
    assert.deepEqual(fin(k), O(new Map([['sara', (q * 24) / 32], ['omar', (q * 8) / 32]])), k);
  }
  assert.deepEqual(fin('ti:c'), { ahmed: 12, ziad: 4 });
  assert.deepEqual(fin('ti:b'), { ahmed: 4 });
  // the gap all round the ceilings drawn: 3 + 4 + 3 m under Ahmed's, 2 + 2 + 2 m under Ziad's
  assert.deepEqual(fin('gap'), { ahmed: 10, ziad: 6 });
  for (const a of [...m.fin.atoms, ...m.fin.uncoded]) assert.equal(sum(splitAtom(m, a)), a.qty, a.id);
});

test('"full room", typed and miscellaneous quantities: the part\'s owner, else the room\'s', () => {
  const part = (id: string, f: F) => item(id, 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', ...f });
  const base = [item('ti:r', 'room', ROOM), shape('sh:1', 'ti:r', 'poly', box(0, 0, 6, 4), 'sara')];
  const m = model(...base, part('ti:f', { full: true, owner: 'ahmed', fcode: 'GB-01', lv: 2.6 }), part('ti:g', { full: true, fcode: 'GB-02', lv: 2.6 }),
    item('ti:m', 'count', { rm: 'ti:r', rk: 'add', ak: 'misc', mu: 'nr', mq: 5, owner: 'omar' }), item('ti:n', 'count', { rm: 'ti:r', rk: 'add', ak: 'misc', mu: 'nr', owner: 'omar' }), shape('sh:n', 'ti:n', 'pt', [1, 1], 'ziad'));
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'ti:f')), { ahmed: 24 });
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'ti:g')), { owner: 24 });
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'ti:m')), { omar: 5 });
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'ti:n')), { ziad: 1 });
});

test('a ceiling drawn by hand counts for who drew it; edges picked for a gap, for whose shape the edge is on', () => {
  const m = model(item('ti:r', 'room', { ...ROOM, cs: false, cm: 'manual', gm: 'pick' }), shape('sh:1', 'ti:r', 'poly', box(0, 0, 6, 4), 'sara', { sg: J(['~g', null, null, null]) }),
    item('ti:c', 'area', { rm: 'ti:r', rk: 'ceil', rcat: 'ceiling', lv: 2.6 }), shape('sh:c', 'ti:c', 'poly', box(0, 0, 3, 4), 'ahmed'), shape('sh:d', 'ti:c', 'poly', box(3, 0, 3, 2), 'ziad', { sg: J([null, null, '~g', null]) }));
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'ceiling')), { ahmed: 12, ziad: 6 });
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'gap')), { sara: 6, ziad: 3 });
});

test('nobody known: "" - and a shape without a name counts for its take-off\'s owner, whoever that was', () => {
  const m = model(item('ti:a', 'area'), shape('sh:1', 'ti:a', 'poly', box(0, 0, 3, 2), ''), item('ti:b', 'area', { owner: 'left.long.ago' }), shape('sh:2', 'ti:b', 'poly', box(0, 9, 3, 2), ''));
  assert.deepEqual(O(splitItem(m, 'ti:a', 'area')), { '': 6 });
  assert.deepEqual(O(splitItem(m, 'ti:b', 'area')), { 'left.long.ago': 6 });
});

test('one line from links, a factor, finish links and a temporary line: added up per person', () => {
  const m = model(item('ti:r', 'room', { owner: 'x', fc: 'FT-01', x: 2 }), shape('sh:1', 'ti:r', 'poly', box(0, 0, 6, 4), 'sara'), item('ti:a', 'area', { fcode: 'FT-01' }), shape('sh:2', 'ti:a', 'poly', box(9, 0, 2, 1), 'omar'),
    item('ti:c', 'area'), shape('sh:4', 'ti:c', 'poly', box(20, 0, 2, 1), 'omar'), item('ti:b', 'area'), shape('sh:3', 'ti:b', 'poly', box(0, 9, 2, 1), 'ahmed'), line('l', 'm2'), [['dm:t', 'desc', 't'], ['dm:t', 'unit', 'm2'], ['dm:t', 'map', 'l'], ['dm:u', 'desc', 'u'], ['dm:u', 'unit', 'm2'], ['dm:u', 'add', true]],
    [['fl:1', 'code', 'FT-01'], ['fl:1', 'unit', 'm²'], ['fl:1', 'g', '[]'], ['fl:1', 'to', 'b:l']], link('1', 'ti:b', 'dm:t', 'area', 5), link('2', 'ti:b', 'dm:u', 'area'),
    line('qx_u', 'm2'), link('3', 'ti:c', 'b:qx_u', 'perim'));
  assert.deepEqual(O(splitTargets(m).get('l')!), { ahmed: 10, omar: 2, sara: 48 });
  assert.deepEqual(O(splitTargets(m).get('qx_u')!), { ahmed: 2, omar: 6 });
  assert.equal(sum(splitTargets(m).get('qx_u')!), lineTotals(m).get('qx_u'));
});

test('a link that takes away (factor below 0) never gives a person a negative share', () => {
  const m = model(item('ti:a', 'area'), shape('sh:1', 'ti:a', 'poly', box(0, 0, 5, 2), 'ahmed'), item('ti:b', 'area'), shape('sh:2', 'ti:b', 'poly', box(9, 0, 3, 1), 'sara'), line('l', 'm2'), link('1', 'ti:a', 'b:l', 'area'), link('2', 'ti:b', 'b:l', 'area', -1));
  assert.deepEqual(O(splitTargets(m).get('l')!), { ahmed: 7 });
});

// ------------------------------------------------------------------ random projects
function rng(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PEOPLE = ['ahmed', 'sara', 'omar', 'ziad', ''];
function randomProject(seed: number): QtoModel {
  const r = rng(seed), int = (n: number) => Math.floor(r() * n), pick = <T,>(a: readonly T[]) => a[int(a.length)], some = (p: number) => r() < p;
  const n = (lo: number, hi: number) => Math.round((lo + r() * (hi - lo)) * 1e3) / 1e3;
  const ops: Op[] = [['pg:d1.0', 'sc', n(0.01, 0.3)], ['pg:d1.0', 'scy', n(0.01, 0.3)], ['dwg:d1', 'name', 'A-101.pdf'], ['ds:1', 'tag', 'D1'], ['ds:1', 'sw', 1], ['ds:1', 'sh', 2.1], ['ds:2', 'tag', 'D2'],
    // (v0.24 a second sheet, where it lies over the first known half the time)
    ['dwg:d2', 'name', 'A-201.pdf'], ['pg:d2.0', 'sc', n(0.01, 0.3)], ...(some(0.5) ? [['oa:1', 'p', 'd1.0|d2.0'], ['oa:1', 'm', J([1, 0, 0, 1, n(-9, 9), n(-9, 9)])]] as Op[] : [])];
  let k = 0;
  const rect = () => box(n(0, 80), n(0, 80), n(5, 60), n(5, 60)), stretch = () => [n(0, 80), n(0, 80), n(0, 80), n(0, 80), ...(some(0.5) ? [n(0, 80), n(0, 80)] : [])];
  const draw = (ti: string, kind: 'poly' | 'line' | 'pt', most = 4) => { for (let i = int(most + 1); i > 0; i--) { const id = 'sh:' + ++k; ops.push(...shape(id, ti, kind, kind === 'poly' ? rect() : kind === 'line' ? stretch() : [n(0, 80), n(0, 80)], pick(PEOPLE), { ...(some(0.2) ? { m: 1 + int(4) } : {}), ...(kind === 'pt' && some(0.5) ? { door: pick(['ds:1', 'ds:2']) } : {}) })); if (kind === 'line' && some(0.4)) ops.push(['op:' + k, 'sh', id], ['op:' + k, 'x', n(0, 80)], ['op:' + k, 'y', n(0, 80)], ['op:' + k, 'k', some(0.6) ? 'door' : 'open'], ['op:' + k, 'door', pick(['ds:1', 'ds:2'])], ['op:' + k, 'w', 1.2], ['op:' + k, 'h', 1.4]); } };
  const extra = (): F => ({ owner: pick(PEOPLE), ...(some(0.4) ? { waste: n(1, 15) } : {}), ...(some(0.3) ? { x: 1 + int(5) } : {}), ...(some(0.3) ? { dmin: 0.5 } : {}) });
  ops.push(...item('ti:o', 'count', { ...extra(), ow: 1.2, oh: 1.5 }), ...item('ti:oa', 'area', extra()), ...item('ti:dc', 'count', { dc: true }));
  draw('ti:o', 'pt', 6); draw('ti:oa', 'poly', 1); draw('ti:dc', 'pt', 5);
  const ids: string[] = ['ti:o'];
  const kinds: [string, 'poly' | 'line' | 'pt', F][] = [['area', 'poly', {}], ['area', 'poly', { ah: 3 }], ['area', 'poly', { ah: 2.7, aq: 'area' }], ['area', 'poly', { d: 0.1 }], ['area', 'poly', { sk: 'slab', d: 0.2, sr: 110 }], ['area', 'poly', { sk: 'raft', d: 0.6, wb: true, bln: true, pe: true }], ['line', 'line', {}], ['line', 'line', { h: 2.4 }],
    ['wall', 'line', { h: 3, d: 0.2 }], ['wall', 'line', { sk: 'shear', h: 3 }], ['beam', 'line', { bt: 'bt:1' }], ['count', 'pt', { sk: 'col', h: 3 }]];
  ops.push(['bt:1', 'name', 'B1'], ['bt:1', 'w', 0.3], ['bt:1', 'd', 0.6]);
  for (let i = 2 + int(5); i > 0; i--) { const id = 'ti:' + i, [kind, sh, f] = pick(kinds); ids.push(id); ops.push(...item(id, kind, { ...extra(), ...f, ...(some(0.4) ? { ded: J(some(0.5) ? ['ti:o'] : ['ti:o', 'ti:oa']) } : {}), ...(some(0.3) ? { fcode: pick(['FT-01', 'PT-01']) } : {}) })); draw(id, sh); }
  for (let i = int(3); i > 0; i--) {
    const room = 'ti:r' + i;
    ops.push(...item(room, 'room', { owner: pick(PEOPLE), x: 1 + int(3), fc: 'FT-01', wc: 'PT-01', kc: 'SK-01', cc: 'PT-05', gc: 'SG-01', hs: 0.1, gm: pick(['', 'all', 'pick']), cs: some(0.5), cm: pick(['auto', 'manual']), ...(some(0.6) ? { rmh: 3, bc: 'AF-01' } : { hw: 2.7 }), ...(some(0.5) ? { pm: pick(['up', 'full']), pu: 0.3, pc: 'WP-01' } : {}) }));
    draw(room, 'poly', 2);
    for (const [j, f, sh] of [['a', { rk: 'add', rcat: 'ceiling', lv: 2.5, full: some(0.2), fa: some(0.3), fac: 'AF-01', kind: 'area' }, 'poly'], ['b', { rk: 'add', rcat: 'ceiling', ak: 'bh', bh: 2.2, kind: 'line' }, 'line'], ['c', { rk: 'ceil', rcat: 'ceiling', lv: 2.6, kind: 'area' }, 'poly'], ['d', { rk: 'add', rcat: 'wall', h: 1.2, kind: 'line' }, 'line'],
      ['e', { rk: 'add', rcat: 'floor', kind: 'area' }, 'poly'], ['f', { rk: 'link', rcat: 'wall', h: 2, kind: 'line', x: 2, waste: 5 }, 'line'], ['g', { rk: 'add', ak: 'misc', mu: pick(['nr', 'm', 'm2']), kind: 'area', ...(some(0.5) ? { mq: 7.7 } : {}) }, 'poly']] as [string, F, 'poly' | 'line'][]) {
      if (some(0.5)) continue;
      const { kind, ...rest } = f, id = room + j;
      ops.push(...item(id, kind as string, { owner: pick(PEOPLE), rm: room, fcode: pick(['GB-01', 'PT-01', 'FT-01']), ...rest })); draw(id, sh, 3);
      // (v0.24 a room's own part on the other sheet)
      if (f.rk !== 'link') for (const o of [...ops]) if (o[1] === 'ti' && o[2] === id && some(0.3)) { ops.find((x) => x[0] === o[0] && x[1] === 'dwg')![2] = 'd2'; const out = ops.find((x) => x[1] === 'ti' && x[2] === room); if (out && some(0.8)) ops.push([o[0], 'xo', out[0]]); }
    }
  }
  const units = ['m2', 'sqft', 'm', 'rft', 'm3', 'cft', 'kg', 't', 'nr'];
  for (let i = 0; i < 6; i++) ops.push(...line('l' + i, pick(units)));
  ops.push(['dm:t', 'desc', 't'], ['dm:t', 'unit', pick(units)], ...(some(0.5) ? [['dm:t', 'map', 'l0'] as Op] : []), ['dm:u', 'desc', 'u'], ['dm:u', 'unit', 'm2'], ['dm:u', 'add', true]);
  const to = () => pick(['b:l0', 'b:l1', 'b:l2', 'b:l3', 'dm:t', 'dm:u']);
  for (let i = 0; i < 9; i++) ops.push(...link(String(i), some(0.2) ? pick(['ds:1', 'ds:2']) : pick(ids), to(), pick(['area', 'len', 'perim', 'vol', 'cnt', 'form', 'kg', 'llen', 'wph', 'blv', 'warea', 'sfr']), some(0.3) ? pick([0.5, 2, 1 / 3, -0.1, 1.07]) : 1));
  for (const [i, c, u] of [[1, 'FT-01', 'm²'], [2, 'PT-01', 'm²'], [3, 'SK-01', 'm'], [4, 'GB-01', 'm²']] as [number, string, string][]) if (some(0.7)) ops.push([`fl:${i}`, 'code', c], [`fl:${i}`, 'unit', u], [`fl:${i}`, 'g', '[]'], [`fl:${i}`, 'to', to()]);
  return buildQtoModel(store(ops), null);
}

/** the shares give the figure: to the last bit, and digit for digit at 3 decimals; none has the other sign */
function exact(s: Split, total: number, what: string) {
  assert.equal(sum(s), total, what);
  const r = round3(s, total);
  assert.equal([...r.values()].reduce((t, v) => t + Math.round(v * 1000), 0), Math.sign(total) * Math.round(Math.abs(total) * 1000), what + ' at 3 decimals');
  for (const v of [...s.values(), ...r.values()]) assert.ok(v === 0 || Math.sign(v) === Math.sign(total), what + ' sign');
}
const MEASURES: Measure[] = ['area', 'len', 'perim', 'vol', 'cnt', 'form', 'kg', 'lvol', 'llen', 'lcnt', 'wph', 'wpv', 'blv', 'pea', 'warea', 'sfr'];

test('500 random projects: what the people have adds up to every figure', () => {
  let lines = 0, shared = 0, finishes = 0;
  const pair: { id: string; model: QtoModel }[] = [];
  for (let seed = 1; seed <= 500; seed++) {
    const m = randomProject(seed), before = J([...m.shapesByItem].map(([id, l]) => [id, l.length]));
    for (const it of m.items) for (const ms of MEASURES) exact(splitItem(m, it.id, ms), measureOf(m.qty.get(it.id)!, ms), `${seed} ${it.id} ${ms}`);
    for (const d of m.doorCount.keys()) { exact(splitItem(m, d, 'cnt'), m.doorCount.get(d)!, `${seed} ${d}`); exact(splitItem(m, d, 'sfr'), subframeTotal(m, d), `${seed} ${d} subframe`); }
    for (const [room, q] of m.fin.qty) for (const f of q.finishes) { exact(splitFinish(m, room, f.key), f.qty, `${seed} ${room}/${f.key}`); finishes++; }
    const totals = lineTotals(m), t = splitTargets(m);
    assert.deepEqual([...t.keys()].sort(), [...totals.keys()].sort());
    for (const [id, s] of t) { exact(s, totals.get(id)!, `${seed} line ${id}`); lines++; if (s.size > 1) shared++; }
    assert.equal(J([...m.shapesByItem].map(([id, l]) => [id, l.length])), before, 'the model is left as it was');
    // the combined copy: two take-offs added up per person, whatever order they come in
    pair.push({ id: 'Q' + (seed % 2), model: m });
    if (pair.length === 2) {
      const all = takeoffTotals(pair), who = takeoffPeople([...pair].reverse());
      assert.deepEqual([...who.keys()].sort(), [...all.keys()].sort());
      for (const [id, s] of who) exact(s, all.get(id)!, `${seed} combined ${id}`);
      pair.length = 0;
    }
  }
  assert.ok(lines > 1500 && shared > 800 && finishes > 2000, `${lines} lines, ${shared} by several people, ${finishes} finishes`);
});

test('typed: whoever made it gets all of it', () => assert.deepEqual([...shareOut(7.7, new Map([['a', 0]]), 'sara')], [['sara', 7.7]]));
