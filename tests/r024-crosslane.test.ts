// 0.24.0, the lanes together: who measured a wall area, a subframe or a ceiling on the ceiling plan, in the split, the filled
// copy, the filter and the coverage; a heading copied with a room whose ceiling is on another sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readXlsx } from '../src/engine/xlsx';
import { analyseFile, planToOps } from '../src/engine/boqimport';
import { buildModel } from '../src/engine/boq';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { mirrorOps } from '../src/engine/qto/bridge';
import { lineTotals } from '../src/engine/qto/additional';
import { subframeTotal } from '../src/engine/qto/subframe';
import { alignOps, placeOf } from '../src/engine/qto/crosssheet';
import { splitFinish, splitItem, splitTargets, type Split } from '../src/engine/qto/peoplesplit';
import { NO_FILTER, shapeShown, shownFinish, shownQty, type ShowFilter, type WhatKey } from '../src/engine/qto/showfilter';
import { coverageOf } from '../src/engine/qto/coverage';
import { deleteQuestion, duplicateHeadingOps } from '../src/engine/qto/listops';
import { fillWorkbook, targetsFromMirror } from '../src/engine/boqfill';

let stamp = 0;
const apply = (s: Store, ops: Op[]) => { s.apply({ s: String(++stamp).padStart(13, '0') + '-000000-t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return s; };
const J = JSON.stringify;
const ent = (id: string, f: Record<string, string | number | boolean>): Op[] => Object.entries(f).map(([k, v]) => [id, k, v] as Op);
const box = (x: number, y: number, w: number, h: number) => J([x, y, x + w, y, x + w, y + h, x, y + h]);
const sh = (id: string, ti: string, k: string, p: string, f: Record<string, string | number> = {}) => ent(id, { ti, dwg: 'd1', pg: 0, k, p, ...f });
const obj = (s: Split) => Object.fromEntries([...s].sort());
const sum = (s: Split) => [...s.values()].reduce((a, b) => a + b, 0);
const F = (f: Partial<ShowFilter>): ShowFilter => ({ ...NO_FILTER, ...f });
const what = (...k: WhatKey[]) => F({ what: new Set(k) });
const SHEETS: Op[] = [['dwg:d1', 'name', 'A-101.pdf'], ['pg:d1.0', 'sc', 1]];

/** a shaft (wall area) and doors with a subframe, each by Ahmed and Sara */
const shared: Op[] = [...SHEETS,
  ...ent('ti:shaft', { kind: 'area', name: 'Shaft', ah: 3 }), ...sh('sh:s1', 'ti:shaft', 'poly', box(0, 0, 2, 2), { by: 'ahmed' }), ...sh('sh:s2', 'ti:shaft', 'poly', box(9, 0, 1 / 3, 4), { by: 'sara' }),
  ...ent('ds:t', { tag: 'D1', desc: 'Timber door', sw: 1.01, sh: 2.133 }), ...ent('ds:m', { tag: 'D2', desc: 'Metal door', sw: 1, sh: 2.1 }),
  ...ent('ti:w', { kind: 'wall', name: 'Wall', h: 3 }), ...sh('sh:w1', 'ti:w', 'line', J([0, 20, 30, 20]), { by: 'ahmed' }), ...sh('sh:w2', 'ti:w', 'line', J([0, 30, 30, 30]), { by: 'sara' }),
  ...[[1, 'sh:w1', 20, 't'], [2, 'sh:w1', 20, 't'], [3, 'sh:w2', 30, 't'], [4, 'sh:w2', 30, 'm']].flatMap(([i, s, y, d]) => ent('op:' + i, { sh: s as string, x: (i as number) * 5, y: y as number, k: 'door', door: 'ds:' + d }))];

test('a door row\'s subframe by who measured its doors; an area\'s wall area by who drew it', () => {
  const m = buildQtoModel(apply(new Store(), shared), null);
  const one = 2 * 2.133 + 1.01, s = splitItem(m, 'ds:t', 'sfr');
  assert.equal(sum(s), subframeTotal(m, 'ds:t'));
  assert.ok(Math.abs(s.get('ahmed')! - 2 * one) < 1e-9 && Math.abs(s.get('sara')! - one) < 1e-9, J(obj(s)));
  assert.equal(sum(splitItem(m, 'ds:m', 'sfr')), 0, 'a metal door has none');
  const a = splitItem(m, 'ti:shaft', 'warea');
  assert.equal(sum(a), m.qty.get('ti:shaft')!.warea);
  assert.ok(Math.abs(a.get('ahmed')! - 24) < 1e-9 && Math.abs(a.get('sara')! - 26) < 1e-9, J(obj(a)));
  const mine = F({ people: new Set(['sara']) });
  assert.deepEqual(shownQty(m, 'ds:t', 'sfr', NO_FILTER), { shown: subframeTotal(m, 'ds:t'), all: subframeTotal(m, 'ds:t') });
  assert.equal(shownQty(m, 'ds:t', 'sfr', mine).shown, s.get('sara'));
  assert.equal(shownQty(m, 'ds:t', 'cnt', mine).shown, 1);
  assert.equal(shownQty(m, 'ti:shaft', 'warea', mine).shown, a.get('sara'));
  assert.equal(shownQty(m, 'ds:t', 'sfr', what('floor')).shown, 0);
});

test('the filled copy with a wall-area link and a subframe link: the two columns add up to the total', () => {
  const bytes = new Uint8Array(readFileSync(fileURLToPath(new URL('./fixtures/fill-consultant.xlsx', import.meta.url))));
  const est = apply(new Store(), planToOps([analyseFile('C.xlsx', readXlsx(bytes))], { withRates: false, groupByFile: true, by: 't' }, { afterOrd: null, beforeOrd: null }).ops);
  const line = (ref: string) => 'b:' + [...buildModel(est).byId.values()].find((n) => n.ref === ref)!.id;
  // (the subframe is in m: on a line of our own; the wall area, and half of it again, on a line of the BOQ)
  const q = apply(apply(new Store(), mirrorOps(buildModel(est), new Store())), [...shared, ...ent('lk:1', { ti: 'ti:shaft', to: line('3.1'), q: 'warea' }), ...ent('lk:2', { ti: 'ti:shaft', to: line('3.2'), q: 'warea', f: 0.5 }),
    ...ent('dm:sf', { add: true, desc: 'Subframes', unit: 'm' }), ...ent('lk:3', { ti: 'ds:t', to: 'dm:sf', q: 'sfr' })]);
  const m = buildQtoModel(q, null), all = lineTotals(m), who = splitTargets(m);
  assert.equal(all.size, 3);
  for (const [id, s] of who) assert.equal(sum(s), all.get(id));
  const wb = readXlsx(fillWorkbook(bytes, targetsFromMirror(m.boqById.values(), m.boqImports, all, who)[0]).bytes).sheet('Bill 3 - Blockwork');
  const at = (r: number, h: string) => wb.rows.get(r)![wb.rows.get(1)!.findIndex((c) => c?.v === h)]?.v;
  assert.deepEqual([at(2, 'ahmed Qty'), at(2, 'sara Qty'), at(2, 'Total Measured Qty')], [24, 26, 50]);
  assert.deepEqual([at(3, 'ahmed Qty'), at(3, 'sara Qty'), at(3, 'Total Measured Qty')], [12, 13, 25]);
});

/** Sara's room on the plan, Ahmed's false ceiling and bulkhead on the ceiling plan (twice the size, 100 points along) */
const RCP: Op[] = [['dwg:d1', 'name', 'A-101.pdf'], ['dwg:d1', 'sheet', 'A-101'], ['dwg:d2', 'name', 'A-201.pdf'], ['dwg:d2', 'sheet', 'A-201'], ['pg:dwg:d1.0', 'sc', 1], ['pg:dwg:d2.0', 'sc', 0.5],
  ['hd:h', 'name', 'Level 1'], ...ent('ti:r', { kind: 'room', name: 'Office', owner: 'sara', par: 'hd:h', cs: true, rmh: 3, cc: 'PT-05', fc: 'FT-01', gm: 'all', gc: 'SG-01' }),
  ...sh('sh:r', 'ti:r', 'poly', box(0, 0, 6, 4), { by: 'sara', dwg: 'dwg:d1' }),
  ...ent('ti:c', { kind: 'area', name: 'Ceiling', owner: 'ahmed', rm: 'ti:r', rk: 'add', rcat: 'ceiling', fcode: 'GB-01', lv: 2.6 }), ...sh('sh:c', 'ti:c', 'poly', box(100, 0, 6, 8), { by: 'ahmed', dwg: 'dwg:d2', xo: 'sh:r' }),
  ...ent('ti:b', { kind: 'line', name: 'Bulkhead', owner: 'ahmed', rm: 'ti:r', rk: 'add', rcat: 'ceiling', ak: 'bh', fcode: 'BH-01', bh: 2.4 }), ...sh('sh:b', 'ti:b', 'line', J([106, 0, 106, 8]), { by: 'ahmed', dwg: 'dwg:d2', xo: 'sh:r' })];
const rcp = () => { const s = apply(new Store(), RCP); return apply(s, alignOps(buildQtoModel(s, null), { dwg: 'dwg:d1', pg: 0 }, { dwg: 'dwg:d2', pg: 0 }, [0.5, 0, 0, 0.5, -50, 0])); };

test('a ceiling on the ceiling plan: whose it is, shown where it is drawn, painted lighter over the room', () => {
  const m: QtoModel = buildQtoModel(rcp(), null);
  assert.equal(placeOf(m, m.shapes.find((s) => s.id === 'sh:c')!), 'placed');
  assert.deepEqual(['ti:c', 'ti:b', 'gap'].map((k) => obj(splitFinish(m, 'ti:r', k))), [{ ahmed: 12 }, { ahmed: 4 }, { ahmed: 10 }]);
  assert.deepEqual(obj(splitFinish(m, 'ti:r', 'ceiling')), { sara: 12 }, 'the soffit left is the outline\'s');
  const ahmed = F({ people: new Set(['ahmed']) });
  assert.deepEqual(m.shapes.filter((s) => shapeShown(m, s, ahmed)).map((s) => s.id).sort(), ['sh:b', 'sh:c']);
  assert.deepEqual(m.shapes.filter((s) => shapeShown(m, s, what('ceiling'))).map((s) => s.id), ['sh:c']);
  assert.deepEqual(shownFinish(m, 'ti:r', 'ti:c', F({ people: new Set(['sara']) })), { shown: 0, all: 12 });
  const plan = (...k: WhatKey[]) => coverageOf(m, 'dwg:d1', 0, what(...k));
  assert.deepEqual(plan('ceiling'), { fill: [{ what: 'ceiling', item: 'ti:c', ring: [[0, 0], [3, 0], [3, 4], [0, 4]], holes: [], ghost: true }], stroke: [], missing: [], covered: 1, rooms: 1 });
  assert.deepEqual(plan('bulkhead').stroke, [{ what: 'bulkhead', item: 'ti:b', pts: [[3, 0], [3, 4]], ghost: true }]);
  assert.deepEqual(plan('soffit').fill[0].holes, [[[0, 0], [3, 0], [3, 4], [0, 4]]], 'the soffit under it left open');
  assert.equal(plan('gap').stroke.reduce((t, x) => t + x.pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - x.pts[i][0], p[1] - x.pts[i][1]), 0), 0).toFixed(3), '10.000');
  const on = coverageOf(m, 'dwg:d2', 0, what('ceiling'));
  assert.deepEqual([on.rooms, on.fill.map((x) => [x.item, x.ghost])], [0, [['ti:c', false]]]);
  // not put in place: it counts all the same, and is not painted on the plan
  const un = buildQtoModel(apply(new Store(), RCP), null), c = coverageOf(un, 'dwg:d1', 0, what('ceiling'));
  assert.deepEqual([c.covered, c.rooms, c.fill.length], [1, 1, 0]);
});

test('a heading copied: the copy\'s ceiling is for the copy\'s outline', () => {
  const s = rcp(), before = buildQtoModel(s, null), r = duplicateHeadingOps(before, 'hd:h', 'sara', true, (id) => [...s.ents.get(id)!].map(([f, c]) => [f, c.v]))!;
  const m = buildQtoModel(apply(s, r.ops), null);
  const room = [...m.fin.roomById.keys()].find((x) => x !== 'ti:r')!, outline = m.shapesByItem.get(room)![0].id;
  const copies = m.roomParts.get(room)!.flatMap((p) => m.shapesByItem.get(p)!);
  assert.equal(copies.length, 2);
  for (const x of copies) { assert.equal(x.xo, outline); assert.equal(placeOf(m, x), 'placed'); }
  assert.match(deleteQuestion(m, ['hd:h']).detail, /1 take-off with 3 shapes, 1 room's ceilings and 1 room's bulkheads on A-201 too/);
});
