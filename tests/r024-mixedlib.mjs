// 0.24.0, task 4.4: 0.23.2 and this version side by side, two real windows on one shared folder.
//   APP_OLD   the built 0.23.2 (default ~/gt24/base); this version: the folder the test is run from
//   E2E_DIR   where the shared folder, the PCs and the pictures go (default ~/gt24/laneM-out/<name>)
// Each PC reaches the shared folder through a link of its own: taking it away is that PC losing the server, nobody else.
import { _electron as electron } from 'playwright';
import { mkdirSync, rmSync, readFileSync, writeFileSync, symlinkSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { unzipSync, strFromU8 } from 'fflate';

export const NEW = process.cwd(), OLD = process.env.APP_OLD || join(homedir(), 'gt24/base');
export const fx = (f) => join(NEW, 'tests/fixtures', f);
export const sheet = (v = '') => Buffer.concat([readFileSync(fx('snap-shapes.pdf')), Buffer.from(v ? '\n% ' + v + '\n' : '')]);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
export const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) { fails++; process.exitCode = 1; } return !!cond; };
export const note = (...a) => console.log('     ', ...a);
export const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await Promise.resolve().then(f).catch(() => false)) return Date.now() - t + 1; await sleep(150); } return 0; };
export const PASS = 'sample-pass-2026';

/** in the page: every figure of the open take-off, by both versions' own model */
const FIGURES = `(m) => {
  const r = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v), o = {};
  for (const it of m.items) { const q = m.qty.get(it.id) ?? {}; for (const k of ['cnt','len','area','perim','vol','form','kg','warea']) if (q[k]) o[it.name + ' ' + k] = r(q[k]); }
  for (const [id, t] of m.boqQty) o['BOQ ' + (m.boqById.get(id)?.desc ?? id)] = r(t.total);
  for (const [id, q] of m.fin.qty) for (const [k, f] of q.byKey) if (f.qty) o['room ' + (m.fin.roomById.get(id)?.name ?? id) + ' ' + k] = r(f.qty);
  for (const d of m.doors) { const n = m.doorCount.get(d.id); if (n) o['door ' + d.tag] = r(n); }
  return o;
}`;

