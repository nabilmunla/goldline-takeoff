// 0.24.0, review findings A8 and B8: an Excel made while something is searched for says so, where the filter's words go; the
// file name of every export is one Windows takes, whatever the project is called.
import './stub-window';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { excelName, finishesSheets, shownWords, viewHead } from '../src/ui/takeoff/finexport';
import { writeExport } from '../src/ui/takeoff/exported';

test('A8: the words of a view: the filter, the search, both or none', () => {
  assert.equal(shownWords('', ''), '');
  assert.equal(shownWords('', '   '), '');
  assert.equal(shownWords('Showing only: Sara', ''), 'Showing only: Sara');
  assert.equal(shownWords('', ' D01 '), 'Showing only: found with “D01”');
  assert.equal(shownWords('Showing only: Sara', 'D01'), 'Showing only: Sara · found with “D01”');
  assert.deepEqual(viewHead('Tower — doors summary', ''), [], 'everything shown: the table alone, as before');
  assert.deepEqual(viewHead('Tower — doors summary', shownWords('', 'D01')), [['Tower — doors summary'], ['Showing only: found with “D01”'], []]);
  assert.equal(excelName('Tower - doors summary', shownWords('', 'D01/02')), 'Tower - doors summary - Showing only found with “D01 02”.xlsx');
});

test('A8: the Finishes Excel: in its second row too', () => {
  const m = buildQtoModel(new Store(), null);
  const top = (words: string, q?: string) => finishesSheets(m, [], { q }, { project: 'Tower', breakdown: null, byType: true, words })
    .filter((s) => s.name !== 'No code').map((s) => { const c = s.rows[1][0] as { v?: string } | string; return typeof c === 'string' ? c : c.v; });
  for (const t of top('', 'lobby')) assert.equal(t, 'Showing only: found with “lobby”');
  for (const t of top('Showing only: Sara', 'lobby')) assert.equal(t, 'Showing only: Sara · found with “lobby”');
  for (const t of top('')) assert.match(t!, /^Breakdown/);
});

test('B8: no export puts a name into its file name uncleaned', () => {
  assert.equal(excelName('Tower A/B: "Phase 1" - door schedule'), 'Tower A B Phase 1 - door schedule.xlsx');
  const dir = join(import.meta.dirname, '..', 'src', 'ui');
  const bad: string[] = [];
  for (const f of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(f)) continue;
    const lines = readFileSync(join(dir, f), 'utf8').split('\n');
    lines.forEach((l, i) => {
      const at = l.indexOf('saveFile({'), name = at < 0 ? -1 : l.indexOf('name', at);
      if (name < 0) return;
      // (a name made on a line above: that line)
      const v = l.slice(name).match(/^name(?:: (\w+)(?: \+ '[^']*')?)?,/);
      const made = v ? lines.slice(0, i).reverse().find((x) => x.includes(`const ${v[1] ?? 'name'} =`)) ?? '' : l.slice(name);
      if (!/excelName\(|filledName\(|\.replace\(\/\[\\\\/.test(made)) bad.push(f + ': ' + made.trim().slice(0, 120));
    });
  }
  assert.deepEqual(bad, []);
});

test('F3: a file that cannot be written (open in Excel) is said, in place of what was said of the one before', async () => {
  const w = globalThis as { window?: unknown }, had = w.window, say: { t: unknown; about?: string }[] = [];
  let locked = false;
  w.window = { gt: { files: { writeBytes: async () => { if (locked) throw new Error("EBUSY: resource busy or locked, rename 'C:\\Out\\x.tmp' -> 'C:\\Out\\x.xlsx'"); } } } };
  try {
    const go = () => writeExport((t, o) => { say.push({ t, about: o?.about }); }, 'C:\\Out\\Sample - quantities.xlsx', () => new Uint8Array(1));
    assert.equal(await go(), true);
    locked = true;
    assert.equal(await go(), false);
  } finally { w.window = had; }
  assert.equal(say[1].t, 'Could not write Sample - quantities.xlsx (open in Excel?): EBUSY: resource busy or locked');
  assert.ok(say[0].about && say[0].about === say[1].about, 'about the same thing: the later takes the place of the earlier');
});

test('F3: every writer of a file for the user says when it could not', () => {
  const dir = join(import.meta.dirname, '../src/ui/takeoff'), bad: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.tsx')) continue;
    const parts = readFileSync(join(dir, f), 'utf8').split('saveFile({').slice(1);
    parts.forEach((p, i) => { if (!/writeExport\(|notWritten\(/.test(p.slice(0, 2200))) bad.push(f + ' ' + (i + 1)); });
  }
  assert.deepEqual(bad, []);
});
