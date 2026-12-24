// v0.25: what new take-offs start with, for the project or a heading (defaults.ts), and the settings several rooms share.
// Run: node node_modules/tsx/dist/cli.mjs --test tests/r025d-defaults.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { newItemOps, newStructOps, duplicateItemOps } from '../src/engine/qto/ops';
import { newRoomOps, setRoomOps, fromTemplate } from '../src/engine/qto/roomops';
import { duplicateHeadingOps } from '../src/engine/qto/listops';
import { defaultsAt, notAtDefault, roomsFollowing, setDefaultOps, toDefaultOps, withDefaults } from '../src/engine/qto/defaults';
import { roomIsBlank } from '../src/ui/takeoff/roomui';

function project() {
  const s = new Store(); let n = 0;
  const C = (o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o });
  const m = (): QtoModel => buildQtoModel(s, null);
  const head = (id: string, name: string, par = '') => C([[id, 'name', name], [id, 'par', par || null], [id, 'ord', id]]);
  head('hd:1', 'Level 1'); head('hd:1a', 'Flats', 'hd:1'); head('hd:2', 'Level 2');
  const room = (name: string, par: string) => { const r = newRoomOps(m(), 'n', { name, par }); C(r.ops); return r.id; };
  const R = (id: string) => m().fin.roomById.get(id)!;
  return { C, m, room, R };
}
test('nothing set: new take-offs as before', () => {
  const p = project(); assert.equal(p.m().defs.size, 0);
  assert.equal(p.R(p.room('Lobby', 'hd:1')).rmh, null);
  for (const r of [newItemOps(p.m(), 'n', 'wall', undefined, 'hd:1'), newStructOps(p.m(), 'n', 'col', 'hd:1')]) assert.equal(withDefaults(p.m(), r), r);
});
test('the nearest heading counts, field by field, then the project; what is made already stays', () => {
  const p = project(), before = p.room('Before', 'hd:1');
  p.C(setDefaultOps(p.m(), '', 'rmh', 3)); p.C(setDefaultOps(p.m(), '', 'hs', 0.1)); p.C(setDefaultOps(p.m(), 'hd:1', 'rmh', 4.2));
  assert.deepEqual(defaultsAt(p.m(), 'hd:1a'), { v: { rmh: 4.2, hw: null, hs: 0.1, wh: null, ch: null }, from: { rmh: 'hd:1', hs: '' } });
  const at = (h: string) => { const r = p.R(p.room('', h)); return [r.rmh, r.hs]; };
  assert.deepEqual([at('hd:1a'), at('hd:1'), at('hd:2'), at('')], [[4.2, 0.1], [4.2, 0.1], [3, 0.1], [3, 0.1]]);
  assert.equal(p.R(before).rmh, null);
  p.C(setDefaultOps(p.m(), 'hd:1', 'rmh', null)); assert.deepEqual(at('hd:1a'), [3, 0.1]);
});
test('walls, columns and concrete walls; a ready-made type; beams and areas take none', () => {
  const p = project(); p.C(setDefaultOps(p.m(), 'hd:1', 'wh', 3.6)); p.C(setDefaultOps(p.m(), 'hd:1', 'ch', 4));
  const h = (r: { id: string; ops: Op[] }) => { const x = withDefaults(p.m(), r).ops.filter((o) => o[1] === 'h'); assert.ok(x.length <= 1); return x[0]?.[2] ?? null; };
  assert.equal(h(newItemOps(p.m(), 'n', 'wall', undefined, 'hd:1a')), 3.6);
  assert.equal(h(newItemOps(p.m(), 'n', 'wall', { key: 'b', group: '', name: 'Blockwork', kind: 'wall', h: 3, d: 0.2 } as never, 'hd:1')), 3.6);
  for (const k of ['col', 'sw', 'shear', 'rw'] as const) assert.equal(h(newStructOps(p.m(), 'n', k, 'hd:1')), 4, k);
  for (const k of ['slab', 'ftg', 'stair'] as const) assert.equal(h(newStructOps(p.m(), 'n', k, 'hd:1')), null, k);
  for (const k of ['beam', 'area', 'line', 'count'] as const) assert.equal(h(newItemOps(p.m(), 'n', k, undefined, 'hd:1')), null, k);
  assert.equal(h(newItemOps(p.m(), 'n', 'wall', undefined, 'hd:2')), null);
});
test('a room of the same name on another floor: that floor height, but a height typed for the room stays', () => {
  const p = project(); p.C(setDefaultOps(p.m(), 'hd:1', 'rmh', 3)); p.C(setDefaultOps(p.m(), 'hd:2', 'rmh', 3.5));
  const a = p.room('Bath', 'hd:1'); p.C(setRoomOps(p.m(), a, { fc: 'FT-01' }));
  const b = p.R(p.room('Bath', 'hd:2')); assert.deepEqual([b.rmh, b.fc], [3.5, 'FT-01']);
  const l = p.room('Lobby', 'hd:1'); p.C(setRoomOps(p.m(), l, { rmh: 6 })); assert.equal(p.R(p.room('Lobby', 'hd:2')).rmh, 6);
  // made with its height only: still blank, so naming it brings the settings of its name
  const e = p.room('', 'hd:2'); assert.equal(roomIsBlank(p.R(e), p.m()), true);
  const t = fromTemplate(p.m(), 'n', { id: e, par: 'hd:2', ord: '' }, 'Bath', e); assert.deepEqual([t.settings.rmh, t.settings.fc], [3.5, 'FT-01']);
  p.C(setRoomOps(p.m(), e, { rmh: 2.7 })); assert.equal(roomIsBlank(p.R(e), p.m()), false);
});
test('copies stay as their source; a heading copied takes its defaults with it', () => {
  const p = project(), a = p.room('Store', 'hd:1'); p.C(setDefaultOps(p.m(), 'hd:1', 'rmh', 3));
  const c = duplicateItemOps(p.m(), a, 'n', { links: false, shapes: true })!; p.C(c.ops); assert.equal(p.R(c.id).rmh, null);
  const d = duplicateHeadingOps(p.m(), 'hd:1', 'n', false)!; p.C(d.ops); assert.equal(defaultsAt(p.m(), d.id).v.rmh, 3);
});

