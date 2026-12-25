// v0.27 a tile code remembers its size, joint and stagger; a floor ticked anew is optimized; floors already set keep theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { codeOps, tickOps, tilesOf } from '../src/engine/qto/tilecodes';

let n = 0;
function project() {
  const s = new Store(), add = (o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o });
  const m = () => buildQtoModel(s, null), it = (id: string) => m().itemById.get('ti:' + id)!;
  return { add, m, it, room: (id: string, fc: string) => add([['ti:' + id, 'kind', 'room'], ['ti:' + id, 'name', id], ['ti:' + id, 'fc', fc]]), tick: (id: string) => add(tickOps(m(), it(id))), set: (id: string, o: Record<string, Op[2]>) => add(Object.entries(o).map(([f, v]) => ['ti:' + id, f, v] as Op)) };
}
const tl = (size: string, j: number | null, stagger = 0, opt = true) => { const [w, h] = size.split('x').map(Number); return { on: true, size: { w, h }, j, opt, stagger }; };

test('TL-100: the next floor starts as the last one was typed; another code does not; a floor set keeps its own', () => {
  const p = project(); for (const [a, c] of [['a', 'TL-100'], ['b', 'tl-100 '], ['c', 'TL-100'], ['d', 'TL-200'], ['e', '']]) p.room(a, c);
  p.tick('a'); assert.deepEqual(p.it('a').tl, { on: true, size: null, j: null, opt: true, stagger: 0 }, 'the first: nothing known yet, optimized');
  p.set('a', { tls: '600x600', tlj: 2, tlg: 50 });
  p.tick('b'); assert.deepEqual(p.it('b').tl, tl('600x600', 2, 50));
  p.set('b', { tls: '1200x1200' }); p.tick('c'); assert.deepEqual(p.it('c').tl, tl('1200x1200', 2, 50), 'changed by hand on b: that is the next default');
  assert.deepEqual(p.it('a').tl, tl('600x600', 2, 50), 'a keeps its own');
  p.tick('d'); assert.equal(p.it('d').tl!.size, null, 'another code'); p.tick('e'); assert.equal(p.it('e').tl!.size, null, 'no code');
});

test('a joint of 0 and straight are remembered too; the code typed after the tick; its own size is never written over', () => {
  const p = project(); p.room('a', 'ST-1'); p.room('b', ''); p.room('c', 'ST-1');
  p.tick('a'); p.set('a', { tls: '1200x2400', tlj: 0 }); p.tick('b');
  p.add([['ti:b', 'fc', 'ST-1'], ...codeOps(p.m(), p.it('b'), 'ST-1')]); assert.deepEqual(p.it('b').tl, tl('1200x2400', 0));
  p.set('b', { tls: '300x300' }); assert.deepEqual(codeOps(p.m(), p.it('b'), 'ST-1'), []);
  p.set('c', { tl: true, tlj: 5 }); assert.deepEqual(codeOps(p.m(), p.it('c')), [['ti:c', 'tls', '300x300']], 'a joint typed already stays');
});

test('taken off and ticked again: as it was, Not optimized too; floors of 0.26 stay as they are', () => {
  const p = project(); p.room('a', 'X'); p.room('b', 'X');
  p.set('a', { tl: true, tls: '600x600', tlj: 2 }); assert.equal(p.it('a').tl!.opt, false, 'an earlier floor: not optimized, as it was');
  p.set('a', { tl: null }); assert.deepEqual(tickOps(p.m(), p.it('a')), [['ti:a', 'tl', true]]);
  p.tick('b'); assert.equal(p.it('b').tl!.opt, true); p.set('b', { tlr: null, tl: null }); p.tick('b'); assert.equal(p.it('b').tl!.opt, false);
});

test('an area and an additional floor finish use their own code; a floor taken off the project is not asked', () => {
  const p = project(); p.room('r', 'FL-1'); p.add([['ti:w', 'kind', 'area'], ['ti:w', 'name', 'w'], ['ti:w', 'rm', 'ti:r'], ['ti:w', 'rk', 'add'], ['ti:w', 'rcat', 'floor'], ['ti:w', 'fcode', 'TL-9'], ['ti:a', 'kind', 'area'], ['ti:a', 'name', 'a'], ['ti:a', 'fcode', 'TL-9']]);
  p.tick('w'); p.set('w', { tls: '300x300', tlj: 3 }); p.tick('a'); assert.deepEqual(p.it('a').tl, tl('300x300', 3));
  assert.equal(tilesOf(p.m(), 'FL-1'), null); p.set('a', { tls: '400x400' }); p.set('a', { del: true }); assert.equal(tilesOf(p.m(), 'TL-9')!.size!.w, 300);
});
