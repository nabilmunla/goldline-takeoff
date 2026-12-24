// The combined filled copy of a hub (engine/hub.ts combinedTargets, 0.24.0 item 8): a column per person over all the
// take-offs on the BOQ; a deleted take-off is left out (who it was, its figures, its additional items), one that can't
// be read is counted. (The words about both are HubBox's.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readXlsx } from '../src/engine/xlsx';
import { analyseFile, planToOps } from '../src/engine/boqimport';
import { buildModel } from '../src/engine/boq';
import { Store } from '../src/engine/store';
import { mirrorOps } from '../src/engine/qto/bridge';
import { combinedTargets, pushAdditionalOps } from '../src/engine/hub';
import { ADD_SHEET, DIFF_HEAD, QS_HEAD, fillWorkbook, peopleOf } from '../src/engine/boqfill';
import type { Op } from '../src/engine/types';

const bytes = new Uint8Array(readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures', 'fill-consultant.xlsx')));
const S1 = 'Bill 2 - Concrete';
let seq = 0;
const apply = (st: Store, ops: Op[]) => { st.apply({ s: String(++seq).padStart(13, '0') + '-000000-t', w: 't', u: 'T', t: 0, o: ops }); return st; };
const NAMES: Record<string, string> = { ahmed: 'Ahmed Ali', sara: 'Sara Khan', omar: 'Omar Said', lina: 'Lina Haddad', ziad: 'Ziad Nasser' };
const nameOf = (u: string) => NAMES[u] ?? u;
const box = (x: number, w: number) => JSON.stringify([x, 0, x + w, 0, x + w, 1, x, 1]);

const imported = () => {
  const h = apply(new Store(), planToOps([analyseFile('Consultant BOQ.xlsx', readXlsx(bytes))], { withRates: false, groupByFile: true, by: 'test' }, { afterOrd: null, beforeOrd: null }).ops);
  return apply(h, [['project', 'fmt', 14]]);
};
const lineId = (h: Store, ref: string) => 'b:' + [...buildModel(h).byId.values()].find((n) => n.ref === ref)!.id;

/** a take-off on the hub: `parts` = [person, width] drawn 1 high at scale 1 (so width = m2), linked to `to` */
function takeoff(hub: Store, areas: { parts: [string, number][]; to: string }[], extra: Op[] = []): Store {
  const q = apply(new Store(), mirrorOps(buildModel(hub), new Store()));
  const ops: Op[] = [['pg:d1.0', 'sc', 1], ['dwg:d1', 'name', 'A-101.pdf']];
  areas.forEach((a, n) => {
    ops.push([`ti:${n}`, 'kind', 'area'], [`ti:${n}`, 'name', 'Area ' + n], [`lk:${n}`, 'ti', `ti:${n}`], [`lk:${n}`, 'to', a.to], [`lk:${n}`, 'q', 'area']);
    a.parts.forEach(([by, w], i) => { const s = `sh:${n}.${i}`; ops.push([s, 'ti', `ti:${n}`], [s, 'dwg', 'd1'], [s, 'pg', 0], [s, 'k', 'poly'], [s, 'p', box(i * 100, w)], [s, 'by', by]); });
  });
  return apply(q, [...ops, ...extra]);
}
const item = (id: string, desc: string): Op[] => [[`dm:${id}`, 'add', true], [`dm:${id}`, 'desc', desc], [`dm:${id}`, 'unit', 'm2']];

function job() {
  const hub = imported(), l1 = lineId(hub, '2.1'), l2 = lineId(hub, '2.2');
  const a = takeoff(hub, [{ parts: [['ahmed', 10], ['sara', 5]], to: l1 }]);
  const b = takeoff(hub, [{ parts: [['sara', 2]], to: l1 }, { parts: [['omar', 4]], to: l2 }]);
  const c = takeoff(hub, [{ parts: [['lina', 7]], to: l2 }]);
  // the deleted one: its person, its figure on 2.1 and its additional item must not be in the copy
  const old = takeoff(hub, [{ parts: [['ziad', 1000]], to: l1 }, { parts: [['ziad', 3]], to: 'dm:old' }], item('old', 'Kerb, from the deleted take-off'));
  // (its additional item had already reached the hub)
  apply(hub, pushAdditionalOps(hub, { id: 'OLD', store: old }));
  assert.ok([...hub.ents.keys()].includes('qx_old'), 'the deleted take-off\'s line is in the hub');
  // as hub.ts readTakeoffsOn gives them: the deleted one only by its id, never read
  return { hub, live: [{ id: 'A', store: a }, { id: 'B', store: b }, { id: 'C', store: c }, { id: 'LOST', store: null }], binned: ['OLD'] };
}

test('combined copy: a column per person over all take-offs; the deleted one left out, the unread one said', () => {
  const { hub, live, binned } = job();
  const before = hub.ents.size;
  const r = combinedTargets(hub, live, undefined, binned);
  assert.equal(hub.ents.size, before, 'nothing is written to the hub');
  assert.equal(r.unread, 1);
  const t = r.targets[0];
  assert.deepEqual(peopleOf(t, nameOf).map((p) => [p.username, p.lines]), [['ahmed', 1], ['lina', 1], ['omar', 1], ['sara', 1]]);
  assert.ok(!t.adds.some((x) => /deleted take-off/.test(x.desc)), 'no additional item of the deleted take-off');

  const out = fillWorkbook(bytes, t, nameOf);
  const wb = readXlsx(out.bytes, { formulas: true });
  const sh = wb.sheet(S1), heads = sh.rows.get(3)!.map((c) => c?.v);
  const row = (n: number) => Object.fromEntries(heads.flatMap((h, c) => (c >= 7 && h && h !== DIFF_HEAD ? [[String(h), sh.rows.get(n)![c]?.v ?? null]] : [])));
  assert.deepEqual(row(5), { 'Ahmed Ali Qty': 10, 'Lina Haddad Qty': null, 'Omar Said Qty': null, 'Sara Khan Qty': 7, [QS_HEAD]: 17 });
  assert.deepEqual(row(6), { 'Ahmed Ali Qty': null, 'Lina Haddad Qty': 7, 'Omar Said Qty': 4, 'Sara Khan Qty': null, [QS_HEAD]: 11 });
  assert.ok(!JSON.stringify([...(wb.sheetNames.includes(ADD_SHEET) ? wb.sheet(ADD_SHEET).rows : new Map()).values()]).includes('Kerb'));
});

test('combined copy: a deleted take-off\'s additional item that another one measured stays, with that one\'s figure', () => {
  const { hub, live, binned } = job();
  // take-off C measured on the deleted take-off's line, which reached its copy of the BOQ earlier
  const c = live[2].store!;
  apply(c, mirrorOps(buildModel(hub), c));
  apply(c, [['ti:9', 'kind', 'area'], ['ti:9', 'name', 'Kerb'], ['lk:9', 'ti', 'ti:9'], ['lk:9', 'to', 'b:qx_old'], ['lk:9', 'q', 'area'],
    ['sh:9', 'ti', 'ti:9'], ['sh:9', 'dwg', 'd1'], ['sh:9', 'pg', 0], ['sh:9', 'k', 'poly'], ['sh:9', 'p', box(500, 8)], ['sh:9', 'by', 'lina']]);
  const t = combinedTargets(hub, live, undefined, binned).targets[0];
  const kerb = t.adds.find((x) => /Kerb/.test(x.desc));
  assert.equal(kerb?.qs, 8, 'what take-off C measured is not lost');
  assert.deepEqual([...kerb!.who!], [['lina', 8]]);
});

test('combined copy: figures of another unit than the line\'s, of all take-offs together; none where the units agree', () => {
  const hub = imported(), l1 = lineId(hub, '2.1'), l2 = lineId(hub, '2.2');
  apply(hub, [[l1.slice(2), 'unit', 'nr'], [l2.slice(2), 'unit', 'm2']]);
  const live = [['ahmed', 10], ['sara', 5]].map(([who, w], i) => ({ id: 'Q' + i, store: takeoff(hub, [{ parts: [[who as string, w as number]], to: l1 }, { parts: [[who as string, 3]], to: l2 }]) }));
  assert.deepEqual([...combinedTargets(hub, live).others].map(([id, x]) => [id, [...x]]), [[l1.slice(2), [['area', 15]]]]);
});
