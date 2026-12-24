// 0.24.0, 2S2: what the drawing area works out without a window: the newest snap question is always answered, a rectangle
// stays one when a corner is dragged (its doors and finishes with it), a sheet too dense to snap to says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, itemQty } from '../src/engine/qto/model';
import { isRect, rectMove, rectOps, rectRing } from '../src/engine/qto/rectedit';
import { askLatest } from '../src/ui/takeoff/canvasSnap';
import { turnVec, withNode } from '../src/ui/takeoff/canvasDraw';
import { buildSnap, closeDoc, docs, openDoc, setSnapLimits, snap, startEngine } from '../src/ui/takeoff/pdfcore';
import type { Pt } from '../src/engine/qto/geometry';

const tick = () => new Promise((r) => setImmediate(r));

test('snap: the last place asked for is always answered, the ones between are skipped', async () => {
  const asked: number[] = [];
  const free: (() => void)[] = [];
  const a = askLatest((q: number) => { asked.push(q); return new Promise<void>((f) => free.push(f)); });
  a.want(1); a.want(2); a.want(3);
  assert.deepEqual(asked, [1], 'one question out at a time');
  free[0](); await tick();
  assert.deepEqual(asked, [1, 3], 'where the pointer stopped, not where it passed');
  free[1](); await tick();
  assert.deepEqual(asked, [1, 3]);
  a.want(4); a.want(5); a.forget(); free[2](); await tick();
  assert.deepEqual(asked, [1, 3, 4], 'forgotten: the pointer found something else meanwhile');
  // an engine that fails does not stop the next one
  const b = askLatest((q: number) => { asked.push(q); return Promise.reject(new Error('gone')); });
  b.want(6); b.want(7); await tick(); await tick();
  assert.deepEqual(asked.slice(-2), [6, 7]);
});

test('a direction on a turned sheet goes the way the sheet does', () => {
  // (as pageMat turns a point: a quarter turn takes "across" to "down")
  assert.deepEqual([0, 1, 2, 3].map((r) => turnVec(r, 1, 0).map((x) => x + 0)), [[1, 0], [0, 1], [-1, 0], [0, -1]]);
  assert.deepEqual([0, 1, 2, 3].map((r) => turnVec(r, 0, 1).map((x) => x + 0)), [[0, 1], [-1, 0], [0, -1], [1, 0]]);
});

const R: Pt[] = [[0, 0], [10, 0], [10, 6], [0, 6]];
test('rectangle: which shapes are one, and where its corners go', () => {
  assert.ok(isRect(R));
  assert.ok(isRect([...R].reverse()));
  assert.ok(isRect([...R, R[0]], [], false), 'measured as a length: a closed line');
  assert.ok(!isRect(R, [], false), 'an open line of four nodes');
  assert.ok(!isRect(R, [0, 0.3]), 'an arc');
  assert.ok(!isRect([[0, 0], [10, 0], [10, 6], [1, 6]]));
  assert.ok(!isRect([[0, 0], [10, 0], [10, 0], [0, 0]]));
  for (const ring of [R, [...R].reverse()]) for (let i = 0; i < 4; i++) {
    const q = rectMove(ring, i, [20, 30]);
    assert.ok(isRect(q), 'corner ' + i);
    assert.deepEqual(q[i], [20, 30]);
    assert.deepEqual(q[(i + 2) % 4], ring[(i + 2) % 4], 'the opposite corner stays');
  }
  const c = rectMove([...R, R[0]], 4, [-2, -1]);
  assert.deepEqual([c[0], c[4]], [[-2, -1], [-2, -1]], 'a closed line: its two ends together');
  assert.deepEqual(withNode(R, { idx: 1, p: [12, -1], insert: false, sq: true, free: true }), [[0, 0], [12, -1], [10, 6], [0, 6]], 'Alt: that corner alone');
});

