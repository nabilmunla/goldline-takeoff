// r025 part 2, 6: buttons counted; the next room; O with the pointer off the sheet; the door schedule typed; panels at full length; a door on a wall offered to the room
import { run, sleep } from './r025-lib.mjs';
await run('b6', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const L = (a, b) => console.log('   ' + a + ': ' + b);
  const on = () => page.evaluate(() => [...document.querySelectorAll('.qto-center.live .qto-bar button.on')].map((b) => b.innerText.replace(/\s+/g, ' ')).join(' + '));
  const btns = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? [...e.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => (b.innerText || b.title || b.getAttribute('aria-label') || '?').replace(/\s+/g, ' ').trim().slice(0, 34)).join(' / ') : 'none'; }, sel);
  const rooms = () => t.model((m) => JSON.stringify(m.items.filter((i) => i.kind === 'room').map((i) => [i.name, (m.shapesByItem.get(i.id) ?? []).length])));
  // the next room: Esc how many times, then F
  await t.key('f'); await sleep(150); await t.key('r'); await t.c(3, 3); await t.c(11, 8); await sleep(400); L('bar buttons, room tool', await btns('.qto-center.live .qto-bar'));
  await t.key('Escape'); await sleep(150); L('Esc once', (await on()) + ' | ' + await t.bar()); await t.key('f'); await sleep(200); await t.key('r'); await t.c(12, 11); await t.c(18, 15); await sleep(400); L('Esc, F, R, a rectangle', await rooms());
  await t.key('Escape', 'Escape', 'Escape', 'Escape'); await t.key('f'); await sleep(200); await t.key('r'); await t.c(24, 14); await t.c(34, 21.5); await sleep(400); L('Esc x 4, F, R, a rectangle', await rooms()); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  await page.locator('[data-newroom], .qto-new button:has-text("Room")').first().click(); await sleep(300); await t.key('r'); await t.c(3, 11); await t.c(6, 14); await sleep(400); L('New take-off > Room, a rectangle', await rooms()); L('its settings', await t.model((m) => JSON.stringify([...m.fin.roomById.values()].map((r) => [r.name, r.rmh, r.wc, r.fc])))); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  // a wall; O with the pointer on the list
  await t.key('b'); await t.c(22, 3); await t.c(32, 3); await t.key('Enter'); await sleep(200); L('bar buttons, wall tool', await btns('.qto-center.live .qto-bar'));
  const li = await page.locator('.irow:has-text("Wall")').first().boundingBox(); await page.mouse.move(li.x + 60, li.y + 150); await sleep(150); await t.key('o'); await sleep(200); L('wall tool, pointer over the list, O', await on()); await t.key('p'); await t.go(27, 4); await t.key('o'); await sleep(200); L('wall tool, pointer on the sheet, O', await on()); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  L('buttons: new take-off row', await btns('.qto-new')); L('buttons: tool bar', await btns('.qto-tools, .toolbar18, .qto-tb'));
  // the door schedule typed
  await page.click('[data-scheds]'); await page.waitForSelector('.modal .dsched'); await page.fill('.modal input[placeholder="New tag"]', 'D07'); await t.key('Enter'); await sleep(300); L('schedule: a new tag, Enter', (await page.locator('.modal .dsched').innerText()).replace(/\s+/g, ' ').slice(0, 300)); await t.shot('01-schedule-new'); L('keyboard is on', await page.evaluate(() => document.activeElement?.tagName + ' ' + (document.activeElement?.placeholder || document.activeElement?.title || document.activeElement?.className))); await page.keyboard.type('900'); await t.key('Tab'); await page.keyboard.type('2100'); await t.key('Tab'); await sleep(300); L('typed 900, Tab, 2100', JSON.stringify(await t.model((m) => m.doors.map((d) => [d.tag, d.sw, d.sh, d.cw, d.ch])))); await page.click('.modal button:has-text("Done")').catch(() => {}); await sleep(200);
  // panels at full length
  await page.setViewportSize({ width: 1600, height: 2600 }); await sleep(400);
  const r1 = await t.model((m) => m.items.find((i) => i.kind === 'room').id); await t.commit([[r1, 'rmh', 3], [r1, 'cs', true], [r1, 'wc', 'PT-01'], [r1, 'hs', 0.1], [r1, 'pm', 'up'], [r1, 'pc', 'WP'], [r1, 'gm', 'all'], [r1, 'plc', 'PL']], 'x');
  await page.locator('.irow.room').first().click(); await sleep(400); const split = page.locator('.qto-right .hsplit, .qto-right [class*="split"]').first(); if (await split.count()) { const b = await split.boundingBox(); if (b) { await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2, 420, { steps: 5 }); await page.mouse.up(); await sleep(300); } } await t.shot('02-room-panel-long'); L('buttons in the room panel', await btns('.rm-detail'));
  await page.locator('.irow:has-text("Wall")').first().click(); await sleep(400); await t.shot('03-wall-panel-long'); L('buttons in the wall panel', await btns('.qto-detail, .item-detail, .idet')); 
  await page.setViewportSize({ width: 1600, height: 940 }); await page.locator('.qto-right button:has-text("BOQ")').first().click(); await sleep(400); await t.shot('04-boq-tab');
});
