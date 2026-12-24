// Deep ritual on 0.24.0: one window, MIN minutes of a person's work over many sheets (open, zoom, draw, edit, undo, filter, Finalize, side
// by side, a sheet in its own window opened and closed). Every 5 minutes, after a garbage collection: memory, elements, listeners, timers.
//   MIN=45 SCALE=0.3 E2E_DIR=... xvfb-run -a -s "-screen 0 1800x1100x24" npx tsx tests/r0241-long.mjs
// (no waitForSelector here: a handle of an element keeps what was closed in memory)
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { start, sleep, until } from './r024-e2elib.mjs';
import { makeBig, bigBoq, scaled } from './r0241-big.ts';
const K = Number(process.env.SCALE || 0.3), MIN = Number(process.env.MIN || 45);
const t = await start('long', { files: { 'x.pdf': 'snap-shapes.pdf' } });
const { page: P, app } = t;
const cdp = await P.context().newCDPSession(P); await cdp.send('Performance.enable');
await P.evaluate(() => {
  const live = new Set(), si = window.setInterval, ci = window.clearInterval; globalThis.__iv = live;
  window.setInterval = (...a) => { const i = si(...a); live.add(i); return i; }; window.clearInterval = (i) => { live.delete(i); ci(i); };
  const byT = {}; globalThis.__ls = byT;
  for (const [n, o] of [['window', window], ['document', document]]) { const add = o.addEventListener.bind(o), rem = o.removeEventListener.bind(o), seen = new Map(); o.addEventListener = (k, f, c) => { const key = k + (c === true || c?.capture ? '!' : ''); const s = seen.get(key) ?? seen.set(key, new Set()).get(key); if (!(c?.once)) s.add(f); byT[n + ' ' + key] = s; add(k, f, c); }; o.removeEventListener = (k, f, c) => { seen.get(k + (c === true || c?.capture ? '!' : ''))?.delete(f); rem(k, f, c); }; }
});
const probe = async () => {
  for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await sleep(250); }
  const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  const pr = await app.evaluate(({ app: a, BrowserWindow }) => ({ all: a.getAppMetrics().map((x) => [x.type, Math.round(x.memory.workingSetSize / 1024)]), main: Math.round(process.memoryUsage().heapUsed / 1048576), wins: BrowserWindow.getAllWindows().length }));
  const l = await P.evaluate(() => ({ iv: globalThis.__iv.size, ls: Object.values(globalThis.__ls).reduce((a, s) => a + s.size, 0) }));
  const by = {}; for (const [ty, mb] of pr.all) by[ty] = (by[ty] ?? 0) + mb;
  return { heapMB: Math.round(m.JSHeapUsedSize / 104857.6) / 10, nodes: m.Nodes, docs: m.Documents, listeners: m.JSEventListeners, global: l.ls, intervals: l.iv, windows: pr.wins, mainHeapMB: pr.main, MB: by, appMB: pr.all.reduce((a, x) => a + x[1], 0) };
};
const log = [], problems = {}; let cycles = 0, acts = 0;
/** one act of the person; one that finds its button missing is counted, not fatal */
const act = async (name, f) => { try { await f(); acts++; } catch (e) { problems[name] = (problems[name] ?? 0) + 1; if (problems[name] === 1) { console.log('missed', name, String(e.message).split('\n')[0]); await t.shot('missed-' + name.replace(/\W+/g, '-')).catch(() => {}); } await P.keyboard.press('Escape').catch(() => {}); } };
const has = async (s) => (await P.locator(s).count()) > 0;
P.setDefaultTimeout(6000);
try {
  const z = scaled(K);
  await makeBig(t.share, join(t.T, 'bigdwg'), z, bigBoq(z.lines));
  await P.click('.crumb button'); await P.locator('.register .prow:has-text("Big Sample")').first().waitFor();
  await P.click('.register .prow:has-text("Big Sample")'); await P.locator('.qto .drow').first().waitFor();
  const model = (f, a) => P.evaluate(([s, x]) => new Function('m', 'a', 'return (' + s + ')(m, a)')(globalThis.__qtoG2.model(), x), [f.toString(), a]);
  await until(() => P.evaluate(() => globalThis.__qtoG2?.model().shapes.length > 1000), 30000);
  const names = await model((m) => m.drawings.map((d) => d.name.slice(0, 6)));
  const t0 = Date.now(); let next = 0;
  while (Date.now() - t0 < MIN * 60000) {
    if (Date.now() - t0 >= next) { const p = { min: Math.round((Date.now() - t0) / 60000), cycles, acts, shapes: await model((m) => m.shapes.length), ...(await probe()) }; log.push(p); console.log(JSON.stringify(p)); next += 5 * 60000; }
    const i = cycles++, nm = names[(i * 7) % names.length];
    await act('open a sheet', async () => { await P.locator(`.drow:has-text("${nm}")`).first().scrollIntoViewIfNeeded(); await P.click(`.drow:has-text("${nm}")`); await P.locator(`.qto-sheetbar .sh-title:has-text("${nm}")`).first().waitFor(); await P.locator('.qto-center.live .sheetcanvas canvas').first().waitFor(); await sleep(700); });
    await act('zoom', async () => { const [x, y] = await t.at(0.5, 0.5); await P.mouse.move(x, y); for (let k = 0; k < 5; k++) { await P.mouse.wheel(0, k < 3 ? -240 : 240); await sleep(80); } await sleep(300); });
    await act('draw an area', async () => { await P.keyboard.press('Escape'); await P.keyboard.press('a'); await sleep(200); await t.click(0.3, 0.6); await t.click(0.4, 0.6); await t.click(0.4, 0.72); await t.click(0.3, 0.72); await P.keyboard.press('Enter'); await sleep(300); await P.keyboard.press('Escape'); await P.keyboard.press('Escape'); });
    await act('draw a length', async () => { await P.keyboard.press('l'); await sleep(200); await t.click(0.5, 0.6); await t.click(0.6, 0.65); await P.keyboard.press('Enter'); await sleep(200); await P.keyboard.press('Escape'); await P.keyboard.press('Escape'); });
    await act('count', async () => { await P.keyboard.press('c'); await sleep(200); for (let k = 0; k < 4; k++) await t.click(0.65 + k * 0.03, 0.6); await P.keyboard.press('Enter'); await P.keyboard.press('Escape'); await P.keyboard.press('Escape'); });
    await act('select and move', async () => { await P.keyboard.press('v'); const [x, y] = await t.at(0.35, 0.65); await P.mouse.click(x, y); await sleep(150); await P.mouse.move(x, y); await P.mouse.down(); await P.mouse.move(x + 30, y + 12, { steps: 6 }); await P.mouse.up(); await sleep(200); });
    await act('undo, redo', async () => { for (let k = 0; k < 6; k++) { await P.keyboard.press('Control+z'); await sleep(120); } for (let k = 0; k < 2; k++) { await P.keyboard.press('Control+y'); await sleep(120); } await P.keyboard.press('Escape'); });
    if (i % 2 === 0) await act('filter', async () => { await P.click('[data-what-btn]'); await P.click('[data-what="ceiling"] input'); await P.keyboard.press('Escape'); await sleep(300); await P.click('[data-people-btn]'); await P.click('[data-people-user="quinn.one"] input'); await P.keyboard.press('Escape'); await sleep(300); while (await has('[data-showall]')) { await P.locator('[data-showall]').first().click(); await sleep(150); } });
    if (i % 3 === 0) await act('Finalize', async () => { await P.click('[data-finalize]'); await P.locator('.finsum').waitFor(); const n = await P.locator('[data-fintabs] button').count(); for (let k = 0; k < n; k++) { await P.locator('[data-fintabs] button').nth(k).click(); await sleep(150); } await P.locator('.finsum .imp-foot button:has-text("Close")').click(); await sleep(150); });
    if (i % 3 === 1) await act('side by side', async () => { await P.locator('.qtab.on').first().click({ button: 'right' }); await P.click('[data-tabmenu="side"]'); await sleep(900); await P.click(`.drow:has-text("${names[(i * 7 + 3) % names.length]}")`); await sleep(900); if (await has('[data-sideclose]')) await P.locator('[data-sideclose]').first().click(); await sleep(200); });
    if (i % 4 === 2) await act('own window', async () => { const [w] = await Promise.all([app.waitForEvent('window', { timeout: 8000 }), P.locator('.qtab.on [data-tabpop]').first().click()]); await sleep(1500); await w.close().catch(() => {}); await sleep(500); });
    if (i % 5 === 3) await act('BOQ tab', async () => { await P.click('.qto-rtabs button:has-text("BOQ")'); await P.locator('.bq-row').first().waitFor(); await P.fill('.bq-search', 'stone'); await sleep(300); await P.fill('.bq-search', ''); await P.click('.qto-rtabs button:has-text("Take-offs")'); });
    await act('close tabs', async () => { let n = await P.locator('.qtab').count(); while (n-- > 5) { await P.locator('.qtab').first().click({ button: 'middle' }); await sleep(120); } });
  }
  const p = { min: MIN, cycles, acts, shapes: await model((m) => m.shapes.length), ...(await probe()) }; log.push(p); console.log(JSON.stringify(p));
  await t.shot('end');
  await P.click('.crumb button'); await sleep(4000); console.log('closed', JSON.stringify(await probe()));
} catch (e) { console.log('STOPPED', e?.stack ?? e); await t.shot('stopped').catch(() => {}); }
console.log('missed', JSON.stringify(problems), 'page errors', JSON.stringify([...new Set(t.errors)]));
writeFileSync(join(t.T, 'log.json'), JSON.stringify(log, null, 1));
await t.app.close().catch(() => {}); process.exit(0);
