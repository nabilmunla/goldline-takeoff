// r025 audit 9: moving between take-offs and rooms; copying to a sheet of another scale; small areas under big ones; a viewport over a corner; an opening on a plain length; redo; Finalize
import { run, sleep } from './r025-lib.mjs';
await run('a9', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const say = async (w) => console.log('   ' + w + ':', JSON.stringify((await t.items()).map((i) => [i.name, i.kind, i.area, i.perim, i.len, i.cnt])));
  const by = async (w) => console.log('   ' + w + ':', JSON.stringify(await page.evaluate(() => { const m = globalThis.__qtoG2.model(); return m.shapes.map((s) => [m.itemById.get(s.ti)?.name, m.dwgById.get(s.dwg)?.name.slice(0, 5), s.k, s.m]); })));
  // 1. a small area first, a big one over it: can the small one be clicked?
  await t.key('a', 'r'); await t.c(6, 5); await t.c(7, 6); await t.key('Escape', 'Escape', 'Escape');
  await t.key('a', 'r'); await t.c(3, 3); await t.c(11, 8); await t.key('Escape', 'Escape', 'Escape'); await say('small area, then a big one over it');
  for (const [x, y, w] of [[6.5, 5.5, 'inside the small one'], [6.5, 5.5, 'the same click again'], [6.5, 6, 'on its edge'], [9, 7, 'beside it']]) { await t.c(x, y); await sleep(250); console.log('   click ' + w + ':', await page.locator('.qd-name').first().inputValue().catch(() => '-')); }
  await t.shot('01-small-under-big'); await t.key('Escape', 'Escape');
  // 2. a length, a room; moving each to the other
  await t.key('l'); await t.c(22, 3); await t.dbl(32, 3); await t.key('Escape', 'Escape', 'Escape');
  await t.key('f', 'r'); await t.c(3, 11); await t.c(9, 14); await sleep(400); await t.shot('02-room'); await t.key('Escape', 'Escape', 'Escape', 'Escape'); await say('now with a room');
  const menuMove = async (x, y, w) => {
    await t.c(x, y); await sleep(200); await t.c(x, y, { button: 'right' }); await sleep(250);
    const it = page.locator('.mi:has-text("Move to another take-off")').first(); if (!(await it.count())) { console.log('   ' + w + ': no Move in the menu:', (await page.locator('.ctx, .menu').first().innerText().catch(() => '-')).replace(/\s+/g, ' ').slice(0, 200)); await t.key('Escape', 'Escape'); return; }
    await it.click(); await sleep(300); console.log('   Move ' + w + ' offers:', (await page.locator('.modal .picklist').innerText()).replace(/\s*\n\s*/g, ' | ')); await t.shot('03-move-' + w.replace(/\W+/g, '-'));
    const picks = page.locator('.modal .picklist .pick'); if (await picks.count()) { await picks.last().click(); await sleep(300); await t.toastNow(); }
    if (await page.locator('.modal').count()) { console.log('   the dialog is still open'); await page.click('.modal .btn:has-text("Cancel")').catch(() => {}); }
    await t.key('Escape', 'Escape');
  };
  await menuMove(27, 3, 'a length'); await menuMove(9, 7, 'an area'); await menuMove(4, 12, 'a room outline'); await by('after the moves');
  // 3. an opening on the plain length, through the picker
  await t.key('v'); await t.key('l', 'o'); await t.c(27, 3); await sleep(400); await t.shot('04-opening-on-length'); console.log('   opening picker:', (await page.locator('.modal, .pop').last().innerText().catch(() => '-')).replace(/\s+/g, ' ').slice(0, 400)); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  // 4. copy an area to a sheet at 1:50 and one with no scale
  await t.commit(await t.model((m) => { const d = m.drawings.find((x) => /A-102/.test(x.name)); const e = m.drawings.find((x) => /A-103/.test(x.name)); return [['pg:' + d.id + '.0', 'sc', 0.0254 / 72 * 50], ['pg:' + d.id + '.0', 'scl', '1:50'], ['pg:' + e.id + '.0', 'sc', null], ['pg:' + e.id + '.0', 'scl', null]]; }), 'scale 2').catch((e) => console.log('   scale of A-102 not set by ops:', e.message.slice(0, 100)));
  await t.c(9, 7); await t.c(9, 7, { button: 'right' }); await sleep(200); await page.click('.mi:has-text("Copy to other sheets")'); await sleep(300); await t.shot('05-copy'); console.log('   copy dialog:', (await page.locator('.modal').innerText()).replace(/\s+/g, ' ').slice(0, 420));
  await page.click('.modal .btn:has-text("Tick shown")'); await page.click('.modal .btn.primary'); await sleep(400); await t.toastNow(); await say('copied to a 1:50 sheet and one with no scale'); await t.shot('06-copied');
});
