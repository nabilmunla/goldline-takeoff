// 0.24.0, task 1E2 (bug report of 0.23.2): the 4x guard on merged line work counts every stroke of the
// result (B7-1); a background engine that did not start once is asked again (B8-3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { mergeStrokes } from '../src/engine/pdfhost/strokes';

/** just enough of the window for the sheet preparer (tests/harness needs the whole main process) */
const listeners: ((e: any) => void)[] = [];
const win: any = {
  addEventListener: (t: string, f: any) => { if (t === 'message') listeners.push(f); },
  postMessage: (data: any, _o: string, ports?: any[]) => { for (const f of listeners) f({ source: win, data, ports: ports ?? [] }); },
  gt: {
    fs: { join, exists: async () => false, readText: async () => null },
    files: { stat: async () => null },
    pdf: { start: async () => true, stop: async () => true },
    drives: async () => ({}),
    log: () => {},
  },
};
(globalThis as any).window = win;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ================================================================ B7-1
/** a stroke that joins its neighbours; one whose path is interrupted by a colour (it can't be joined) */
const joins = (i: number) => `${i} 0 m ${i} 5 l S\n`;
const alone = (i: number) => `${i} 0 m 0 0 ${i % 2} RG ${i} 5 l S\n`;
const page = (n: number, one: (i: number) => string) => new TextEncoder().encode('0.5 w\n' + Array.from({ length: n }, (_, i) => one(i)).join(''));
/** the strokes really in a content stream */
const count = (b: Uint8Array) => (new TextDecoder().decode(b).match(/(^|\s)S(?=\s|$)/g) ?? []).length;

test('B7-1: strokes written as they were count too - a page that hardly shrinks is not worth a rewrite', () => {
  assert.equal(mergeStrokes(page(200, alone), 100), null, 'none of 200 could be joined');
  assert.equal(mergeStrokes(page(1000, (i) => (i < 900 ? alone(i) : joins(i))), 100), null, '900 of 1000 stay: 1.1x, not 4x');
  // a path that goes on from the last point (no "m") can't be joined either
  assert.equal(mergeStrokes(page(200, (i) => `${i} 5 l S\n`), 100), null);
});

test('B7-1: a page that shrinks 4x or more is still merged, and the count is that of the content', () => {
  const all = mergeStrokes(page(4000, joins), 100)!;
  assert.deepEqual([all.strokesIn, all.strokesOut, count(all.out)], [4000, 3, 3]);
  // a fifth can't be joined: 800 as they were + the other 3200 in 3
  const some = mergeStrokes(page(4000, (i) => (i < 800 ? alone(i) : joins(i))), 100)!;
  assert.equal(some.strokesOut, count(some.out), 'what it says is what is there');
  assert.deepEqual([some.strokesIn, some.strokesOut], [4000, 803]);
});

// ================================================================ B8-3
test('B8-3: the background engine did not start once: preparing goes on when it starts the next time', { timeout: 30000 }, async () => {
  const { SheetPrep } = await import('../src/ui/takeoff/prep'); // (after the window above)
  const dir = mkdtempSync(join(tmpdir(), 'gt-r024-prep-'));
  const drawings = [0, 1].map((i) => ({ id: 'd' + i, name: `A-${i}.pdf`, title: `A-${i}`, path: join(dir, 'gone', `A-${i}.pdf`), unc: '', hash: 'h000000' + i, size: 1000, mtime: 1 })) as any[];
  const was = win.gt.pdf.start;
  const ports: any[] = [];
  let starts = 0;
  win.gt.pdf.start = async (names: string[], token: string) => {
    if (++starts === 1) throw new Error('spawn failed');
    for (const name of names) { const { port1, port2 } = new MessageChannel(); ports.push(port1); win.postMessage({ type: 'gt-pdf-port', name, restarted: false, code: 0, token }, '*', [port2]); }
    return true;
  };
  // (the engine start's own two-minute timer would keep this test alive; the wait before the next try is cut short)
  const real = globalThis.setTimeout;
  const waits: number[] = [];
  (globalThis as any).setTimeout = (f: any, ms?: number, ...a: any[]) => { const h: any = real(f, (ms ?? 0) >= 10_000 && (ms ?? 0) < 60_000 ? 20 : ms, ...a); if ((ms ?? 0) >= 60_000) h.unref?.(); else waits.push(ms ?? 0); return h; };
  let ended = false;
  const prep = new SheetPrep({ drawings: () => drawings, localDir: dir, projectDir: dir, commit: null, busy: () => false, onState: () => {}, onPrepared: () => {} });
  try {
    const run = prep.run().then(() => { ended = true; });
    for (let i = 0; i < 300 && !ended && prep.state.failed < 2; i++) await sleep(50);
    assert.equal(ended, false, 'one failed start does not end preparing for the session');
    assert.equal(starts, 2, 'the engine was asked for again');
    assert.equal(prep.state.failed, 2, 'both sheets had their turn, each once (their files are missing here)');
    assert.ok(waits.some((w) => w >= 10_000), 'with a pause before the next try, not in a tight loop');
    prep.stop();
    await run;
  } finally {
    prep.stop();
    globalThis.setTimeout = real;
    win.gt.pdf.start = was;
    for (const p of ports) p.close();
  }
});

test('0.29.3: a sheet that gets a new file in the same sitting is read again (its shapes stayed unflagged until the project was reopened)', { timeout: 30000 }, async () => {
  const { SheetPrep } = await import('../src/ui/takeoff/prep');
  const dir = mkdtempSync(join(tmpdir(), 'gt-r0293-prep-'));
  // (neither file is there: being tried is what counts)
  const d = { id: 'dwg:1', name: 'A-101.pdf', path: join(dir, 'old', 'A-101.pdf'), unc: '', hash: '', pages: 1, title: '', size: 1, mtime: 1 } as any;
  const prep = new SheetPrep({ drawings: () => [d], localDir: dir, projectDir: dir, commit: null, busy: () => false, onState: () => {}, onPrepared: () => {} });
  const was = win.gt.pdf.start, ports: any[] = [];
  win.gt.pdf.start = async (names: string[], token: string) => {
    for (const name of names) { const { port1, port2 } = new MessageChannel(); ports.push(port1); win.postMessage({ type: 'gt-pdf-port', name, restarted: false, code: 0, token }, '*', [port2]); }
    return true;
  };
  // (the engine start's own long timer would keep this test alive)
  const real = globalThis.setTimeout;
  (globalThis as any).setTimeout = (f: any, ms?: number, ...a: any[]) => { const h: any = real(f, ms, ...a); if ((ms ?? 0) >= 10_000) h.unref?.(); return h; };
  const run = prep.run();
  try {
    for (let i = 0; i < 200 && prep.state.failed < 1; i++) await sleep(50);
    assert.equal(prep.state.failed, 1);
    d.path = join(dir, 'new', 'A-101.pdf'); // the new revision: another file, not read yet
    prep.poke();
    for (let i = 0; i < 60 && prep.state.failed < 2; i++) await sleep(50);
    assert.equal(prep.state.failed, 2, 'the new file is tried');
    prep.poke(); await sleep(300);
    assert.equal(prep.state.failed, 2, 'and once only');
  } finally { prep.stop(); await run; globalThis.setTimeout = real; win.gt.pdf.start = was; for (const p of ports) p.close(); }
});
