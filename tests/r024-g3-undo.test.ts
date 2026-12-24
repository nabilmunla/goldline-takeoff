// v0.24, review 4.7b (B1, B2): Undo and Redo beside a colleague's work. The scale of a sheet goes back whole or not at all, and a
// refused step is said once and passed by the next Undo. Real sessions on a real folder; every test failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import * as ses from '../src/engine/session';
import { Clock } from '../src/engine/hlc';
import { createProject } from '../src/engine/projects';
import { buildQtoModel } from '../src/engine/qto/model';
import { pageScaleOps } from '../src/engine/qto/pagescale';
import type { Op } from '../src/engine/types';

const nodefs = createRequire(import.meta.url)('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'gt-g3u-'));
type S = ses.ProjectSession;
async function open(dir: string, user: string): Promise<S> {
  const s = new ses.ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: tmp(), user, account: user.toLowerCase(), host: 'PC-' + user, pollMs: 1e6, fullScanMs: 0, heartbeatMs: 1e6 });
  await s.open();
  return s;
}
const flush = async (s: S) => { for (let i = 0; i < 200 && s.pendingCount; i++) await new Promise((r) => setTimeout(r, 10)); };
const sheets = (n = 1): Op[] => [
  ['dwg:a', 'name', 'a.pdf'], ['dwg:a', 'pages', n], ['ti:t', 'name', 'T'], ['ti:t', 'kind', 'area'],
  ...Array.from({ length: n }, (_, i): Op[] => [[`sh:${i}`, 'ti', 'ti:t'], [`sh:${i}`, 'dwg', 'dwg:a'], [`sh:${i}`, 'pg', i], [`sh:${i}`, 'k', 'poly'], [`sh:${i}`, 'p', '[0,0,10,0,10,10,0,10]']]).flat(),
];
/** two PCs on one take-off; `to(from, on)`: what one wrote is read by the other */
async function pair(first: Op[], run: (a: S, b: S, to: (from: S, on: S) => Promise<void>) => Promise<void>) {
  const { dir } = await createProject(nodefs, tmp(), 'X', 'Ana', 'PC1', first, undefined, 'takeoff');
  const a = await open(dir, 'Ana'), b = await open(dir, 'Badr');
  try { await run(a, b, async (from, on) => { await flush(from); await on.tick(); }); } finally { await a.close(); await b.close(); }
}
const page = { w: 2384, h: 1684 };
const area = (s: S) => { const q = buildQtoModel(s.store, null).qty.get('ti:t')!; return q.area ? +q.area.toFixed(4) : 0; };
const scale = (s: S, o: Omit<Parameters<typeof pageScaleOps>[1], 'targets'>, pgs = [0]) => { s.commit(pageScaleOps(buildQtoModel(s.store, null), { targets: pgs.map((pg) => ({ dwg: 'dwg:a', pg })), page, ...o }).ops, 'Scale'); };
const fields = (s: S, id: string) => ['sc', 'scl', 'scy', 'scyl', 'scy0', 'scyl0', 'w', 'h'].map((f) => s.store.get(id, f) ?? null);

test('B1: a colleague corrected one direction of my scale: my Ctrl+Z puts nothing of it back, and says whose change it was', async () => {
  const cases: [string, Parameters<typeof scale>[1], Parameters<typeof scale>[1]][] = [
    ['up-down corrected', { sc: 0.1, label: '1:100' }, { sc: 0.2, label: '1:200', dir: 'y' }],
    ['across corrected', { sc: 0.1, label: '1:100', y: { sc: 0.2, label: '1:200' } }, { sc: 0.3, label: '1:300', dir: 'x' }],
    ['both', { sc: 0.1, label: '1:100' }, { sc: 0.05, label: '1:50' }],
    ['the same scale again', { sc: 0.1, label: '1:100' }, { sc: 0.1, label: '1:100' }],
  ];
  for (const [what, mine, his] of cases) await pair(sheets(), async (a, b, to) => {
    scale(a, mine);
    await to(a, b);
    scale(b, his);
    await to(b, a);
    const was = area(b), f = fields(b, 'pg:dwg:a.0');
    const r = a.undo()!;
    await to(a, b);
    assert.equal(area(b), was, what + ': the quantity stays');
    assert.deepEqual(fields(b, 'pg:dwg:a.0'), f, what);
    assert.equal(r.refused, true, what);
    assert.deepEqual(r.who, ['Badr']);
    assert.equal(ses.undoText(r, 'undo'), 'Not undone: Badr has changed the scale of the sheet since. Nothing was changed. Ctrl+Z again goes to the step before.');
  });
});

