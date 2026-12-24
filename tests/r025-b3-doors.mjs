// r025 part 2, 3: doors and windows with the hands: keys after the picker, what is remembered, one door between two rooms in a wall, a door taken from a room and a wall
import { run, sleep } from './r025-lib.mjs';
await run('b3', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const pick = async () => (await page.locator('.opick').innerText().catch(() => '(no picker)')).replace(/\s+/g, ' ').slice(0, 260);
  const size = async () => JSON.stringify(await page.locator('.opick input').evaluateAll((l) => l.map((x) => x.value)).catch(() => []));
  const ops = async (w) => console.log('   ' + w + ':', JSON.stringify(await t.model((m) => [...m.openings, ...m.roomOpenings].map((o) => { const s = m.shapes.find((x) => x.id === o.sh); return [m.itemById.get(s.ti).name, o.k, o.tag || (o.door && m.doorById.get(o.door)?.tag) || '', o.w, o.h, o.sill ?? null, +(o.x / 28.3464567).toFixed(2), +(o.y / 28.3464567).toFixed(2)]; }))), '| schedule', JSON.stringify(await t.model((m) => m.doors.map((d) => [d.tag, m.doorCount.get(d.id) ?? 0]))));
  const on = () => page.evaluate(() => [...document.querySelectorAll('.qto-center.live .qto-bar button.on')].map((b) => b.innerText.replace(/\s+/g, ' ')).join(' + '));
  // a wall between two rooms, 8 m
  await t.key('b'); await t.c(3, 8); await t.c(11, 8); await t.key('Enter'); await sleep(200);
  // 1. D, a click, the tag and size, Enter - then O without moving the mouse; then with a small move
  await t.key('d'); await t.c(5, 8); await sleep(250); await page.keyboard.type('D01'); await sleep(150); const sz = page.locator('.opick .opick-sz input'); await sz.nth(0).fill('900'); await sz.nth(1).fill('2100'); await t.key('Enter'); await sleep(350); await ops('D01 on the wall'); console.log('   on:', await on());
  await t.key('o'); await sleep(150); console.log('   O, the mouse not moved:', await on(), '|', await t.bar()); await t.shot('01-o-after-door');
  await t.key('Escape', 'Escape', 'p'); await t.go(6, 9); await t.go(9, 8); await t.key('o'); await sleep(150); console.log('   O, the mouse on the drawing:', await on());
  if (!/Opening/.test(await on())) await page.locator('.qto-center.live [data-place="open"]').click();
  // 2. two windows of one size: is it remembered?
  await t.c(8, 8); await sleep(300); console.log('   window picker:', await pick(), await size()); await page.keyboard.type('1500'); await t.key('Tab'); await page.keyboard.type('1500'); await t.key('Enter'); await sleep(300); console.log('   on after a window:', await on());
  await t.c(10, 8); await sleep(300); console.log('   next window, the boxes hold:', await size()); await t.shot('02-second-window'); await t.key('Escape'); await t.key('Escape', 'Escape', 'Escape', 'Escape'); await ops('wall: door and window');
  // 3. the rooms on both sides
  await t.key('f'); await t.key('r'); await t.c(3, 3); await t.c(11, 8); await sleep(400); await t.c(3, 8); await t.c(11, 13); await sleep(400); console.log('   two rooms drawn one after the other:', JSON.stringify((await t.items()).map((i) => i.name)), '| bar', await t.bar());
  await ops('do the rooms take the wall’s door and window?'); await t.shot('03-two-rooms');
  await t.key('d'); await sleep(150); console.log('   D with the room tool:', await on()); await t.c(5, 8); await sleep(350); console.log('   picker:', await pick()); await ops('one click on the line both rooms and the wall share'); await t.key('Escape', 'Escape', 'Escape', 'Escape', 'Escape');
  await t.c(7, 5); await sleep(200); await t.key('d'); await sleep(100); console.log('   room 1 picked, D:', await on(), '| bar', await t.bar()); await t.c(5, 8); await sleep(350); console.log('   picker:', await pick()); await ops('with room 1 picked'); await t.shot('04-room1-door');
  // 4. a window in the room: asked again, with a sill
  await t.key('Escape', 'Escape', 'Escape'); await t.c(7, 5); await t.key('o'); await sleep(100); await t.c(8, 8); await sleep(300); console.log('   room window picker:', await pick(), await size()); await t.shot('05-room-window'); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  // 5. the wall moved, the room's door stays?
  await page.locator('.irow:has-text("Wall 1")').first().click(); await sleep(300); await t.shot('06-wall-panel'); console.log('   wall panel:', (await page.locator('.qto-right').first().innerText().catch(() => '-')).replace(/\s+/g, ' ').slice(300, 1700));
});