test('v0.25.2 the wall finish height of a heading: its rooms with an empty box follow it, a typed one stays, no default = as always', () => {
  const p = project(), a = p.room('A', 'hd:1'), b = p.room('B', 'hd:1a'), c = p.room('C', 'hd:1'), d = p.room('D', 'hd:2');
  p.C([[c, 'hw', 2.4]]); assert.deepEqual([a, b, c, d].map((x) => p.R(x).hw), [null, null, 2.4, null], 'none set: empty, up to the soffit');
  const set = (at: string, v: number | null, may?: (r: string) => boolean) => p.C([...roomsFollowing(p.m(), at, v, may), ...setDefaultOps(p.m(), at, 'hw', v)]);
  set('hd:1', 3); assert.deepEqual([a, b, c, d].map((x) => p.R(x).hw), [3, 3, 2.4, null]); assert.equal(p.R(p.room('E', 'hd:1')).hw, 3, 'a new one too');
  set('hd:1', 3.2, (r) => r !== b); assert.deepEqual([a, b, c, d].map((x) => p.R(x).hw), [3.2, 3, 2.4, null], 'only what the person may change');
  set('hd:1', null); assert.deepEqual([a, c, d].map((x) => p.R(x).hw), [null, 2.4, null], 'taken off: up to the soffit again');
});
test('v0.25.3 what is there already takes a default when asked to: those of this heading only, not the ones with their own', () => {
  const p = project(), a = p.room('A', 'hd:1'), b = p.room('B', 'hd:1a'), c = p.room('C', 'hd:1'), d = p.room('D', 'hd:2');
  p.C([[a, 'rmh', 3.8], [c, 'rmh', 5], [d, 'rmh', 3.8], ...setDefaultOps(p.m(), 'hd:1', 'rmh', 5)]);
  assert.deepEqual(p.R(a).rmh, 3.8, 'not by itself');
  const ids = (at: string, k: 'rmh' | 'hw' | 'wh' | 'ch', may?: (r: string) => boolean) => notAtDefault(p.m(), at, k, may).map((x) => x.id).sort();
  assert.deepEqual(ids('hd:1', 'rmh'), [a, b].sort()); assert.deepEqual(ids('hd:1', 'rmh', (r) => r !== b), [a]);
  assert.deepEqual(ids('', 'rmh'), []); assert.deepEqual(ids('hd:2', 'rmh'), []);
  p.C(setDefaultOps(p.m(), '', 'rmh', 4)); assert.deepEqual(ids('', 'rmh'), [d], 'the project’s: not those of a heading with its own');
  p.C(toDefaultOps(ids('hd:1', 'rmh'), 'rmh', 5)); assert.deepEqual([a, b, c, d].map((x) => p.R(x).rmh), [5, 5, 5, 3.8]); assert.deepEqual(ids('hd:1', 'rmh'), []);
  const w = newItemOps(p.m(), 'n', 'wall'), k = newItemOps(p.m(), 'n', 'wall'); p.C([...w.ops, [w.id, 'h', 3], ...k.ops, [k.id, 'sk', 'shear'], [k.id, 'h', 3], ...setDefaultOps(p.m(), '', 'wh', 2.8)]);
  assert.deepEqual(ids('', 'wh'), [w.id], 'blockwork only'); p.C(setDefaultOps(p.m(), '', 'ch', 4)); assert.deepEqual(ids('', 'ch'), [k.id]);
  p.C([...toDefaultOps([w.id], 'wh', 2.8), ...toDefaultOps([a], 'hw', 2.7)]); assert.equal(p.m().itemById.get(w.id)!.h, 2.8);
  p.C([...setDefaultOps(p.m(), 'hd:1', 'hw', 2.7)]); p.C([...roomsFollowing(p.m(), 'hd:1', 3), ...setDefaultOps(p.m(), 'hd:1', 'hw', 3)]); assert.equal(p.R(a).hw, 3, 'follows from then on');
});
test('v0.25.2 nothing is copied: a new room and a new beam start as in 0.24.1', () => {
  const p = project(), a = p.room('A', 'hd:1'); p.C([[a, 'rmh', 3.8]]); const r = p.R(p.room('B', 'hd:1')); assert.equal(r.rmh, null); assert.equal(r.hw, null);
  assert.ok(!newItemOps(p.m(), 'n', 'beam').ops.some((o) => o[1] === 'bcf'));
});
