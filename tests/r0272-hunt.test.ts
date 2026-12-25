// v0.27.2 what a bug hunt found before release: columns and voids with two people in one room, outlines moved, tags in the search, an elevation not drawn yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { ProjectSession } from '../src/engine/session';
import { createProject } from '../src/engine/projects';
import { buildQtoModel, type QtoModel } from '../src/engine/qto/model';
import { cutOutOps, moveOutlinesOps } from '../src/engine/qto/roomops';
import { ownership } from '../src/engine/qto/owners';
import { foundBy } from '../src/engine/qto/itemsearch';

const J = JSON.stringify, sq = (x: number, y: number, a: number) => [[x, y], [x + a, y], [x + a, y + a], [x, y + a]] as [number, number][];
// 0.1 m a point: a room of 10 x 10 x 3
const room = (id: string, x = 0, by = '', sh = id): Op[] => [['ti:' + id, 'kind', 'room'], ['ti:' + id, 'name', id], ['ti:' + id, 'rmh', 3], ['ti:' + id, 'cs', true], ['ti:' + id, 'wc', 'W'], ...outline(id, x, by, sh)];
const outline = (id: string, x: number, by: string, sh: string): Op[] => [['sh:' + sh, 'ti', 'ti:' + id], ['sh:' + sh, 'dwg', 'dwg:a'], ['sh:' + sh, 'pg', 0], ['sh:' + sh, 'k', 'poly'], ['sh:' + sh, 'p', J([x, 0, x + 100, 0, x + 100, 100, x, 100])], ...(by ? [['sh:' + sh, 'by', by] as Op] : [])];
const base: Op[] = [['dwg:a', 'name', 'a'], ['dwg:a', 'pages', 1], ['pg:dwg:a.0', 'sc', 0.1]];
const wall = (m: QtoModel, id: string) => Math.round(m.fin.qty.get('ti:' + id)!.byKey.get('wall')!.qty * 100) / 100;
function project(o: Op[]) { const s = new Store(); let n = 0; const add = (x: Op[]) => s.apply({ s: String(++n).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: x }); add([...base, ...o]); return { add, m: () => buildQtoModel(s, null) }; }

test('two people cut columns in one room: Ctrl+Z of the first leaves the colleague’s in the walls', async () => {
  const nodefs = createRequire(import.meta.url)('../electron/nodefs.cjs'), T = mkdtempSync(join(tmpdir(), 'gt-cut-')), tmp = () => mkdtempSync(join(T, 'd-'));
  const { dir } = await createProject(nodefs, tmp(), 'X', 'Ana', 'PC1', [...base, ...room('r'), ...outline('r', 200, '', 'r2')], undefined, 'takeoff');
  const open = async (u: string) => { const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: tmp(), user: u, account: u.toLowerCase(), host: 'PC-' + u, pollMs: 1e6, fullScanMs: 0, heartbeatMs: 1e6 } as never); await s.open(); return s; };
  const a = await open('Ana'), b = await open('Badr');
  const to = async (x: ProjectSession, y: ProjectSession) => { for (let i = 0; i < 300 && x.pendingCount; i++) await new Promise((r) => setTimeout(r, 10)); await y.tick(); };
  const m = (s: ProjectSession) => buildQtoModel(s.store, null), cut = (s: ProjectSession, sh: string, x: number) => { const mm = m(s); s.commit(cutOutOps(mm, mm.shapes.find((z) => z.id === sh)!, sq(x, 20, 6), true).ops, 'Cut-out'); };
  assert.equal(wall(m(a), 'r'), 240); cut(a, 'sh:r', 10); assert.equal(wall(m(a), 'r'), 247.2);
  // alone: one step takes it all back, and again
  a.undo(); assert.equal(wall(m(a), 'r'), 240); assert.equal(m(a).fin.roomById.get('ti:r')!.cfw, false); a.redo(); assert.equal(wall(m(a), 'r'), 247.2);
  await to(a, b); cut(b, 'sh:r2', 230); await to(b, a); assert.equal(wall(m(a), 'r'), 254.4);
  a.undo(); await to(a, b); assert.equal(wall(m(b), 'r'), 247.2, 'the colleague’s column stays a wall');
  await a.close(); await b.close(); rmSync(T, { recursive: true, force: true });
});

