// 0.24.0, lane P: what the side panel works out without a screen - a room's lines and settings, a run of segments, the list's figures.
// npx tsx --test --test-force-exit tests/r024-panel.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, overAlignId, type QtoModel } from '../src/engine/qto/model';
import { ROOM_SETTING_FIELDS } from '../src/engine/qto/rooms';
import { floorArea, placeState, roomIsBlank, roomLines, roomWarnings } from '../src/ui/takeoff/roomui';
import { pickSegs } from '../src/ui/takeoff/segpick';
import { FIGS, figureColumn, niceUnit, ROW, ROW2, rowAt, rowTops, twoLines } from '../src/ui/takeoff/boqrows';
import { againOps, dropLinkOps } from '../src/ui/takeoff/linkagain';
import { lostLinks } from '../src/engine/boqwrite';
import { dropOps } from '../src/ui/takeoff/droptarget';
import { headFigure, headSums, ofText, rowQty, rowShown, shownLines } from '../src/ui/takeoff/listview';
import { shownAtoms } from '../src/engine/qto/showfilter';
import { NO_FILTER, type ShowFilter } from '../src/engine/qto/showfilter';

let stamp = 0;
const model = (...recs: Op[][]): QtoModel => { const s = new Store(); for (const o of recs) s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o }); return buildQtoModel(s, null); };
const J = (v: unknown) => JSON.stringify(v);
type F = Record<string, string | number | boolean>;
const item = (id: string, kind: string, f: F = {}): Op[] => [[id, 'kind', kind], [id, 'name', f.name ?? id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).filter(([k]) => k !== 'name').map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, dwg: string, p: number[], f: F = {}): Op[] => [[id, 'ti', ti], [id, 'dwg', dwg], [id, 'pg', 0], [id, 'k', 'poly'], [id, 'p', J(p)], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];
const base: Op[] = [['dwg:x', 'name', 'x'], ['dwg:x', 'sheet', 'A-101'], ['dwg:y', 'name', 'y'], ['dwg:y', 'sheet', 'A-201'], ['pg:dwg:x.0', 'sc', 1], ['pg:dwg:y.0', 'sc', 1]];
const SQ = [0, 0, 6, 0, 6, 4, 0, 4];

// ---- B4-1
test('naming a room takes the last one\'s settings only while nothing at all is set in it', () => {
  const room = (f: F) => model([...base, ...item('ti:r', 'room', f)]).fin.roomById.get('ti:r')!;
  assert.ok(roomIsBlank(room({ cs: true })) && roomIsBlank(room({})), 'as made');
  const typed: F = { cm: 'manual', gm: 'all', pm: 'up', ppf: true, bn: true, cfw: true };
  const NUM = ['hw', 'hs', 'pu', 'pl', 'ch', 'rmh', 'fe', 'php'];
  for (const k of ROOM_SETTING_FIELDS.filter((x) => x !== 'hwd')) {
    if (k === 'cs') continue; // (how the room was made, not something set)
    assert.ok(!roomIsBlank(room({ cs: true, [k]: typed[k] ?? (NUM.includes(k) ? 2.7 : 'XX-01') })), `${k} is set: nothing may be written over it`);
  }
  assert.ok(!roomIsBlank(room({ cs: true, fe: 0 })), '0 above the ceiling is a setting');
});

// ---- B3-3
test('Shift+click picks a run from the segment clicked before - on the same shape only', () => {
  let s = pickSegs(null, 'sh:a', [], 5, {});
  assert.deepEqual(s.segs, [5]);
  s = pickSegs(s.anchor, 'sh:a', s.segs, 2, { shift: true });
  assert.deepEqual(s.segs, [2, 3, 4, 5]);
  // another shape opened: the first Shift+click there is a start, not a run from the other shape's segment
  s = pickSegs(s.anchor, 'sh:b', [], 4, { shift: true });
  assert.deepEqual(s.segs, [4]);
  s = pickSegs(s.anchor, 'sh:b', s.segs, 6, { shift: true });
  assert.deepEqual(s.segs, [4, 5, 6]);
  assert.deepEqual(pickSegs(s.anchor, 'sh:b', s.segs, 5, { ctrl: true }).segs, [4, 6]);
  assert.deepEqual(pickSegs(s.anchor, 'sh:b', [5], 5, {}).segs, [], 'the only one again: none');
});

