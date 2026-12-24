// 0.24.0, 2S4: the rooms of another sheet on the drawing: their corners snap, a click picks the room.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { alignOps, ghostsOn, type Ghost } from '../src/engine/qto/crosssheet';
import { flatten, pointInPoly, type Pt } from '../src/engine/qto/geometry';
import { cornersOf, ghostColor, ghostCorner, ghostUnder } from '../src/ui/takeoff/canvasGhosts';
import { insidePoint } from '../src/ui/takeoff/canvasLabels';

let stamp = 0;
const J = JSON.stringify;
const model = (...sets: Op[][]) => { const s = new Store(); for (const o of sets) s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o }); return buildQtoModel(s, null); };
const room = (id: string, p: number[], dwg = 'd1'): Op[] => [['ti:' + id, 'kind', 'room'], ['ti:' + id, 'name', id], ['sh:' + id, 'ti', 'ti:' + id], ['sh:' + id, 'dwg', dwg], ['sh:' + id, 'pg', 0], ['sh:' + id, 'k', 'poly'], ['sh:' + id, 'p', J(p)]];
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const base: Op[] = [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 0.05], ['dwg:d2', 'name', 'A-201.pdf'], ['pg:d2.0', 'sc', 0.05],
  ...room('hall', box(100, 100, 200, 100)), ...room('bath', box(120, 120, 40, 40)), ...room('here', box(500, 100, 50, 50), 'd2')];

test('ghosts: the room under the pointer (the inner one first), its corners within reach, at their place on this sheet', () => {
  const m0 = model(base);
  assert.deepEqual(ghostsOn(m0, 'd2', 0), [], 'sheets not put in place: none');
  const m = model(base, alignOps(m0, { dwg: 'd2', pg: 0 }, { dwg: 'd1', pg: 0 }, [1, 0, 0, 1, 1000, 0]));
  const g = ghostsOn(m, 'd2', 0);
  assert.deepEqual(g.map((x) => x.room).sort(), ['ti:bath', 'ti:hall']);
  assert.equal(ghostUnder(g, [1140, 140])?.room, 'ti:bath');
  assert.equal(ghostUnder(g, [1250, 150])?.room, 'ti:hall');
  assert.equal(ghostUnder(g, [140, 140]), null, 'not where it is on its own sheet');
  assert.deepEqual(ghostCorner(g, [1303, 104], 8), { p: [1300, 100], d: 5 });
  assert.equal(ghostCorner(g, [1303, 104], 4), null);
  assert.equal(ghostCorner(g, [1200, 101], 8), null, 'a side is no corner');
  assert.equal(ghostCorner(null, [0, 0], 8), null);
  assert.equal(ghostUnder(undefined, [0, 0]), null);
  assert.notEqual(ghostColor({ ...g[0], sure: false }), ghostColor(g[0]), 'a guess looks different');
});

test('ghosts: the steps of an arc are no corners', () => {
  const ring = flatten([[0, 0], [100, 0], [100, 50], [0, 50]], [0, 0.6, 0, 0], true);
  assert.ok(ring.length > 8);
  const c = cornersOf(ring).map((p) => p.map(Math.round));
  for (const p of [[0, 0], [100, 0], [100, 50], [0, 50]]) assert.ok(c.some((q) => q[0] === p[0] && q[1] === p[1]), J(p));
  assert.equal(c.length, 4);
});

test('a name goes inside its room, also in an L or a U', () => {
  const L: Pt[] = [[0, 0], [200, 0], [200, 100], [100, 100], [100, 240], [0, 240]], q = insidePoint(L);
  assert.ok(q[1] <= 60 && Math.abs(q[0] - 100) < 30, 'an L: in its wide part ' + J(q));
  const U: Pt[] = [[0, 0], [100, 0], [100, 100], [80, 100], [80, 20], [30, 20], [30, 100], [0, 100]];
  assert.ok(pointInPoly(insidePoint(U), U));
  assert.deepEqual(insidePoint([[0, 0], [10, 0], [10, 10], [0, 10]]), [5, 5]);
});

test('ghosts: 300 rooms, looked up at every move of the pointer', () => {
  const g: Ghost[] = Array.from({ length: 300 }, (_, i) => ({ room: 'ti:' + i, outline: 'sh:' + i, sure: true, ring: flatten([[i % 20 * 50, i], [i % 20 * 50 + 45, i], [i % 20 * 50 + 45, i + 40], [i % 20 * 50, i + 40]], [0, 0.3, 0, 0], true) }));
  ghostUnder(g, [1, 1]);
  const t = performance.now();
  for (let i = 0; i < 1000; i++) { ghostUnder(g, [i, i % 300]); ghostCorner(g, [i, i % 300], 10); }
  const ms = (performance.now() - t) / 1000;
  assert.ok(ms < 0.5, ms.toFixed(3) + ' ms a move');
});