test('B1: a change of one direction only: the other one, set by a colleague since, counts too', async () => {
  await pair(sheets(), async (a, b, to) => {
    scale(a, { sc: 0.1, label: '1:100' });
    scale(a, { sc: 0.3, label: '1:300', dir: 'x' }); // (writes across, not scy)
    await to(a, b);
    scale(b, { sc: 0.2, label: '1:200', dir: 'y' });
    await to(b, a);
    const was = area(a);
    assert.equal(a.undo()!.refused, true);
    assert.equal(area(a), was);
    // and the step before it is about the same scale: refused as well, not half of it
    assert.equal(a.undo()!.refused, true);
    assert.equal(area(a), was);
  });
});

test('B1: Redo of a scale a colleague has set since the Undo: his stays', async () => {
  await pair(sheets(), async (a, b, to) => {
    scale(a, { sc: 0.1, label: '1:100' });
    a.undo();
    assert.equal(area(a), 0, 'the first scale of a sheet is taken back');
    await to(a, b);
    scale(b, { sc: 0.2, label: '1:200', y: { sc: 0.4, label: '1:400' } });
    await to(b, a);
    const was = area(a), r = a.redo()!;
    assert.equal(r.refused, true);
    assert.equal(area(a), was);
    assert.equal(ses.undoText(r, 'redo'), 'Not redone: Badr has changed the scale of the sheet since. Nothing was changed. Ctrl+Y again goes to the step after.');
  });
});

test('B1: many sheets in one step: only the corrected one stays, and it is said', async () => {
  await pair(sheets(3), async (a, b, to) => {
    scale(a, { sc: 0.1, label: '1:100' }, [0, 1, 2]);
    await to(a, b);
    scale(b, { sc: 0.2, label: '1:200', dir: 'y' }, [1]);
    await to(b, a);
    const f = fields(a, 'pg:dwg:a.1');
    const r = a.undo()!;
    assert.deepEqual([r.refused, r.skipped, r.scales, r.who], [undefined, 1, 1, ['Badr']]);
    assert.equal(ses.undoText(r, 'undo'), 'Undone. The scale of one sheet was left as it is, because Badr changed it since.');
    assert.deepEqual(fields(a, 'pg:dwg:a.1'), f);
    assert.equal(a.store.get('pg:dwg:a.0', 'sc') ?? null, null);
    a.redo();
    assert.equal(a.store.get('pg:dwg:a.0', 'sc'), 0.1);
    assert.deepEqual(fields(a, 'pg:dwg:a.1'), f, 'Redo leaves his too');
  });
});

test('B1: my own scales one after the other are still taken back one by one', async () => {
  await pair(sheets(), async (a) => {
    const seen: number[] = [area(a)];
    for (const o of [{ sc: 0.1, label: '1:100' }, { sc: 0.2, label: '1:200', dir: 'y' as const }, { sc: 0.3, label: '1:300', dir: 'x' as const }, { sc: 0.3, label: '1:300' }]) { scale(a, o); seen.push(area(a)); }
    for (let i = seen.length - 2; i >= 0; i--) { assert.deepEqual(a.undo(), { skipped: 0 }); assert.equal(area(a), seen[i]); }
    for (let i = 1; i < seen.length; i++) { assert.deepEqual(a.redo(), { skipped: 0 }); assert.equal(area(a), seen[i]); }
  });
});