// ---- item 1: a ceiling on the ceiling plan
const RCP = (xo: F = {}, more: Op[] = []) => model([...base, ...item('ti:r', 'room', { cs: true, rmh: 3 }), ...shape('sh:r', 'ti:r', 'dwg:x', SQ),
  ...item('ti:c', 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', lv: 2.7, name: 'False ceiling' }), ...shape('sh:c', 'ti:c', 'dwg:y', SQ, xo), ...more]);
const PAIR = 'dwg:x.0|dwg:y.0', OA: Op[] = [[overAlignId(PAIR), 'p', PAIR], [overAlignId(PAIR), 'm', J([1, 0, 0, 1, 0, 0])]];
const line = (m: QtoModel) => roomLines(m, 'ti:r').find((l) => l.key === 'ti:c')!;
test('a false ceiling drawn on another sheet is under its room, and says where it is', () => {
  const m = RCP({ xo: 'sh:r' }, OA);
  assert.deepEqual([line(m).label, line(m).on?.map((x) => x.sheet)], ['False ceiling', ['A-201']]);
  assert.equal(line(m).on![0].dwg, 'dwg:y');
  assert.equal(roomLines(m, 'ti:r').find((l) => l.key === 'floor')!.on, undefined);
  assert.equal(placeState(m, 'ti:r'), null, 'in place: nothing to do');
});
test('not put in place: said, with what can be done at once', () => {
  const not = placeState(RCP({ xo: 'sh:r' }), 'ti:r')!;
  assert.deepEqual([not.sheets, not.ops.length], [['A-201'], 0], 'the two sheets have to be laid over each other first');
  const old = placeState(RCP({}, OA), 'ti:r')!;
  assert.deepEqual(old.ops, [['sh:c', 'xo', 'sh:r']], 'the sheets lie on each other already: one click');
  assert.ok(roomWarnings(RCP({ xo: 'sh:r' }), 'ti:r').some((w) => /not put in place/.test(w)));
  // its size there and here do not agree
  const half: Op[] = [[overAlignId(PAIR), 'p', PAIR], [overAlignId(PAIR), 'm', J([0.5, 0, 0, 0.5, 0, 0])]];
  assert.ok(roomWarnings(RCP({ xo: 'sh:r' }, half), 'ti:r').some((w) => /another size/.test(w)));
});

// ---- B3-1
test('drawings sorted by name: a drop takes its place in the real order and rewrites nobody else\'s', () => {
  const d = (id: string, sheet: string, ord: string): Op[] => [['dwg:' + id, 'name', id], ['dwg:' + id, 'sheet', sheet], ['dwg:' + id, 'dpar', 'dh:a'], ['dwg:' + id, 'dord', ord]];
  const ops: Op[] = [['dh:a', 'name', 'Arch'], ['dh:a', 'ord', 'a0'], ...d('1', 'A-30', 'a1'), ...d('2', 'A-10', 'a2'), ...d('3', 'A-20', 'a3'), ['dwg:4', 'name', '4'], ['dwg:4', 'sheet', 'A-25'], ['dwg:4', 'dord', 'a5']];
  const m = model(ops), order = (x: QtoModel) => (x.dwgTree.tree.get('dh:a') ?? []).map((n) => n.id.slice(4));
  assert.deepEqual(order(m), ['1', '2', '3']);
  // on screen: A-10 (2), A-20 (3), A-30 (1). A-25 is dropped after A-20
  const r = dropOps(m.dwgTree, ['dwg:4'], { id: 'dwg:3', pos: 'after' }, 'dh:a');
  assert.deepEqual([...new Set(r.ops.map((o) => o[0]))], ['dwg:4'], 'only the sheet dropped is written');
  assert.deepEqual(order(model(ops, r.ops)), ['1', '2', '3', '4'], 'after A-20 in the real order');
});

// ---- items 3 and 5: the list under the filter
const mixed = (): QtoModel => model([...base, ['hd:a', 'name', 'Unit A'], ['hd:a', 'ord', 'a0'], ['hd:b', 'name', 'Typical'], ['hd:b', 'par', 'hd:a'], ['hd:b', 'ord', 'a0'],
  ...item('ti:t', 'area', { par: 'hd:a', name: 'Tiles' }), ...shape('sh:1', 'ti:t', 'dwg:x', [0, 0, 6, 0, 6, 11, 0, 11], { by: 'ahmed' }), ...shape('sh:2', 'ti:t', 'dwg:x', [0, 0, 2, 0, 2, 1, 0, 1], { by: 'omar' }),
  ...item('ti:o', 'area', { par: 'hd:b', name: 'Carpet' }), ...shape('sh:3', 'ti:o', 'dwg:y', SQ, { by: 'omar' }),
  ...item('ti:n', 'area', { par: 'hd:a', name: 'New' })]);
const F = (p: Partial<ShowFilter>): ShowFilter => ({ ...NO_FILTER, ...p });
const m2 = (v: number) => v.toFixed(2);
test('a heading adds up what is shown, and says of how much', () => {
  const m = mixed(), sum = (f: ShowFilter, on = (id: string) => rowShown(m, id, f)) => { const s = headSums(m, f, on).get('hd:a')!; return [s.n, s.of, ofText(s.units.get('m²')!, m2)]; };
  assert.deepEqual(sum(NO_FILTER), [3, 3, '92.00']);
  const ahmed = F({ people: new Set(['ahmed']) });
  assert.equal(ofText(rowQty(m, 'ti:t', ahmed), m2), '66.00 of 68.00');
  assert.ok(rowShown(m, 'ti:t', ahmed) && !rowShown(m, 'ti:o', ahmed) && rowShown(m, 'ti:n', ahmed), 'nothing drawn yet: still there');
  assert.deepEqual(sum(ahmed), [2, 3, '66.00 of 92.00']);
  assert.deepEqual(sum(F({ only: new Set(['ti:o']) })), [1, 3, '24.00 of 92.00']);
  assert.deepEqual(sum(NO_FILTER, (id) => id === 'ti:o'), [1, 3, '24.00 of 92.00'], 'Find and "This sheet" too');
  assert.equal(headSums(m, ahmed, (id) => rowShown(m, id, ahmed)).get('hd:b')!.n, 0);
});
test('a room\'s lines under the filter: only those that pass, with their figure', () => {
  const m = RCP({ xo: 'sh:r' }, [...OA, ['ti:r', 'fc', 'FT-01'], ['ti:r', 'kc', 'SK-01'], ['ti:r', 'hs', 0.1]]);
  const all = shownLines(m, 'ti:r', NO_FILTER);
  assert.deepEqual(all.map((l) => l.key), roomLines(m, 'ti:r').map((l) => l.key));
  assert.deepEqual(shownLines(m, 'ti:r', F({ what: new Set(['floor']) })).map((l) => [l.key, l.shown]), [['floor', 24]]);
  assert.deepEqual(shownLines(m, 'ti:r', F({ only: new Set(['ti:r/ti:c']) })).map((l) => l.key), ['ti:c']);
  assert.ok(rowShown(m, 'ti:r', F({ what: new Set(['floor']) })) && !rowShown(m, 'ti:r', F({ what: new Set(['door']) })));
});

// ---- 2P4: the BOQ tab
test('BOQ rows of one and two lines: the row at any height is the right one, quickly for 2,000 lines', () => {
  const tall = Array.from({ length: 2000 }, (_, i) => i % 3 === 0), tops = rowTops(tall);
  assert.equal(tops.length, 2001);
  assert.equal(tops[2000], 667 * ROW2 + 1333 * ROW);
  for (const i of [0, 1, 2, 3, 999, 1998, 1999]) { assert.equal(rowAt(tops, tops[i]), i); assert.equal(rowAt(tops, tops[i + 1] - 1), i); }
  assert.equal(rowAt(tops, -5), 0); assert.equal(rowAt(tops, 1e9), 1999); assert.equal(rowAt(rowTops([]), 0), 0);
  assert.ok(!twoLines('Carpet', 380, 2, false) && twoLines('Porcelain floor tiles 600 x 600 mm to apartments, on screed', 380, 2, false) && !twoLines('Porcelain floor tiles 600 x 600 mm to apartments', 700, 2, false));
  assert.deepEqual(['m2', 'M3', 'm', 'nr', 'item'].map(niceUnit), ['m²', 'm³', 'm', 'nr', 'item']);
});
test('a link to a line no longer in the BOQ is linked again to another: its measure fits the new line, never twice', () => {
  const ops: Op[] = [...base, ['b:b1', 'bt', 'bill'], ['b:b1', 'desc', 'Bill 1'], ['b:n', 'bt', 'item'], ['b:n', 'desc', 'Floor tiles'], ['b:n', 'unit', 'm2'], ['b:n', 'par', 'b:b1'],
    ['b:m', 'bt', 'item'], ['b:m', 'desc', 'Edge trim'], ['b:m', 'unit', 'm'], ['b:m', 'par', 'b:b1'], ['b:old', 'bt', 'item'], ['b:old', 'desc', 'Porcelain floor tiles'], ['b:old', 'ref', 'B'], ['b:old', 'del', true],
    ...item('ti:t', 'area', { name: 'Tiles' }), ...shape('sh:1', 'ti:t', 'dwg:x', SQ), ['lk:1', 'ti', 'ti:t'], ['lk:1', 'to', 'b:old'], ['lk:1', 'q', 'area'], ['lk:1', 'f', 2]];
  const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops });
  const m = buildQtoModel(s, null), [l] = lostLinks(m, s);
  assert.deepEqual([l.name, l.text], ['Tiles', 'B · Porcelain floor tiles']);
  const at = (x: Op[]) => { const n = model(ops, x); return [lostLinks(n, s).length, n.links.map((k) => [k.to, k.q, k.f])]; };
  assert.deepEqual(at(againOps(m, l, m.boqById.get('n')!)), [0, [['b:n', 'area', 2]]]);
  assert.deepEqual(at(againOps(m, l, m.boqById.get('m')!)), [0, [['b:m', 'len', 2]]]);
  assert.deepEqual(at(dropLinkOps(l)), [0, []]);
  const twice = model(ops, [['lk:2', 'ti', 'ti:t'], ['lk:2', 'to', 'b:n'], ['lk:2', 'q', 'area']]);
  assert.deepEqual(againOps(twice, l, twice.boqById.get('n')!), [['lk:1', 'del', true]], 'linked there already: the old link goes');
});

// ---- review 2 M3: a filter by person lists that person only
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
/** rooms and take-offs of Ahmed (A) and Omar (B); each room is one case */
const job = (): QtoModel => model([...base, ['dwg:z', 'name', 'z'],
  // soffit first, a false ceiling over all of it (soffit 0), no skirting: all Ahmed's
  ...item('ti:ra', 'room', { owner: 'ahmed', cs: true, rmh: 3, fc: 'FT-01', cc: 'PT-05' }), ...shape('sh:ra', 'ti:ra', 'dwg:x', box(0, 0, 6, 4), { by: 'ahmed' }),
  ...item('ti:ca', 'area', { owner: 'ahmed', rm: 'ti:ra', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.7 }), ...shape('sh:ca', 'ti:ca', 'dwg:x', box(0, 0, 6, 4), { by: 'ahmed' }),
  // Omar made this one and has not drawn it
  ...item('ti:rb', 'room', { owner: 'omar' }),
  // Ahmed's, in which Omar drew a false ceiling and one shadow gap on its edge
  ...item('ti:rg', 'room', { owner: 'ahmed', cs: true, rmh: 3, fc: 'FT-01', gm: 'pick', gc: 'SG-01' }), ...shape('sh:rg', 'ti:rg', 'dwg:x', box(10, 0, 6, 4), { by: 'ahmed' }),
  ...item('ti:cg', 'area', { owner: 'omar', rm: 'ti:rg', rk: 'add', rcat: 'ceiling', fcode: 'GB-02', lv: 2.6 }), ...shape('sh:cg', 'ti:cg', 'dwg:x', box(11, 1, 3, 2), { by: 'omar', sg: J(['~g', null, null, null]) }),
  // Ahmed's, on whose floor Omar took a deduction
  ...item('ti:rd', 'room', { owner: 'ahmed', fc: 'FT-01' }), ...shape('sh:rd', 'ti:rd', 'dwg:x', box(20, 0, 6, 4), { by: 'ahmed' }),
  ...item('ti:dd', 'area', { owner: 'omar', rm: 'ti:rd', rk: 'add', rcat: 'floor', fcode: 'FT-02' }), ...shape('sh:dd', 'ti:dd', 'dwg:x', box(21, 1, 2, 2), { by: 'omar' }),
  // Ahmed's, not drawn: a quantity typed by hand
  ...item('ti:rt', 'room', { owner: 'ahmed' }), ...item('ti:mi', 'count', { owner: 'ahmed', rm: 'ti:rt', rk: 'add', rcat: 'floor', ak: 'misc', mu: 'nr', mq: 3, fcode: 'MS-01' }),
  // take-offs: Ahmed's on a sheet without a scale, one with nothing drawn, one of Omar's too small to show a figure
  ...item('ti:u', 'area', {}), ...shape('sh:u', 'ti:u', 'dwg:z', box(0, 0, 6, 4), { by: 'ahmed' }),
  ...item('ti:n', 'area', {}),
  ...item('ti:s', 'area', {}), ...shape('sh:s', 'ti:s', 'dwg:x', box(40, 0, 0.05, 0.05), { by: 'omar' })]);
const who = (...u: string[]) => F({ people: new Set(u) });
const listed = (m: QtoModel, f: ShowFilter) => m.items.filter((it) => !it.rm && rowShown(m, it.id, f)).map((it) => it.id.slice(3)).sort().join(' ');
const lineKeys = (m: QtoModel, room: string, f: ShowFilter) => shownLines(m, room, f).map((l) => l.key).sort().join(' ');

test('M3: with People, a room or take-off is listed only with a share of theirs, or with nothing drawn yet', () => {
  const m = job(), omar = who('omar'), ahmed = who('ahmed');
  assert.equal(listed(m, omar), 'n rb rd rg s');
  assert.equal(listed(m, ahmed), 'n ra rb rd rg rt u');
  assert.equal(ofText(rowQty(m, 'ti:s', omar), m2), '0.00', 'rounds to 0.00 and is not 0: stays');
});

test('M3: a room\'s line of 0, or of others, is left out once the room has an outline', () => {
  const m = job(), omar = who('omar'), ahmed = who('ahmed');
  assert.equal(lineKeys(m, 'ti:ra', omar), '');
  assert.deepEqual(shownLines(m, 'ti:ra', ahmed).map((l) => l.key).sort(), ['band', 'floor', 'ti:ca'], 'his own room (band: the walls above the false ceiling): the soffit of 0 and "skirting none" go too');
  assert.equal(lineKeys(m, 'ti:rg', omar), 'gap ti:cg', 'the shadow gap and the ceiling he drew');
  assert.deepEqual(shownLines(m, 'ti:rd', omar).map((l) => [l.key, l.shown]), [['ti:dd', 4]], 'his deduction stays, as its own line');
  assert.deepEqual(shownLines(m, 'ti:rd', ahmed).map((l) => [l.key, l.shown]), [['floor', 20], ['ceiling', 24]], 'the floor net of the deduction is his who outlined it');
  assert.ok(lineKeys(m, 'ti:rb', omar).includes('floor'), 'not drawn yet: its lines as before');
  assert.equal(lineKeys(m, 'ti:rt', omar).includes('ti:mi'), false);
  assert.deepEqual(shownLines(m, 'ti:rt', ahmed).filter((l) => l.key === 'ti:mi').map((l) => l.shown), [3], 'typed by hand: its maker\'s');
});

test('M3: the atoms on screen (Finalize) hold no 0 and nothing of others, and add up to the whole', () => {
  const m = job();
  const of = (u: string) => shownAtoms(m, who(u)).map((x) => [x.atom.id, x.qty] as const);
  assert.ok(of('omar').every(([, q]) => q !== 0));
  assert.equal(of('omar').some(([id]) => id.startsWith('ti:ra/')), false);
  assert.ok(of('omar').some(([id]) => id === 'ti:rd/ti:dd'));
  const sum = new Map<string, number>();
  for (const u of ['omar', 'ahmed']) for (const [id, q] of of(u)) sum.set(id, (sum.get(id) ?? 0) + q);
  for (const a of m.fin.atoms) assert.ok(Math.abs((sum.get(a.id) ?? 0) - a.qty) < 1e-9, a.id);
});

test('M3: What and People together; People off is as before', () => {
  const m = job(), omar = who('omar'), what = (k: 'floor' | 'ceiling') => ({ ...omar, what: new Set([k]) });
  assert.equal(listed(m, what('floor')), 'rb rd', 'he has no floor in the room with his shadow gap');
  assert.equal(listed(m, what('ceiling')), 'rb rg');
  assert.equal(listed(m, NO_FILTER), 'n ra rb rd rg rt s u');
  for (const id of ['ti:ra', 'ti:rb', 'ti:rg', 'ti:rd', 'ti:rt']) assert.deepEqual(shownLines(m, id, NO_FILTER), roomLines(m, id).map((l) => ({ ...l, shown: l.qty })), id);
  assert.deepEqual(shownAtoms(m, NO_FILTER).map((x) => x.qty), m.fin.atoms.map((a) => a.qty), 'the 0 rows too');
  assert.ok(m.fin.atoms.some((a) => a.qty === 0));
});

// ---- review 2 M6: a heading with rooms says their floor area
/** the sample's Unit Type A: five rooms (Times 8; one drawn once for two, its Times 4) and one screed. Besides them, under a
 *  heading of their own, a room not drawn and a private one */
const flat = (): QtoModel => {
  const rm = (id: string, par: string, w: number, h: number, x: number, f: F = {}, sh: F = {}) =>
    [...item(id, 'room', { owner: 'ahmed', par, x, fc: 'FT-01', ...f }), ...shape('sh:' + id.slice(3), id, 'dwg:x', box(0, 0, w, h), { by: 'ahmed', ...sh })];
  return model([...base, ['hd:f', 'name', 'Unit Type A'], ['hd:f', 'ord', 'a0'], ['hd:w', 'name', 'Wet rooms'], ['hd:w', 'par', 'hd:f'], ['hd:w', 'ord', 'a0'],
    ...rm('ti:r1', 'hd:f', 6, 2.79, 4, {}, { m: 2 }), ...rm('ti:r2', 'hd:w', 1.5, 2.055, 8), ...rm('ti:r3', 'hd:f', 2.355, 2.5, 8),
    ...rm('ti:r4', 'hd:f', 3.45, 3.1, 8, { owner: 'omar' }, { by: 'omar' }), ...rm('ti:r5', 'hd:w', 2, 2.3, 8),
    ...item('ti:scr', 'area', { par: 'hd:f' }), ...shape('sh:scr', 'ti:scr', 'dwg:y', box(0, 0, 6.776, 5), { by: 'ahmed' })]);
};
const fmt = (v: number) => v.toFixed(2);
const figure = (m: QtoModel, f: ShowFilter, hid = 'hd:f') => headFigure(headSums(m, f, (id) => rowShown(m, id, f)).get(hid)!, fmt);

test('M6: a heading with rooms adds their floor area x Times, as the room panel says it; other take-offs stay apart', () => {
  const m = flat(), rooms = ['ti:r1', 'ti:r2', 'ti:r3', 'ti:r4', 'ti:r5'];
  assert.deepEqual(figure(m, NO_FILTER), { text: '5 rooms 328.04 m²', title: '5 rooms: 328.04 m² of floor · other take-offs: 33.88 m²' });
  assert.equal(headSums(m, NO_FILTER, () => true).get('hd:f')!.floor.all, rooms.reduce((t, id) => t + floorArea(m, id).all, 0));
  assert.equal(floorArea(m, 'ti:r1').n, 4, 'Times; the shape drawn once for two is in "each"');
  assert.deepEqual(figure(m, NO_FILTER, 'hd:w'), { text: '2 rooms 61.46 m²', title: '2 rooms: 61.46 m² of floor' }, 'a heading inside one');
  const more = model([...base, ['hd:f', 'name', 'A'], ...item('ti:e', 'room', { par: 'hd:f' }),
    ...item('ti:p', 'room', { par: 'hd:f', priv: true, owner: 'nabil' }), ...shape('sh:p', 'ti:p', 'dwg:x', SQ, { by: 'nabil' })]);
  assert.equal(figure(more, NO_FILTER).text, '1 room 0.00 m²', 'no outline: nothing to add; a private room is not added');
});

test('M6: under a filter, "x of y"', () => {
  const m = flat();
  assert.equal(figure(m, F({ people: new Set(['omar']) })).text, '1 room 85.56 of 328.04 m²', 'and the screed is not his');
  assert.equal(figure(m, F({ only: new Set(['ti:r5', 'ti:scr']) })).text, '1 room 36.80 of 328.04 m²');
  assert.equal(figure(m, F({ only: new Set(['ti:scr']) })).text, '33.88 m²', 'no room listed: as before');
});

// ---- review 2 S1: the ceiling in a soffit room's lines
test('S1: under a soffit the false ceilings come first, then bulkheads, the shadow gap last; a ceiling of its own keeps the gap first', () => {
  const room = (cs: boolean) => model([...base,
    ...item('ti:r', 'room', { owner: 'ahmed', cs, rmh: 3, cc: 'PT-05', gm: 'all', gc: 'SG-01' }), ...shape('sh:r', 'ti:r', 'dwg:x', SQ),
    ...item('ti:b', 'line', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', ak: 'bh', lv: 2.4, ord: 'a0' }), ['sh:b', 'ti', 'ti:b'], ['sh:b', 'dwg', 'dwg:x'], ['sh:b', 'pg', 0], ['sh:b', 'k', 'line'], ['sh:b', 'p', J([0, 2, 6, 2])],
    ...item('ti:c', 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', lv: 2.7 }), ...shape('sh:c', 'ti:c', 'dwg:x', SQ)]);
  const under = (m: QtoModel) => roomLines(m, 'ti:r').filter((l) => ['ceiling', 'ti:c', 'ti:b', 'gap'].includes(l.key));
  const soffit = under(room(true));
  assert.deepEqual(soffit.map((l) => l.key), ['ceiling', 'ti:c', 'ti:b', 'gap']);
  assert.deepEqual(soffit.map((l) => !!l.sof), [false, true, true, true]);
  assert.deepEqual([soffit[0].label, soffit[0].qty, soffit[0].tip], ['Soffit', 0, 'The false ceilings cover all of it.']);
  const own = under(room(false));
  assert.equal(own[0].label, 'Ceiling finish');
  assert.ok(own.findIndex((l) => l.key === 'gap') === 1 && own.every((l) => !l.sof && !l.tip), own.map((l) => l.key).join(' '));
  const bare = roomLines(model([...base, ...item('ti:r', 'room', { cs: true, rmh: 3 })]), 'ti:r').find((l) => l.key === 'ceiling')!;
  assert.equal(bare.tip, undefined, 'not drawn: 0 because there is nothing, not because it is covered');
});
test('the BOQ tab\'s figures: their columns are as wide as the longest number of the BOQ, the description has the rest (F2)', () => {
  assert.equal(figureColumn(FIGS.boq, ['68', '1,250.5', '9,999.999']), FIGS.boq);
  const wide = figureColumn(FIGS.boq, ['68', '99,999,999.99', '1,250.5']);
  // (as measured in the app: 87.5 px)
  assert.ok(wide >= 88 && wide <= 92, String(wide));
  assert.ok(figureColumn(FIGS.to, ['1.00'], ['99,999,999.99']) > FIGS.to, 'the figure under it ("of …") counts too');
  const text = 'Porcelain floor tiles to lobbies and lifts';
  assert.ok(!twoLines(text, 470, 1, false) && twoLines(text, 470, 1, false, { boq: wide, to: wide }), 'wider figures: the description takes its second line sooner');
});
