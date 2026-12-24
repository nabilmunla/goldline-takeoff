// 0.24.0 main process (task 1E3): defaults.json written by hand (B6-1), a share that never answers
// (B6-2), the clipboard's answer (C8-1), sheets drawn again after lock / sleep / GPU reset, what a
// frozen window was running, no spelling dictionary fetched. The real electron/main.cjs and
// preload.cjs, with a stand-in for Electron.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tmp = () => mkdtempSync(join(tmpdir(), 'gt-r024-main-'));

function loadWith(electron: any, path: string) {
  const M = Module as any;
  const was = M._load;
  M._load = function (req: string, ...rest: unknown[]) { return req === 'electron' ? electron : was.call(this, req, ...rest); };
  const p = require.resolve(path);
  delete require.cache[p];
  const back = () => { M._load = was; };
  try { require(p); } catch (e) { back(); throw e; }
  return back;
}

/** main.cjs started on this "PC": its handlers, its window and what Electron was told */
async function start(opts: { defaults?: string; writeText?: (t: string) => void } = {}) {
  const dir = tmp(), userData = join(dir, 'userData'), installed = join(dir, 'installed');
  mkdirSync(userData, { recursive: true });
  mkdirSync(installed, { recursive: true });
  if (opts.defaults !== undefined) writeFileSync(join(installed, 'defaults.json'), opts.defaults);
  // nothing of this PC's own app data is read or written
  process.env.LOCALAPPDATA = join(dir, 'local');
  (global as any).__gtBoot = { builtinDir: installed, notAStart() {}, started() {}, failed: () => '' };

  const handlers = new Map<string, any>(), listeners = new Map<string, any>();
  const sent: unknown[][] = [], opened: string[] = [];
  const session: any = { dictionaryUrl: null, headerHook: null };
  session.setSpellCheckerDictionaryDownloadURL = (u: string) => { session.dictionaryUrl = u; };
  session.webRequest = { onHeadersReceived: (filter: unknown, f: unknown) => { session.headerHook = { filter, f }; } };
  const frame: any = { collectJavaScriptCallStack: async () => '' };
  const web = Object.assign(new EventEmitter(), { send: (...a: unknown[]) => sent.push(a), setWindowOpenHandler() {}, openDevTools() {}, mainFrame: frame });
  const win = Object.assign(new EventEmitter(), { webContents: web, isDestroyed: () => false, loadFile: async () => {}, maximize() {}, show() {}, getNormalBounds: () => ({}), isMaximized: () => false });
  const app = Object.assign(new EventEmitter(), {
    getPath: (k: string) => (k === 'userData' ? userData : join(dir, k)),
    setPath: () => {}, requestSingleInstanceLock: () => true, releaseSingleInstanceLock: () => {},
    whenReady: () => Promise.resolve(), quit: () => {}, exit: () => {}, relaunch: () => {},
    setAppUserModelId: () => {}, isPackaged: false, getAppMetrics: () => [],
  });
  const powerMonitor = new EventEmitter();
  const electron = {
    app, powerMonitor, session: { defaultSession: session },
    BrowserWindow: Object.assign(function () { return win; }, { getAllWindows: () => [win] }),
    ipcMain: { handle: (n: string, f: any) => handlers.set(n, f), on: (n: string, f: any) => listeners.set(n, f) },
    dialog: {}, Menu: { setApplicationMenu() {} },
    shell: { openPath: async (p: string) => { opened.push(p); return ''; }, openExternal: async () => {} },
    clipboard: { writeText: opts.writeText ?? (() => {}) },
    net: {},
  };
  const back = loadWith(electron, '../electron/main.cjs');
  await sleep(0); // createWindow (whenReady)
  back();
  const log = () => { const f = join(userData, 'logs', 'app.log'); return existsSync(f) ? readFileSync(f, 'utf8') : ''; };
  return { dir, userData, app, powerMonitor, session, win, web, frame, sent, opened, log, listeners, invoke: (n: string, ...a: unknown[]) => Promise.resolve(handlers.get(n)({ sender: web }, ...a)) };
}

