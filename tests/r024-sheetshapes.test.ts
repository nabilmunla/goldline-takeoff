// 0.24.0, review finding A10: "Quantities on this sheet": the shapes under an area take-off add up to its row - the wall
// area when that is what it counts as, with what comes off, Times and waste in a line of their own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, mainMeasure, measureOf } from '../src/engine/qto/model';
import { sheetQty } from '../src/engine/qto/listops';
import { areaShapes } from '../src/engine/qto/sheetshapes';

let stamp = 0;
const J = JSON.stringify;
const item = (id: string, kind: string, f: Record<string, string | number> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: string, p: number[], f: Record<string, string | number> = {}): Op[] => [[id, 'ti', ti], [id, 'dwg', 'd1'], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p)], ...Object.entries(f).map(([a, b]) => [id, a, b] as Op)];
/** (1 point = 1 m) two shafts, 2 × 3 with a cut-out of 1 × 1 and 4 × 5 twice; two doors of 1 × 2 */
const run = (f: Record<string, string | number>, scale: number | null = 1) => {
  const s = new Store();
  s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'a', a: 'a', t: 0, o: [
    ['dwg:d1', 'name', 'A-101.pdf'], ...(scale ? [['pg:d1.0', 'sc', scale] as Op] : []),
    ...item('ti:s', 'area', f), ...shape('sh:a', 'ti:s', 'poly', [0, 0, 2, 0, 2, 3, 0, 3], { holes: J([[0.5, 1, 1.5, 1, 1.5, 2, 0.5, 2]]) }), ...shape('sh:b', 'ti:s', 'poly', [10, 0, 14, 0, 14, 5, 10, 5], { m: 2 }),
    ...item('ti:door', 'count', { ow: 1, oh: 2 }), ...shape('sh:d', 'ti:door', 'pt', [1, 0]), ...shape('sh:e', 'ti:door', 'pt', [12, 0]),
  ] });
  const m = buildQtoModel(s, null), it = m.itemById.get('ti:s')!, q = sheetQty(m, 'd1', 0).get('ti:s')!, ms = mainMeasure(it);
  const got = areaShapes(m, it, m.shapesByItem.get('ti:s')!, q)!;
  return { ms, total: measureOf(q, ms), by: [got.by.get('sh:a'), got.by.get('sh:b')], rest: got.rest };
};
const near = (a: number | null | undefined, b: number, what = '') => assert.ok(typeof a === 'number' && Math.abs(a - b) < 1e-9, `${what}: ${a} is not ${b}`);

test('A10: the shapes show the wall area when that is what counts, and add up to the row', () => {
  const wall = (10 + 4) * 3, twice = 18 * 3 * 2;
  for (const [f, a, b, why] of [
    [{}, 5, 40, null], [{ ah: 3 }, wall, twice, null], [{ ah: 3, aq: 'area' }, 5, 40, null],
    [{ ah: 3, ded: J(['ti:door']) }, wall, twice, 'openings taken off'], [{ ah: 3, aq: 'area', ded: J(['ti:door']) }, 5, 40, 'openings taken off'], [{ ded: J(['ti:door']) }, 5, 40, 'openings taken off'],
    [{ ah: 3, x: 4, waste: 5, ded: J(['ti:door']) }, wall, twice, 'openings taken off, × 4, + 5 % waste'],
  ] as [Record<string, string | number>, number, number, string | null][]) {
    const r = run(f), say = J(f);
    near(r.by[0], a, say); near(r.by[1], b, say);
    near(r.by[0]! + r.by[1]! + (r.rest?.v ?? 0), r.total, say + ' adds up');
    assert.equal(r.rest?.why ?? null, why, say);
  }
  near(run({ ah: 3, ded: J(['ti:door']) }).rest?.v, -4);
  assert.deepEqual([run({ ah: 3 }, null).by, run({ ah: 3 }, null).rest], [[null, null], null], 'no scale: no figure');
});
