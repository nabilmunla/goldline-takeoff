// 0.24.0, task 4.4: the same take-off, holding nothing of 0.24, in 0.23.2 and in this version: do both show the same figures?
// The invented projects of the golden totals, changed at random by what 0.23.2 can write, worked out by both engines.
//   GT_OLD_ROOT=<folder of the 0.23.2 sources, with node_modules> npx tsx --test tests/r024-mixed-figures.test.ts
//   MIX_RUNS (default 60) and MIX_SEED: longer runs. Skipped when 0.23.2 is not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { batchesToStore, compare, loadEngine, recordProject, type Batch, type Engine, type GoldenProject } from './helpers/golden';
import { inventedProjects } from './helpers/golden-projects';

const REPO = resolve(import.meta.dirname, '..');
const OLD = process.env.GT_OLD_ROOT ?? join(REPO, '..', 'ref-0.23.2');
const skip = !existsSync(join(OLD, 'node_modules')) && 'the 0.23.2 sources are not here (GT_OLD_ROOT)';
const RUNS = Number(process.env.MIX_RUNS) || 60, SEED = Number(process.env.MIX_SEED) || 1;

const rng = (a: number) => () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** changes 0.23.2 itself can make, on a project's stored fields */
function mutate(store: any, r: () => number, n: number): [string, string, unknown][] {
  const ids = (p: string) => [...store.ents.keys()].filter((k: string) => k.startsWith(p) && store.get(k, 'del') !== true) as string[];
  const pick = <T>(l: T[]): T => l[Math.floor(r() * l.length)];
  const ops: [string, string, unknown][] = [];
  const sh = ids('sh:'), ti = ids('ti:'), rooms = ti.filter((i) => store.get(i, 'kind') === 'room'), lk = ids('lk:'), op = ids('op:'), ds = ids('ds:'), pg = ids('pg:');
  const parts = ti.filter((i) => store.get(i, 'rm'));
  const poly = sh.filter((s) => store.get(s, 'k') === 'poly');
  const J = JSON.stringify, num = (lo: number, hi: number, d = 2) => Number((lo + r() * (hi - lo)).toFixed(d));
  const pts = (s: string): number[] => JSON.parse(String(store.get(s, 'p') ?? '[]'));
  for (let i = 0; i < n; i++) {
    const k = Math.floor(r() * 19);
    if (k === 0) { const s = pick(sh), p = pts(s); if (p.length) { const j = Math.floor(r() * p.length); p[j] += num(-60, 60); ops.push([s, 'p', J(p)]); } }
    else if (k === 1) ops.push([pick(sh), 'm', pick([1, 2, 3, 5])]);
    else if (k === 2) ops.push([pick(ti), pick(['x', 'waste', 'h', 'd', 'dmin', 'hw', 'rmh', 'ch', 'hs', 'fe', 'lv', 'bh', 'bl', 'php']), pick([null, 0, 1, 2.4, 2.75, 3.3, 0.15, 7])]);
    else if (k === 3 && poly.length) { // cut-outs: apart, twice, touching the sides
      const s = pick(poly), p = pts(s), xs = p.filter((_, q) => q % 2 === 0), ys = p.filter((_, q) => q % 2 === 1);
      const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
      const at = (a: number, b: number) => [x0 + w * a, y0 + h * b];
      const a = pick([0, num(0, 0.6)]), b = pick([0, num(0, 0.6)]), c = num(0.05, 0.4), d = num(0.05, 0.4);
      const hole = [...at(a, b), ...at(a + c, b), ...at(a + c, b + d), ...at(a, b + d)];
      ops.push([s, 'holes', J(pick([[hole], [hole, hole], [hole, [...at(0.7, 0.7), ...at(0.9, 0.7), ...at(0.9, 0.9)]]]))]);
    }
    else if (k === 4 && poly.length) { const s = pick(poly); ops.push([s, 'sg', J(pts(s).filter((_, q) => q % 2 === 0).map(() => pick(['', '', 'g', 'o', 'go'])))]); }
    else if (k === 5 && rooms.length) ops.push([pick(rooms), pick(['cs', 'cm', 'gm', 'pl', 'ppf', 'bn']), pick([true, false, null, 'auto', 'manual', 'all', 'pick'])]);
    else if (k === 6 && parts.length) ops.push([pick(parts), pick(['full', 'ded', 'lv', 'bh', 'h', 'fa', 'wa', 'wr']), pick([true, false, null, 2.2, 2.6, 3])]);
    else if (k === 7 && lk.length) ops.push([pick(lk), 'q', pick(['area', 'len', 'perim', 'vol', 'cnt', 'form', 'kg'])]);
    else if (k === 8 && lk.length) ops.push([pick(lk), 'f', pick([1, 2, 0.5, 1.1])]);
    else if (k === 9 && op.length) ops.push([pick(op), pick(['w', 'h', 'sill', 'door']), pick([null, 0.9, 1.2, 2.1, 'ds:1', 'ds:2', 'ds:3'])]);
    else if (k === 10 && ds.length) ops.push([pick(ds), pick(['sw', 'sh', 'cw', 'ch']), pick([null, 0.9, 1.8, 2.1, 2.4])]);
    else if (k === 11 && pg.length) ops.push([pick(pg), pick(['sc', 'scy']), pick([null, 0.0352777, 0.0176388, 0.0705555])]);
    else if (k === 12) ops.push([pick([...sh, ...ti, ...lk, ...op]), 'del', true]);
    else if (k === 13) { const a = pick(sh), b = pick(sh); ops.push([a, 'ti', store.get(b, 'ti')]); }
    else if (k === 14) { const s = pick(sh); ops.push([s, 'dwg', pick(['d1', 'd2', 'd3', 'd4', 'd9'])], [s, 'pg', pick([0, 1])]); }
    else if (k === 15) ops.push([pick(ti), 'ded', J([pick(ti)])]);
    else if (k === 16) ops.push([pick(ti), pick(['rcat', 'rk', 'ak', 'kind']), pick(['ceiling', 'floor', 'wall', 'add', 'link', 'bh', 'area', 'line'])]);
    else if (k === 17 && poly.length && parts.length) { // a ceiling drawn on another sheet, as in 0.23.2 (no xo)
      const s = pick(poly); ops.push([s, 'ti', pick(parts)], [s, 'pg', 1]);
    }
    else if (k === 18) { const s = pick(sh), p = pts(s); ops.push([s, 'b', J(Array.from({ length: p.length / 2 }, () => pick([0, 0, 0, 0.3, -0.25])))]); }
  }
  return ops;
}

