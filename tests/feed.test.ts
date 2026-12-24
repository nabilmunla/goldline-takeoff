// Updates from the web (electron/feed.cjs): GitHub releases, or a local feed in the tests only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { execFileSync, fork, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
const require = createRequire(import.meta.url);
const feed = require('../electron/feed.cjs');

test('a GitHub repository: the newest release, each package from its own version', () => {
  const r = 'https://github.com/someone/goldline-takeoff';
  for (const v of [r, r + '/', r + '.git']) assert.deepEqual(feed.github(v), { owner: 'someone', repo: 'goldline-takeoff' });
  assert.equal(feed.latestUrl(r), r + '/releases/latest/download/latest.json');
  assert.equal(feed.fileUrl(r, '1.2.3', 'app-v1.2.3.zip'), r + '/releases/download/v1.2.3/app-v1.2.3.zip');
  assert.equal(feed.fileUrl(r, '1.2.3', 'Goldline Takeoff Setup 1.2.3.exe'), r + '/releases/download/v1.2.3/Goldline%20Takeoff%20Setup%201.2.3.exe');
  // (a file name can't reach outside the release)
  assert.equal(feed.fileUrl(r, '1.2.3', '../../x/evil.zip'), r + '/releases/download/v1.2.3/evil.zip');
  assert.equal(feed.fileUrl(r, '1.2.3', '..\\..\\evil.zip'), r + '/releases/download/v1.2.3/evil.zip');
  assert.equal(feed.releasePage(r, '1.2.3'), r + '/releases/tag/v1.2.3');
  assert.equal(feed.releasePage(r, ''), r + '/releases/latest');
  for (const bad of ['https://github.com/someone', 'http://github.com/a/b', 'https://github.com.evil.io/a/b', 'https://github.com/a/b/c', '\\\\server\\share\\_releases']) assert.equal(feed.github(bad), null, bad);
});

test('any other web address (the tests\' local feed): files side by side', () => {
  const w = 'http://127.0.0.1:8080/feed';
  assert.ok(feed.isWeb(w) && feed.isWeb('HTTPS://x.y/') && !feed.isWeb('\\\\server\\share\\_releases') && !feed.isWeb('C:\\updates') && !feed.isWeb(''));
  assert.equal(feed.latestUrl(w + '/'), w + '/latest.json');
  assert.equal(feed.fileUrl(w, '1.0.0', 'app-v1.0.0.zip'), w + '/app-v1.0.0.zip');
  assert.equal(feed.releasePage(w, '1.0.0'), w);
});

test('where a copy looks: package.json "updateFeed"; GT_UPDATE_FEED only outside the packaged app', () => {
  const pkg = { updateFeed: 'https://github.com/nabilmunla/goldline-takeoff' };
  const env = { GT_UPDATE_FEED: 'http://127.0.0.1:9/feed' };
  assert.equal(feed.source(pkg, true, env), pkg.updateFeed, 'the packaged app ignores the variable');
  assert.equal(feed.source(pkg, false, env), env.GT_UPDATE_FEED, 'tests and development may point elsewhere');
  assert.equal(feed.source(pkg, false, { GT_UPDATE_FEED: '\\\\server\\share' }), pkg.updateFeed, 'never a folder');
  assert.equal(feed.source({ updateFeed: 'http://evil.example/feed' }, true, {}), feed.FEED, 'package.json names a GitHub repository or nothing');
  assert.equal(feed.source({}, true, {}), feed.FEED);
});

test("every copy reads Goldline Takeoff's own GitHub releases", () => {
  assert.equal(feed.FEED, 'https://github.com/nabilmunla/goldline-takeoff');
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.updateFeed, feed.FEED);
  assert.equal(feed.latestUrl(feed.FEED), 'https://github.com/nabilmunla/goldline-takeoff/releases/latest/download/latest.json');
});

// ================================================================ the notes of skipped versions (0.24.0, port 14)
// A release made by the real tool, signed with a key made for this test (the trees below hold copies of
// electron/ whose PUBLIC_KEY is that key's other half - nothing else in them is changed), read over the
// web by the real updater and its real worker process.
const tmp = () => mkdtempSync(join(tmpdir(), 'gt-feed-'));
const KEY_BLOCK = /-----BEGIN PUBLIC KEY-----[\s\S]*?-----END PUBLIC KEY-----\n?/;

/** a key pair from the tool that makes them; the tool says where its public half goes */
function throwawayKey() {
  const file = join(tmp(), 'throwaway.pem');
  const said = execFileSync(process.execPath, ['tools/release-key.cjs', file], { encoding: 'utf8' });
  return { file, said, pub: said.match(KEY_BLOCK)![0] };
}

