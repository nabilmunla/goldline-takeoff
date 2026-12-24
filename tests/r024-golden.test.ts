// Golden totals (PLAN 0.3): no quantity of an existing project changes while 0.24.0 is built. The files of
// tests/golden hold projects as stored input and every figure 0.23.2 (f5cfbff) got from them - take-off
// quantities, BOQ lines' linked quantities, Finalize rows, filled-copy targets; here the current code works them
// out again. Equal within 1e-9; only what a golden file names is looked at (new fields may be added).
// Made again only from the reference code: npx tsx tests/gen/make-golden.ts <folder of 0.23.2>
// GT_GOLDEN_LOCAL=<folder> and GT_BOQ_SAMPLES=<folder>: where the real BOQs' golden file and files are
// (default ../golden-local and ../samples/boq, outside git; skipped when they are not there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compare, loadEngine, recordBoqFile, recordProject, type GoldenFile } from './helpers/golden';

const REPO = resolve(import.meta.dirname, '..');
const DIR = join(REPO, 'tests', 'golden');
const FIXTURES = join(REPO, 'tests', 'fixtures');
const LOCAL = join(process.env.GT_GOLDEN_LOCAL ?? join(REPO, '..', 'golden-local'), 'boq.json');
const SAMPLES = process.env.GT_BOQ_SAMPLES ?? join(REPO, '..', 'samples', 'boq');
const E = await loadEngine(REPO);

const SHOWN = 15;
const report = (moved: string[]) => moved.slice(0, SHOWN).join('\n') + (moved.length > SHOWN ? `\n… and ${moved.length - SHOWN} more` : '');
const read = (f: string): GoldenFile => JSON.parse(readFileSync(f, 'utf8'));

const sets = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
test('golden totals: the files are there', () => assert.deepEqual(sets, ['fixtures.json', 'invented.json', 'suite.json']));

for (const file of sets) {
  const g = read(join(DIR, file));
  const known = new Set(g.known);
  test(`golden totals (${g.made}): ${file.replace('.json', '')}, ${g.projects.length} projects`, async () => {
    const moved: string[] = [];
    for (const p of g.projects) {
      // (the old-format sample projects are not in the public copy of the source)
      if ([p, ...(p.hub?.takeoffs ?? [])].some((x) => x.fixture && !existsSync(join(FIXTURES, x.fixture)))) continue;
      try {
        const now = await recordProject(E, p, FIXTURES);
        for (const d of compare(p, now, known)) moved.push(`[${p.name}] ${d}`);
      } catch (e) {
        moved.push(`[${p.name}] could not be worked out: ${(e as Error).stack}`);
      }
    }
    assert.ok(moved.length === 0, `${moved.length} figures moved:\n${report(moved)}`);
  });
}

test('golden totals: the real BOQs read the same (local only)', { skip: !(existsSync(LOCAL) && existsSync(SAMPLES)) && 'no real BOQs here' }, () => {
  const g = read(LOCAL);
  const known = new Set(g.known);
  const moved: string[] = [];
  for (const p of g.projects) {
    const path = join(SAMPLES, p.name);
    if (!existsSync(path)) continue;
    const now = recordBoqFile(E, p.name.split('/').pop()!, new Uint8Array(readFileSync(path)));
    for (const d of compare(p, now, known)) moved.push(`[${p.name}] ${d}`);
  }
  assert.ok(moved.length === 0, `${moved.length} figures moved:\n${report(moved)}`);
});