test('B1: a viewport with its own scale, changed by a colleague: my Undo of drawing it is refused; drawn and undone alone it goes', async () => {
  const sr: Op[] = [['sr:1', 'dwg', 'dwg:a'], ['sr:1', 'pg', 0], ['sr:1', 'r', '[0,0,20,20]'], ['sr:1', 'sc', 0.2], ['sr:1', 'scl', '1:200']];
  await pair(sheets(), async (a, b, to) => {
    scale(a, { sc: 0.1, label: '1:100' });
    a.commit(sr, 'Viewport');
    await to(a, b);
    const own = area(a);
    a.undo(); assert.notEqual(area(a), own);
    a.redo(); assert.equal(area(a), own);
    await to(a, b);
    b.commit([['sr:1', 'scy', 0.4], ['sr:1', 'scyl', '1:400']], 'x'); // (nothing writes this today: a later version may)
    await to(b, a);
    const was = area(a), r = a.undo()!;
    assert.equal(r.refused, true);
    assert.equal(area(a), was);
    b.undo();
    assert.equal(area(b), own);
  });
});

/** a wall split by me, one part of it worked on by the colleague since */
const SPLIT: Op[] = [['sh:0', 'del', true], ['sh:p1', 'ti', 'ti:t'], ['sh:p2', 'ti', 'ti:t']];

test('B2: a refused Undo is said, the next one undoes the step below, and Redo brings back just that', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['ti:t', 'name', 'first']], 'Rename');
    a.commit([['ti:t', 'color', 'red']], 'Colour');
    a.commit(SPLIT, 'Split');
    await to(a, b);
    b.commit([['sh:p2', 'p', '[5,0,11,0]']], 'moved');
    await to(b, a);
    const r = a.undo()!;
    assert.equal(r.refused, true);
    assert.match(ses.undoText(r, 'undo')!, /^Not undone: Badr has worked on what it made since \(a part of the split, the joined length\)\. Nothing was changed\. Ctrl\+Z again goes to the step before\.$/);
    assert.equal(a.store.get('ti:t', 'color'), 'red', 'nothing was undone');
    const r2 = a.undo()!;
    assert.deepEqual([r2.refused, r2.passed], [undefined, 1]);
    assert.equal(ses.undoText(r2, 'undo'), 'Undone. A later step was passed over, because Badr changed what it made.');
    assert.equal(a.store.get('ti:t', 'color') ?? null, null);
    assert.equal(a.store.get('ti:t', 'name'), 'first', 'one step a time');
    assert.equal(a.store.get('sh:0', 'del'), true, 'the split stands');
    a.undo();
    assert.equal(a.store.get('ti:t', 'name'), 'T');
    const end = a.undo()!;
    assert.deepEqual([end.refused, end.end], [true, true]);
    assert.match(ses.undoText(end, 'undo')!, /^Nothing more to undo/);
    a.redo(); a.redo();
    assert.deepEqual([a.store.get('ti:t', 'name'), a.store.get('ti:t', 'color')], ['first', 'red']);
    assert.equal(a.redo(), null, 'nothing is done twice');
    assert.equal(a.store.get('sh:p2', 'p'), '[5,0,11,0]', 'his work is untouched all along');
    // a new step after it is undone first, as ever
    a.commit([['ti:t', 'name', 'later']], 'Rename');
    a.undo();
    assert.equal(a.store.get('ti:t', 'name'), 'first');
  });
});

