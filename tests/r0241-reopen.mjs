// Deep ritual on 0.24.0: a big project opened and closed again N times in one window: what stays in memory (after a garbage collection).
//   SCALE=0.5 N=8 APP_ROOT=... E2E_DIR=... xvfb-run -a -s "-screen 0 1800x1100x24" npx tsx tests/r0241-reopen.mjs
// (no waitForSelector in the loop: its handle would keep the closed window's elements alive)
import { join } from 'node:path';
import { start, sleep, until } from './r024-e2elib.mjs';
import { makeBig, bigBoq, scaled } from './r0241-big.ts';
const K = Number(process.env.SCALE || 0.5), N = Number(process.env.N || 8);
const t = await start('reopen', { files: { 'x.pdf': 'snap-shapes.pdf' } });
const { page: P, app } = t;
const cdp = await P.context().newCDPSession(P); await cdp.send('Performance.enable');
const heap = async () => { for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await sleep(200); } const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); const pr = await app.evaluate(({ app: a }) => a.getAppMetrics().map((x) => [x.type, x.name ?? '', Math.round(x.memory.workingSetSize / 1024)])); return { heapMB: Math.round(m.JSHeapUsedSize / 1048576), nodes: m.Nodes, listeners: m.JSEventListeners, appMB: pr.reduce((a, x) => a + x[2], 0), procs: pr.length }; };
try {
  await makeBig(t.share, join(t.T, 'bigdwg'), scaled(K), bigBoq(scaled(K).lines));
  await P.click('.crumb button'); await P.locator('.register .prow:has-text("Big Sample")').first().waitFor();
  console.log('before', JSON.stringify(await heap()));
  for (let i = 0; i < N; i++) {
    await P.click('.register .prow:has-text("Big Sample")'); await P.locator('.qto .drow').first().waitFor({ timeout: 60000 });
    await until(() => P.evaluate(() => globalThis.__qtoG2?.model().shapes.length > 1000), 30000);
    if (process.env.SHEET) { await P.click('.drow:has-text("A-1004")'); await P.locator('.qto-center.live .sheetcanvas canvas').first().waitFor(); await sleep(1500); }
    const o = await heap();
    if (process.env.NOHOOK) await P.evaluate(() => { delete globalThis.__qtoG2; });
    await P.click('.crumb button'); await P.locator('.register .prow').first().waitFor(); await sleep(2500);
    console.log(i + 1, 'open', JSON.stringify(o), 'closed', JSON.stringify(await heap()));
  }
} catch (e) { console.log('STOPPED', e?.stack ?? e); }
await t.app.close().catch(() => {}); process.exit(0);
