// What drawing a sheet costs in the app: a real drawing, 300 rooms with finishes and ceilings on it, moved, zoomed and
// pointed at. ms per frame, and ms per time the take-offs are drawn again (window.__qtoPaint of SheetCanvas).
// WHAT=ceiling,floor: under that filter (needs an app that asks window.__qtoF(model) for SheetCanvas's `filter`).
// run (alone): APP_ROOT=<built app> xvfb-run -a -s "-screen 0 1800x1100x24" node tests/bench-canvas.mjs <drawing.pdf> [label]
import { _electron as electron } from 'playwright';
import { mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.env.APP_ROOT || process.cwd(), file = process.argv[2], what = process.argv[3] || 'now';
const T = process.env.E2E_DIR || '/tmp/bench-canvas';
rmSync(T, { recursive: true, force: true });
for (const d of ['share', 'dwg', 'shots']) mkdirSync(join(T, d), { recursive: true });
copyFileSync(file, join(T, 'dwg', 'A-101 Bench.pdf'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await electron.launch({ executablePath: join(root, 'node_modules/electron/dist/electron'), args: [root, '--no-sandbox', '--profile=bench', '--as=Sample Admin', `--data=${join(T, 'share')}`],
  env: { ...process.env, HOME: join(T, 'home'), LOCALAPPDATA: join(T, 'localappdata'), GT_NO_RELAUNCH: '1', GT_UPDATE_FEED: 'http://127.0.0.1:9/feed' } });
try {
  const page = await app.firstWindow();
  page.setDefaultTimeout(180000);
  await page.setViewportSize({ width: 1600, height: 940 });
  await page.waitForSelector('text=Set up accounts', { timeout: 60000 });
  await page.evaluate(() => localStorage.setItem('qto.e2e', '1'));
  for (const [k, v] of [['full name', 'Sample Admin'], ['Username', 'sample.admin'], ['Password (at least', 'sample-pass-2026'], ['Password again', 'sample-pass-2026']]) await page.fill(`.lfield:has-text("${k}") input`, v);
  await page.click('button:has-text("Create administrator account")');
  await page.waitForSelector('text=No take-off projects yet');
  await page.click('button:has-text("New take-off")');
  await page.fill('.modal input.input', 'Bench');
  await page.click('button:has-text("Create take-off")');
  await page.waitForSelector('.qto');
  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: p }); }, [join(T, 'dwg')]);
  await page.click('.qto-empty button:has-text("Add a folder of drawings")');
  await page.waitForSelector('.modal:has-text("Bring in drawings")');
  await page.click('.modal .imp-foot button.primary');
  await page.click('.drow:has-text("A-101")');
  await page.waitForSelector('.sheetcanvas canvas');
  await page.waitForSelector('[data-sheetwait]', { state: 'detached' });
  await page.waitForFunction(() => !!globalThis.__qtoG2);
  if (process.env.WHAT) await page.evaluate((w) => { const f = { people: null, what: new Set(w), only: null, heads: [] }, seen = new WeakMap(); globalThis.__qtoF = (m) => { let x = seen.get(m); if (!x) seen.set(m, (x = { model: m, dwg: m.drawings[0].id, pg: 0, f })); return x; }; }, process.env.WHAT.split(','));
  await page.evaluate(() => {
    const m = globalThis.__qtoG2.model(), d = m.drawings[0].id, pg = m.pages.get(d + '.0') ?? {}, W = pg.w || 2300, H = pg.h || 1600;
    const ops = [['pg:' + d + '.0', 'sc', 0.0353]], J = JSON.stringify, c = 20, r = 15, w = W * 0.9 / c, h = H * 0.9 / r;
    const sh = (id, ti, k, p, sg) => { ops.push([id, 'ti', ti], [id, 'dwg', d], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p)], [id, 'by', 'sample.admin']); if (sg) ops.push([id, 'sg', J(sg)]); };
    for (let i = 0; i < c * r; i++) {
      const x = W * 0.05 + (i % c) * w, y = H * 0.05 + Math.floor(i / c) * h, b = [x + 3, y + 3, x + w - 3, y + 3, x + w - 3, y + h - 3, x + 3, y + h - 3];
      ops.push(['ti:r' + i, 'kind', 'room'], ['ti:r' + i, 'name', 'Room ' + (i + 1)], ['ti:r' + i, 'rmh', 3], ['ti:r' + i, 'fc', 'FT-01'], ['ti:r' + i, 'wc', 'PT-01'], ['ti:r' + i, 'kc', 'SK-01'], ['ti:r' + i, 'cc', 'PT-05']);
      sh('sh:r' + i, 'ti:r' + i, 'poly', b, ['~g', null, '~g', null]);
      ops.push(['ti:c' + i, 'kind', 'area'], ['ti:c' + i, 'name', 'Ceiling'], ['ti:c' + i, 'rm', 'ti:r' + i], ['ti:c' + i, 'rk', 'add'], ['ti:c' + i, 'rcat', 'ceiling'], ['ti:c' + i, 'fcode', 'GB-01'], ['ti:c' + i, 'lv', 2.6]);
      sh('sh:c' + i, 'ti:c' + i, 'poly', [x + 3, y + 3, x + w / 2, y + 3, x + w / 2, y + h - 3, x + 3, y + h - 3]);
    }
    globalThis.__qtoG2.commit(ops, 'bench');
  });
  await sleep(2500);
  const box = await page.locator('.sheetcanvas canvas').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy); await page.keyboard.press('Home'); await sleep(1500);
  // TILES=600x600: every room's floor counted in pieces (v0.26)
  if (process.env.TILES) { await page.evaluate((t) => { const g = globalThis.__qtoG2; g.commit(g.model().fin.rooms.flatMap((r) => [[r.id, 'tl', true], [r.id, 'tls', t[0]], [r.id, 'tlj', 2], ...(t[1] ? [[r.id, 'tlg', t[1]]] : [])]), 'tiles'); }, [process.env.TILES, Number(process.env.STAGGER || 0)]); await sleep(1500); }
  const run = async (f) => { await page.evaluate(() => globalThis.__qtoPaint.reset()); await f(); await sleep(60); return page.evaluate(() => { const p = globalThis.__qtoPaint; return { frames: p.frames, frame: +(p.frameMs / Math.max(1, p.frames)).toFixed(2), max: +p.frameMax.toFixed(1), scenes: p.scenes, scene: +(p.sceneMs / Math.max(1, p.scenes)).toFixed(2) }; }); };
  const pan = async () => { await page.mouse.move(cx, cy); await page.mouse.down({ button: 'middle' }); for (let i = 0; i < 60; i++) { await page.mouse.move(cx + 100 * Math.sin(i / 8), cy + 60 * Math.cos(i / 8)); await sleep(12); } await page.mouse.up({ button: 'middle' }); };
  const out = { what };
  await pan();
  out.panAll = await run(pan);
  out.point = await run(async () => { for (let i = 0; i < 60; i++) { await page.mouse.move(cx + 300 * Math.sin(i / 8), cy + 200 * Math.cos(i / 8)); await sleep(12); } });
  await page.mouse.move(cx, cy);
  out.zoom = await run(async () => { for (let i = 0; i < 24; i++) { await page.mouse.wheel(0, i < 12 ? -120 : 120); await sleep(25); } });
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -200); await sleep(40); }
  await sleep(1500);
  out.panIn = await run(pan);
  await page.screenshot({ path: join(T, 'shots', what + '.png') });
  console.log(JSON.stringify(out));
} finally { await app.close().catch(() => {}); }
