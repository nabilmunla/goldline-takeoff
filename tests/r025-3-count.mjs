// r025 audit 3: Count and Count by tag
import { run, sleep } from './r025-lib.mjs';
await run('a3', {}, async (t) => {
  const { page } = t; await t.scale100(); await t.fit();
  await t.key('c'); console.log('bar count:', await t.bar()); await t.shot('01-count-tool');
  await t.c(23, 25); await t.c(24, 25); await t.c(25, 25); await t.dbl(26, 25); console.log('bar 4 counted (one by a double-click):', await t.bar()); await t.log('4 by hand');
  await t.key('Backspace'); console.log('after Backspace:', await t.bar()); await t.log('3 left');
  await t.key('Control+z'); await sleep(200); await t.toastNow(); await t.log('Ctrl+Z after Backspace'); console.log('bar:', await t.bar());
  await t.key('Escape'); console.log('bar after 1 Esc:', await t.bar()); await t.key('Escape'); console.log('bar after 2 Esc:', await t.bar());
  // by tag: D01, then D02 straight after it
  const tag = async (q, mode) => {
    await t.go(30, 25); await t.key('t'); await page.waitForSelector('.modal:has-text("Count by tag")'); await page.fill('.modal .acrow input', q); if (mode) await page.click(`.modal .acrow .seg button:has-text("${mode}")`);
    await page.click('.modal .acrow button.primary'); await sleep(600);
    console.log(`tag ${q}:`, (await page.locator('.modal .acres').innerText().catch(() => '-')).replace(/\s+/g, ' '), '|', (await page.locator('.modal p.hint').last().innerText().catch(() => '-')).replace(/\s+/g, ' '));
    await t.shot('tag-' + q); const b = page.locator('.modal .actions button.primary'); if (await b.isDisabled()) { await page.click('.modal .actions button:has-text("Cancel")'); return; }
    await b.click(); await sleep(400); console.log('  bar:', (await page.locator('[data-autocount]').innerText()).replace(/\s+/g, ' ')); await t.shot('tag-' + q + '-shown');
    await page.locator('[data-autocount] button.primary').click().catch((e) => console.log('  count button:', e.message.slice(0, 80))); await sleep(400); await t.toastNow();
  };
  await tag('D01'); await t.log('D01 x 5');
  await tag('D02'); await t.log('D02 x 3: in a take-off of its own?');
  await t.shot('04-after-two-tags');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await tag('SD-1'); await t.log('SD-1 x 2');
  await tag('D01'); 
  await t.key('Escape', 'Escape', 'Escape');
});
