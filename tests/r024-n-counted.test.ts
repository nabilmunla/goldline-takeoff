// 0.24.0, real drawings C1, C5: a window take-off deducted from a shaft comes off with all its windows in the project: how
// many and on which sheets is said. What is offered first are the marks that are openings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import { countedWhere, isOpening } from '../src/ui/takeoff/counted';
import type { Op, Batch } from '../src/engine/types';

const S = scaleFromRatio(100), P = (x: number) => x / S;
const of = (id: string, f: Record<string, unknown>): Op[] => Object.entries(f).map(([k, v]) => [id, k, v] as Op);
const pt = (id: string, ti: string, dwg: string, f: Record<string, unknown> = {}) => of('sh:' + id, { ti: 'ti:' + ti, dwg: 'dwg:' + dwg, pg: 0, k: 'pt', p: '[5,5]', ...f });
const build = (o: Op[]) => { const st = new Store(); st.apply({ s: '1~T', w: 'wT', u: 'T', t: 1, o: [...['a', 'b', 'c', 'd', 'e'].flatMap((d, i) => [...of('dwg:' + d, { name: 'Sheet ' + d, sheet: 'A-10' + (i + 1), pages: 1 }), ['pg:dwg:' + d + '.0', 'sc', S] as Op]), ...o] } as Batch); return buildQtoModel(st, null); };
const poly = JSON.stringify([0, 0, P(2), 0, P(2), P(1), 0, P(1)]);
const shaft = [...of('ti:s', { kind: 'area', name: 'Shaft', ah: 3, ded: '["ti:w"]' }), ...of('sh:s', { ti: 'ti:s', dwg: 'dwg:a', pg: 0, k: 'poly', p: poly })];
const win = of('ti:w', { kind: 'count', name: 'Window', ow: 1, oh: 1 });
const where = (o: Op[], id = 'ti:w') => { const m = build(o); return countedWhere(m, m.itemById.get(id)!); };

test('the windows of the project, sheet by sheet, repeats and Times included: as many as the engine takes off', () => {
  const o = [...shaft, ...win, ...pt('1', 'w', 'a'), ...pt('2', 'w', 'b', { m: 2 }), ...pt('3', 'w', 'b')];
  assert.equal(where(o), '4 in the project: 3 on A-102, 1 on A-101');
  assert.equal(build(o).qty.get('ti:s')!.dedArea, 4);
  assert.equal(where([...o, ['ti:w', 'x', 2]]), '8 in the project: 6 on A-102, 2 on A-101');
  assert.equal(build([...o, ['ti:w', 'x', 2]]).qty.get('ti:s')!.dedArea, 8);
  assert.equal(where([...win, ...pt('1', 'w', 'a')]), '1 in the project, on A-101');
  assert.equal(where(win), '0 in the project');
  assert.equal(where([...win, ...['a', 'b', 'c', 'd', 'e'].flatMap((d) => pt(d, 'w', d))]), '5 in the project: 1 on A-101, 1 on A-102, 1 on A-103, the rest on 2 more sheets');
});

test('areas, and doors not on walls (only those with a size come off)', () => {
  assert.equal(where([...of('ti:p', { kind: 'area', name: 'Patch' }), ...of('sh:p', { ti: 'ti:p', dwg: 'dwg:a', pg: 0, k: 'poly', p: poly })], 'ti:p'), '1 area in the project, on A-101');
  const doors = [...of('ti:c', { kind: 'count', name: 'Doors (not on walls)', dc: true }), ...of('ds:1', { tag: 'D01', cw: 1, ch: 2 }), ...of('ds:2', { tag: 'D02' }), ...pt('1', 'c', 'a', { door: 'ds:1' }), ...pt('2', 'c', 'a', { door: 'ds:2' })];
  assert.equal(where(doors, 'ti:c'), '1 in the project, on A-101');
});

test('an opening: a count with a size or the door counter; not a ceiling, a slab or a plain count', () => {
  const m = build([...win, ...of('ti:c', { kind: 'count', name: 'Doors', dc: true }), ...of('ti:n', { kind: 'count', name: 'Lamps' }), ...of('ti:a', { kind: 'area', name: 'Slab' })]);
  assert.deepEqual(m.items.filter(isOpening).map((o) => o.name).sort(), ['Doors', 'Window']);
});
