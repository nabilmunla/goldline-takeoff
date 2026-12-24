// 0.24.0, item 4: an area take-off with a height - a shaft drawn on the plan, its walls = perimeter × height. What it counts as
// (wall or plan area), what comes off which, links made before and after, copies, the Excel file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, countsAs, itemQty, mainMeasure, measuresFor, type QtoModel } from '../src/engine/qto/model';
import { measureForUnit, unitFactor } from '../src/engine/qto/units';
import { areaHeightOps, countsAsOps, planLinks, useWallAreaOps } from '../src/engine/qto/areaheight';
import { duplicateItemOps, newItemOps } from '../src/engine/qto/ops';
import { duplicateHeadingOps, sheetQty } from '../src/engine/qto/listops';
import { TEMPLATES } from '../src/engine/qto/templates';
import { needsFormat24 } from '../src/engine/qto/v24';
import { exportQto } from '../src/engine/qto/export';

let stamp = 0;
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
const J = (v: unknown) => JSON.stringify(v);
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: string, p: number[], f: Record<string, string | number> = {}): Op[] => [[id, 'ti', ti], [id, 'dwg', 'd1'], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p)], ...Object.entries(f).map(([a, v]) => [id, a, v] as Op)];
const near = (a: number | undefined, b: number, what = '') => assert.ok(a !== undefined && Math.abs(a - b) < 1e-9, `${what}: ${a} is not ${b}`);

