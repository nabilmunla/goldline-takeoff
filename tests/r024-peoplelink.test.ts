// 0.24.0, review A2: what a person has of a take-off linked to a room goes by the figure the room takes from it
// (rooms.ts linkQty): the walls of an area with a height, a length × the linked height less its doors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { splitAtom, splitFinish, splitItem, splitTargets, type Split } from '../src/engine/qto/peoplesplit';

type F = Record<string, string | number | boolean>;
const J = (v: unknown) => JSON.stringify(v);
const item = (id: string, kind: string, f: F = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, k: string, p: number[], by: string): Op[] => [[id, 'ti', ti], [id, 'dwg', 'd1'], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p)], [id, 'by', by]];
const box = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
const model = (...ops: Op[][]) => {
  const s = new Store();
  s.apply({ s: '0000000001~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1], ...ops.flat()] });
  return buildQtoModel(s, null);
};
const O = (s: Split) => Object.fromEntries([...s].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([u, v]) => [u, Math.round(v * 1e6) / 1e6]));

const room = [...item('ti:r', 'room', { wc: 'PT-01', cc: 'CL-01', hw: 3, owner: 'ali' }), ...shape('sh:r', 'ti:r', 'poly', box(0, 0, 10, 10), 'ali')];
const shafts = (f: F) => [...item('ti:s', 'area', { rm: 'ti:r', rk: 'link', rcat: 'wall', fcode: 'PT-01', owner: 'ali', ...f }),
  ...shape('sh:a', 'ti:s', 'poly', box(1, 1, 1, 1), 'ali'), ...shape('sh:b', 'ti:s', 'poly', box(4, 4, 4, 4), 'sara')];
// the finish code's link in Finalize: the BOQ line's shares come from the same
const boq: Op[] = [['b:1', 'bt', 'item'], ['b:1', 'desc', 'Paint'], ['b:1', 'unit', 'm2'], ['b:1', 'qty', 10]];

test('shafts with a height on a room’s wall: by the walls each one drew, not by the plan area', () => {
  const m = model(room, shafts({ ah: 3 }), boq, [['fl:1', 'code', 'PT-01'], ['fl:1', 'unit', 'm²'], ['fl:1', 'g', '[]'], ['fl:1', 'to', 'b:1']] as Op[]);
  assert.equal(m.fin.qty.get('ti:r')!.byKey.get('ti:s')!.qty, 60);
  assert.deepEqual(O(splitItem(m, 'ti:s', 'warea')), { ali: 12, sara: 48 });
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'ti:s')), { ali: 12, sara: 48 });
  assert.deepEqual(O(splitAtom(m, m.fin.atomById.get('ti:r/ti:s')!)), { ali: 12, sara: 48 });
  assert.deepEqual(O(splitTargets(m).get('1')!), { ali: 72, sara: 48 });
});

test('counting as plan area, or on the ceiling: by the plan area', () => {
  assert.deepEqual(O(splitFinish(model(room, shafts({ ah: 3, aq: 'area' })), 'ti:r', 'ti:s')), { ali: 1, sara: 16 });
  assert.deepEqual(O(splitFinish(model(room, shafts({ ah: 3, rcat: 'ceiling', fcode: 'CL-02' })), 'ti:r', 'ti:s')), { ali: 1, sara: 16 });
  assert.deepEqual(O(splitFinish(model(room, shafts({})), 'ti:r', 'ti:s')), { ali: 1, sara: 16 });
});

test('a length × the linked height: whose wall the door is in has it off', () => {
  const door: Op[] = [['op:1', 'sh', 'sh:b'], ['op:1', 'k', 'open'], ['op:1', 'x', 5], ['op:1', 'y', 5], ['op:1', 'w', 2], ['op:1', 'h', 2], ['op:1', 'ln', true]];
  const m = model(room, item('ti:s', 'line', { rm: 'ti:r', rk: 'link', rcat: 'wall', rh: 3, h: 4, fcode: 'PT-01', owner: 'ali' }),
    shape('sh:a', 'ti:s', 'line', [0, 0, 10, 0], 'ali'), shape('sh:b', 'ti:s', 'line', [0, 5, 10, 5], 'sara'), door);
  const f = m.fin.qty.get('ti:r')!.byKey.get('ti:s')!;
  assert.equal(f.qty, 56);
  assert.deepEqual(O(splitFinish(m, 'ti:r', 'ti:s')), { ali: 30, sara: 26 });
});
