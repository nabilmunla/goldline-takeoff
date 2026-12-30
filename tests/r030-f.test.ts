// 0.30.0: an outside bug report, the PDF host and the updater (PDF-01 to PDF-05, DESK-01 to DESK-13).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { EventEmitter } from 'node:events';
import { mergeStrokes } from '../src/engine/pdfhost/strokes';
import { simplify } from '../src/engine/pdfhost/heavy';
import { openDoc, startEngine } from '../src/ui/takeoff/pdfcore';

const require = createRequire(import.meta.url);
const V = require('../electron/versions.cjs');
const { scrub } = require('../electron/anon.cjs');
const nodefs = require('../electron/nodefs.cjs');
const tmp = () => fs.mkdtempSync(join(tmpdir(), 'gt-r030f-'));

const strokes = (n: number) => Array.from({ length: n }, (_, i) => `${i % 700} 50 m ${i % 700} 90 l S\n`).join('');

/** a PDF: objects 1.. as given (a stream's text second) */
function pdf(objs: [string, string?][]): string {
  let s = '%PDF-1.4\n';
  const at: number[] = [];
  objs.forEach(([d, stream], i) => { at.push(s.length); s += `${i + 1} 0 obj\n${stream === undefined ? d : `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`}\nendobj\n`; });
  const xref = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f\r\n` + at.map((a) => String(a).padStart(10, '0') + ' 00000 n\r\n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const f = join(tmp(), 'a.pdf');
  fs.writeFileSync(f, s, 'latin1');
  return f;
}
const page = (gs: string) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 3 0 R /Resources << /ExtGState << /GS0 ${gs} >> >> >>`;
const twoPages = (a: string, b: string) => pdf([['<< /Type /Catalog /Pages 2 0 R >>'], ['<< /Type /Pages /Kids [4 0 R 5 0 R] /Count 2 >>'], ['', strokes(60_000)], [page(a)], [page(b)]]);

test('PDF-01: an empty graphics state in the resources does not stop a sheet from being simplified', () => {
  const f = twoPages('null', 'null');
  assert.deepEqual(simplify({ path: f }, f, 'force', [0]).pages, [0, 1]);
});

test('PDF-03: a see-through sheet keeps its own strokes, though an opaque one shares its content', () => {
  const f = twoPages('<< /ca 1 >>', '<< /CA 0.5 >>');
  assert.deepEqual(simplify({ path: f }, f, 'force', [0, 1]).pages, [0], 'both asked for');
  assert.deepEqual(simplify({ path: f }, f, 'force', [0]).pages, [0], 'the other only shares it');
});

test('PDF-02: " EI " in the words of an inline picture is not its end', () => {
  const pic = 'BI /W 1 /H 1 /Alt (x EI \\) y) ID 0 0 m 1 1 l S ELSE EI';
  const r = mergeStrokes(new TextEncoder().encode(strokes(200) + pic + '\n' + strokes(200)), 100)!;
  assert.ok(new TextDecoder().decode(r.out).includes(pic), 'copied as it is');
  assert.equal(r.strokesIn, 400);
});

test('PDF-05: a drawing of 4 GB or more is let go when it is refused', async () => {
  const wasm = fs.readFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm');
  await startEngine(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer);
  let closed = 0;
  assert.throws(() => openDoc('big', { size: 2 ** 32, read: () => 0, close: () => { closed++; } }), /4 GB or more/);
  assert.equal(closed, 1);
});

test('DESK-01: the clean-up after the start leaves a download that is being written', () => {
  const store = tmp(), dl = join(store, 'downloads');
  fs.mkdirSync(dl);
  const now = join(dl, 'app-v0.31.0.zip.part'), old = join(dl, 'app-v0.30.0.zip.part');
  for (const f of [now, old]) fs.writeFileSync(f, 'x');
  const hourAgo = Date.now() / 1000 - 3600;
  fs.utimesSync(old, hourAgo, hourAgo);
  V.tidy(store, '0.29.0');
  assert.deepEqual(fs.readdirSync(dl), ['app-v0.31.0.zip.part']);
});

test('DESK-02: setup-seen.json lost: a version downloaded after the setup ran stays; a setup run after it still counts', () => {
  const d = tmp(), store = join(d, 'store'), v = join(store, '0.30.0');
  const setup = (installed: string) => V.writeJson(join(d, 'install.json'), { version: '0.29.0', installed });
  fs.mkdirSync(v, { recursive: true });
  V.writeJson(join(v, 'ready.json'), { version: '0.30.0', at: Date.parse('2026-12-20T10:00:00Z') });
  setup('2026-11-10T10:00:00Z');
  assert.equal(V.setupRan(store, d, '0.29.0'), '');
  assert.ok(fs.existsSync(v) && !V.pinned(store));
  setup('2026-12-21T10:00:00Z');
  assert.match(V.setupRan(store, d, '0.29.0'), /removed 0\.30\.0, stays on 0\.29\.0/);
});

test('DESK-03: a file name with the PC or user name in it goes whole', () => {
  const who = { user: 'jdoe', pc: 'DESKTOP-7Q2X' };
  assert.equal(scrub('Error: Falcon_DESKTOP-7Q2X.pdf changed while it was being read', who), 'Error: <file> changed while it was being read');
  assert.equal(scrub('Error: Falcon jdoe rev 2.pdf changed', who), 'Error: <file> changed');
  assert.equal(scrub('jdoe on DESKTOP-7Q2X: no answer', who), '<user> on <pc>: no answer');
});

test('DESK-04: Cancel while the update is unpacked is a cancel, not an error', async () => {
  const d = tmp(), sha = 'a'.repeat(64);
  const latest = { product: 'Goldline Takeoff', version: '0.31.0', runtime: process.versions.electron, app: { file: 'app.zip', sha256: sha, size: 1 } };
  const fork = (_f: string, args: string[]) => {
    const p: any = new EventEmitter();
    p.kill = () => setImmediate(() => p.emit('exit'));
    if (args[0] === 'check') setImmediate(() => p.emit('message', { ok: true, latest }));
    if (args[0] === 'copy') { fs.writeFileSync(args[2], 'x'); setImmediate(() => p.emit('message', { done: true, sha, bytes: 1 })); }
    return p; // (install: until it is stopped)
  };
  const M = Module as any, load = M._load, was = (globalThis as any).__gtBoot;
  M._load = function (req: string, ...a: unknown[]) {
    if (req === 'electron') return { app: { isPackaged: false }, powerMonitor: { on() {} }, utilityProcess: { fork } };
    if (req === './updsig.cjs') return { verifyLatest: (l: unknown) => ({ latest: l }) };
    return load.call(this, req, ...a);
  };
  (globalThis as any).__gtBoot = { store: join(d, 'store'), builtinDir: d };
  let up: any;
  try { up = require('../electron/updater.cjs').create({ version: '0.29.0', readSettings: () => ({}), writeSettings: () => {}, log: () => {}, send: () => {} }); } finally { M._load = load; (globalThis as any).__gtBoot = was; }
  assert.equal((await up.check(true)).state, 'available');
  const end = up.download();
  for (let i = 0; i < 200 && up.snapshot().state !== 'installing'; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(up.snapshot().state, 'installing');
  up.cancel();
  const s = await end;
  assert.deepEqual([s.state, s.err], ['available', '']);
});

test('DESK-05: Add folder looks into linked folders too, each once, and never round in circles', async () => {
  const d = tmp(), root = join(d, 'root'), far = join(d, 'far');
  for (const p of [join(root, 'AR'), far]) fs.mkdirSync(p, { recursive: true });
  for (const f of [join(root, 'AR', 'A.pdf'), join(far, 'B.pdf')]) fs.writeFileSync(f, 'x');
  const link = (to: string, at: string) => fs.symlinkSync(to, at, 'junction');
  link(far, join(root, 'far')); link(far, join(root, 'far again')); link(d, join(root, 'up')); link(join(root, 'AR'), join(root, 'same')); link(root, join(far, 'back'));
  const found = await nodefs.listPdfs(root);
  assert.deepEqual(found.map((f: any) => f.rel), [path.join('AR', 'A.pdf'), path.join('far', 'B.pdf')]);
});
