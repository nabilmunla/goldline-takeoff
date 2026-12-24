// what the two window tests of 0.25.0's drawing tools share (e2e-r025c-draw, e2e-r025c-pick): the audit's drawing at 1:100, and a clean start for each case
import { check, M, open, sleep } from './r025-lib.mjs';
export { check, M, sleep };
export async function run(name, body) {
  const t = await open(name, {});
  const { page } = t;
  try {
    await t.scale100(); await t.fit();
    /** nothing measured, nothing picked, the Select tool */
    t.clean = async () => {
      await t.key('Escape', 'Escape', 'Escape', 'Escape', 'v');
      await t.commit(await t.model((m) => [...m.shapes, ...m.items].map((x) => [x.id, 'del', true])), 'clean');
      await sleep(150); await t.fit(); await t.key('Escape');
    };
    t.type = async (s) => { for (const k of s) { if (k === '×') await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '×', bubbles: true, cancelable: true }))); else await page.keyboard.press(k === ' ' ? 'Space' : k); await sleep(30); } await sleep(60); };
    /** all the areas / lengths together, and the last shape's sides in metres */
    t.sum = () => t.model((m) => { const r = { area: 0, len: 0, perim: 0, n: m.shapes.length }; for (const it of m.items) { const q = m.qty.get(it.id); r.area += q.area; r.len += q.len; r.perim += q.perim; } return r; });
    t.near = async (what, want, tol = 0.012) => { await sleep(150); const s = await t.sum(); check(Object.entries(want).every(([k, v]) => Math.abs(s[k] - v) <= tol), `${what}: ${JSON.stringify(want)}${Object.entries(want).every(([k, v]) => Math.abs(s[k] - v) <= tol) ? '' : ' - got ' + JSON.stringify(s)}`); };
    t.says = async (re, what) => { const b = await t.bar(); check(re.test(b), what + (re.test(b) ? '' : ' - the bar: ' + b)); };
    /** the shapes selected (their ids), from what the drawing is given */
    t.sel = () => page.evaluate(() => { const el = document.querySelector('.qto-center.live .sheetcanvas'); let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))]; while (f && !(f.memoizedProps?.selected instanceof Set)) f = f.return; return [...f.memoizedProps.selected]; });
    t.up = async () => { await page.mouse.up(); await sleep(200); };
    /** one case: stopped, the next one still runs (what fails on the app before a change shows whole) */
    t.part = async (fn) => { try { await fn(); } catch (e) { check(false, 'stopped: ' + e.message.split('\n')[0]); } };
    page.setDefaultTimeout(6000);
    await body(t);
  } catch (e) { await t.fail(e); }
  await t.end();
}