let stamp = 0;
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const sh = (id: string, ti: string, k: string, p: number[], f: Record<string, string | number> = {}): Op[] => Object.entries({ ti, dwg: 'd1', pg: 0, k, p: JSON.stringify(p), ...f }).map(([a, v]) => [id, a, v] as Op);
test('rectangle dragged: area, cut-out and length; doors and skirting of a room stay on its sides', () => {
  const s = new Store();
  const put = (o: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o }); return buildQtoModel(s, null); };
  let m = put([['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1],
    ['ti:r', 'kind', 'room'], ['ti:r', 'name', 'Room'], ['ti:r', 'rmh', 3],
    ...sh('sh:r', 'ti:r', 'poly', box(0, 0, 10, 6), { holes: JSON.stringify([box(2, 2, 2, 2)]) }),
    ['ti:k', 'kind', 'len'], ['ti:k', 'name', 'Skirting'], ['ti:k', 'rm', 'ti:r'], ['ti:k', 'rk', 'add'], ['ti:k', 'rcat', 'skirting'], ...sh('sh:k', 'ti:k', 'line', [10, 0, 10, 6]),
    ['op:1', 'sh', 'sh:r'], ['op:1', 'x', 10], ['op:1', 'y', 3], ['op:1', 'w', 1], ['op:1', 'h', 2.1], ['op:1', 'k', 'open'],
    ['ti:l', 'kind', 'line'], ['ti:l', 'name', 'Edge'], ...sh('sh:l', 'ti:l', 'line', [...box(20, 0, 4, 2), 20, 0])]);
  const S = (id: string) => m.shapes.find((x) => x.id === id)!;
  assert.ok(rectRing(S('sh:r'), 0) && rectRing(S('sh:r'), 1) && rectRing(S('sh:l'), 0));
  m = put(rectOps(m, S('sh:r'), 0, 2, [12, 9]));
  assert.deepEqual(S('sh:r').pts, [[0, 0], [12, 0], [12, 9], [0, 9]]);
  assert.equal(S('sh:r').holes.length, 1, 'its cut-out stays');
  assert.deepEqual(S('sh:k').pts, [[12, 0], [12, 9]], 'the skirting along the side that moved');
  const o = m.openingsByShape.get('sh:r')?.[0];
  if (o) assert.deepEqual([o.x, o.y], [12, 4.5], 'the opening half way down that side still is');
  else assert.fail('the opening came off the room');
  m = put(rectOps(m, S('sh:r'), 1, 0, [1, 1]));
  assert.deepEqual(S('sh:r').holes[0], [[1, 1], [4, 1], [4, 4], [1, 4]]);
  assert.deepEqual(S('sh:r').pts[2], [12, 9]);
  m = put(rectOps(m, S('sh:l'), 0, 0, [18, -1]));
  assert.deepEqual(S('sh:l').pts, [[18, -1], [24, -1], [24, 2], [18, 2], [18, -1]]);
  assert.equal(Math.round(itemQty(m, m.itemById.get('ti:l')!).len * 1000) / 1000, 18);
  assert.deepEqual(rectOps(m, { ...S('sh:l'), pts: S('sh:l').pts.slice(0, 4) }, 0, 0, [0, 0]), [], 'no rectangle: nothing');
});

test('snapping index: a sheet over the limit has none and says so, the others as before', async () => {
  const w = readFileSync(join(process.cwd(), 'node_modules/@embedpdf/pdfium/dist/pdfium.wasm'));
  await startEngine(w.buffer.slice(w.byteOffset, w.byteOffset + w.byteLength) as ArrayBuffer);
  const b = readFileSync(join(process.cwd(), 'tests/fixtures/snap-shapes.pdf'));
  openDoc('s', b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  const d = docs.get('s')!;
  try {
    const ix = buildSnap(d, 0);
    assert.ok(ix.n > 0);
    const at: Pt = [ix.seg[0], ix.seg[1]];
    assert.ok(snap(ix, at[0], at[1], 5));
    for (const lim of [[1, 16e6], [4e6, 1]]) {
      setSnapLimits(...(lim as [number, number]));
      const none = buildSnap(d, 0);
      assert.equal(none.n, -1);
      assert.equal(none.seg.length + none.ids.length, 0, 'nothing kept of it');
      assert.equal(snap(none, at[0], at[1], 5), null);
    }
  } finally { setSnapLimits(); closeDoc('s'); }
});