test('B2: the drawing of a wall whose split was refused: never the wall beside its parts', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['sh:w', 'ti', 'ti:t'], ['sh:w', 'p', '[0,0,9,0]']], 'Draw');
    // two shapes joined, the joined one split: below the refused split, the join
    a.commit([['sh:0', 'del', true], ['sh:w', 'del', true], ['sh:j', 'ti', 'ti:t']], 'Join');
    a.commit([['sh:j', 'del', true], ['sh:p1', 'ti', 'ti:t'], ['sh:p2', 'ti', 'ti:t']], 'Split');
    await to(a, b);
    b.commit([['sh:p2', 'p', '[5,0,11,0]']], 'moved');
    await to(b, a);
    const live = () => ['sh:0', 'sh:w', 'sh:j', 'sh:p1', 'sh:p2'].filter((id) => a.store.ents.has(id) && a.store.get(id, 'del') !== true);
    for (let i = 0; i < 6; i++) { a.undo(); assert.deepEqual(live(), ['sh:p1', 'sh:p2'], 'Undo ' + (i + 1)); }
    for (let i = 0; i < 6; i++) { a.redo(); assert.deepEqual(live(), ['sh:p1', 'sh:p2'], 'Redo ' + (i + 1)); }
  });
});

test('B2: Redo of a split whose original a colleague has worked on since is refused, and the next Redo passes it', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit(SPLIT, 'Split');
    a.commit([['ti:t', 'color', 'red']], 'Colour');
    a.undo(); a.undo();
    await to(a, b);
    b.commit([['sh:0', 'p', '[0,0,20,0,20,20,0,20]']], 'moved');
    await to(b, a);
    const r = a.redo()!;
    assert.equal(r.refused, true);
    assert.match(ses.undoText(r, 'redo')!, /^Not redone: Badr has worked on what it takes away since .* Ctrl\+Y again goes to the step after\.$/);
    assert.notEqual(a.store.get('sh:0', 'del'), true, 'his shape stays');
    assert.equal(a.store.get('sh:p1', 'del'), true);
    const r2 = a.redo()!;
    assert.equal(r2.passed, 1);
    assert.equal(a.store.get('ti:t', 'color'), 'red');
    assert.match(ses.undoText(r2, 'redo')!, /^Redone\. An earlier step was passed over, because Badr/);
  });
});

test('B2: a colleague changed the same thing and took it back: he has written there, so my step stays refused, and the next Undo goes past it', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['ti:t', 'color', 'red']], 'Colour');
    a.commit([['ti:t', 'name', 'mine']], 'Rename');
    await to(a, b);
    b.commit([['ti:t', 'name', 'his']], 'Rename');
    await to(b, a);
    assert.equal(a.undo()!.refused, true, 'nothing of it could be put back');
    b.undo();
    await to(b, a);
    const r = a.undo()!;
    assert.deepEqual([r.passed, r.passedWho], [1, ['Badr']]);
    assert.equal(a.store.get('ti:t', 'name'), 'mine');
    assert.equal(a.store.get('ti:t', 'color'), null);
  });
});

test('B2: the Undo button of a message undoes its own step or none', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['ti:t', 'color', 'red']], 'Colour');
    a.commit(SPLIT, 'Split');
    const mark = a.undoMark();
    await to(a, b);
    b.commit([['sh:p2', 'p', '[5,0,11,0]']], 'moved');
    await to(b, a);
    for (let i = 0; i < 3; i++) assert.equal((a.undoIfTop(mark) as ses.StepResult).refused, true);
    assert.equal(a.store.get('ti:t', 'color'), 'red');
  });
});

// ---- review C4: a step hands on only what it did, and the history is asked before every Undo and Redo

test('C4: Undo, Redo, Undo of a scale on two sheets, one corrected by a colleague: his sheet is never touched', async () => {
  await pair(sheets(2), async (a, b, to) => {
    scale(a, { sc: 0.1, label: '1:100' }, [0, 1]);
    scale(a, { sc: 0.2, label: '1:200', dir: 'x' }, [0, 1]);
    await to(a, b);
    scale(b, { sc: 0.3, label: '1:300', dir: 'y' }, [1]);
    await to(b, a);
    const his = fields(a, 'pg:dwg:a.1');
    const one: unknown[] = [];
    for (const go of ['undo', 'redo', 'undo', 'redo'] as const) { a[go](); one.push(a.store.get('pg:dwg:a.0', 'sc')); assert.deepEqual(fields(a, 'pg:dwg:a.1'), his, go); }
    assert.deepEqual(one, [0.1, 0.2, 0.1, 0.2]);
  });
});

