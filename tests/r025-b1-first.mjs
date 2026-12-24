// r025 part 2, 1: a wall, then the room beside it, with the hands: hints, doors, what is asked, what is counted
import { run, sleep } from './r025-lib.mjs';
await run('b1', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const pick = async () => (await page.locator('.opick').innerText().catch(() => '(no picker)')).replace(/\s+/g, ' ').slice(0, 420);
  const wall = async (w) => console.log('   ' + w + ':', JSON.stringify(await t.model((m) => m.items.filter((i) => i.kind === 'wall').map((i) => { const q = m.qty.get(i.id); return { n: i.name, h: i.h, d: i.d, dmin: i.dmin, len: +q.len.toFixed(3), area: +q.area.toFixed(3), gross: +q.gross.toFixed(3), ded: +q.dedArea.toFixed(3), kept: q.keptOpenings, doors: q.doors, opens: q.opens, lcnt: q.lcnt, llen: +q.llen.toFixed(3), lvol: +q.lvol.toFixed(4), vol: +q.vol.toFixed(3) }; }))));
  const rooms = async (w) => console.log('   ' + w + ':', JSON.stringify(await t.model((m) => m.fin.rooms.map((r) => { const q = m.fin.qty.get(r.id); return [r.name, 'x' + r.times, ...[...q.byKey.values()].map((f) => `${f.name}${f.code ? ' ' + f.code : ''} ${f.qty.toFixed(3)} ${f.unit}${f.note ? ' (' + f.note + ')' : ''}`), 'flags ' + [...q.flags].join(',')]; }))));
  const doors = async (w) => console.log('   ' + w + ':', JSON.stringify(await t.model((m) => m.doors.map((d) => [d.tag, d.sw, d.sh, 'counted ' + (m.doorCount.get(d.id) ?? 0)]))));
  // the wall
  await t.key('b'); await sleep(200); console.log('wall tool:', await t.bar()); await t.shot('01-wall-tool');
  await t.c(3, 3); await t.c(11, 3); console.log('one side:', await t.bar()); await t.c(11, 8); await t.key('Enter'); await sleep(300); await t.toastNow(); await wall('8 + 5 = 13 m, nothing set'); await t.shot('02-wall-drawn');
  console.log('   panel:', (await page.locator('.qd').first().innerText().catch(() => '-')).replace(/\s+/g, ' ').slice(0, 700));
  await t.key('d'); await sleep(200); console.log('D:', await t.bar()); await t.c(7, 3); await sleep(300); console.log('   picker:', await pick()); await t.shot('03-door-picker');
  await page.keyboard.type('D01'); await sleep(200); console.log('   new tag:', await pick()); await t.key('Enter'); await sleep(300); await t.toastNow(); await wall('D01 with no size, no height yet'); await doors('schedule'); console.log('   bar:', await t.bar());
  await t.key('Escape'); await t.key('o'); await sleep(200); await t.c(11, 5.5); await sleep(300); console.log('   opening picker:', await pick()); await t.shot('04-opening-picker'); await page.keyboard.type('1500'); await t.key('Tab'); await page.keyboard.type('1500'); await t.key('Enter'); await sleep(300); await t.toastNow(); await t.key('Escape', 'Escape', 'Escape', 'Escape');
  const id = await t.model((m) => m.items[0].id), dr = await t.model((m) => m.doors[0].id);
  await t.commit([[id, 'h', 3], [id, 'd', 0.2], [dr, 'sw', 0.9], [dr, 'sh', 2.1]], 'sizes'); await sleep(300); await wall('height 3, 200 thick: 39 - 1.89 - 2.25 = 34.86; volume 6.972; lintels 1.3 + 1.9 = 3.2 m'); await t.c(9, 3); await t.shot('05-wall-panel');
  await t.key('Escape', 'Escape');
  // the room beside it
  await t.key('f'); await sleep(300); console.log('room tool:', await t.bar()); await t.key('r'); await t.c(3, 3); await t.c(11, 8); await sleep(500); await t.toastNow(); console.log('   focus:', await page.evaluate(() => document.activeElement?.className + ' ' + (document.activeElement?.getAttribute('data-roomname') ?? ''))); await rooms('the room, nothing set'); await t.shot('06-room');
  console.log('   room panel:', (await page.locator('.rm-detail').innerText().catch(() => '-')).replace(/\s+/g, ' ').slice(0, 1500));
  await t.key('Escape', 'Escape', 'Escape');
  await t.c(5, 7); await sleep(300); await page.locator('.rm-detail [data-num="rmh"] input').first().fill('3'); await t.key('Enter'); await sleep(300); await rooms('room height 3'); await t.shot('07-room-height'); await doors('schedule');
});