// ---- B6-1
const rootFrom = async (defaults: string) => {
  // (no drive or server is looked at: the folder is "not there", and what was understood shows in the log line)
  const m = await start({ defaults });
  const info = await m.invoke('app:info');
  assert.equal(info.dataRoot, null);
  return { line: /defaults\.json: (.*) not reachable now/.exec(m.log())?.[1] ?? null, log: m.log() };
};

const nothingThere = (t: any) => t.mock.method(fs.promises, 'stat', async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); });

test('B6-1: single backslashes in defaults.json are taken as meant', async (t) => {
  nothingThere(t);
  const BS = '\\';
  const paths = [
    `${BS}${BS}srv${BS}Tenders${BS}Goldline`, // a UNC path: was not readable at all
    `S:${BS}tenders${BS}new${BS}bids`, // \t \n \b are letters of a path, not a tab and a line break
    `${BS}${BS}nas${BS}files${BS}run`,
    `S:${BS}users${BS}Takeoff`,
    `S:${BS}Tenders${BS}`, // ends in a backslash
  ];
  for (const p of paths) assert.equal((await rootFrom(`{"dataRoot": "${p}"}`)).line, p, p);
  assert.equal((await rootFrom(`\ufeff{ "note": "say ${BS}"hi${BS}"", "dataRoot": "S:${BS}tenders" }`)).line, `S:${BS}tenders`);
});

test('B6-1: correct JSON reads as before; a broken file is named in the log', async (t) => {
  nothingThere(t);
  for (const p of ['S:\\tenders\\new', '\\\\srv\\bids']) assert.equal((await rootFrom(JSON.stringify({ dataRoot: p, note: 'a\nb' }))).line, p, p);
  assert.match((await rootFrom('{"dataRoot": ')).log, /not readable/);
});

// ---- B6-2
test('B6-2: opening a drawing on a share that never answers does not stop the app', { timeout: 20000 }, async (t) => {
  const m = await start();
  const dead = join(m.dir, 'dead-share');
  const realStat = fs.promises.stat, realSync = fs.statSync;
  let asked = 0;
  t.mock.method(fs.promises, 'stat', (p: any, ...a: any[]) => (String(p).startsWith(dead) ? (asked++, new Promise(() => {})) : (realStat as any)(p, ...a)));
  // a synchronous look at that share holds the whole process until Windows gives up: here it is said at once
  t.mock.method(fs, 'statSync', (p: any, ...a: any[]) => { assert.ok(!String(p).startsWith(dead), 'stat of a shared path must not be synchronous'); return (realSync as any)(p, ...a); });
  let done: unknown;
  void m.invoke('shell:openPath', join(dead, 'A-101.pdf')).then((r) => { done = r; });
  await sleep(100);
  assert.equal(done, undefined, 'still waiting for the share');
  assert.equal(asked, 1);
  assert.ok((await m.invoke('app:info')).version, 'the app goes on answering');
});

test('B6-2: on a share that answers, opening is as before', async () => {
  const m = await start();
  const pdf = join(m.dir, 'A-101.pdf'), exe = join(m.dir, 'run.exe');
  writeFileSync(pdf, '%PDF'); writeFileSync(exe, 'MZ');
  assert.equal(await m.invoke('shell:openPath', pdf), '');
  assert.equal(await m.invoke('shell:openPath', m.dir), '');
  assert.equal(await m.invoke('shell:openPath', join(m.dir, 'gone.pdf')), 'not found');
  assert.equal(await m.invoke('shell:openPath', exe), 'This kind of file is not opened from Goldline Takeoff.');
  assert.equal(await m.invoke('shell:openPath', ''), 'not allowed');
  assert.deepEqual(m.opened, [pdf, m.dir]);
});

// ---- C8-1
/** the preload's gt.clipboard against this main process */
async function bridge(writeText: (t: string) => void) {
  const m = await start({ writeText });
  let gt: any;
  const ipcRenderer = Object.assign(new EventEmitter(), {
    send: (n: string, ...a: unknown[]) => m.listeners.get(n)?.({}, ...a),
    sendSync: (n: string, ...a: unknown[]) => { const e: any = {}; m.listeners.get(n)?.(e, ...a); return e.returnValue; },
    invoke: (n: string, ...a: unknown[]) => m.invoke(n, ...a),
  });
  loadWith({ ipcRenderer, contextBridge: { exposeInMainWorld: (_k: string, v: unknown) => { gt = v; } } }, '../electron/preload.cjs')();
  return { m, gt, ipcRenderer };
}