export async function team(name) {
  const T = process.env.E2E_DIR || join(homedir(), 'gt24/laneM-out', name);
  const real = join(T, 'server', 'Team'), dwg = join(T, 'dwg'), shots = join(T, 'shots');
  rmSync(T, { recursive: true, force: true });
  for (const d of [real, dwg, shots]) mkdirSync(d, { recursive: true });
  const pcs = [], errors = [];
  const t = { T, real, dwg, shots, errors, pcs };
  /** a PC: `v` 'old' (0.23.2) or 'new'; the same `pc` again with another `v` is that PC updated */
  t.pc = async (pc, v, who, by = {}) => {
    const root = by.dir ?? (v === 'old' ? OLD : NEW), at = join(T, 'pc-' + pc), share = join(at, 'Z');
    mkdirSync(at, { recursive: true });
    if (!existsSync(share)) symlinkSync(real, share);
    const app = await electron.launch({
      executablePath: join(NEW, 'node_modules/electron/dist/electron'),
      args: [root, '--no-sandbox', '--profile=' + pc, '--as=' + who, `--data=${share}`],
      env: { ...process.env, HOME: join(at, 'home'), LOCALAPPDATA: join(at, 'localappdata'), GT_NO_RELAUNCH: '1', GT_UPDATE_FEED: 'http://127.0.0.1:9/feed', ...by.env },
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(20000);
    await page.setViewportSize({ width: 1600, height: 940 });
    page.on('pageerror', (e) => { errors.push(`${pc} (${v}): ${e.message}`); console.log('pageerror', pc, v, e.message); });
    const p = { app, page, pc, v, who, at, share, tag: v === 'old' ? '0.23.2' : '0.24.0' };
    p.offline = (on) => { rmSync(share, { force: true }); if (!on) symlinkSync(real, share); };
    p.text = (sel) => page.locator(sel).first().textContent({ timeout: 4000 }).catch(() => '');
    p.shot = (n) => page.screenshot({ path: join(shots, n + '.png') }).catch(() => {});
    p.model = (fn, arg) => page.evaluate(([f, a]) => new Function('m', 'a', 'return (' + f + ')(m, a)')(globalThis.__qtoG2.model(), a), [fn.toString(), arg]);
    p.figures = () => p.model(FIGURES);
    p.commit = (ops, label = 'sample') => page.evaluate(([o, l]) => { globalThis.__qtoG2.commit(o, l); }, [ops, label]);
    p.toasts = () => page.evaluate(() => document.querySelector('.toasts')?.textContent ?? '');
    p.viewOnly = async () => (await page.locator('.ro-badge').count()) > 0;
    p.list = () => page.evaluate(() => (document.querySelector('.qto-items')?.innerText ?? '').split('\n').map((x) => x.trim()).filter(Boolean));
    p.user = who === 'Sample Admin' ? 'sample.admin' : who.toLowerCase().replace(' ', '.');
    p.sheet = async (n) => { await page.click(`.drow:has-text("${n}")`); await page.waitForSelector('.qto-center.live .sheetcanvas canvas', { timeout: 40000 }); await sleep(400); };
    p.editOthers = async () => { await page.click('[data-people-btn]'); await page.check('[data-people-edit] input'); await page.keyboard.press('Escape'); await page.mouse.click(800, 20); await sleep(200); };
    p.status = () => p.text('.statusbar');
    p.close = async () => { await app.close().catch(() => {}); pcs.splice(pcs.indexOf(p), 1); };
    p.files = (list) => app.evaluate(({ dialog }, l) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: l }); }, list);
    p.saveTo = (f) => app.evaluate(({ dialog, shell }, x) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: x }); shell.openPath = async () => ''; }, f);
    /** the take-off's own Excel file: sheet -> rows of cells, as written */
    p.exported = async () => {
      const f = join(at, `export-${Date.now()}.xlsx`);
      await p.saveTo(f);
      if (v === 'old') await page.click('button[title^="Export to Excel: quantities by take-off"]');
      else { await page.click('[data-exportbtn]'); await page.click('[data-export="qty"]'); }
      if (!(await until(() => existsSync(f) && statSync(f).size > 0))) throw new Error('no export written by ' + p.tag);
      await sleep(300);
      return cells(readFileSync(f));
    };
    p.open = async (project) => { await page.click(`.prow:has-text("${project}")`); await page.waitForSelector('.qto', { timeout: 40000 }); await page.waitForFunction(() => !!globalThis.__qtoG2); };
    p.back = async () => { await page.click('.crumb button'); await page.waitForSelector('.register, .empty', { timeout: 20000 }); };
    pcs.push(p);
    return p;
  };
  const e2e = (p) => p.page.evaluate(() => localStorage.setItem('qto.e2e', '1'));
  /** the first PC: accounts, the people, the project with its drawings. people: [[full name, username, role]] */
  t.setUp = async (p, people, files) => {
    const { page } = p;
    await page.waitForSelector('text=Set up accounts', { timeout: 60000 });
    await e2e(p);
    await page.fill('.lfield:has-text("full name") input', p.who);
    await page.fill('.lfield:has-text("Username") input', 'sample.admin');
    await page.fill('.lfield:has-text("Password (at least") input', PASS); await page.fill('.lfield:has-text("Password again") input', PASS);
    await page.click('button:has-text("Create administrator account")');
    await page.waitForSelector('text=No take-off projects yet');
    const codes = {};
    for (const [full, , role] of people) {
      await page.click('.umenu-btn'); await page.click('.umenu-pop button:has-text("People and access")');
      await page.fill('.addbar input[placeholder="Full name"]', full); await page.selectOption('.addbar select', role);
      await page.click('.addbar button:has-text("Add person")'); await page.waitForSelector('.codecard .code');
      codes[full] = (await page.textContent('.codecard .code')).trim();
      await page.click('.codecard button:has-text("Done")');
      await page.keyboard.press('Escape');
      const x = page.locator('.sheet-tabs .stab:has-text("Take-off")'); if (await x.count()) await x.first().click();
      await sleep(300);
    }
    if (files) await t.newProject(p, 'Sample Building', files);
    return codes;
  };
  t.newProject = async (p, name, files) => {
    const { page } = p;
    await page.click('button:has-text("New take-off")');
    await page.fill('.modal input.input', name);
    await page.click('button:has-text("Create take-off")');
    await page.waitForSelector('.qto');
    if (!files) { await page.waitForFunction(() => !!globalThis.__qtoG2); return; }
    for (const [n, b] of Object.entries(files)) writeFileSync(join(dwg, n), b);
    await p.files([dwg]);
    await page.click('.qto-empty button:has-text("Add a folder of drawings")');
    await page.waitForSelector('.modal:has-text("Bring in drawings")');
    await page.click('.modal .imp-foot button.primary');
    await page.waitForSelector('.drow');
    await page.waitForFunction(() => !!globalThis.__qtoG2);
  };
  /** first sign-in with a setup code, or (no code) with the password */
  t.signIn = async (p, username, code) => {
    const { page } = p;
    await page.waitForSelector('text=Sign in', { timeout: 60000 });
    await e2e(p);
    await page.fill('.lfield:has-text("Username") input', username);
    if (code) {
      await page.click('.login-card button:has-text("Sign in")');
      await page.fill('.lfield:has-text("Setup code") input', code);
      await page.fill('.lfield:has-text("New password") input', PASS); await page.fill('.lfield:has-text("Password again") input', PASS);
      await page.click('button:has-text("Set password and sign in")');
    } else {
      await page.fill('.lfield:has-text("Password") input', PASS);
      await page.click('.login-card button:has-text("Sign in")');
    }
    await page.waitForSelector('.register, .empty', { timeout: 30000 });
  };
  /** the project's folder on the server, and what its journals say */
  t.folder = (re = /^Sample-Building/) => { const d = join(real, 'Projects'); const n = readdirSync(d).find((x) => re.test(x)); return n ? join(d, n) : ''; };
  t.journals = (dir = t.folder()) => readdirSync(join(dir, 'journals')).map((n) => readFileSync(join(dir, 'journals', n), 'utf8')).join('');
  t.end = async () => {
    check(!errors.length, 'no page errors ' + errors.join(' | '));
    for (const p of [...pcs]) await p.close();
    console.log(fails ? fails + ' FAILED' : 'all passed');
    process.exit(fails ? 1 : 0);
  };
  return t;
}
/** the cells of an xlsx: { sheet name: [row, ...] }, text and numbers as they are in the file */
export function cells(bytes) {
  const z = unzipSync(new Uint8Array(bytes)), s = (f) => strFromU8(z[f] ?? new Uint8Array());
  const un = (x) => x.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const shared = [...s('xl/sharedStrings.xml').matchAll(/<si>(.*?)<\/si>/gs)].map((m) => un(m[1]));
  const names = [...s('xl/workbook.xml').matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => un(m[1])), out = {};
  names.forEach((n, i) => {
    out[n] = [...s(`xl/worksheets/sheet${i + 1}.xml`).matchAll(/<row [^>]*?(?:\/>|>(.*?)<\/row>)/gs)].map((r) => [...(r[1] ?? '').matchAll(/<c ([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)].map((c) => {
      const v = c[2] ? un((c[2].match(/<v>(.*?)<\/v>/s) ?? c[2].match(/<is>(.*?)<\/is>/s) ?? ['', ''])[1]) : '';
      return /t="s"/.test(c[1]) ? shared[+v] ?? '' : v;
    }));
  });
  return out;
}
/** the first differences between two objects of plain values */
export const unlike = (a, b, max = 6) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).slice(0, max).map((k) => `${k}: ${JSON.stringify(a[k])} / ${JSON.stringify(b[k])}`);
export async function run(name, body) {
  const t = await team(name);
  try { await body(t); } catch (e) { check(false, 'stopped: ' + String(e?.stack ?? e).split('\n').slice(0, 7).join(' / ')); for (const p of t.pcs) await p.shot('stopped-' + p.pc); }
  await t.end();
}
