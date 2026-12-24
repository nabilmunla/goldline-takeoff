// 0.24.0 (F5): the file of "Export quantities" called an additional item a "temporary line (made before the BOQ was available)",
// the filled copy "Added lines". Every name and number here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Batch, Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { exportQto } from '../src/engine/qto/export';
import { ADD_SHEET } from '../src/engine/boqfill';
import { readXlsx } from '../src/engine/xlsx';

const boq: Op[] = [['b:g', 'bt', 'group'], ['b:g', 'desc', 'Bill 1 Finishes'], ['b:i', 'bt', 'item'], ['b:i', 'par', 'b:g'], ['b:i', 'ref', 'A'], ['b:i', 'desc', 'Floor tiles'], ['b:i', 'unit', 'm2']];
const added: Op[] = [['dm:x', 'desc', 'Extra niche'], ['dm:x', 'unit', 'nr'], ['dm:x', 'add', true], ['dm:x', 'bill', 'g'], ['dm:x', 'loc', 'Stair 1'], ['dm:x', 'by', 'ahmed.example'], ['dm:x', 'byName', 'Ahmed Example']];
const temporary: Op[] = [['dm:t', 'ref', 'T1'], ['dm:t', 'desc', 'Skirting'], ['dm:t', 'unit', 'm']];
const file = (...o: Op[][]) => {
  const s = new Store();
  s.apply({ s: '000000000001~pc1', w: 'pc1', u: 'pc1', t: 0, o: o.flat(), a: 'pc1' } as Batch);
  const wb = readXlsx(exportQto(buildQtoModel(s, 'x'), { project: 'Sample Tower', by: 'A' }));
  const text = (n: string) => [...wb.sheet(n).rows.values()].map((r) => Array.from(r, (c) => c?.v ?? '').slice(1).map(String));
  return { names: wb.sheetNames.map((x) => x.name), text };
};

test('an additional item goes out in the filled copy\'s words, never as a temporary line', () => {
  const f = file(boq, added);
  assert.ok(f.names.includes(ADD_SHEET) && !f.names.includes('Temporary lines'), f.names.join());
  const row = f.text(ADD_SHEET).find((r) => r.includes('Extra niche'))!;
  assert.deepEqual([row[0], row[1], row[2], row[5], row[7]], ['Additional - QS', 'Bill 1 Finishes', 'Stair 1', 'nr', 'Ahmed Example']);
});
test('a temporary line stays one; both: each on its own sheet', () => {
  const t = file(temporary);
  assert.ok(t.names.includes('Temporary lines') && !t.names.includes(ADD_SHEET));
  const f = file(boq, added, temporary);
  assert.ok(!f.text('Temporary lines').flat().includes('Extra niche') && f.text('Temporary lines').flat().includes('Skirting'));
  assert.ok(!f.text(ADD_SHEET).flat().includes('Skirting'));
});
