// v0.24, review C2: one change stays together in time. A big one goes in several journal lines; whatever the clocks of the PCs say, no
// line of another change sorts between them, so of two changes of the same things one stands whole. Failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ProjectSession } from '../src/engine/session';
import { createProject } from '../src/engine/projects';
import { batchesOf, splitBytes } from '../src/engine/codec';
import { Clock, decodeStamp } from '../src/engine/hlc';
import { Store } from '../src/engine/store';
import type { Batch, Op } from '../src/engine/types';

const nodefs = createRequire(import.meta.url)('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'gt-g3o-'));
const OLD = fileURLToPath(new URL('../../ref-0.23.2/src/engine/', import.meta.url));

test('C2: two big changes at once after a PC whose clock ran five hours ahead: the later one stands whole, on every PC, and as 0.23.2 reads it', async () => {
  const { dir } = await createProject(nodefs, tmp(), 'X', 'Ana', 'PC1', [['ti:t', 'name', 'T']], undefined, 'takeoff');
  const open = async (user: string, off: number) => {
    const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: tmp(), user, account: user.toLowerCase(), host: 'PC-' + user, pollMs: 1e6, fullScanMs: 0, heartbeatMs: 1e6, now: () => Date.now() + off });
    await s.open();
    return s;
  };
  const flush = async (s: ProjectSession) => { for (let i = 0; i < 400 && s.pendingCount; i++) await new Promise((r) => setTimeout(r, 10)); };
  const c = await open('Cem', 5 * 3600e3);
  c.commit([['ti:t', 'name', 'ahead']]);
  await flush(c);
  const a = await open('Ana', 0), b = await open('Badr', 0);
  const big = (who: string): Op[] => Array.from({ length: 6000 }, (_, i): Op => ['r' + i, 'desc', who + ' ' + 'x'.repeat(900)]);
  const last = a.commit(big('Ana'))!;
  b.commit(big('Badr'));
  assert.match(last.s, /\.0000\d$/, 'it went in several lines');
  await flush(a); await flush(b);
  for (const s of [a, b, c]) await s.tick();
  const files = readdirSync(join(dir, 'journals')).map((f) => new Uint8Array(readFileSync(join(dir, 'journals', f))));
  const whose = (s: { get(e: string, f: string): unknown }) => { const n: Record<string, number> = {}; for (let i = 0; i < 6000; i++) { const w = String(s.get('r' + i, 'desc')).split(' ')[0]; n[w] = (n[w] ?? 0) + 1; } return n; };
  const all = [a, b, c].map((s) => whose(s.store));
  if (existsSync(OLD)) {
    const { splitBytes: read } = await import(new URL('../../ref-0.23.2/src/engine/codec.ts', import.meta.url).href), { Store: S } = await import(new URL('../../ref-0.23.2/src/engine/store.ts', import.meta.url).href);
    const s = new S();
    for (const f of files) { const r = read(f); assert.equal(r.bad, 0); for (const x of r.batches) s.apply(x); }
    all.push(whose(s));
  }
  for (const n of all) assert.deepEqual(n, all[0]);
  assert.equal(Object.keys(all[0]).length, 1, 'one of the two, whole: ' + JSON.stringify(all[0]));
  for (const s of [a, b, c]) await s.close();
});

test('C2: 600 made-up days: three PCs, clocks hours wrong, tiny lines, read in any order and by pieces: the latest change of the same things always stands whole', () => {
  let st = 6;
  const rnd = (n: number) => { st = (st + 0x6d2b79f5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; }; // mulberry32
  let torn = 0, cut = 0;
  for (let day = 0; day < 600; day++) {
    let now = 1.7e12;
    const pcs = ['ana@a~1', 'badr@b~2', 'cem@c~3'].map((w) => { const off = [0, 0, 1, 5, -3, -9][rnd(6)] * 3600e3; return { w, clock: new Clock(w, () => now + off), log: [] as Batch[], got: new Map<number, number>() }; });
    const changes: string[] = [];
    for (let k = 0; k < 12; k++) {
      now += rnd(3) ? rnd(3) : rnd(60 * 60e3); // often the same millisecond
      const p = pcs[rnd(3)], qi = rnd(3), q = pcs[qi];
      if (q !== p && rnd(2)) { const from = p.got.get(qi) ?? 0, to = from + rnd(q.log.length - from + 1); for (const b of q.log.slice(from, to)) p.clock.observe(b.s); p.got.set(qi, to); continue; }
      const id = `${day}.${k}`, bs = batchesOf(Array.from({ length: 12 }, (_, i): Op => ['r' + i, 'v', id]), { s: p.clock.tick(), w: p.w, u: p.w, t: 0 }, 20 + rnd(200));
      if (bs.length > 1) cut++;
      for (const b of bs) assert.equal(decodeStamp(b.s).wall, decodeStamp(bs[0].s).wall);
      p.log.push(...bs); changes.push(id);
    }
    const lines = pcs.flatMap((p) => p.log);
    const s = new Store();
    for (const b of lines.map((b) => [rnd(1e9), b] as const).sort((x, y) => x[0] - y[0])) s.apply(b[1]);
    const stands = new Set(Array.from({ length: 12 }, (_, i) => s.get('r' + i, 'v')));
    if (changes.length && stands.size !== 1) torn++;
  }
  assert.ok(cut > 2000, 'changes in several lines: ' + cut);
  assert.equal(torn, 0);
});

test('C2: a change that fits in one line is written as before; a line of a cut one is read by 0.23.2 as any other', async () => {
  const head = { s: '0mabcdefg.00000.ana@pc~abc123', w: 'ana@pc~abc123', u: 'Ana', t: 1 };
  assert.deepEqual(batchesOf([['a', 'b', 1]], head), [{ ...head, o: [['a', 'b', 1]] }]);
  const two = batchesOf([['a', 'b', 'x'.repeat(50)], ['c', 'b', 1]], head, 40);
  assert.deepEqual(two.map((b) => b.s.slice(head.s.length)), ['.00001', '.00002']);
  const { encodeLine } = await import('../src/engine/codec');
  const bytes = new TextEncoder().encode(two.map(encodeLine).join(''));
  assert.deepEqual(splitBytes(bytes).batches, two);
  if (existsSync(OLD)) assert.deepEqual((await import(new URL('../../ref-0.23.2/src/engine/codec.ts', import.meta.url).href)).splitBytes(bytes).batches, two);
});