/** electron/ of this version, or of an earlier one (its tag; null: not in this clone), trusting `pub` */
function electronOf(tag: string | null, pub: string): string | null {
  const root = tmp();
  mkdirSync(join(root, 'electron'));
  if (!tag) for (const f of readdirSync('electron')) cpSync(join('electron', f), join(root, 'electron', f));
  else {
    const git = (...a: string[]) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 });
    const ls = git('ls-tree', '--name-only', tag, 'electron/');
    if (ls.status !== 0 || !ls.stdout.trim()) return null;
    for (const f of ls.stdout.trim().split('\n')) writeFileSync(join(root, f), git('show', tag + ':' + f).stdout);
  }
  const sig = join(root, 'electron', 'updsig.cjs');
  const was = readFileSync(sig, 'utf8');
  assert.match(was, KEY_BLOCK);
  writeFileSync(sig, was.replace(KEY_BLOCK, () => pub));
  return root;
}

const RT = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version as string;

/** the release tool in a tree of its own: package.json at `version`, a small stand-in for the build */
function release(key: ReturnType<typeof throwawayKey>, version: string, notes: Record<string, unknown>, args: string[] = []) {
  const root = electronOf(null, key.pub)!;
  cpSync('tools', join(root, 'tools'), { recursive: true });
  writeFileSync(join(root, 'tools', 'release-notes.json'), JSON.stringify(notes));
  writeFileSync(join(root, 'package.json'), JSON.stringify({ ...JSON.parse(readFileSync('package.json', 'utf8')), version }));
  mkdirSync(join(root, 'dist'));
  writeFileSync(join(root, 'dist', 'index.html'), '<!doctype html><title>Goldline Takeoff</title>');
  cpSync('node_modules/fflate', join(root, 'node_modules', 'fflate'), { recursive: true });
  mkdirSync(join(root, 'node_modules', 'electron'));
  writeFileSync(join(root, 'node_modules', 'electron', 'package.json'), JSON.stringify({ version: RT }));
  const out = join(root, 'out');
  const r = spawnSync(process.execPath, [join(root, 'tools', 'release-github.cjs'), out, '--key', key.file, ...args], { encoding: 'utf8' });
  return { out, status: r.status, said: r.stdout + r.stderr };
}

