// 0.24.0: the start every window test of lane V needs: an own share, an administrator, one take-off with drawings brought in.
//   const t = await start('open', { files: { 'A-101 Ground floor.pdf': 'snap-shapes.pdf' } });
// APP_ROOT: another build to run the same test on (the one before the change must fail).
import { _electron as electron } from 'playwright';
import { mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const root = process.env.APP_ROOT || process.cwd();
export const fx = (f) => join(process.cwd(), 'tests/fixtures', f);
/** the drawing of the tests, `v`: the same sheet in another file (other bytes, so another version or another drawing) */
export const sheet = (v = '') => Buffer.concat([readFileSync(fx('snap-shapes.pdf')), Buffer.from(v ? '\n% ' + v + '\n' : '')]);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
export const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) { fails++; process.exitCode = 1; } return cond; };
export const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return true; await sleep(100); } return false; };

export async function start(name, { files, size = [1600, 940], as = 'Sample Admin' }) {
  const T = process.env.E2E_DIR || '/tmp/e2e-r024-' + name;
  const share = join(T, 'share'), dwg = join(T, 'dwg'), shots = join(T, 'shots');
  rmSync(T, { recursive: true, force: true });
  for (const d of [share, dwg, shots]) mkdirSync(d, { recursive: true });
  for (const [to, from] of Object.entries(files)) writeFileSync(join(dwg, to), typeof from === 'string' ? readFileSync(from.includes('/') ? from : fx(from)) : from);
  const errors = [];
  const launch = async (profile = 'r024' + name, who = as) => {
    const app = await electron.launch({
      executablePath: join(root, 'node_modules/electron/dist/electron'),
      args: [root, '--no-sandbox', '--profile=' + profile, '--as=' + who, `--data=${share}`],
      env: { ...process.env, HOME: join(T, 'home'), LOCALAPPDATA: join(T, 'localappdata'), GT_NO_RELAUNCH: '1', GT_UPDATE_FEED: process.env.GT_FEED || 'http://127.0.0.1:9/feed' },
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(20000);
    await page.setViewportSize({ width: size[0], height: size[1] });
    page.on('pageerror', (e) => { errors.push(e.message); console.log('pageerror:', e.message); });
    return { app, page };
  };
  const t = { T, share, dwg, shots, errors, launch, ...(await launch()) };
  const { app, page } = t;
  await page.waitForSelector('text=Set up accounts', { timeout: 60000 });
  await page.evaluate(() => localStorage.setItem('qto.e2e', '1'));
  await page.fill('.lfield:has-text("full name") input', as);
  await page.fill('.lfield:has-text("Username") input', 'sample.admin');
  await page.fill('.lfield:has-text("Password (at least") input', 'sample-pass-2026');
  await page.fill('.lfield:has-text("Password again") input', 'sample-pass-2026');
  await page.click('button:has-text("Create administrator account")');
  await page.waitForSelector('text=No take-off projects yet');
  await page.click('button:has-text("New take-off")');
  await page.fill('.modal input.input', 'Sample Building');
  await page.click('button:has-text("Create take-off")');
  await page.waitForSelector('.qto');
  t.bringIn = async () => {
    await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: p }); }, [dwg]);
    await page.click('.qto-empty button:has-text("Add a folder of drawings")');
    await page.waitForSelector('.modal:has-text("Bring in drawings")');
    await page.click('.modal .imp-foot button.primary');
    await page.waitForSelector('.drow');
    await page.waitForFunction(() => !!globalThis.__qtoG2);
  };
  t.open = async (sheet) => { await page.click(`.drow:has-text("${sheet}")`); await page.waitForSelector(`.qto-sheetbar .sh-title:has-text("${sheet}")`); await page.waitForSelector('.qto-center.live .sheetcanvas canvas'); await sleep(400); };
  /** a point of the sheet on the screen, by parts of the drawing area */
  t.at = async (x, y) => { const b = await page.locator('.qto-center.live .sheetcanvas canvas').first().boundingBox(); return [b.x + b.width * x, b.y + b.height * y]; };
  t.click = async (x, y, o) => { const [a, b] = await t.at(x, y); await page.mouse.click(a, b, o); await sleep(120); };
  t.commit = (ops, label) => page.evaluate(([o, l]) => { globalThis.__qtoG2.commit(o, l); }, [ops, label]);
  t.model = (fn, arg) => page.evaluate(([f, a]) => new Function('m', 'a', 'return (' + f + ')(m, a)')(globalThis.__qtoG2.model(), a), [fn.toString(), arg]);
  t.shot = (n, p = page) => p.screenshot({ path: join(shots, n + '.png') });
  t.toast = async () => page.evaluate(() => document.querySelector('.toasts')?.textContent ?? '');
  /** (from the start screen) another person: his setup code */
  t.person = async (name, role = 'qs') => {
    await page.click('.umenu-btn'); await page.click('.umenu-pop button:has-text("People and access")');
    await page.fill('.addbar input[placeholder="Full name"]', name); await page.selectOption('.addbar select', role);
    await page.click('.addbar button:has-text("Add person")'); await page.waitForSelector('.codecard .code');
    const code = (await page.textContent('.codecard .code')).trim();
    await page.click('.codecard button:has-text("Done")');
    return code;
  };
  /** the window closed and opened again as someone else, signing in for the first time */
  t.as = async (name, username, code) => {
    await t.app.close(); await sleep(800);
    Object.assign(t, await launch('r024' + username, name));
    const p = t.page;
    await p.waitForSelector('text=Sign in', { timeout: 30000 });
    await p.evaluate(() => localStorage.setItem('qto.e2e', '1'));
    await p.fill('.lfield:has-text("Username") input', username); await p.click('.login-card button:has-text("Sign in")');
    await p.fill('.lfield:has-text("Setup code") input', code);
    await p.fill('.lfield:has-text("New password") input', 'sample-pass-2026'); await p.fill('.lfield:has-text("Password again") input', 'sample-pass-2026');
    await p.click('button:has-text("Set password and sign in")');
    await p.waitForSelector('.register', { timeout: 30000 });
    return p;
  };
  t.end = async () => {
    check(!errors.length, 'no page errors ' + errors.join(' | '));
    await t.app.close().catch(() => {});
    console.log(fails ? fails + ' FAILED' : 'all passed');
    if (fails) process.exitCode = 1;
  };
  t.fail = async (e) => { console.log('FAIL stopped: ' + (e?.stack ?? e)); fails++; process.exitCode = 1; await t.shot('stopped').catch(() => {}); };
  return t;
}
/** run a test body and always close the window */
export async function run(name, opts, body) {
  const t = await start(name, opts);
  try { await body(t); } catch (e) { await t.fail(e); }
  await t.end();
}
