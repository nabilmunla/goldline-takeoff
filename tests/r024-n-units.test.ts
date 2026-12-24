// 0.24.0, real drawings B1: a new issue changes a line from nr to m² and what is linked still counts doors: 6 doors were shown and written
// as 6 m². The line and the filled copy say so ("6 nr into a line in m²"); the figure written is as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { lineTotals, otherUnits, qtyOf } from '../src/engine/qto/additional';
import { otherUnitText } from '../src/ui/takeoff/boqrows';

const of = (id: string, f: Record<string, string | number | boolean>): Op[] => Object.entries(f).map(([k, v]) => [id, k, v] as Op);
const line = (id: string, unit: string) => of('b:' + id, { bt: 'item', ref: id.toUpperCase(), desc: 'Line ' + id, unit, qty: 10, ord: 'a' + id });
const link = (id: string, ti: string, to: string, q: string, f = 1) => of('lk:' + id, { ti, to, q, f });
const model = (...o: Op[][]) => {
  const s = new Store();
  s.apply({ s: '0000000001~t', w: 't', u: 'asha', a: 'asha', t: 0, o: [['dwg:p', 'name', 'A-101.pdf'], ['pg:dwg:p.0', 'sc', 1],
    ...of('ti:d', { kind: 'count', name: 'Doors', ord: 'a0' }), ...[1, 2, 3, 4, 5, 6].flatMap((n) => of('sh:d' + n, { ti: 'ti:d', dwg: 'dwg:p', pg: 0, k: 'pt', p: `[${n},1]` })),
    ...of('ti:t', { kind: 'area', name: 'Tiles', ord: 'a1' }), ...of('sh:t', { ti: 'ti:t', dwg: 'dwg:p', pg: 0, k: 'poly', p: '[0,0,4,0,4,3,0,3]' }), ...o.flat()] });
  return buildQtoModel(s, null);
};
const said = (m: ReturnType<typeof model>) => Object.fromEntries([...otherUnits(m)].map(([id, x]) => [id, otherUnitText(x, m.boqById.get(id)!.unit)]));

test('6 doors into a line that is now in m²: said, with the figure as before', () => {
  const m = model(line('a', 'm2'), line('b', 'nr'), line('c', 'm2'), link('1', 'ti:d', 'b:a', 'cnt'), link('2', 'ti:d', 'b:b', 'cnt'), link('3', 'ti:t', 'b:c', 'area'));
  assert.deepEqual(said(m), { a: '6 nr into a line in m²' });
  assert.equal(qtyOf(m, 'a'), 6);
  assert.equal(lineTotals(m).get('a'), 6);
});

test('several links: only what does not fit is named; feet are metres converted, not another unit; a lost or empty link says nothing', () => {
  assert.deepEqual(said(model(line('a', 'm2'), link('1', 'ti:d', 'b:a', 'cnt', 2), link('2', 'ti:t', 'b:a', 'area'), link('3', 'ti:t', 'b:a', 'perim'))), { a: '12 nr + 14.000 m into a line in m²' });
  assert.deepEqual(said(model(line('a', 'sqft'), link('1', 'ti:t', 'b:a', 'area'))), {});
  assert.deepEqual(said(model(line('a', 'ft'), link('1', 'ti:t', 'b:a', 'area'))), { a: '12.00 m² into a line in ft' });
  assert.deepEqual(said(model(line('a', 'm2'), link('1', 'ti:d', 'b:gone', 'cnt'), link('2', 'ti:t', 'b:a', 'vol'))), {});
  assert.deepEqual(said(model(line('a', ''), line('b', 'sum'), link('1', 'ti:d', 'b:a', 'cnt'), link('2', 'ti:t', 'b:b', 'area'))), {}, 'a line whose unit says nothing of a measure');
});

test('through a temporary line matched to it too', () => {
  assert.deepEqual(said(model(line('a', 'm'), of('dm:1', { desc: 'Doors', unit: 'nr', ord: 'a0', map: 'a' }), link('1', 'ti:d', 'dm:1', 'cnt'))), { a: '6 nr into a line in m' });
});
