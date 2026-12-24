// r025 audit of the tools: a drawing with known sizes (A3 at 1:100, metres from the top left corner) and clicks by metres on it.
import { start, check, until, sleep } from './r024-e2elib.mjs';
export { check, until, sleep };
export const M = 72 / 25.4 * 10;           // sheet points for 1 m at 1:100
const W = 1190.55, H = 841.89;
const f = (n) => n.toFixed(3);
export function drawing(extra = '') {
  const y = (v) => f(H - v * M), x = (v) => f(v * M);
  let s = '0.7 w\n';
  const poly = (p, closed = true) => { p.forEach(([a, b], i) => { s += `${x(a)} ${y(b)} ${i ? 'l' : 'm'}\n`; }); s += closed ? 's\n' : 'S\n'; };
  poly([[3, 3], [11, 3], [11, 8], [3, 8]]);                         // room 8 x 5
  poly([[6, 5], [7, 5], [7, 6], [6, 6]]);                           // column 1 x 1
  const c = [15, 6], r = 2, k = 0.5522847498 * r;                    // circle r 2
  s += `${x(c[0] + r)} ${y(c[1])} m ${x(c[0] + r)} ${y(c[1] - k)} ${x(c[0] + k)} ${y(c[1] - r)} ${x(c[0])} ${y(c[1] - r)} c ${x(c[0] - k)} ${y(c[1] - r)} ${x(c[0] - r)} ${y(c[1] - k)} ${x(c[0] - r)} ${y(c[1])} c ${x(c[0] - r)} ${y(c[1] + k)} ${x(c[0] - k)} ${y(c[1] + r)} ${x(c[0])} ${y(c[1] + r)} c ${x(c[0] + k)} ${y(c[1] + r)} ${x(c[0] + r)} ${y(c[1] + k)} ${x(c[0] + r)} ${y(c[1])} c S\n`;
  poly([[12.5, 6], [17.5, 6]], false); poly([[15, 3.5], [15, 8.5]], false);
  poly([[3, 11], [9, 11], [9, 14], [6, 14], [6, 17], [3, 17]]);     // L: 27 m2, 24 m
  poly([[12, 11], [18, 11]], false); poly([[18, 15], [12, 15], [12, 11]], false); // a bay with a round end r 2 at (18,13)
  s += `${x(18)} ${y(11)} m ${x(18 + k)} ${y(11)} ${x(20)} ${y(13 - k)} ${x(20)} ${y(13)} c ${x(20)} ${y(13 + k)} ${x(18 + k)} ${y(15)} ${x(18)} ${y(15)} c S\n`;
  poly([[22, 3], [32, 3]], false); poly([[22, 2.7], [22, 3.3]], false); poly([[32, 2.7], [32, 3.3]], false); // 10 m dimension
  poly([[22, 6], [22, 11]], false);                                  // 5 m up-down
  poly([[24, 14], [34, 14], [34, 21.5], [24, 21.5]]);               // detail at 1:20: 2.00 x 1.50
  const t = (str, a, b, sz = 9) => { s += `BT /F1 ${sz} Tf ${x(a)} ${y(b)} Td (${str}) Tj ET\n`; };
  t('10000', 26.3, 2.8); t('SCALE 1:100', 36, 28.6); t('DETAIL 1  SCALE 1:20', 24, 22.3);
  [[4, 20], [7, 20], [10, 20], [13, 20], [16, 20]].forEach(([a, b]) => t('D01', a, b));
  [[4, 23], [7, 23], [10, 23]].forEach(([a, b]) => t('D02', a, b));
  t('D01A', 13, 23); t('SD-1', 16, 23); t('SD-1', 19, 23); s += extra;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
    `<< /Length ${s.length} >>\nstream\n${s}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xr = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((a) => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
export async function open(name, o = {}) {
  const t = await start(name, { files: { 'A-101 Ground floor.pdf': drawing(), 'A-102 First floor.pdf': drawing('% two\n'), 'A-103 Roof.pdf': drawing('% three\n') }, ...o });
  await t.bringIn(); await t.open('Ground floor');
  const page = t.page;
  // (v0.25.3 the question before a project shuts older versions out: answered at once, but in the test of it)
  if (!o.ask) await page.evaluate(() => { setInterval(() => document.querySelector('[data-shutgo]')?.click(), 15); });
  /** the view at "fit" */
  t.fit = async () => { const b = await page.locator('.qto-center.live .sheetcanvas canvas').first().boundingBox(); await page.mouse.move(b.x + 6, b.y + b.height - 90); await page.keyboard.press('Home'); await sleep(150); t.box = b; t.s = Math.min((b.width - 40) / W, (b.height - 40) / H); t.ox = (b.width - W * t.s) / 2; t.oy = (b.height - H * t.s) / 2; };
  t.p = (x, y) => [t.box.x + t.ox + x * M * t.s, t.box.y + t.oy + y * M * t.s];
  t.go = async (x, y) => { const [a, b] = t.p(x, y); await page.mouse.move(a - 2, b - 2); await sleep(40); await page.mouse.move(a, b); await sleep(220); };
  t.c = async (x, y, opt) => { await t.go(x, y); const [a, b] = t.p(x, y); await page.mouse.click(a, b, opt); await sleep(140); };
  t.dbl = async (x, y) => { await t.go(x, y); const [a, b] = t.p(x, y); await page.mouse.dblclick(a, b); await sleep(200); };
  t.drag = async (a, b, opt = {}) => { await t.go(...a); if (opt.mod) await page.keyboard.down(opt.mod); await page.mouse.down({ button: opt.button ?? 'left' }); await t.go(...b); await page.mouse.up({ button: opt.button ?? 'left' }); if (opt.mod) await page.keyboard.up(opt.mod); await sleep(200); };
  t.key = async (...k) => { for (const x of k) { await page.keyboard.press(x); await sleep(90); } };
  t.bar = () => page.evaluate(() => (document.querySelector('.qto-center.live .qto-bar')?.innerText ?? '(no bar)').replace(/\s+/g, ' '));
  t.items = () => t.model((m) => m.items.map((it) => { const q = m.qty.get(it.id); return { name: it.name, kind: it.kind, sk: it.sk, n: q.shapes, area: +q.area.toFixed(4), len: +q.len.toFixed(4), perim: +q.perim.toFixed(4), cnt: q.cnt, vol: +q.vol.toFixed(4), warea: q.warea === undefined ? undefined : +q.warea.toFixed(4) }; }));
  t.shapes = () => t.model((m) => m.shapes.map((s) => ({ id: s.id, ti: m.itemById.get(s.ti)?.name, k: s.k, n: s.pts.length, holes: s.holes.length, m: s.m, pts: s.pts.map((p) => p.map((v) => +(v / 28.3464567).toFixed(3))) })));
  t.log = async (what) => { const x = await t.items(); console.log('-- ' + what); for (const i of x) console.log('   ', JSON.stringify(i)); };
  t.toastNow = async () => { const s = await t.toast(); console.log('   toast:', s.slice(0, 260)); return s; };
  t.scale100 = async () => { await page.evaluate((sc) => { const g = globalThis.__qtoG2, m = g.model(); g.commit(m.drawings.flatMap((d) => [['pg:' + d.id + '.0', 'sc', sc], ['pg:' + d.id + '.0', 'scl', '1:100'], ['pg:' + d.id + '.0', 'w', 1191], ['pg:' + d.id + '.0', 'h', 842]]), 'scale'); }, 0.1 * 25.4 / 72); await sleep(200); };
  await t.fit();
  return t;
}
export async function run(name, o, fn) {
  const t = await open(name, o);
  try { await fn(t); } catch (e) { console.log('STOPPED:', e.message.slice(0, 600)); await t.shot('stopped').catch(() => {}); }
  console.log('page errors:', t.errors.length ? t.errors : 'none');
  await t.app.close().catch(() => {});
}
