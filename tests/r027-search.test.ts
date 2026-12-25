// v0.27.2 "Find a take-off" finds codes, descriptions and door numbers; a line found in the BOQ says its bill, headings and the text above it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { foundBy } from '../src/engine/qto/itemsearch';
import { boqAbove } from '../src/engine/qto/boqabove';

const model = (o: Op[]) => { const s = new Store(); s.apply({ s: '0000000001~t', w: 't', u: 'n', a: 'n', t: 0, o }); return buildQtoModel(s, null); };
const boq = (id: string, bt: string, par: string, ref: string, desc: string, ord: string): Op[] => [['b:' + id, 'bt', bt], ...(par ? [['b:' + id, 'par', par] as Op] : []), ['b:' + id, 'ref', ref], ['b:' + id, 'desc', desc], ['b:' + id, 'ord', ord]];

test('a room is found by any of its codes, its description, an additional finish; not by what it has not', () => {
  const m = model([['hd:h', 'name', 'Basement 1'], ['ti:r', 'kind', 'room'], ['ti:r', 'name', 'CBS Room'], ['ti:r', 'desc', 'B1 west'], ['ti:r', 'fc', 'AF-EC-101a'], ['ti:r', 'wc', 'AW-IP-101'], ['ti:q', 'kind', 'room'], ['ti:q', 'name', 'Lobby'], ['ti:q', 'fc', 'AF-CH-101'],
    ['ti:p', 'kind', 'area'], ['ti:p', 'name', 'Mirror'], ['ti:p', 'rm', 'ti:q'], ['ti:p', 'rk', 'add'], ['ti:p', 'rcat', 'wall'], ['ti:p', 'fcode', 'MR-7'], ['ti:a', 'kind', 'area'], ['ti:a', 'name', 'Ramp'], ['ti:a', 'fcode', 'AF-EC-101a']]);
  const f = (q: string) => m.items.filter((i) => foundBy(m, i, q)).map((i) => i.name).sort().join();
  assert.equal(f('af-ec-101a'), 'CBS Room,Ramp'); assert.equal(f('aw-ip'), 'CBS Room'); assert.equal(f('cbs'), 'CBS Room'); assert.equal(f('mr-7'), 'Lobby,Mirror'); assert.equal(f('nothing'), '');
});

test('a tile in two bills: each line says which bill and heading, and the text it goes on from', () => {
  const m = model([...boq('B1', 'group', '', 'Bill 2', 'Basement', 'a0'), ...boq('S1', 'group', 'B1', '', 'SECTION  - SECTION J: FINISHES', 'a0'), ...boq('S2', 'group', 'S1', '', 'Section J: Finishes', 'a0'), ...boq('N1', 'note', 'S2', '', 'Porcelain tiles; on screed', 'a0'), ...boq('I1', 'item', 'S2', 'A', 'To lobby', 'a1'),
    ...boq('B2', 'group', '', 'Bill 3', 'Podium', 'a1'), ...boq('I2', 'item', 'B2', 'A', 'To lobby', 'a0')]);
  assert.deepEqual(boqAbove(m, 'I1'), { bill: 'Bill 2 Basement', heads: ['SECTION J: FINISHES'], note: 'Porcelain tiles; on screed' });
  assert.deepEqual(boqAbove(m, 'I2'), { bill: 'Bill 3 Podium', heads: [], note: '' });
});
