// 0.24.0 (review 2, S2) the filter's sign over a drawing says what is missing there. Which rooms lack what: r024-filter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { NO_FILTER, type WhatKey } from '../src/engine/qto/showfilter';
import { roomsLacking } from '../src/ui/takeoff/filterview';

/** n rooms of 5 x 4 with a floor finish, a false ceiling in each but those in `not` */
const rooms = (n: number, not: number[]) => {
  const s = new Store(), J = JSON.stringify, o: Op[] = [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1]];
  const put = (id: string, f: Record<string, string | number | boolean>) => { for (const [k, v] of Object.entries(f)) o.push([id, k, v]); };
  for (let i = 0; i < n; i++) {
    const p = J([i * 6, 0, i * 6 + 5, 0, i * 6 + 5, 4, i * 6, 4]);
    put('ti:r' + i, { kind: 'room', name: 'r' + i, fc: 'FT-01', cs: true, rmh: 3, cc: 'PT-05' }); put('sh:r' + i, { ti: 'ti:r' + i, dwg: 'd1', pg: 0, k: 'poly', p });
    if (!not.includes(i)) { put('ti:c' + i, { kind: 'area', name: 'c' + i, rm: 'ti:r' + i, rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }); put('sh:c' + i, { ti: 'ti:c' + i, dwg: 'd1', pg: 0, k: 'poly', p }); }
  }
  s.apply({ s: '0000000001~t', w: 't', u: 'n', a: 'n', t: 0, o });
  return buildQtoModel(s, null);
};

test('the sign says what is missing: one kind, several, nothing, and one room', () => {
  const says = (n: number, not: number[], ...k: WhatKey[]) => roomsLacking({ model: rooms(n, not), dwg: 'd1', pg: 0, f: { ...NO_FILTER, what: new Set(k) }, hidden: new Set() });
  assert.equal(says(5, [0, 1, 2, 3], 'ceiling'), '4 of the 5 rooms drawn here have none (hatched)');
  assert.equal(says(5, [2], 'ceiling'), '1 of the 5 rooms drawn here has none (hatched)');
  assert.equal(says(5, [0, 1, 2, 3], 'floor', 'ceiling'), '4 of the 5 rooms drawn here lack one of them (hatched)');
  assert.equal(says(5, [2], 'floor', 'ceiling'), '1 of the 5 rooms drawn here lacks one of them (hatched)');
  assert.equal(says(5, [], 'ceiling'), 'none missing in the 5 rooms drawn here');
  assert.equal(says(1, [0], 'ceiling'), 'the room drawn here has none (hatched)');
  assert.equal(says(1, [0], 'floor', 'ceiling'), 'the room drawn here lacks one of them (hatched)');
  assert.equal(says(1, [], 'ceiling'), 'none missing in the room drawn here');
  assert.equal(says(5, [], 'block'), null, 'nothing a room can lack');
});
