// r025 audit 6b: a small cut-out under the "leave in" rule; Times, Waste, Thickness, Repeat; label on the drawing; the popover over the drawing; count opening deducted
import { run, sleep } from './r025-lib.mjs';
await run('a6b', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const say = async (w) => console.log('   ' + w + ':', JSON.stringify((await t.items()).map((i) => [i.name, i.area, i.perim, i.vol, i.warea, i.len, i.cnt])));
  await page.click('[data-newmore]'); await sleep(200); await t.shot('01-more'); await page.click('[data-newtypical="flr"]'); await sleep(300); await t.fit();
  await t.key('r'); await t.c(3, 3); await t.c(11, 8); await t.key('h'); await t.c(8.5, 6.5); await t.c(9.4, 7.4); await sleep(300); await t.toastNow(); await say('typical floor, a cut-out of about 0.9 x 0.9 drawn');
  console.log('   properties:', (await page.locator('.qd-stats').innerText().catch(() => '-')).replace(/\s+/g, ' ')); await t.shot('02-left-in'); console.log('   holes in the shape:', JSON.stringify(await t.shapes()).slice(0, 200));
  const id = await t.model((m) => m.items[0].id), sh = await t.model((m) => m.shapes[0].id);
  await t.commit([[id, 'ah', 3]], 'h'); await sleep(200); await say('height 3, the duct inside: (26 + 3.6) x 3 = 88.8 with its walls'); 
  await t.commit([[id, 'ah', null], [id, 'dmin', null], [id, 'x', 2], [id, 'waste', 10], [id, 'd', 0.1], [sh, 'm', 3]], 'h'); await sleep(200); await say('(40 - 0.81) x 3 x 2 x 1.1'); await t.key('Escape', 'Escape', 'Escape'); await t.c(4, 7); await t.shot('03-repeat-label');
  // times typed as text with x, waste over 100
  // doors counted with a size, off a wall length with a height; a length with no height
  await t.commit([['ti:dd', 'kind', 'count'], ['ti:dd', 'name', 'Doors 900 x 2100'], ['ti:dd', 'ow', 0.9], ['ti:dd', 'oh', 2.1], ['ti:dd', 'ord', 'z1'], ['ti:pl', 'kind', 'line'], ['ti:pl', 'name', 'Plaster'], ['ti:pl', 'h', 3], ['ti:pl', 'ord', 'z2'], ['ti:pl', 'ded', '["ti:dd"]'], ['ti:sk', 'kind', 'line'], ['ti:sk', 'name', 'Skirting'], ['ti:sk', 'ord', 'z3'], ['ti:sk', 'ded', '["ti:dd"]']], 'items');
  const mk = async (k, ti, pts, m) => t.commit([['sh:' + ti.slice(3) + pts.length + (m ?? ''), 'ti', ti], ['sh:' + ti.slice(3) + pts.length + (m ?? ''), 'dwg', (await t.model((q) => q.drawings.find((d) => q.shapes[0].dwg === d.id).id))], ['sh:' + ti.slice(3) + pts.length + (m ?? ''), 'pg', 0], ['sh:' + ti.slice(3) + pts.length + (m ?? ''), 'k', k], ['sh:' + ti.slice(3) + pts.length + (m ?? ''), 'p', JSON.stringify(pts)], ...(m ? [['sh:' + ti.slice(3) + pts.length + m, 'm', m]] : [])], 'shape');
  const P = 28.3464567; await mk('pt', 'ti:dd', [23 * P, 25 * P], 2); await mk('line', 'ti:pl', [22 * P, 3 * P, 32 * P, 3 * P]); await mk('line', 'ti:sk', [22 * P, 3 * P, 32 * P, 3 * P]); await sleep(300); await say('Plaster 30 - 2 x 1.89 = 26.22; Skirting 10 - 1.8 = 8.2');
});
