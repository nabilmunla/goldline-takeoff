// The way in for the older window tests (0.24.0, PLAN 4.2). Not a test.
// These tests used to make an estimate with its "Demo BOQ" and a take-off linked to it. The estimating side is gone
// (before 0.23.2), so: a take-off, and the same demo BOQ lines (tests/helpers/demoboq.ts) written into its BOQ folder.
// What moved in 0.24.0 (UI-REVIEW.md section 7) is clicked here too. Every step works on 0.23.2 and on 0.24.0, so a
// check that fails on the new app can be run on the old one as it is.
import { execFileSync } from 'node:child_process';

/** from the start screen: a new take-off, opened; with `boq`, the demo BOQ in its BOQ tab */
export async function newTakeoff(page, name, share, { boq = true } = {}) {
  await page.waitForSelector('button:has-text("New take-off")', { timeout: 30000 });
  await page.click('button:has-text("New take-off")');
  await page.fill('.modal input.input', name);
  await page.click('.modal button:has-text("Create take-off")');
  await page.waitForSelector('.qto', { timeout: 30000 });
  await closeStartStrip(page);
  if (boq) await demoBoq(page, share);
}

/** 0.24.0's "Start here" strip over the drawing closed with its ✕: it goes by itself at the first link, and the drawing
 *  then moves up under a test that has already measured where the drawing is */
export async function closeStartStrip(page) {
  if (await page.locator('[data-startoff]').count()) await page.click('[data-startoff]');
}

/** the demo BOQ, written into the BOQ folder of the take-off just made (as another PC of the team would), and awaited */
export async function demoBoq(page, share) {
  writeDemoBoq(share);
  await page.click('.qto-rtabs button:has-text("BOQ")');
  await page.waitForSelector('.bq-row.item', { timeout: 30000 });
  await page.click('.qto-rtabs button:has-text("Take-offs")');
}

/** every BOQ folder of the share that has no line yet gets the demo BOQ */
export function writeDemoBoq(share) {
  execFileSync('npx', ['tsx', '-e', `
    import { demoBoqOps } from './tests/helpers/demoboq';
    import { encodeLine } from './src/engine/codec';
    import { encodeStamp } from './src/engine/hlc';
    import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    const P = join(${JSON.stringify(share)}, 'Projects');
    let n = 0;
    for (const d of readdirSync(P).filter((x) => x.startsWith('BOQ-'))) {
      const J = join(P, d, 'journals');
      if (readdirSync(J).some((f) => f.startsWith('j_wayin_'))) continue;
      const now = Date.now(), writer = 'wayin~' + now.toString(36);
      writeFileSync(join(J, 'j_wayin_' + now.toString(36) + '.log'), encodeLine({ s: encodeStamp(now, 0, writer), w: writer, u: 'Demo BOQ', t: now, o: [...demoBoqOps(), ['project', 'rev', now]], m: 'Demo BOQ' }));
      n++;
    }
    if (!n) throw new Error('no BOQ folder to put the demo BOQ in');
  `], { cwd: process.cwd(), stdio: ['ignore', 'ignore', 'inherit'] });
}

const has = async (page, sel) => (await page.locator(sel).count()) > 0;

/** a typical take-off (Floor tiling, Skirting, Door D1 …): 0.24.0 under "More ▾", before under "Typical" */
export async function typical(page, name) {
  if (await has(page, '.qto-new [data-newmore]')) { await page.click('.qto-new [data-newmore]'); await page.click(`.more24 [data-newtypical]:has-text("${name}")`); }
  else { await page.click('.qto-new button:has-text("Typical")'); await page.click(`.tplmenu .mi:has-text("${name}")`); }
}

/** a new area, line, count, wall or room take-off: 0.25.0 in the "+ New take-off" list, before a button each */
export async function newTake(page, kind) {
  if (!(await has(page, `.qto-new [data-new="${kind}"]`))) await page.click('.qto-new [data-newmore]');
  await page.click(`[data-new="${kind}"]`);
}

/** a structural take-off by kind (beam, col, slab …): 0.24.0 under "More ▾", before under "Structure" */
export async function newStruct(page, kind) {
  await page.click((await has(page, '.qto-new [data-newmore]')) ? '.qto-new [data-newmore]' : '.qto-new [data-newstruct]');
  await page.click(`[data-newstructpick="${kind}"]`);
}