/** the updater of a copy at `version`, looking at `feedUrl` */
function copyAt(root: string, version: string, feedUrl: string, store = join(root, 'store')) {
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'goldline-takeoff', version, updateFeed: feed.FEED }));
  // Electron's background process, by Node's: the same worker file, told apart only by its message port
  const shim = join(root, 'port.cjs');
  writeFileSync(shim, 'process.parentPort = { postMessage: (m) => process.send(m) };');
  const electron = {
    app: { isPackaged: false, getPath: () => root }, powerMonitor: { on() {} },
    utilityProcess: { fork: (file: string, args: string[]) => fork(file, args, { execArgv: ['-r', shim], stdio: 'ignore' }) },
  };
  const M = Module as any;
  const load = M._load;
  const env = { feed: process.env.GT_UPDATE_FEED, store: process.env.GT_APP_STORE };
  Object.assign(process.env, { GT_UPDATE_FEED: feedUrl, GT_APP_STORE: store });
  Object.defineProperty(process.versions, 'electron', { value: RT, configurable: true });
  M._load = function (req: string, ...rest: unknown[]) { return req === 'electron' ? electron : load.call(this, req, ...rest); };
  let settings: any = {};
  let up: any;
  try {
    up = require(join(root, 'electron', 'updater.cjs')).create({ version, readSettings: () => settings, writeSettings: (s: any) => { settings = s; }, log: () => {}, send: () => {} });
  } finally { M._load = load; delete (process.versions as any).electron; }
  return { up, settings: () => settings, done: () => { up.stop?.(); for (const [k, v] of [['GT_UPDATE_FEED', env.feed], ['GT_APP_STORE', env.store]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
}

async function served<T>(dir: string, fn: (url: string) => Promise<T>): Promise<T> {
  const s = createServer((q, r) => { const f = join(dir, decodeURIComponent(q.url!.split('/').pop()!)); if (!existsSync(f)) { r.writeHead(404); r.end(); } else r.end(readFileSync(f)); });
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  try { return await fn(`http://127.0.0.1:${(s.address() as AddressInfo).port}/feed`); } finally { s.closeAllConnections(); s.close(); }
}

const NOTES = {
  '0.24.0': ['Scale typed by hand', 'Updates come from GitHub, signed.'],
  '0.23.2': ['50 fixes', 'Updates come from GitHub, signed.'],
  '0.23.1': ['Bound sets keep their titles'],
  '0.23.0': ['The first public release'],
};

test('a copy that skipped versions shows the notes of each: from 0.23.0, those of three', { timeout: 60000 }, async () => {
  const key = throwawayKey();
  const r = release(key, '0.24.0', NOTES);
  assert.equal(r.status, 0, r.said);
  await served(r.out, async (url) => {
    for (const [at, want] of [
      ['0.23.0', ['Scale typed by hand', 'Updates come from GitHub, signed.', '50 fixes', 'Bound sets keep their titles']],
      ['0.23.1', ['Scale typed by hand', 'Updates come from GitHub, signed.', '50 fixes']],
      ['0.23.2', NOTES['0.24.0']],
    ] as const) {
      const c = copyAt(electronOf(null, key.pub)!, at, url);
      try {
        const s = await c.up.check(true);
        assert.deepEqual([s.state, s.available, s.err], ['available', '0.24.0', ''], at);
        assert.deepEqual(s.notes, want, 'newest first, a line repeated once: from ' + at);
      } finally { c.done(); }
    }
  });
});

test('0.23.2 as it was released reads, verifies and installs the new latest.json', { timeout: 60000 }, async (t) => {
  const key = throwawayKey();
  const old = electronOf('v0.23.2', key.pub);
  if (!old) return t.skip('no v0.23.2 tag in this clone');
  assert.doesNotMatch(readFileSync(join(old, 'electron', 'updater.cjs'), 'utf8'), /history/, 'the old code');
  const r = release(key, '0.24.0', NOTES);
  assert.equal(r.status, 0, r.said);
  await served(r.out, async (url) => {
    const c = copyAt(old, '0.23.2', url);
    try {
      let s = await c.up.check(true);
      assert.deepEqual([s.state, s.available, s.err, s.notes], ['available', '0.24.0', '', NOTES['0.24.0']]);
      s = await c.up.download();
      assert.deepEqual([c.up.snapshot().state, c.up.snapshot().err], ['ready', '']);
      assert.equal(JSON.parse(readFileSync(join(old, 'store', '0.24.0', 'package.json'), 'utf8')).version, '0.24.0', 'installed beside it');
      // changed after signing: refused, as before
      const f = join(r.out, 'latest.json');
      const j = JSON.parse(readFileSync(f, 'utf8'));
      writeFileSync(f, JSON.stringify({ ...j, signed: j.signed.replace('50 fixes', '51 fixes') }));
    } finally { c.done(); }
    const fresh = copyAt(electronOf('v0.23.2', key.pub)!, '0.23.2', url);
    try { assert.match((await fresh.up.check(true)).err, /signature doesn't match/); } finally { fresh.done(); }
  });
});

test("a history that is missing, odd or endless: the version's own notes, never more than 30 lines", { timeout: 60000 }, async () => {
  const key = throwawayKey();
  const { signLatest } = require('../electron/updsig.cjs');
  const dir = tmp();
  const root = electronOf(null, key.pub)!;
  const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['0.23.' + (i + 3), Array.from({ length: 20 }, (_, k) => `line ${i}.${k}`)]));
  await served(dir, async (url) => {
    const c = copyAt(root, '0.23.2', url);
    try {
      for (const [history, want] of [
        [undefined, ['new']], [null, ['new']], ['x', ['new']], [['a'], ['new']],
        [{ '0.23.3': 'one\ntwo', '0.23.4': { a: 1 }, '0.23.5': null, nonsense: ['no'], '0.25.0': ['not out yet'], '0.24.0': ['not twice'] }, ['new', 'one', 'two']],
        [many, 30],
      ] as const) {
        const j = { product: 'Goldline Takeoff', version: '0.24.0', runtime: RT, notes: ['new'], ...(history === undefined ? {} : { history }), app: { file: 'app-v0.24.0.zip', sha256: 'a'.repeat(64), size: 1 } };
        writeFileSync(join(dir, 'latest.json'), JSON.stringify(signLatest(j, readFileSync(key.file, 'utf8'))));
        // (the process of the look before may take a moment to end)
        let s = await c.up.check(true);
        for (let i = 0; i < 100 && s.err === 'stuck'; i++) { await new Promise((ok) => setTimeout(ok, 50)); s = await c.up.check(true); }
        assert.equal(s.state, 'available', s.err);
        if (typeof want === 'number') assert.equal(s.notes.length, want); else assert.deepEqual(s.notes, want);
      }
    } finally { c.done(); }
  });
});

test('the release tool: the notes file is each version\'s own; what it lacks, or holds wrongly, is said', { timeout: 60000 }, () => {
  const key = throwawayKey();
  const signed = (r: { out: string }) => JSON.parse(JSON.parse(readFileSync(join(r.out, 'latest.json'), 'utf8')).signed);
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`0.23.${i}`, ['v' + i]]));
  const given = release(key, '0.24.0', { ...many, '0.25.0': ['later'] }, ['--notes', '- one\\n- two']);
  assert.equal(given.status, 0, given.said);
  assert.deepEqual(signed(given).notes, ['one', 'two'], '--notes goes before the file');
  assert.deepEqual(Object.keys(signed(given).history), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((i) => '0.23.' + i), 'the last ten before it, never a later one');
  assert.match(given.said, /nothing for 0\.24\.0/);
  const bad = release(key, '0.24.0', { '0.24.0': 'a string' });
  assert.equal(bad.status, 1);
  assert.match(bad.said, /release-notes\.json: "0\.24\.0"/);
  // the file in the source: the versions between the first public release and this one are there
  const real = JSON.parse(readFileSync('tools/release-notes.json', 'utf8'));
  for (const v of ['0.23.1', '0.23.2']) assert.ok(real[v]?.length, v);
});

test('C7-1: the key tool names the file that really holds the public key', () => {
  const { said } = throwawayKey();
  const named = said.match(/PUBLIC_KEY in (electron\/[\w.]+)/)?.[1];
  assert.ok(named, said);
  assert.match(readFileSync(named!, 'utf8'), /const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----/);
  assert.doesNotMatch(said, /updater\.cjs/);
});
