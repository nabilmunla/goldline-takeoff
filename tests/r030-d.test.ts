// 0.30, group D (screens): what of it can be checked without a window.
import './stub-window';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op, Batch } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import { lostLinks } from '../src/engine/boqwrite';
import { againOps } from '../src/ui/takeoff/linkagain';
import { finishesSheets } from '../src/ui/takeoff/finexport';

let n = 0;
const store = (ops: Op[]) => { const s = new Store(); s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'sara', t: 0, o: ops } as Batch); return s; };

test('UI-18 the lost link of a door\'s subframe is linked again to a line that has the door\'s number', () => {
  const line = (id: string, f: Record<string, string | boolean> = {}): Op[] => [[id, 'bt', 'item'], [id, 'desc', id], [id, 'unit', 'nr'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
  const link = (id: string, to: string, q: string): Op[] => [[id, 'ti', 'ds:1'], [id, 'to', to], [id, 'q', q]];
  const again = (q: string) => {
    const s = store([['ds:1', 'tag', 'D1'], ...line('b:old', { del: true }), ...line('b:new'), ...link('lk:1', 'b:new', 'cnt'), ...link('lk:2', 'b:old', q)]);
    const m = buildQtoModel(s, null), l = lostLinks(m, s).find((x) => x.link === 'lk:2')!;
    return againOps(m, l, m.boqById.get('new')!);
  };
  assert.deepEqual(again('sfr'), [['lk:2', 'to', 'b:new']]);
  assert.deepEqual(again('cnt'), [['lk:2', 'del', true]], 'the number twice: still the old one goes');
});

test('UI-17 "No code" in the Finishes Excel: of what is searched for / of the finish types shown, and said', () => {
  const S = scaleFromRatio(100), sq = JSON.stringify([0, 0, 4 / S, 0, 4 / S, 4 / S, 0, 4 / S]);
  const room = (id: string, name: string): Op[] => [['ti:' + id, 'kind', 'room'], ['ti:' + id, 'name', name], ['ti:' + id, 'hw', 3], ['sh:' + id, 'ti', 'ti:' + id], ['sh:' + id, 'dwg', 'd1'], ['sh:' + id, 'pg', 0], ['sh:' + id, 'k', 'poly'], ['sh:' + id, 'p', sq]];
  const m = buildQtoModel(store([['pg:d1.0', 'sc', S], ...room('a', 'Bedroom'), ...room('b', 'Study')]), null);
  assert.ok(m.fin.uncoded.length >= 4);
  const nc = (flt: Parameters<typeof finishesSheets>[2]) => { const s = finishesSheets(m, [], flt, { project: 'Tower', breakdown: null }).find((x) => x.name === 'No code'); return s && { ...s, body: s.rows.slice(s.header) }; };
  const all = nc({})!;
  assert.deepEqual([all.header, all.body.length], [3, m.fin.uncoded.length]);
  const one = nc({ q: 'bedroom' })!;
  assert.equal(one.header, 4);
  assert.match(JSON.stringify(one.rows[1]), /Showing only: found with/);
  assert.ok(one.body.length > 0 && one.body.every((r) => r[0] === 'Bedroom'));
  const floor = nc({ types: ['Floor'] })!;
  assert.equal(floor.body.length, 2);
  assert.match(JSON.stringify(floor.rows[1]), /Shown: /);
  assert.equal(nc({ q: 'kitchen' }), undefined);
});