const HOLE = J([[0.5, 1, 1.5, 1, 1.5, 2, 0.5, 2]]);
/** (1 point = 1 m) a shaft 2.0 × 3.0 */
const job = (f: Record<string, string | number | boolean> = {}, more: Op[] = [], sh: Record<string, string | number> = {}) => add(new Store(), [
  ['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1],
  ...item('ti:s', 'area', f), ...shape('sh:s', 'ti:s', 'poly', [0, 0, 2, 0, 2, 3, 0, 3], sh),
  ...item('ti:door', 'count', { ow: 1, oh: 2 }), ...shape('sh:d', 'ti:door', 'pt', [1, 0]),
  ['b:l1', 'bt', 'item'], ['b:l1', 'unit', 'm2'], ['b:l2', 'bt', 'item'], ['b:l2', 'unit', 'sq.ft'], ['b:l3', 'bt', 'item'], ['b:l3', 'unit', 'm3'],
  ...more,
]);
const model = (s: Store): QtoModel => buildQtoModel(s, null);
const q = (s: Store, id = 'ti:s') => model(s).qty.get(id)!;

test('a shaft: perimeter × height, cut-outs add their walls, a door comes off once', () => {
  assert.equal(q(job()).warea, undefined, 'no height, no wall area');
  near(q(job({ ah: 3 })).warea, 30);
  near(q(job({ ah: 3 }, [], { holes: HOLE })).warea, 42, 'with a cut-out');
  near(q(job({ ah: 3, dmin: 1 }, [], { holes: HOLE })).warea, 30, 'a cut-out small enough to be left in has no walls');
  const d = q(job({ ah: 3, ded: J(['ti:door']) }));
  near(d.warea, 28, 'less the door'); near(d.area, 6, 'the plan area has no door in it'); near(d.gross, 30, 'before the door'); near(d.dedArea, 2);
  const p = q(job({ ah: 3, aq: 'area', ded: J(['ti:door']) }));
  near(p.area, 4, 'counted as plan area: off the plan area'); near(p.warea, 30); near(p.gross, 6);
  const big = q(job({ ah: 0.1, ded: J(['ti:door']) }));
  assert.equal(big.warea, 0, 'never less than nothing');
});

test('a shaft: Times, repeat, waste, thickness', () => {
  near(q(job({ ah: 3, x: 4 })).warea, 120);
  near(q(job({ ah: 3, x: 4, ded: J(['ti:door']) })).warea, 112, 'the door on every one');
  near(q(job({ ah: 3 }, [], { m: 5 })).warea, 150);
  near(q(job({ ah: 3, waste: 5 })).warea, 31.5);
  const m = model(job({ ah: 3, waste: 5 }));
  near(itemQty(m, m.itemById.get('ti:s')!, 0, true).warea, 30, 'without its waste');
  const t = q(job({ ah: 3, d: 0.2, ded: J(['ti:door']) }));
  near(t.vol, 1.2, 'the volume is of the plan area'); near(t.warea, 28);
  near(sheetQty(model(job({ ah: 3 })), 'd1', 0).get('ti:s')?.warea, 30);
  // waiting for a scale: nothing yet
  const s = job({ ah: 3 }); add(s, [['pg:d1.0', 'sc', null]]);
  assert.equal(q(s).warea, 0); assert.equal(q(s).unscaled, 1);
});

test('a height is for plain areas: slabs, rooms, a room\'s ceilings, lengths have none', () => {
  for (const f of [{ sk: 'slab', d: 0.2 }, { sk: 'raft', d: 0.5 }, { sk: 'stair' }]) {
    const m = model(job({ ah: 3, ...f })), it = m.itemById.get('ti:s')!;
    assert.equal(m.qty.get('ti:s')!.warea, undefined); assert.ok(!measuresFor(it).includes('warea'));
  }
  const m = model(add(new Store(), [...item('ti:r', 'room', { ah: 3 }), ...item('ti:c', 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', ah: 3 }), ...item('ti:l', 'line', { ah: 3, h: 2 }), ...item('ti:n', 'area', { ah: -1 })]));
  for (const id of ['ti:r', 'ti:c', 'ti:l', 'ti:n']) assert.equal(m.itemById.get(id)!.ah, undefined, id);
});

test('what it counts as: the main figure and what a link to m² takes', () => {
  const it = (f: Record<string, string | number | boolean>) => model(job(f)).itemById.get('ti:s')!;
  assert.deepEqual(measuresFor(it({})), ['area', 'perim', 'cnt']);
  assert.deepEqual(measuresFor(it({ ah: 3 })), ['warea', 'area', 'perim', 'cnt']);
  assert.deepEqual(measuresFor(it({ ah: 3, d: 0.2 })), ['warea', 'area', 'vol', 'perim', 'cnt']);
  assert.deepEqual(measuresFor(it({ ah: 3, aq: 'area' })), ['area', 'warea', 'perim', 'cnt']);
  assert.equal(countsAs(it({})), 'area'); assert.equal(countsAs(it({ aq: 'warea' })), 'area'); assert.equal(countsAs(it({ ah: 3 })), 'warea');
  assert.equal(measureForUnit('m²'), 'area', 'a unit alone names the plan area, as before');
  for (const u of ['m²', 'sqm', 'sq.ft']) {
    assert.equal(measureForUnit(u, it({ ah: 3 })), 'warea'); assert.equal(measureForUnit(u, it({ ah: 3, aq: 'area' })), 'area'); assert.equal(measureForUnit(u, it({})), 'area');
  }
  assert.equal(measureForUnit('m3', it({ ah: 3 })), 'vol'); assert.equal(measureForUnit('m', it({ ah: 3 })), 'len'); assert.equal(measureForUnit('', it({ ah: 3 })), null);
  assert.ok(Math.abs(unitFactor('sq.ft', 'warea') - 10.7639104) < 1e-6);
});

const link = (id: string, to: string, qm: string, ti = 'ti:s'): Op[] => [[id, 'ti', ti], [id, 'to', to], [id, 'q', qm]];
const line = (s: Store, id: string) => model(s).boqQty.get(id)?.total ?? 0;

test('a link made before the height keeps its figure, with openings off it too', () => {
  const s = job({}, link('lk:1', 'b:l1', 'area'));
  add(s, areaHeightOps(model(s), 'ti:s', 3));
  near(line(s, 'l1'), 6);
  assert.equal(mainMeasure(model(s).itemById.get('ti:s')!), 'warea');
  assert.deepEqual(planLinks(model(s), 'ti:s').links.map((l) => l.id), ['lk:1'], 'the card can ask');

  // with a door off it: the door would leave the plan area - so it goes on counting as plan area until somebody says otherwise
  const t = job({ d: 0.2, ded: J(['ti:door']) }, [...link('lk:1', 'b:l1', 'area'), ...link('lk:3', 'b:l3', 'vol')]);
  near(line(t, 'l1'), 4); near(line(t, 'l3'), 0.8);
  add(t, areaHeightOps(model(t), 'ti:s', 3));
  near(line(t, 'l1'), 4); near(line(t, 'l3'), 0.8);
  assert.equal(countsAs(model(t).itemById.get('ti:s')!), 'area');
  // ... "use the wall area": the link and the take-off together
  const w = useWallAreaOps(model(t), 'ti:s');
  assert.ok(needsFormat24(w));
  add(t, w);
  near(line(t, 'l1'), 28); assert.equal(countsAs(model(t).itemById.get('ti:s')!), 'warea');
  assert.deepEqual(planLinks(model(t), 'ti:s').links, []);
});

test('a finish code linked in Finalize keeps its figure when a height comes', () => {
  const s = job({ fcode: 'WT-01' }, [['fl:1', 'code', 'WT-01'], ['fl:1', 'unit', 'm²'], ['fl:1', 'to', 'b:l1']]);
  near(line(s, 'l1'), 6);
  add(s, areaHeightOps(model(s), 'ti:s', 3));
  near(line(s, 'l1'), 6); assert.ok(planLinks(model(s), 'ti:s').finish);
  add(s, useWallAreaOps(model(s), 'ti:s'));
  near(line(s, 'l1'), 30);
  // (coded and given its height before anything is linked: its wall area is what Finalize shows)
  const n = job({ fcode: 'WT-01' });
  add(n, areaHeightOps(model(n), 'ti:s', 3));
  near(model(n).fin.atomById.get('ti:s')?.qty, 30);
});

test('linked to a room: a wall takes what it counts as, a floor its plan area; linked before, it stays', () => {
  const room: Op[] = [...item('ti:r', 'room', { cs: true, rmh: 3, wc: 'PT-01', fc: 'FT-01' }), ...shape('sh:r', 'ti:r', 'poly', [10, 0, 16, 0, 16, 4, 10, 4])];
  const got = (s: Store) => model(s).fin.qty.get('ti:r')!.finishes.find((f) => f.key === 'ti:s')!.qty;
  near(got(job({ ah: 3, rm: 'ti:r', rk: 'link', rcat: 'wall' }, room)), 30);
  near(got(job({ ah: 3, aq: 'area', rm: 'ti:r', rk: 'link', rcat: 'wall' }, room)), 6);
  near(got(job({ ah: 3, rm: 'ti:r', rk: 'link', rcat: 'floor' }, room)), 6);
  const s = job({ rm: 'ti:r', rk: 'link', rcat: 'wall' }, room);
  near(got(s), 6);
  add(s, areaHeightOps(model(s), 'ti:s', 3));
  near(got(s), 6);
});

test('the height taken off again, and changed: nothing is chosen behind the back', () => {
  const s = job({}, link('lk:1', 'b:l1', 'warea'));
  assert.equal(line(s, 'l1'), 0, 'a wall area with no height is 0, never the plan area');
  add(s, areaHeightOps(model(s), 'ti:s', 3)); near(line(s, 'l1'), 30);
  add(s, areaHeightOps(model(s), 'ti:s', 4)); near(line(s, 'l1'), 40);
  add(s, countsAsOps(model(s), 'ti:s', 'area')); near(line(s, 'l1'), 40);
  add(s, areaHeightOps(model(s), 'ti:s', 5)); assert.equal(countsAs(model(s).itemById.get('ti:s')!), 'area', 'a choice made stays');
  add(s, areaHeightOps(model(s), 'ti:s', null)); assert.equal(line(s, 'l1'), 0);
  add(s, areaHeightOps(model(s), 'ti:s', 3)); assert.equal(countsAs(model(s).itemById.get('ti:s')!), 'warea', 'a height given anew starts as the wall area');
  assert.deepEqual(areaHeightOps(model(s), 'ti:door', 3), []);
});

test('both a wall and a plan link to one line: "use the wall area" does not count it twice', () => {
  const s = job({ ah: 3 }, [...link('lk:1', 'b:l1', 'area'), ...link('lk:2', 'b:l1', 'warea'), ...link('lk:4', 'b:l2', 'area')]);
  near(line(s, 'l1'), 36);
  add(s, useWallAreaOps(model(s), 'ti:s'));
  near(line(s, 'l1'), 30); near(line(s, 'l2'), 30 * unitFactor('ft2', 'area'));
  assert.equal(model(s).linksByItem.get('ti:s')!.filter((l) => l.dup).length, 0);
});

test('a copy, a copied heading and the template keep the height and what it counts as', () => {
  const s = job({ ah: 3, aq: 'area' }, [['hd:h', 'name', 'Shafts'], ['hd:h', 'ord', 'a0'], ['ti:s', 'par', 'hd:h'], ...link('lk:1', 'b:l1', 'warea')]);
  const d = duplicateItemOps(model(s), 'ti:s', 'nabil', { links: true, shapes: true })!;
  add(s, d.ops);
  near(q(s, d.id).warea, 30); assert.equal(countsAs(model(s).itemById.get(d.id)!), 'area'); near(line(s, 'l1'), 60);
  const raw = (ti: string) => [...(s.ents.get(ti)?.entries() ?? [])].map(([f, c]) => [f, c.v] as [string, never]);
  const h = duplicateHeadingOps(model(s), 'hd:h', 'nabil', true, raw)!;
  add(s, h.ops);
  assert.equal(model(s).items.filter((i) => i.ah === 3 && countsAs(i) === 'area').length, 4);
  const t = TEMPLATES.find((x) => x.ah)!;
  const n = newItemOps(model(s), 'nabil', t.kind, t);
  add(s, n.ops);
  assert.equal(mainMeasure(model(s).itemById.get(n.id)!), 'warea');
});

test('the Excel file: the wall area in columns of its own, only when there is one', () => {
  const rows = (s: Store, n: number) => strFromU8(unzipSync(exportQto(model(s), { project: 'p', by: 'x', when: new Date(0) }))[`xl/worksheets/sheet${n}.xml`]);
  const w = job({ ah: 3 }), p = job();
  const text = (s: Store) => strFromU8(unzipSync(exportQto(model(s), { project: 'p', by: 'x', when: new Date(0) }))['xl/sharedStrings.xml'] ?? new Uint8Array()) + rows(s, 1) + rows(s, 2);
  assert.equal(text(w).match(/Wall area \(m²\)/g)?.length, 2);
  assert.ok(!text(p).includes('Wall area (m²)'), 'a job without one: the file as it was');
  assert.match(rows(w, 1), /<v>30<\/v>/); assert.match(rows(w, 2), /<v>30<\/v>/);
});
