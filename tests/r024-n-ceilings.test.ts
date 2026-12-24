// 0.24.0, real drawings B2: a ceiling of the room drawn on two sheets is two rows with one name. They are told apart by a
// number where they are shown and picked; the names stay as stored and the figures as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import { exportQto } from '../src/engine/qto/export';
import { readXlsx } from '../src/engine/xlsx';
import { roomLines, linkChoices, atomText } from '../src/ui/takeoff/roomui';
import type { Op, Batch } from '../src/engine/types';

const S = scaleFromRatio(100), P = (x: number) => x / S;
let seq = 0;
const apply = (st: Store, o: Op[]) => { seq++; st.apply({ s: String(seq).padStart(10, '0') + '~T', w: 'wT', u: 'T', t: seq, o } as Batch); return st; };
const of = (id: string, f: Record<string, unknown>): Op[] => Object.entries(f).map(([k, v]) => [id, k, v] as Op);
const rect = (w: number, h: number) => JSON.stringify([0, 0, P(w), 0, P(w), P(h), 0, P(h)]);
const ceiling = (id: string, dwg: string, name: string, code: string, w: number): Op[] => [
  ...of('ti:' + id, { kind: 'area', name, rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: code }), ...of('sh:' + id, { ti: 'ti:' + id, dwg, pg: 0, k: 'poly', p: rect(w, 1) })];
/** the later one has the smaller id: the number goes by age */
const store = (codes = ['GB-01', 'GB-01'], names = ['False ceiling', 'False ceiling']) => {
  const st = apply(new Store(), [['pg:d1.0', 'sc', S], ['pg:d2.0', 'sc', S], ...of('ti:r', { kind: 'room', name: 'Lobby', ord: 'a0', cc: 'PT-01' }), ...of('sh:r', { ti: 'ti:r', dwg: 'd1', pg: 0, k: 'poly', p: rect(6, 4) }), ...ceiling('z', 'd1', names[0], codes[0], 2)]);
  return apply(st, ceiling('b', 'd2', names[1], codes[1], 3));
};
const labels = (m: ReturnType<typeof buildQtoModel>) => roomLines(m, 'ti:r').filter((l) => l.role === 'add').map((l) => [l.part, l.label, l.qty]);
const inFile = (m: ReturnType<typeof buildQtoModel>) => { const s = readXlsx(exportQto(m, { project: 'P', by: 'T' })).sheet('Finishes')!, out: string[] = []; for (const row of s.rows.values()) for (const c of row) if (/False ceiling/.test(String(c?.v))) out.push(String(c!.v)); return out; };

test('two ceilings of one name: numbered, the oldest first, in the list and where one is picked', () => {
  const st = store(), m = buildQtoModel(st, null);
  assert.deepEqual(labels(m), [['ti:z', 'False ceiling (1)', 2], ['ti:b', 'False ceiling (2)', 3]]);
  assert.deepEqual(linkChoices(m, 'ti:r', [m.itemById.get('ti:r')!], () => true).slice(4).map((c) => c.label), ['False ceiling (1) (additional ceiling finish)', 'False ceiling (2) (additional ceiling finish)']);
  assert.deepEqual(m.fin.atoms.filter((a) => a.role === 'add').map((a) => atomText(a).sub).sort(), ['False ceiling (1) (additional)', 'False ceiling (2) (additional)']);
  assert.equal(m.itemById.get('ti:z')!.name, 'False ceiling', 'the name stays');
  // a third one takes the next number; another name takes none
  const n = buildQtoModel(apply(st, [...ceiling('a', 'd1', 'False ceiling', 'GB-02', 1), ...ceiling('c', 'd1', 'Baffles', 'BF-01', 1)]), null);
  assert.deepEqual(labels(n).map((l) => l[1]).sort(), ['Baffles', 'False ceiling (1)', 'False ceiling (2)', 'False ceiling (3)']);
  assert.equal(n.fin.partById.get('ti:a')!.no!.n, 3);
});

test('different names, or one of them only: no number', () => {
  assert.deepEqual(labels(buildQtoModel(store(undefined, ['False ceiling', 'Bulkhead board']), null)).map((l) => l[1]), ['Bulkhead board', 'False ceiling']);
});

test('the file: the number only where the code does not tell them apart', () => {
  assert.deepEqual(inFile(buildQtoModel(store(['GB-01', 'GB-02']), null)), ['False ceiling (additional)', 'False ceiling (additional)']);
  assert.deepEqual(inFile(buildQtoModel(store(), null)).sort(), ['False ceiling (1) (additional)', 'False ceiling (2) (additional)']);
});
