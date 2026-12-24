// r025 audit 8: arcs left on, an arc not completed when the shape ends, a typed length after an arc's end
import { run, sleep } from './r025-lib.mjs';
await run('a8', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  const L = async (w) => console.log('   ' + w + ':', JSON.stringify((await t.items()).map((i) => [i.name, i.len, i.area])), JSON.stringify((await t.shapes()).at(-1)?.pts));
  // 1. two straight sides, then an arc whose end was clicked, then Enter
  await t.key('l'); await t.c(22, 3); await t.c(32, 3); await t.key('a'); await t.c(32, 9); console.log('live with the arc end clicked:', await t.bar()); await t.key('Enter'); await sleep(200); await L('10 m, then an arc to (32,9), Enter: is the last part there?'); console.log('   bar:', await t.bar()); await t.toastNow(); await t.shot('01-enter-with-arc-end');
  // 2. the arc is still on for the next length
  await t.c(22, 6); await t.c(22, 11); console.log('next length, two clicks 5 m apart:', await t.bar()); await t.shot('02-next-length-arc'); await t.dbl(22, 11); console.log('double-click to finish:', await t.bar()); await t.key('Enter'); await sleep(200); console.log('Enter:', await t.bar()); await L('5 m more?');
  await t.key('Escape', 'Escape', 'Escape', 'Escape');
  // 3. L on the bar means Straight, with nothing drawn yet
  await t.key('a'); console.log('Area tool, nothing drawn, arc shown on?', await page.evaluate(() => [...document.querySelectorAll('.qto-center.live .qto-bar .segmode button.on')].map((b) => b.innerText.replace(/\s+/g, ' ')).join(' + '))); await t.shot('03-area-arc-still-on');
  await t.key('l'); console.log('L pressed (the bar says L = Straight):', await t.bar());
  // 4. another tool mid-shape with an arc end waiting
  await page.locator('.qto-center.live .qto-bar .segmode button').first().click().catch(() => {}); 
  await t.key('Escape', 'Escape', 'Escape', 'Escape'); await t.key('l'); await page.locator('.qto-center.live .qto-bar .segmode button:has-text("L")').last().click().catch(() => {});
  await t.c(3, 11); await t.c(9, 11); await t.key('a'); await t.c(9, 14); await t.key('v'); await sleep(200); await L('6 m + an arc end, then V'); 
  await t.key('Escape', 'Escape', 'Escape');
  // 5. rectangle with both clicks on one line: nothing said?
  await t.key('a', 'r'); await t.c(3, 3); await t.c(11, 3); await sleep(150); console.log('rectangle of no height:', await t.bar()); await t.toastNow();
});
