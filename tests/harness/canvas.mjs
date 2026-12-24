// (for the e2e-r024-canvas*.mjs) builds canvas.tsx and opens it: { app, page, check, sleep, shot, done }
import { _electron as electron } from 'playwright';
import { build } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export async function openCanvas(name) {
  const root = process.cwd();
  const src = resolve(process.env.SRC || join(root, 'src'));
  const T = process.env.E2E_DIR || '/tmp/' + name;
  rmSync(T, { recursive: true, force: true });
  mkdirSync(join(T, 'shots'), { recursive: true });
  const find = (p) => ['', '.ts', '.tsx'].map((e) => p + e).find((x) => existsSync(x));
  await build({
    entryPoints: [join(root, 'tests/harness/canvas.tsx')], bundle: true, outfile: join(T, 'page.js'), format: 'iife', jsx: 'automatic', logLevel: 'error', define: { 'import.meta.url': '""', 'import.meta.env': '{}' },
    loader: { '.woff2': 'dataurl', '.png': 'dataurl', '.svg': 'dataurl', '.wasm': 'file' }, nodePaths: [join(root, 'node_modules')],
    plugins: [{ name: 'src', setup(b) { b.onResolve({ filter: /^#new\// }, (a) => { const p = join(src, 'ui/takeoff', a.path.slice(5)); return existsSync(p) ? { path: p } : { path: a.path, namespace: 'none' }; }); b.onResolve({ filter: /^#src\// }, (a) => ({ path: find(join(src, a.path.slice(5))) })); b.onResolve({ filter: /\?(worker|url)/ }, (a) => ({ path: a.path, namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default class {}' })); } }],
  });
  writeFileSync(join(T, 'page.html'), '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="page.css"><body><div id="root"></div><script src="page.js"></script>');
  const app = await electron.launch({
    executablePath: join(root, 'node_modules/electron/dist/electron'), args: [join(root, 'tests/harness/canvas-main.cjs'), '--no-sandbox'],
    env: { ...process.env, HOME: join(T, 'home'), GT_CANVAS_PAGE: join(T, 'page.html'), GT_CANVAS_DATA: join(T, 'data') },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => { console.log('FAIL pageerror: ' + e.message); process.exitCode = 1; });
  await page.waitForFunction(() => !!globalThis.H && !!document.querySelector('canvas'));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(300);
  let fails = 0;
  return {
    app, page, sleep, T,
    check: (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) { fails++; process.exitCode = 1; } return !!c; },
    shot: (n) => page.screenshot({ path: join(T, 'shots', n + '.png') }),
    /** the pointer to a point of the sheet */
    move: async (x, y) => { const q = await page.evaluate(([a, b]) => H.at(a, b), [x, y]); await page.mouse.move(q[0], q[1]); },
    click: async (x, y) => { const q = await page.evaluate(([a, b]) => H.at(a, b), [x, y]); await page.mouse.click(q[0], q[1], { delay: 10 }); await sleep(60); },
    done: async () => { await app.close().catch(() => {}); console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0); },
  };
}
