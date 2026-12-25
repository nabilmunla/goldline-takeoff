// Which cut-outs come off an area is worked out once for a shape and kept (holesOk, geometry.ts): after any edit the take-off read
// again must be the one a PC opening the project now reads.
// run: npx tsx --test tests/r027-cutouts-kept.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { holesOk, polyInside, polysOverlap, type Pt } from '../src/engine/qto/geometry';
import type { Op } from '../src/engine/types';

const sq = (x: number, y: number, a: number) => [x, y, x + a, y, x + a, y + a, x, y + a];
const J = JSON.stringify;

test('kept cut-outs: the same take-off as one read afresh, after every edit', () => {
  const steps: Op[][] = [
    [['dwg:a', 'name', 'A'], ['dwg:a', 'path', 'a.pdf'], ['dwg:a', 'pages', 1], ['pg:dwg:a.0', 'sc', 0.1],
      ['ti:r', 'kind', 'room'], ['ti:r', 'name', 'Parking'], ['ti:r', 'rmh', 3], ['ti:r', 'cfw', true], ['ti:r', 'wc', 'PT-01'], ['ti:r', 'kc', 'SK-01'], ['ti:r', 'hs', 0.1], ['ti:r', 'fc', 'EP-01'],
      ['ti:a', 'kind', 'area'], ['ti:a', 'name', 'Slab'], ['ti:a', 'dmin', 1],
      ...['r', 'a'].flatMap((t): Op[] => [['sh:' + t, 'ti', 'ti:' + t], ['sh:' + t, 'dwg', 'dwg:a'], ['sh:' + t, 'pg', 0], ['sh:' + t, 'k', 'poly'], ['sh:' + t, 'p', J(sq(0, 0, 200))],
        // one free, one over it, one against the edge, one outside, a small one
        ['sh:' + t, 'holes', J([sq(20, 20, 20), sq(30, 30, 20), sq(0, 100, 20), sq(300, 0, 20), sq(150, 150, 5)])]])],
    [['sh:r', 'holes', J([sq(20, 20, 20), sq(60, 30, 20), sq(0.1, 100, 20), sq(170, 0, 20)])]],   // moved apart
    [['sh:r', 'p', J([0, 0, 200, 0, 200, 200, 50, 200, 50, 90, 0, 90])]],                          // the outline alone: one is outside now
    [['pg:dwg:a.0', 'sc', 0.05], ['pg:dwg:a.0', 'scy', 0.08]],                                     // the scale alone
    [['sh:a', 'b', J([0.3, 0, 0, 0])], ['ti:a', 'dmin', null]],
    [['sh:r', 'holes', null]],
    [['sh:r', 'holes', J([sq(20, 20, 20)])]],
  ];
  const live = new Store();
  steps.forEach((o, i) => {
    const put = (s: Store, ops: Op[], n: number) => s.apply({ s: `mabcdefgh.0000${n}.w`, w: 'w', u: 'A', t: 1, a: 'a', o: ops });
    put(live, o, i);
    const kept = buildQtoModel(live, null), anew = new Store();
    steps.slice(0, i + 1).forEach((x, n) => put(anew, x, n));
    const fresh = buildQtoModel(anew, null);
    assert.deepEqual(kept.qty, fresh.qty, 'step ' + i);
    assert.deepEqual(kept.fin.qty, fresh.fin.qty, 'step ' + i);
    assert.deepEqual(buildQtoModel(live, null).qty, fresh.qty, 'read twice, step ' + i);
    for (const s of kept.shapes) {
      const good: Pt[][] = [];
      assert.deepEqual(holesOk(s.holes, s.flat), s.holes.map((h) => { const ok = polyInside(h, s.flat) && !good.some((g) => polysOverlap(h, g)); if (ok) good.push(h); return ok; }));
    }
  });
  const first = new Store(); first.apply({ s: 'mabcdefgh.00000.w', w: 'w', u: 'A', t: 1, a: 'a', o: steps[0] });
  const q = buildQtoModel(first, null).qty;
  assert.equal(q.get('ti:r')!.badHoles, 2, 'the one over another and the one outside');
  assert.ok(Math.abs(q.get('ti:r')!.area - (400 - 4 - 4 - 0.25)) < 1e-9);
  assert.ok(Math.abs(q.get('ti:a')!.area - (400 - 4 - 4)) < 1e-9, 'the small one left in');
});
