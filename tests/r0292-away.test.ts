// 0.29.2 a counted door moved away from the room it also comes off: the room's door stays and is flagged (Nabil, 30 Dec 2026: "stay and be flagged").
//   node --import tsx --test --test-force-exit tests/r0292-away.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { moveShapesOps, openingOps, splitLineAtOps } from '../src/engine/qto/ops';
import { alsoInOps, roomsBeside, roomsNear } from '../src/engine/qto/openclash';
import { doorCountOps, doorCounterOps } from '../src/engine/qto/doorcount';

const M = 20; let n = 0;
const add = (s: Store, o: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o } as never);
const ent = (id: string, o: Record<string, unknown>): Op[] => Object.entries(o).map(([f, v]) => [id, f, v] as Op);
const flat = (...v: number[]) => JSON.stringify(v.map((x) => x * M));
const build = (s: Store) => buildQtoModel(s, null);
function base(): Store {
  const s = new Store();
  add(s, [['dwg:d', 'kind', 'dwg'], ['dwg:d', 'title', 'A-1'], ['dwg:d', 'pages', 1], ['pg:dwg:d.0', 'sc', 1 / M], ['ds:1', 'tag', 'D01'], ['ds:1', 'sw', 0.9], ['ds:1', 'sh', 2.1],
    ...ent('ti:r', { kind: 'room', name: 'Bedroom', ord: 'a', rmh: 3, cs: true, wc: 'WF' }), ...ent('sh:r', { ti: 'ti:r', dwg: 'dwg:d', pg: 0, k: 'poly', p: flat(0, 0, 5, 0, 5, 4, 0, 4) }),
    ...ent('ti:w', { kind: 'wall', name: 'W1', ord: 'b', h: 3, d: 0.2 }), ...ent('sh:w', { ti: 'ti:w', dwg: 'dwg:d', pg: 0, k: 'line', p: flat(0, 4.1, 5, 4.1) })]);
  return s;
}
const look = (m: QtoModel) => { const q = m.fin.qty.get('ti:r')!; return [+q.byKey.get('wall')!.qty.toFixed(2), q.openings.length, !!q.openings[0]?.away, q.flags.includes('doorAway')].join(); };

test('a door counted away from walls, dragged off: still off the room, and flagged; dragged back: not', () => {
  const s = base(), c = doorCounterOps(build(s), 'n', '', null); add(s, c.ops);
  add(s, [['sh:w', 'del', true]]); const p: [number, number] = [2 * M, 4.1 * M], d = doorCountOps(c.id, 'dwg:d', 0, p, 'ds:1', 'n', ''); add(s, d.ops);
  add(s, alsoInOps(build(s), roomsNear(build(s), 'dwg:d', 0, p).beside, { k: 'door', door: 'ds:1', tag: 'D01', wo: d.id })); assert.equal(look(build(s)), '52.11,1,false,false');
  const mark = () => build(s).shapes.filter((x) => x.id === d.id);
  add(s, moveShapesOps(mark(), 0.5 * M, 0)); assert.equal(look(build(s)), '52.11,1,false,false', 'nudged half a metre');
  add(s, moveShapesOps(mark(), 9.5 * M, 0)); assert.equal(look(build(s)), '52.11,1,true,true', 'moved 10 m');
  add(s, moveShapesOps(mark(), -10 * M, 0)); assert.equal(look(build(s)), '52.11,1,false,false', 'back');
});

test('the wall with its door moved away: the same; the room and the wall moved together: nothing to say', () => {
  const s = base(), m = build(s), w = openingOps({ sh: 'sh:w', x: 2 * M, y: 4.1 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }); add(s, w.ops);
  add(s, alsoInOps(build(s), roomsBeside(m, 'sh:w', [2 * M, 4.1 * M]), { k: 'door', door: 'ds:1', tag: 'D01', wo: w.id })); assert.equal(look(build(s)), '52.11,1,false,false');
  let x = build(s); add(s, moveShapesOps(x.shapes, 60, 60, x.openingsByShape)); assert.equal(look(build(s)), '52.11,1,false,false', 'together');
  x = build(s); add(s, moveShapesOps(x.shapes.filter((y) => y.id === 'sh:w'), 0, 5 * M, x.openingsByShape)); assert.equal(look(build(s)), '52.11,1,true,true', 'the wall alone');
});

test('the wall split, then deleted: the room keeps its door with the split, and loses it with the wall', () => {
  const s = base(), w = openingOps({ sh: 'sh:w', x: 2 * M, y: 4.1 * M, k: 'door', door: 'ds:1', tag: 'D01', w: null, h: null, lint: true }); add(s, w.ops);
  add(s, alsoInOps(build(s), roomsBeside(build(s), 'sh:w', [2 * M, 4.1 * M]), { k: 'door', door: 'ds:1', tag: 'D01', wo: w.id }));
  // (somebody else's split: the door is not told, it goes to the nearest part when read)
  const cut = splitLineAtOps(build(s).shapes.find((x) => x.id === 'sh:w')!, 0, [3 * M, 4.1 * M], 'n')!; add(s, cut.ops); assert.equal(look(build(s)), '52.11,1,false,false', 'split');
  add(s, cut.ids.map((id): Op => [id, 'del', true])); assert.equal(look(build(s)), '54,0,false,false', 'deleted');
});