test('C4: Undo, Redo, Undo of a paste of two, one redrawn by a colleague: his is never put in the bin', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['sh:n1', 'p', '[0,0,1,1]'], ['sh:n2', 'p', '[0,0,1,1]']], 'Paste');
    await to(a, b);
    b.commit([['sh:n2', 'p', '[0,0,9,9]']], 'Larger');
    await to(b, a);
    for (const go of ['undo', 'redo', 'undo'] as const) { a[go](); assert.notEqual(a.store.get('sh:n2', 'del'), true, go); assert.equal(a.store.get('sh:n1', 'del') === true, go === 'undo'); }
  });
});

test('C4: a colleague has measured on the item I made: my Undo does not take the item from under his shape', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['ti:n', 'name', 'New'], ['ti:n', 'kind', 'area']], 'New item');
    await to(a, b);
    b.commit([['sh:b', 'ti', 'ti:n'], ['sh:b', 'dwg', 'dwg:a'], ['sh:b', 'pg', 0], ['sh:b', 'k', 'poly'], ['sh:b', 'p', '[0,0,10,0,10,10,0,10]']], 'Shape');
    await to(b, a);
    const r = a.undo()!;
    assert.deepEqual([r.refused, r.who], [true, ['Badr']]);
    assert.notEqual(a.store.get('ti:n', 'del'), true);
  });
});

test('C4: his change arrives late, under my Undo: the history shows it, and my Redo leaves his alone', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['sh:0', 'p', '[0,0,5,0,5,5,0,5]']], 'Move');
    await to(a, b);
    await new Promise((r) => setTimeout(r, 5));
    b.commit([['sh:0', 'p', '[0,0,7,0,7,7,0,7]']], 'Move'); // not read by Ana yet
    await new Promise((r) => setTimeout(r, 5));
    a.undo();
    await to(b, a);
    const r = a.redo()!;
    assert.deepEqual([r.refused, r.who], [true, ['Badr']]);
  });
});

test('C4: a cut that keeps the first piece (its outline changed, the rest new) goes back whole or not at all', async () => {
  await pair(sheets(), async (a, b, to) => {
    a.commit([['sh:0', 'p', '[0,0,5,0,5,10,0,10]'], ...(['ti', 'dwg', 'pg', 'k'].map((f) => ['sh:r', f, a.store.get('sh:0', f)!] as Op)), ['sh:r', 'p', '[5,0,10,0,10,10,5,10]']], 'Cut');
    await to(a, b);
    b.commit([['sh:r', 'p', '[5,0,12,0,12,10,5,10]']], 'Larger');
    await to(b, a);
    const was = area(a), r = a.undo()!;
    assert.deepEqual([r.refused, r.replaced], [true, true]);
    assert.equal(area(a), was, 'never the whole one beside a piece of it');
  });
});

