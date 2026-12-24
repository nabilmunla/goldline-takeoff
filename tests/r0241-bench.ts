// Deep ritual on 0.24.0: the engine's work on the big project, timed.  npx tsx tests/r0241-bench.ts <data> <boq.xlsx> [root of the version]
// One line per action: middle of n runs in ms. The same script runs on 0.23.2's engine (root = its copy).
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
const [, , data, xlsx, root = '.'] = process.argv;
const imp = (p: string) => import(pathToFileURL(resolve(root, 'src/engine', p)).href);
const nodefs = createRequire(import.meta.url)('../electron/nodefs.cjs');
const out: Record<string, number | string> = {};
const gc = () => (globalThis as any).gc?.();
const heap = () => { gc(); return Math.round(process.memoryUsage().heapUsed / 1048576); };
async function time<T>(name: string, n: number, f: (i: number) => T | Promise<T>): Promise<T> {
  const ts: number[] = []; let r!: T;
  for (let i = 0; i < n; i++) { const t = performance.now(); r = await f(i); ts.push(performance.now() - t); }
  ts.sort((a, b) => a - b); out[name] = Math.round(ts[n >> 1] * 10) / 10; return r;
}
const { ProjectSession } = await imp('session.ts'), M = await imp('qto/model.ts'), H = await imp('hub.ts'), F = await imp('boqfill.ts'), X = await imp('xlsx.ts');
const B = await imp('boq.ts'), I = await imp('boqimport.ts'), E = await imp('qto/export.ts'), Fin = await imp('qto/finishes.ts'), Br = await imp('qto/bridge.ts'), O = await imp('qto/ops.ts'), Pj = await imp('projects.ts');
const opt = await import(pathToFileURL(resolve(root, 'src/engine/qto/showfilter.ts')).href).catch(() => null), Bw = await imp('boqwrite.ts').catch(() => null), Sum = await imp('qto/doorsum.ts').catch(() => null);
const dir = join(data, 'Projects/Big-Sample'), hubDir = join(data, 'Projects/BOQ-q-big0sample01');
const local = mkdtempSync(join(tmpdir(), 'r0241b-'));
const open = (d: string, user: string, l = user) => new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: d, localDir: join(local, l), user, account: user.toLowerCase().replace(' ', '.'), host: 'PC', pollMs: 3600000, fullScanMs: 0, heartbeatMs: 3600000, dataFormat: 14, appVersion: 'x' });
out.heap0 = heap();
const s = open(dir, 'Sample Admin');
await time('open the project (read journals)', 1, () => s.open());
out['heap: store'] = heap();
const model = () => M.buildQtoModel(s.store, { username: 'sample.admin', seeAll: true });
let m = await time('model of the take-off', 5, model);
out['heap: + one model'] = heap();
out.counts = `${m.items.length} take-offs, ${[...m.shapesByPage.values()].reduce((a: number, x: any) => a + x.length, 0)} shapes, ${m.fin.rooms.length} rooms, ${m.links.length} links, ${m.drawings.length} sheets, ${m.boqById.size} BOQ rows, ${s.store.batchCount} changes`;
await time('one new shape (commit)', 7, (i) => s.commit(O.shapeOps('ti:i0', 'dwg:s0', 0, 'poly', [[100, 100 + i], [200, 100], [200, 200]], 'sample.admin').ops, 'Area'));
await time('undo (without the model)', 7, () => s.undo());
if (opt) {
  const { NO_FILTER } = opt;
  const all = (f: any) => { let n = 0; for (const it of m.items) if (opt.itemPasses(m, it.id, f)) n++; for (const l of m.shapesByPage.values()) for (const x of l) if (opt.shapeShown(m, x, f)) n++; return n; };
  out['filter by person: passes'] = await time('filter by person', 5, () => all({ ...NO_FILTER, people: new Set(['quinn.one']) }));
  out['filter by kind: passes'] = await time('filter by kind', 5, () => all({ ...NO_FILTER, what: new Set(['wall', 'gap']) }));
}
await time('finishes summary by type', 3, () => Fin.summarizeByType(m));
await time('finishes summary, 3 groups', 3, () => Fin.summarize(m, ['h0', 'head', 'type']));
await time('take-off quantities workbook', 2, () => E.exportQto(m, { project: 'Big', by: 'x' }).length);
const bytes = new Uint8Array(readFileSync(xlsx));
const hub = open(hubDir, 'Sample Admin', 'hub');
await time('open the BOQ hub', 1, () => hub.open());
const bm = await time('model of the BOQ', 5, () => B.buildModel(hub.store));
void bm;
await time('BOQ copy against the hub (pullOps)', 3, () => H.pullOps(hub.store, s.store).length);
await time('additional items to the hub', 3, () => H.pushAdditionalOps(hub.store, { id: 'big0sample01', store: s.store }).length);
const c = await time("combined figures", 2, () => H.combinedTargets(hub.store, [{ id: "big0sample01", store: s.store }]));
await time('filled copy, one file', 2, () => F.fillWorkbook(bytes, c.targets[0]).bytes?.length);
const targets = await time('figures of my take-off for the copy', 2, () => F.targetsFromMirror(m.boqById.values(), m.boqImports, new Map()));
void targets;
const wb = await time('read the BOQ workbook', 2, () => { const w = X.readXlsx(bytes); return I.analyseFile('Big BOQ.xlsx', w); });
if (Bw?.planReplace) await time('new BOQ: compared with the old (planReplace)', 1, () => Bw.planReplace(hub.store, [{ id: 'big0sample01', name: 'Big', store: s.store }], [wb]).gone?.length ?? 0);
// a colleague's change
const q = open(dir, 'Quinn One'); await q.open();
await time('a colleague\'s change arrives (tick)', 3, async (i) => { q.commit(O.shapeOps('ti:i1', 'dwg:s1', 0, 'line', [[100, 100 + i], [200, 100]], 'quinn.one').ops); while (q.pendingCount) await new Promise((r) => setTimeout(r, 5)); await s.tick(); });
await time('project history of one thing', 3, () => s.store.history('project').length);
await time('read for a list (readProjectStore)', 1, () => Pj.readProjectStore(nodefs, dir));
await time('close', 1, () => s.close());
await q.close(); await hub.close();
writeFileSync(join(local, 'x'), '');
console.log(JSON.stringify(out, null, 1));
process.exit(0);