/** a new heading in the take-off list: 0.24.0 under "More ▾", before a button */
export async function newHeading(page) {
  if (await has(page, '.qto-new [data-newmore]')) { await page.click('.qto-new [data-newmore]'); await page.click('.more24 [data-newheading]'); }
  else await page.click('.qto-new button:has-text("Heading")');
}

/** the filled copy of the consultant's BOQ, from the BOQ tab: 0.24.0 under "BOQ ▾", before a button */
export async function filledCopy(page) {
  if (await has(page, '[data-hub-menu]')) { await page.click('[data-hub-menu]'); await page.click('[data-hub-filled]'); }
  else await page.click('.qto-boq [data-fillopen]');
}

/** is the filled copy offered in the BOQ tab? */
export async function filledCopyOffered(page) {
  if (!(await has(page, '[data-hub-menu]'))) return has(page, '.qto-boq [data-fillopen]');
  await page.click('[data-hub-menu]');
  const n = await page.locator('[data-hub-filled]').count();
  await page.keyboard.press('Escape');
  return n > 0;
}

/** the take-off quantities to Excel: 0.24.0 under "Export ▾", before the Export button */
export async function exportQty(page) {
  if (await has(page, '[data-exportbtn]')) { await page.click('[data-exportbtn]'); await page.click('[data-export="qty"]'); }
  else await page.click('.qto-toolbar button:has-text("Export")');
}

/** the scale of the sheet cleared: 0.24.0 in the chip's popover, before in the ▾ beside it */
export async function clearScale(page, within = '') {
  if (await has(page, `${within} .scalecaret`)) { await page.click(`${within} .scalecaret.ok`); await page.click('.scalemenu .mi:has-text("Clear scale")'); }
  else { await page.click(`${within} .scalechip.ok`); await page.click('[data-scaleclear]'); }
}

/** an aid (ortho, cross, loupe, snap): its button, or its line under the View group's ▾ (crosshair since 0.24.0) */
export async function aidOn(page, id, extra = '') {
  if (await has(page, `[data-aid="${id}"]`)) {
    const b = page.locator(`[data-aid="${id}"]${extra}`);
    return (await b.count()) === 1 && /\bon\b/.test((await b.getAttribute('class')) ?? '');
  }
  await page.click('[data-tbcaret="view"]');
  const on = (await page.locator(`[data-tbpick="${id}"].on${extra}`).count()) === 1;
  await page.keyboard.press('Escape');
  await new Promise((r) => setTimeout(r, 200));
  return on;
}
export async function aidClick(page, id) {
  if (await has(page, `[data-aid="${id}"]`)) await page.click(`[data-aid="${id}"]`);
  else { await page.click('[data-tbcaret="view"]'); await page.click(`[data-tbpick="${id}"]`); }
}

/** away from the take-off (to the list of projects) and back into it: before, over to the estimate's tabs and back */
export async function leaveAndReturn(page, name) {
  await page.click('.crumb button:has-text("Take-off")');
  await page.waitForSelector('.register .prow', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 600));
  await page.click(name ? `.register .prow:has-text("${name}")` : '.register .prow');
  await page.waitForSelector('.qto', { timeout: 30000 });
}

/** the BOQ as anyone opening it would read it (the BOQ folder of the share): its lines, with their take-off quantity */
export function boqLines(share) {
  const out = execFileSync('npx', ['tsx', '-e', `
    import { createRequire } from 'node:module';
    import { readdirSync } from 'node:fs';
    import { join } from 'node:path';
    import { readProjectStore } from './src/engine/projects';
    import { buildModel } from './src/engine/boq';
    const nodefs = createRequire(join(process.cwd(), 'x.js'))('./electron/nodefs.cjs');
    (async () => {
      const P = join(${JSON.stringify(share)}, 'Projects'), out: unknown[] = [];
      for (const d of readdirSync(P).filter((x) => x.startsWith('BOQ-'))) {
        const m = buildModel(await readProjectStore(nodefs, join(P, d)));
        for (const n of m.byId.values()) out.push({ ...n, children: undefined, parentNode: undefined });
      }
      process.stdout.write('\\n#BOQ ' + JSON.stringify(out, (k, v) => (k === 'parent' && v && typeof v === 'object' ? v.id : v)));
    })();
  `], { cwd: process.cwd(), encoding: 'utf8', maxBuffer: 64 << 20 });
  return JSON.parse(out.slice(out.lastIndexOf('\n#BOQ ') + 6));
}