const project = (name: string, batches: Batch[]): GoldenProject => ({ name, batches, expect: {}, names: {} }) as GoldenProject;
async function differ(A: Engine, B: Engine, name: string, batches: Batch[]): Promise<string[]> {
  const get = async (E: Engine) => { try { return { r: await recordProject(E, project(name, batches), ''), e: '' }; } catch (e) { return { r: null, e: String((e as Error).message) }; } };
  const a = await get(A), b = await get(B);
  if (!a.r || !b.r) return a.e === b.e ? [] : [`could not be worked out: 0.23.2 "${a.e}", now "${b.e}"`];
  return compare({ ...project(name, batches), ...a.r } as GoldenProject, b.r, new Set(Object.keys(a.r.expect).map((k) => k.split(' · ').pop()!)));
}

test('0.23.2 and this version show the same figures for what 0.23.2 can write', { skip, timeout: 3_600_000 }, async () => {
  const A = await loadEngine(OLD), B = await loadEngine(REPO);
  const base = inventedProjects(A)[0];
  const bad: string[] = [];
  const was = await recordProject(A, project("base", base.batches), "");
  let moved = 0;
  for (let i = 0; i < RUNS; i++) {
    const r = rng(SEED * 100000 + i);
    const ops = mutate(batchesToStore(A, base.batches), r, 1 + Math.floor(r() * 12));
    const last = base.batches.at(-1)!;
    const now = [...base.batches, { ...last, s: '9999999999~x', o: ops } as Batch];
    const d = await differ(A, B, "run " + i, now);
    if (i % 10 === 0) { const x = await recordProject(A, project("x", now), "").catch(() => null); if (!x || JSON.stringify(x.expect) !== JSON.stringify(was.expect)) moved++; }
    if (d.length) bad.push(`run ${i} (${d.length} figures) ${JSON.stringify(ops).slice(0, 700)}\n    ${d.slice(0, 4).join('\n    ')}`);
  }
  console.log(`${RUNS} projects compared, ${bad.length} differ; of every tenth, ${moved} have other figures than the project they were made from`);
  assert.ok(moved > RUNS / 20, "the changes do change figures");
  assert.equal(bad.length, 0, bad.slice(0, 12).join('\n'));
});

// (0.24.0, A3-1) a cut-out that is no simple block, twice on the same place: known to differ, and to be told
test('KNOWN difference: a U-shaped cut-out lying twice in an area is taken off twice by 0.23.2, once by 0.24', { skip }, async () => {
  const A = await loadEngine(OLD), B = await loadEngine(REPO);
  const J = JSON.stringify, u = [2, 2, 8, 2, 8, 8, 6, 8, 6, 4, 4, 4, 4, 8, 2, 8];
  const batches = [{ s: '0000000001~a', w: 'a', u: 'a', t: 1, o: [
    ['pg:d1.0', 'sc', 1], ['dwg:d1', 'name', 'A-101'], ['ti:a', 'kind', 'area'], ['ti:a', 'name', 'Slab screed'],
    ['sh:a', 'ti', 'ti:a'], ['sh:a', 'dwg', 'd1'], ['sh:a', 'pg', 0], ['sh:a', 'k', 'poly'], ['sh:a', 'p', J([0, 0, 10, 0, 10, 10, 0, 10])], ['sh:a', 'holes', J([u, u])],
  ] }] as Batch[];
  const area = (E: Engine) => { const m = E.model.buildQtoModel(batchesToStore(E, batches), null); return [m.qty.get('ti:a').area, m.qty.get('ti:a').badHoles]; };
  assert.deepEqual([area(A), area(B)], [[44, 0], [72, 1]]);
});