test('a column in my own outline of a room a colleague drew another outline of: mine to cut', () => {
  const p = project([...room('r', 0, 'ana'), ...outline('r', 200, 'sara', 'r2')]), m = p.m(), own = (o: Op[]) => ownership(m, o, 'ana', false, { boq: true } as never).locked.map((s) => s.id);
  assert.deepEqual(own(cutOutOps(m, m.shapes.find((s) => s.id === 'sh:r')!, sq(10, 10, 6), true).ops), []);
  assert.deepEqual(own([['ti:r', 'cfw', true], ['ti:r', 'wc', 'X']]), ['sh:r2'], 'the room’s settings by themselves: as before');
  p.add([['sh:r2', 'holes', J([[210, 10, 216, 10, 216, 16, 210, 16]])]]); const m2 = p.m(); assert.deepEqual(ownership(m2, [['ti:r', 'cfw', true]], 'ana', false, { boq: true } as never).locked.map((s) => s.id), ['sh:r2'], 'a colleague’s cut-out would move');
});

test('an outline moved to another room takes its columns along; into a room set the other way it is said', () => {
  const p = project([...room('a'), ...room('b', 200)]); p.add(cutOutOps(p.m(), p.m().shapes.find((s) => s.id === 'sh:a')!, sq(10, 10, 6), true).ops); assert.equal(wall(p.m(), 'a'), 127.2);
  const r = moveOutlinesOps(p.m(), ['sh:a'], 'ti:b'); assert.equal(r.note, ''); p.add(r.ops); assert.equal(wall(p.m(), 'b'), 247.2, '120 + 127.20');
  const q = project([...room('a'), ...room('b', 200), ['sh:b', 'holes', J([[210, 10, 216, 10, 216, 16, 210, 16]])]]); q.add(cutOutOps(q.m(), q.m().shapes.find((s) => s.id === 'sh:a')!, sq(10, 10, 6), true).ops);
  const r2 = moveOutlinesOps(q.m(), ['sh:a'], 'ti:b'); assert.match(r2.note, /do not count as walls/); assert.equal(r2.ops.length, 1);
});

test('found: a counted door, a renamed door in a room, a beam by its type’s name, a tag on a segment; never by an id', () => {
  const m = project([...room('r'), ['ds:1', 'tag', 'D-11'], ['ds:1', 'w', 0.9], ['ds:1', 'h', 2.1], ['bt:q7', 'name', 'B12'], ['bt:q7', 'w', 0.3], ['bt:q7', 'd', 0.6],
    ['ti:c', 'kind', 'count'], ['ti:c', 'name', 'Doors'], ['sh:c', 'ti', 'ti:c'], ['sh:c', 'dwg', 'dwg:a'], ['sh:c', 'pg', 0], ['sh:c', 'k', 'pt'], ['sh:c', 'p', '[5,5]'], ['sh:c', 'door', 'ds:1'],
    ['ti:b', 'kind', 'line'], ['ti:b', 'sk', 'beam'], ['ti:b', 'name', 'Beams'], ['ti:b', 'bt', 'bt:q7'], ['sh:l', 'ti', 'ti:b'], ['sh:l', 'dwg', 'dwg:a'], ['sh:l', 'pg', 0], ['sh:l', 'k', 'line'], ['sh:l', 'p', '[0,0,50,0]'], ['sh:l', 'sg', J(['TB-7'])]]).m();
  const f = (q: string) => m.items.filter((i) => foundBy(m, i, q)).map((i) => i.name).sort().join();
  assert.equal(f('d-11'), 'Doors'); assert.equal(f('b12'), 'Beams'); assert.equal(f('tb-7'), 'Beams'); assert.equal(f('q7'), ''); assert.equal(f('bt:'), '');
});

test('an elevation that stands for whole walls and is not drawn: said, the main finish has lost them already', () => {
  const p = project([...room('r'), ['ti:e', 'kind', 'area'], ['ti:e', 'name', 'Marble'], ['ti:e', 'rm', 'ti:r'], ['ti:e', 'rk', 'add'], ['ti:e', 'rcat', 'wall'], ['ti:e', 'wa', true], ['ti:e', 'wr', true], ['sh:w', 'ti', 'ti:e'], ['sh:w', 'dwg', 'dwg:a'], ['sh:w', 'pg', 0], ['sh:w', 'k', 'line'], ['sh:w', 'p', '[0,0,100,0]']]);
  const q = p.m().fin.qty.get('ti:r')!; assert.equal(wall(p.m(), 'r'), 90); assert.match(q.byKey.get('ti:e')!.note ?? '', /^Not drawn yet/);
});
