// 0.24.0, 2S1: "Show on drawing" on the canvas: which shapes are there, what the pointer picks, what the hatched rooms say.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { NO_FILTER, WHAT_KEYS, type ShowFilter, type WhatKey } from '../src/engine/qto/showfilter';
import { ROOM_WHAT } from '../src/engine/qto/coverage';
import { filterView, LACKS, spotUnder } from '../src/ui/takeoff/canvasCoverage';

let stamp = 0;
const J = JSON.stringify;
const model = (...sets: Op[][]) => { const s = new Store(); for (const o of sets) s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o }); return buildQtoModel(s, null); };
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: string, p: number[], f: Record<string, string | number> = {}): Op[] => Object.entries({ ti, dwg: 'd1', pg: 0, k, p: J(p), ...f }).map(([a, v]) => [id, a, v] as Op);
const what = (...k: WhatKey[]): ShowFilter => ({ ...NO_FILTER, what: new Set(k) });
const view = (m: QtoModel, f: ShowFilter, hidden?: Set<string>) => filterView({ model: m, dwg: 'd1', pg: 0, f, hidden })!;

/** two rooms 6 × 4, the first with a false ceiling over half of it; a wall with a door on it */
const job = () => model([['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1],
  ...['a', 'b'].flatMap((r, i) => [...item('ti:' + r, 'room', { fc: 'FT-01', cs: true, rmh: 3, cc: 'PT-05' }), ...shape('sh:' + r, 'ti:' + r, 'poly', box(i * 10, 0, 6, 4), { by: 'sara' })]),
  ...item('ti:c', 'area', { rm: 'ti:a', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }), ...shape('sh:c', 'ti:c', 'poly', box(0, 0, 3, 4), { by: 'ahmed' }),
  ...item('ti:w', 'wall', { h: 3 }), ...shape('sh:w', 'ti:w', 'line', [0, 9, 10, 9], { by: 'ahmed' }),
  ['op:d', 'sh', 'sh:w'], ['op:d', 'x', 4], ['op:d', 'y', 9], ['op:d', 'k', 'open'], ['op:d', 'w', 1], ['op:d', 'h', 2]]);

test('no filter: nothing changes on the drawing', () => {
  assert.equal(filterView(null), null);
  assert.equal(filterView({ model: job(), dwg: 'd1', pg: 0, f: NO_FILTER }), null);
});

test('false ceilings: what is drawn, what a click picks, and the room without one says so', () => {
  const m = job(), v = view(m, what('ceiling'));
  assert.deepEqual(m.shapes.filter(v.shown).map((s) => s.id), ['sh:c']);
  assert.equal(spotUnder(v, [1, 1])?.item, 'ti:c');
  assert.equal(spotUnder(v, [5, 1]), null, 'the half without a ceiling is not painted');
  assert.deepEqual([spotUnder(v, [12, 1])?.item, spotUnder(v, [12, 1])?.words, spotUnder(v, [12, 1])?.missing], ['ti:b', 'b: no false ceiling', true]);
  assert.equal(view(m, what('ceiling', 'bulkhead')).spots.find((s) => s.item === 'ti:b')!.words, 'b: no false ceiling, no bulkhead');
});

test('floors: the room is picked through its paint, its corners still snap', () => {
  const m = job(), v = view(m, what('floor'));
  assert.deepEqual(m.shapes.filter(v.shown), [], 'a room has no shape of a floor');
  assert.equal(spotUnder(v, [12, 1])?.item, 'ti:b');
  assert.ok(v.has('ti:a') && v.has('ti:b') && !v.has('ti:w'));
});

test('doors and openings: with What on, only when ticked; with People or Show only this, with their wall', () => {
  const m = job();
  assert.equal(view(m, what('block')).markShown('op:d'), false);
  assert.equal(view(m, what('door')).markShown('op:d'), true);
  assert.equal(view(m, { ...NO_FILTER, people: new Set(['sara']) }).markShown('op:d'), false);
  assert.equal(view(m, { ...NO_FILTER, people: new Set(['ahmed']) }).markShown('op:d'), true);
  assert.equal(view(m, { ...NO_FILTER, only: new Set(['ti:a']) }).markShown('op:d'), false);
});

test('what an eye hides is not painted, hatched or picked; every kind a room can lack has its words', () => {
  const v = view(job(), what('floor', 'ceiling'), new Set(['ti:b']));
  assert.equal(spotUnder(v, [12, 1]), null);
  assert.equal(view(job(), what('ceiling'), new Set(['ti:a'])).cover.fill.length, 0, 'a room hidden hides its parts');
  for (const k of ROOM_WHAT) assert.ok(LACKS[k], k);
  assert.ok(ROOM_WHAT.every((k) => WHAT_KEYS.includes(k)));
});

test('worked out once per filter and model', () => {
  const x = { model: job(), dwg: 'd1', pg: 0, f: what('floor') };
  assert.equal(filterView(x), filterView(x));
});
