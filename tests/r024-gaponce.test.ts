// 0.24.0, review A9: a shadow gap marked on the room's outline and on its ceiling along the same edge counts once, whichever was
// marked first, on one sheet or two; the second one is refused with the reason. Projects that have both keep their figure, and say so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, overAlignId } from '../src/engine/qto/model';
import { edgeToggleOps } from '../src/engine/qto/roomdraw';
import { gapAlong } from '../src/engine/qto/elsewhere';

let stamp = 0;
const J = (v: unknown) => JSON.stringify(v);
const add = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'nabil', a: 'nabil', t: 0, o: ops }); return s; };
const S100 = (100 * 0.0254) / 72, S50 = S100 / 2;
type P = [number, number];
const rect = (x: number, y: number, w: number, h: number): P[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const item = (id: string, kind: string, f: Record<string, string | number | boolean> = {}): Op[] => [[id, 'kind', kind], [id, 'name', id.slice(3)], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const shape = (id: string, ti: string, pts: P[], on: 'plan' | 'rcp', f: Record<string, string> = {}): Op[] =>
  [[id, 'ti', ti], [id, 'dwg', 'dwg:' + on], [id, 'pg', 0], [id, 'k', 'poly'], [id, 'p', J(pts.map((p) => p.map((x) => x / (on === 'plan' ? S100 : S50) + 100)).flat())], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
const pair = 'dwg:plan.0|dwg:rcp.0', al = overAlignId(pair);
/** a room 6 × 4, its ceiling `c` the same rectangle (or another), on the plan or on the ceiling plan put in place over it */
const store = (on: 'plan' | 'rcp', o: { c?: P[]; sr?: string; sc?: string; placed?: boolean } = {}) => add(new Store(), [
  ['dwg:plan', 'name', 'A-101.pdf'], ['dwg:rcp', 'name', 'A-201.pdf'], ['pg:dwg:plan.0', 'sc', S100], ['pg:dwg:rcp.0', 'sc', S50],
  ...(o.placed === false ? [] : [[al, 'p', pair], [al, 'm', J([0.5, 0, 0, 0.5, 50, 50])]] as Op[]),
  ...item('ti:r', 'room', { gc: 'SG', gm: 'pick', cc: 'CL', rmh: 3 }), ...shape('sh:r', 'ti:r', rect(0, 0, 6, 4), 'plan', o.sr ? { sg: o.sr } : {}),
  ...item('ti:c', 'area', { rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: 'GB', lv: 2.7 }), ...shape('sh:c', 'ti:c', o.c ?? rect(0, 0, 6, 4), on, { ...(on === 'rcp' ? { xo: 'sh:r' } : {}), ...(o.sc ? { sg: o.sc } : {}) }),
]);
const model = (s: Store) => buildQtoModel(s, null);
const gap = (s: Store) => model(s).fin.qty.get('ti:r')!.byKey.get('gap')!;
const toggle = (s: Store, id: string, seg: number): string => {
  const m = model(s), r = edgeToggleOps(m, m.shapes.find((x) => x.id === id)!, seg, 'gap');
  if ('error' in r) return r.error;
  add(s, r.ops);
  return '';
};
const round = (x: number) => Math.round(x * 1e3) / 1e3;

for (const on of ['plan', 'rcp'] as const) {
  test(`marked on the outline first, then on the ceiling, and the other way round (${on === 'plan' ? 'one sheet' : 'two sheets'})`, () => {
    for (const [a, b, why] of [['sh:r', 'sh:c', /room’s edge.*already.*once/], ['sh:c', 'sh:r', /ceiling.*already.*once/]] as const) {
      const s = store(on);
      assert.equal(toggle(s, a, 0), '');
      assert.equal(round(gap(s).qty), 6);
      assert.match(toggle(s, b, 0), why);
      if (on === 'rcp') assert.match(toggle(s, b, 0), a === 'sh:r' ? /A-101/ : /A-201/);
      assert.equal(round(gap(s).qty), 6);
      // another edge: added; the first one taken off: this one can have it
      assert.equal(toggle(s, b, 1), ''); assert.equal(round(gap(s).qty), 10);
      assert.equal(toggle(s, a, 0), ''); assert.equal(toggle(s, b, 0), ''); assert.equal(round(gap(s).qty), 10);
    }
  });
}

test('a ceiling along part of the edge: the same gap; one inside the room, away from the walls: its own', () => {
  const part = store('rcp', { c: rect(0, 0, 3, 4), sc: J(['~g', null, null, null]) });
  assert.match(toggle(part, 'sh:r', 0), /once/);
  assert.equal(toggle(part, 'sh:r', 1), '');
  const inner = store('rcp', { c: rect(1, 0.5, 4, 3), sc: J(['~g', null, null, null]) });
  assert.equal(toggle(inner, 'sh:r', 0), '');
  assert.equal(round(gap(inner).qty), 10);
  assert.equal(gap(inner).note, undefined);
});

test('a project that has both keeps its figure, and the room says so', () => {
  const G = J(['~g', null, null, null]);
  for (const on of ['plan', 'rcp'] as const) {
    const f = gap(store(on, { sr: G, sc: G }));
    assert.equal(round(f.qty), 12);
    assert.match(f.note ?? '', /counted twice/);
    // taking one off is always possible
    const s = store(on, { sr: G, sc: G });
    assert.equal(toggle(s, 'sh:c', 0), ''); assert.equal(round(gap(s).qty), 6); assert.equal(gap(s).note, undefined);
  }
  // not put in place: what it lies along is not known
  assert.equal(gap(store('rcp', { sr: G, sc: G, placed: false })).note, undefined);
});

test('the outline shown on the ceiling plan: its edge knows about a gap on any sheet', () => {
  const m = model(store('rcp', { sc: J([null, '~g', null, null]) })), out = m.shapes.find((x) => x.id === 'sh:r')!;
  assert.deepEqual([0, 1, 2, 3].map((i) => gapAlong(m, out, i)?.id ?? null), [null, 'sh:c', null, null]);
});

test('the gap was off: the edge marked on the ceiling before counts again, not both', () => {
  const s = store('plan', { sc: J(['~g', null, null, null]) });
  add(s, [['ti:r', 'gm', null]]);
  assert.equal(toggle(s, 'sh:r', 0), '');
  assert.equal(round(gap(s).qty), 6);
});