test('C4: 3,000 made-up days of two people: nothing Badr did is changed by an Undo or Redo of Ana, and no split stands beside its original', () => {
  const quiet = { ...nodefs, append: async () => {}, writeAtomic: async () => {} };
  let st = 24;
  const rnd = (n: number) => { st = (st + 0x6d2b79f5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) % n; }; // mulberry32
  const SC = ['sc', 'scl', 'scy', 'scyl'];
  let acted = 0;
  for (let run = 0; run < 3000; run++) {
    const s = new ses.ProjectSession({ fs: quiet, localFs: quiet, projectDir: 'C:/x', localDir: 'C:/y', user: 'Ana', account: 'ana', host: 'P', pollMs: 1e9, fullScanMs: 1e9, heartbeatMs: 1e9 });
    (s as unknown as { pump: () => void }).pump = () => {};
    const bc = new Clock('badr@x'), trail: string[] = [];
    const get = (id: string, f: string) => s.store.get(id, f) ?? null, live = () => [...s.store.ents.keys()].filter((e) => e.startsWith('sh:') && get(e, 'del') !== true);
    const his = new Map<string, unknown>(), splits: [string, string[]][] = [];
    let n = 0;
    const mk = (id: string): Op[] => [[id, 'p', 'P' + id], [id, 'c', 'red']];
    const now = (k: string) => { const [id, f] = k.split('|'); return f === 'scale' ? JSON.stringify(SC.map((x) => get(id, x))) : f === 'there' ? get(id, 'del') !== true : get(id, f); };
    const ana = (ops: Op[], l: string) => {
      for (const [e, f] of ops) { his.delete(e + '|' + f); if (SC.includes(f)) his.delete(e + '|scale'); if (f === 'del') for (const k of [...his.keys()]) if (k.startsWith(e + '|')) his.delete(k); }
      s.commit(ops, l); trail.push(`Ana ${l} ${JSON.stringify(ops)}`);
    };
    const badr = (ops: Op[], ...keys: string[]) => {
      bc.observe(s.store.top); s.store.apply({ s: bc.tick(), w: 'badr@x', u: 'Badr', t: 1, o: ops }); trail.push('Badr ' + JSON.stringify(ops));
      for (const k of keys) his.set(k, now(k));
    };
    ana([...mk('sh:o1'), ...mk('sh:o2'), ...['pg:1', 'pg:2'].flatMap((p): Op[] => [[p, 'sc', 1], [p, 'scl', 'a']])], 'start');
    for (let k = 0; k < 14; k++) {
      const l = live(), e = l[rnd(l.length || 1)], r = rnd(14);
      if (r < 5) {
        const t = rnd(7), a = 'sh:n' + ++n, b = 'sh:n' + ++n;
        if (t === 0) ana([...mk(a), ...mk(b)], 'paste');
        else if (t === 1 && e) { ana([[e, 'del', true], ...mk(a), ...mk(b)], 'split'); splits.push([e, [a, b]]); }
        else if (t === 2 && e) ana([[e, 'p', 'm' + n], [e, 'c', 'blue']], 'move');
        else if (t === 3 && e) ana([[e, 'del', true]], 'delete');
        else if (t === 4 && e) ana([[e, 'holes', 'h' + n]], 'hole');
        else ana(['pg:1', 'pg:2'].flatMap((p): Op[] => (t === 5 ? [[p, 'sc', n], [p, 'scl', 's' + n]] : [[p, 'scy', n], [p, 'scyl', 's' + n]])), 'scale');
      } else if (r < 8) {
        const t = rnd(4), v = 'b' + ++n, p = 'pg:' + (1 + rnd(2));
        if (t === 0) badr(rnd(2) ? [[p, 'sc', v], [p, 'scl', v]] : [[p, 'scy', v], [p, 'scyl', v]], p + '|scale');
        else if (e) { const f = ['p', 'c', 'holes'][t - 1]; badr([[e, f, v]], `${e}|${f}`, e + '|there'); }
      } else {
        const d = r < 11 ? 'undo' : 'redo', x = s[d]();
        trail.push(`Ana ${d} -> ${JSON.stringify(x)}`);
        if (x && !x.refused) acted++;
      }
      for (const [key, v] of his) assert.equal(now(key), v, key + '\n' + trail.join('\n'));
      for (const [o, parts] of splits) assert.ok(!(get(o, 'del') !== true && parts.some((x) => get(x, 'del') !== true)), `${o} beside its parts\n` + trail.join('\n'));
    }
  }
  assert.ok(acted > 5000, 'enough was undone and redone: ' + acted);
});
