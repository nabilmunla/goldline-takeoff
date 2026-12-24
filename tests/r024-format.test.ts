// 0.24.0, data format 15: a take-off is marked (older apps open it view only) by a room's part drawn on another sheet
// (sh: xo), an area with a height (ti: ah), a link to its wall area (lk: q = warea) or to a door's subframe (q = sfr) - and by nothing else of 0.24.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/engine/store';
import { ProjectSession } from '../src/engine/session';
import { createProject } from '../src/engine/projects';
import { buildQtoModel } from '../src/engine/qto/model';
import { needsFormat24 } from '../src/engine/qto/v24';
import { newItemOps, shapeOps, linkOps } from '../src/engine/qto/ops';
import { BASE_FORMAT, DATA_FORMAT, FORMAT_HUB, FORMAT_V24, FORMAT_V25 } from '../src/engine/version';
import type { FsApi, Op } from '../src/engine/types';

const nodefs: FsApi = createRequire(import.meta.url)('../electron/nodefs.cjs');
const tmp = () => mkdtempSync(join(tmpdir(), 'r024-format-'));

const YES: [string, Op][] = [['a part of a room on another sheet', ['sh:c', 'xo', 'sh:r']], ['the height of an area', ['ti:a', 'ah', 3]], ['a link to the wall area', ['lk:1', 'q', 'warea']], ['a link to a subframe', ['lk:1', 'q', 'sfr']]];

test('format 15: each of the four marks, alone and among other changes', () => {
  assert.equal(FORMAT_V24, 15); assert.equal(FORMAT_V25, 16); assert.equal(DATA_FORMAT, FORMAT_V25); assert.equal(FORMAT_HUB, 14);
  for (const [what, op] of YES) {
    assert.equal(needsFormat24([op]), true, what);
    assert.equal(needsFormat24([['ti:a', 'name', 'Shaft'], op, ['ti:a', 'color', '#111']]), true, what);
  }
});

test('format 15: what 0.24 writes besides, and the marks taken away again, mark nothing', () => {
  const none = buildQtoModel(new Store(), null);
  const area = newItemOps(none, 'nabil', 'area');
  const no: Op[] = [
    ...area.ops, ...shapeOps(area.id, 'd1', 0, 'poly', [[0, 0], [9, 0], [9, 9]], 'nabil').ops, ...linkOps(area.id, 'b:l1', 'area').ops,
    // a scale typed for the sheet; its name; another sheet put in place over it
    ['pg:d1.0', 'sc', 0.0264], ['pg:d1.0', 'scl', '1:75'], ['dwg:d1', 'title', 'Ground floor'], ['oa:x', 'p', 'd1.0|d2.0'], ['oa:x', 'm', '[1,0,0,1,0,0]'],
    // a wall's height, a thickness, a project's name
    ['ti:w', 'h', 3], ['ti:a', 'd', 0.2], ['ds:1', 'sf', 'off'], ['project', 'name', 'Tower'],
    // the three, emptied (undo, height taken out); a height of 0; the same letters on something else
    ['sh:c', 'xo', null], ['ti:a', 'ah', null], ['ti:a', 'ah', 0], ['lk:1', 'q', null], ['ti:a', 'xo', 'sh:r'], ['sh:c', 'ah', 3], ['fl:1', 'q', 'warea'], ['ti:a', 'name', 'warea'],
  ];
  for (const op of no) assert.equal(needsFormat24([op]), false, JSON.stringify(op));
  assert.equal(needsFormat24(no), false);
  assert.equal(needsFormat24([]), false);
});

test('format 15: the model reads the new fields and they change no figure yet', () => {
  const ops: Op[] = [['pg:d1.0', 'sc', 1], ['ti:a', 'kind', 'area'], ['ti:a', 'name', 'Shaft'], ['sh:a', 'ti', 'ti:a'], ['sh:a', 'dwg', 'd1'], ['sh:a', 'pg', 0], ['sh:a', 'k', 'poly'], ['sh:a', 'p', '[0,0,2,0,2,3,0,3]']];
  const build = (more: Op[]) => { const s = new Store(); s.apply({ s: '0000000001~t', w: 't', u: 't', a: 't', t: 0, o: [...ops, ...more] }); return buildQtoModel(s, null); };
  const was = build([]), now = build([['ti:a', 'ah', 3], ['sh:a', 'xo', 'sh:r'], ['lk:1', 'ti', 'ti:a'], ['lk:1', 'to', 'b:l1'], ['lk:1', 'q', 'warea']]);
  assert.equal(now.itemById.get('ti:a')!.ah, 3);
  assert.equal(now.shapes[0].xo, 'sh:r');
  assert.equal(now.links[0].q, 'warea', 'not taken for the plan area');
  assert.equal(was.itemById.get('ti:a')!.ah, undefined);
  assert.equal(now.qty.get('ti:a')!.area, was.qty.get('ti:a')!.area);
  assert.equal(now.qty.get('ti:a')!.perim, 10);
});

test('format 15: a 0.23 app opens a marked take-off view only; an unmarked one as before', async () => {
  const { dir } = await createProject(nodefs, tmp(), 'Shaft', 'Omar', 'PC1', []);
  const open = async (user: string, appVersion: string, dataFormat: number) => {
    const s = new ProjectSession({ fs: nodefs, localFs: nodefs, projectDir: dir, localDir: tmp(), user, account: user.toLowerCase(), host: 'PC-' + user, pollMs: 60000, fullScanMs: 0, heartbeatMs: 60000, appVersion, dataFormat, markFormat: BASE_FORMAT });
    await s.open();
    return s;
  };
  // (as TakeoffView's commit does it)
  const commit = (s: ProjectSession, ops: Op[]) => { if (needsFormat24(ops)) s.needFormat(FORMAT_V24); s.commit(ops, 'test'); };
  const a = await open('Omar', '0.24.0', DATA_FORMAT);
  commit(a, [['ti:a', 'kind', 'area'], ['ti:a', 'name', 'Shaft']]);
  await a.close();
  const b = await open('Sara', '0.23.2', FORMAT_HUB);
  assert.equal(b.readOnly, false, 'nothing of 0.24 in it yet');
  await b.close();
  const c = await open('Omar', '0.24.0', DATA_FORMAT);
  commit(c, [['ti:a', 'ah', 3]]);
  assert.equal(c.formatSeen().fmt, 15);
  assert.equal(c.readOnly, false);
  await c.close();
  const d = await open('Sara', '0.23.2', FORMAT_HUB);
  assert.equal(d.readOnly, true);
  await d.close();
});
