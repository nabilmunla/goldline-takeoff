// Deep ritual on 0.24.0: the big project (r0241-big.ts) in the real window, timed. Every action: how long until the screen is drawn
// again (ms), and how long the window was held (long tasks, longest). Same script on 0.23.2 (APP_ROOT), which skips what it has not got.
//   SCALE=1 APP_ROOT=... E2E_DIR=... xvfb-run -a -s "-screen 0 1800x1100x24" npx tsx tests/r0241-size.mjs
import { writeFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { start, sleep, until, root } from './r024-e2elib.mjs';
import { makeBig, bigBoq, scaled, nodefs } from './r0241-big.ts';
import { ProjectSession } from '../src/engine/session.ts';
import { shapeOps } from '../src/engine/qto/ops.ts';

const K = Number(process.env.SCALE || 1), old = /base/.test(root), out = {};
const t = await start('size', { files: { 'x.pdf': 'snap-shapes.pdf' } });
const { page: P, app } = t;
const cdp = await P.context().newCDPSession(P);
await cdp.send('Performance.enable');
const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); const all = await app.evaluate(({ app: a }) => a.getAppMetrics().reduce((n, x) => n + x.memory.workingSetSize, 0)); return { heapMB: Math.round(m.JSHeapUsedSize / 1048576), nodes: m.Nodes, listeners: m.JSEventListeners, appMB: Math.round(all / 1024) }; };
const watch = () => P.evaluate(() => { globalThis.__lt = []; globalThis.__po?.disconnect(); globalThis.__po = new PerformanceObserver((l) => { for (const e of l.getEntries()) globalThis.__lt.push(Math.round(e.duration)); }); globalThis.__po.observe({ entryTypes: ['longtask'] }); });
const settle = () => P.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
/** f, then until `done` holds and the frame is drawn; n times */
async function time(name, f, done, n = 1, before) {
  const ms = [], held = [];
  for (let i = 0; i < n; i++) {
    if (before) await before(i);
    await sleep(700); await watch();
    const t0 = performance.now();
    try { await f(i); if (done && !(await until(done, 60000))) throw new Error('never done'); } catch (e) { out[name] = 'NOT DONE: ' + String(e.message).split('\n')[0].slice(0, 140); console.log(name, out[name]); await t.shot('no-' + name.replace(/\W+/g, '-')).catch(() => {}); return; }
    await settle(); ms.push(Math.round(performance.now() - t0)); await sleep(500);
    held.push(await P.evaluate(() => Math.max(0, ...globalThis.__lt)));
  }
  ms.sort((a, b) => a - b); held.sort((a, b) => a - b);
  out[name] = { ms: ms[ms.length >> 1], held: held[held.length >> 1], ...(n > 1 ? { all: ms.join(' ') } : {}) }; console.log(name, JSON.stringify(out[name]));
}
try {
  const boqFile = join(t.T, 'Big BOQ.xlsx'), boq = bigBoq(scaled(K).lines);
  writeFileSync(boqFile, boq);
  const big = await makeBig(t.share, join(t.T, 'bigdwg'), scaled(K), boq);
  await P.click('.crumb button'); await P.waitForSelector('.register .prow:has-text("Big Sample")', { timeout: 30000 });
  out.start = await heap();
  const row = '.register .prow:has-text("Big Sample")';
  await time('open the project (list drawn)', () => P.click(row), async () => (await P.locator('.qto .drow').count()) > 0 && (await P.evaluate(() => globalThis.__qtoG2?.model().shapes.length > 1000)));
  out['after opening'] = await heap();
  // (the sheets get prepared in the background after the opening: paused, so that the rest is measured alone)
  await sleep(3000); if (await P.locator('.qto-prep button:has-text("Pause")').count()) await P.click('.qto-prep button:has-text("Pause")');
  await time('open a sheet', () => P.click('.drow:has-text("A-1004")'), async () => (await P.locator('.qto-center.live .sheetcanvas canvas').count()) > 0 && (await P.locator('.qto-sheetbar .sh-title:has-text("A-1004")').count()) > 0);
  await sleep(1500); await t.shot('sheet');
  await time('the next sheet', (i) => P.click(`.drow:has-text("A-10${11 + i}")`), async () => (await P.locator('.qto-center.live .sheetcanvas canvas').count()) > 0, 3);
  const model = (f, a) => P.evaluate(([s, x]) => new Function('m', 'a', 'return (' + s + ')(m, a)')(globalThis.__qtoG2.model(), x), [f.toString(), a]);
  const shapes = () => model((m) => m.shapes.length);
  await P.evaluate(() => { document.activeElement?.blur?.(); });
  // one shape by mouse, into the last take-off of mine
  let n = 0;
  await time('one new shape (area, drawn, Enter)', async () => { await P.keyboard.press('Enter'); }, async () => (await shapes()) > n, 5, async (i) => {
    await P.keyboard.press('Escape'); await P.keyboard.press('Escape'); await P.keyboard.press('a'); await sleep(300); n = await shapes();
    await t.click(0.2 + i * 0.05, 0.7); await t.click(0.25 + i * 0.05, 0.7); await t.click(0.25 + i * 0.05, 0.78);
  });
  await time('undo (Ctrl+Z)', () => P.keyboard.press('Control+z'), async () => (await shapes()) < n, 4, async (i) => { await P.keyboard.press("Escape"); await P.keyboard.press("Escape"); await t.commit([["sh:u" + i, "ti", "ti:i0"], ["sh:u" + i, "dwg", "dwg:s3"], ["sh:u" + i, "pg", 0], ["sh:u" + i, "k", "poly"], ["sh:u" + i, "p", "[100,100,200,100,200,200]"], ["sh:u" + i, "by", "sample.admin"]], "Area"); await sleep(300); n = await shapes(); });
  await time('select a take-off in the list', (i) => P.locator('.qto-items .qto-tree [data-id], .qto-items .qitem, .qto-items .irow').nth(3 + i).click(), null, 3);
  if (!old) {
    await time('filter by person', async (i) => { await P.click('[data-people-user="quinn.one"] input'); }, null, 3, async () => { if (!(await P.locator('[data-people-user="quinn.one"]').count())) await P.click('[data-people-btn]'); await P.waitForSelector('[data-people-user="quinn.one"]'); });
    await P.keyboard.press('Escape'); if (await P.locator('[data-showall]').count()) await P.locator('[data-showall]').first().click();
    await time('filter by kind', async () => { await P.click('[data-what="ceiling"] input'); }, null, 3, async () => { if (!(await P.locator('[data-what="ceiling"]').count())) await P.click('[data-what-btn]'); await P.waitForSelector('[data-what="ceiling"]'); });
    await P.keyboard.press('Escape'); if (await P.locator('[data-showall]').count()) await P.locator('[data-showall]').first().click();
    await time('Finalize', () => P.click('[data-finalize]'), async () => (await P.locator('.finsum').count()) > 0, 2, async () => { if (await P.locator('.finsum').count()) { await P.locator('.finsum .imp-foot button:has-text("Close")').click(); await sleep(300); } });
    await t.shot('finalize');
    const tabs = await P.locator('[data-fintabs] button').allTextContents(); out.finTabs = tabs.join('|');
    for (const [i, w] of tabs.entries()) await time('Finalize: ' + w.slice(0, 24), () => P.locator('[data-fintabs] button').nth(i).click(), null);
    await P.locator('.finsum .imp-foot button:has-text("Close")').click();
  }
  await time('BOQ tab', () => P.click('.qto-rtabs button:has-text("BOQ")'), async () => (await P.locator('.bq-row').count()) > 5, 2, async () => { await P.click('.qto-rtabs button:has-text("Take-offs")'); });
  await sleep(1500);
  out['BOQ tab: scrolling'] = await P.evaluate(async () => { const el = document.querySelector('.bq-list'); const ts = []; for (let i = 0; i < 60; i++) { const t0 = performance.now(); el.scrollTop = (el.scrollHeight * i) / 60; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); ts.push(performance.now() - t0); } el.scrollTop = 0; ts.sort((a, b) => a - b); return { middle: Math.round(ts[30]), worst: Math.round(ts[59]), rows: document.querySelectorAll('.bq-row').length, height: el.scrollHeight }; });
  console.log('scroll', JSON.stringify(out['BOQ tab: scrolling'])); await t.shot('boq');
  await time('BOQ tab: search, each letter', async (i) => { await P.locator('.bq-search').press('stone'[i]); }, null, 5, async (i) => { if (!i) await P.click('.bq-search'); });
  await P.fill('.bq-search', ''); await P.keyboard.press('Escape');
  const x1 = join(t.T, 'qty.xlsx'), x2 = join(t.T, 'filled.xlsx');
  await app.evaluate(({ dialog, shell }, [b, o]) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [b] }); dialog.showSaveDialog = async () => ({ canceled: false, filePath: globalThis.__save ?? o }); shell.openPath = async () => ''; }, [boqFile, x1]);
  await P.click('.qto-rtabs button:has-text("Take-offs")');
  await time('export of the quantities', async () => { if (old) await P.click('button[title^="Export to Excel: quantities by take-off"]'); else await P.click('[data-export="qty"]'); }, async () => existsSync(x1) && statSync(x1).size > 1000, 1, async () => { if (!old) await P.click('[data-exportbtn]'); });
  await P.keyboard.press('Escape');
  await app.evaluate((_, o) => { globalThis.__save = o; }, x2);
  await P.click('.qto-rtabs button:has-text("BOQ")'); await sleep(800);
  await time('filled copy: the dialog', async () => { if (old) await P.click('[data-fillopen]'); else await P.click('[data-hub-filled]'); }, async () => (await P.locator('[data-fillcopy]').count()) > 0, 1, async () => { if (!old) await P.click('[data-hub-menu]'); });
  await t.shot('fill');
  await time('filled copy: written', async () => { await P.locator('.modal [data-fillcopy] button, .modal .fillrows button').first().click(); }, async () => existsSync(x2) && statSync(x2).size > 1000);
  await t.shot('filled'); await P.keyboard.press('Escape'); await sleep(300); if (await P.locator('.modal').count()) await P.locator('.modal button:has-text("Close"), .modal button:has-text("Done")').first().click().catch(() => {});
  await P.click('.qto-rtabs button:has-text("Take-offs")');
  // a colleague
  const q = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: big.dir, localDir: join(t.T, 'quinn'), user: 'Quinn One', account: 'quinn.one', host: 'PCQ', dataFormat: 14, appVersion: '0.23.2', fullScanMs: 60000 });
  await q.open();
  await time('a colleague’s shape comes in (with the poll of 1 s)', async (i) => { q.commit(shapeOps('ti:i1', 'dwg:s10', 0, 'line', [[100, 100 + i], [200, 100]], 'quinn.one').ops); }, async () => (await shapes()) > n, 4, async () => { n = await shapes(); });
  // ten colleague's changes a second for 10 s: how much of the time the window is held
  await watch();
  for (let i = 0; i < 50; i++) { q.commit(shapeOps('ti:i1', 'dwg:s10', 0, 'line', [[100, 300 + i], [200, 100]], 'quinn.one').ops); await sleep(200); }
  await sleep(1500); const lt = await P.evaluate(() => globalThis.__lt); out['colleague draws 5 shapes a second, 10 s: window held'] = { of: 11500, ms: lt.reduce((a, b) => a + b, 0), worst: Math.max(0, ...lt) }; console.log('busy', JSON.stringify(out['colleague draws 5 shapes a second, 10 s: window held']));
  await q.close();
  out['at the end'] = await heap();
  await time('close the project', () => P.click('.crumb button'), async () => (await P.locator('.register .prow').count()) > 0);
  await sleep(1500); out['after closing'] = await heap();
  await time('open it again', () => P.click(row), async () => (await P.locator('.qto .drow').count()) > 0 && (await P.evaluate(() => globalThis.__qtoG2?.model().shapes.length > 1000)));
  const c0 = performance.now(); await t.app.close(); out['close the app'] = Math.round(performance.now() - c0);
} catch (e) { console.log('STOPPED', e?.stack ?? e); await t.shot('stopped').catch(() => {}); await t.app.close().catch(() => {}); }
out.pageErrors = t.errors;
console.log(JSON.stringify(out, null, 1));
writeFileSync(process.env.OUT || join(t.T, 'out.json'), JSON.stringify(out, null, 1));
process.exit(0);