test('C8-1: the clipboard bridge says false when the copy failed', async () => {
  const got: string[] = [];
  const ok = await bridge((t) => { got.push(t); });
  assert.equal(ok.gt.clipboard('12.5'), true);
  assert.deepEqual(got, ['12.5']);
  const bad = await bridge(() => { throw new Error('clipboard held by another program'); });
  assert.equal(bad.gt.clipboard('12.5'), false);
  assert.match(bad.m.log(), /clipboard: clipboard held/);
});

// ---- port 3
test('lock / sleep / GPU reset: the window is told to draw its sheets again, once', async (t) => {
  const { m, gt, ipcRenderer } = await bridge(() => {});
  const got: string[] = [];
  const off = gt.onRedraw((why: string) => got.push(why));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const redraws = () => m.sent.filter((s) => s[0] === 'app:redraw');
  m.powerMonitor.emit('resume');
  m.powerMonitor.emit('unlock-screen');
  assert.equal(redraws().length, 0, 'not before the screen is back');
  t.mock.timers.tick(1200);
  assert.deepEqual(redraws(), [['app:redraw', 'unlock-screen']]);
  m.app.emit('child-process-gone', {}, { type: 'Utility', reason: 'crashed' }); // a PDF engine: nothing to redraw
  m.app.emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed' });
  t.mock.timers.tick(1200);
  assert.deepEqual(redraws()[1], ['app:redraw', 'graphics process crashed']);
  assert.equal(redraws().length, 2);
  ipcRenderer.emit('app:redraw', {}, 'resume');
  off();
  ipcRenderer.emit('app:redraw', {}, 'resume');
  assert.deepEqual(got, ['resume']);
});

// ---- port 15
test('a frozen window: what it was running goes into the log, without names or places', async () => {
  const m = await start();
  const user = require('node:os').userInfo().username;
  let calls = 0;
  m.frame.collectJavaScriptCallStack = async () => { calls++; return `\n    at Zr (file:///C:/Users/${user}/AppData/Local/Goldline%20Takeoff/app/0.24.0/dist/assets/index-Ab1.js:40:2211)\n    at draw (file:///S:/Tenders (2027)/Tower/dist/assets/index-Ab1.js:7:11)`; };
  m.win.emit('unresponsive');
  m.win.emit('unresponsive');
  await sleep(20);
  assert.equal(calls, 1, 'asked once per hang');
  assert.match(m.log(), /window not responding - it was running:\n {4}at Zr \(index-Ab1\.js:40:2211\)\n {4}at draw \(index-Ab1\.js:7:11\)/);
  assert.ok(!m.log().includes('Tenders') && !m.log().includes('AppData'));
  m.win.emit('responsive');
  assert.match(m.log(), /window responding again/);
  // the page may hand out its call stack: the header, on the app's own page only
  const { filter, f } = m.session.headerHook;
  assert.deepEqual(filter, { urls: ['file://*/*'] });
  const headers = (url: string) => { let r: any; f({ url, responseHeaders: { A: ['1'] } }, (x: any) => { r = x; }); return r; };
  assert.deepEqual(headers('file:///C:/app/dist/index.html').responseHeaders, { A: ['1'], 'Document-Policy': ['include-js-call-stacks-in-crash-reports'] });
  assert.deepEqual(headers('file:///C:/app/dist/assets/index.js'), {});
});

test('a frozen window that runs no JavaScript: said so after 3 s', async (t) => {
  const m = await start();
  m.frame.collectJavaScriptCallStack = () => new Promise(() => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  m.win.emit('unresponsive');
  t.mock.timers.tick(3000);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.match(m.log(), /no JavaScript running \(or no answer in 3 s\)/);
});

// ---- port 16
test('no spelling dictionary is fetched from the internet', async () => {
  const m = await start();
  assert.equal(m.session.dictionaryUrl, 'file:///nowhere/');
});
