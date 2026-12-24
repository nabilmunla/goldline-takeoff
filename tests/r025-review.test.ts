// v0.25.0 what the Engineer's review of the joined version found (backups, format 16, roles, private walls)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/engine/store';
import { buildQtoModel } from '../src/engine/qto/model';
import { holdsFormat25, needsFormat25 } from '../src/engine/qto/v25';
import { roomsBeside } from '../src/engine/qto/openclash';
import { undoText } from '../src/engine/session';
import { readSize } from '../src/ui/takeoff/SizeBox';

type Row = [string, string, unknown];
const store = (o: Row[]) => { const s = new Store(); s.apply({ s: '0000000001~t', w: 't', u: 'n', a: 'n', t: 0, o } as never); return s; };
const M = 28.3464567, J = (a: number[]) => JSON.stringify(a.map((v) => v * M));
const page: Row[] = [['dwg:a', 'path', 'a.pdf'], ['dwg:a', 'name', 'a'], ['pg:dwg:a.0', 'w', 1684], ['pg:dwg:a.0', 'h', 1191], ['pg:dwg:a.0', 'sc', 1 / M]];
const shape = (id: string, ti: string, k: string, p: number[]): Row[] => [[id, 'ti', ti], [id, 'dwg', 'dwg:a'], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p)]];
const wall: Row[] = [['ti:w', 'kind', 'wall'], ['ti:w', 'name', 'W'], ['ti:w', 'h', 3], ['ti:w', 'd', 0.2], ...shape('sh:w', 'ti:w', 'line', [1, 0.9, 9, 0.9])];
const room: Row[] = [['ti:r', 'kind', 'room'], ['ti:r', 'name', 'R'], ...shape('sh:r', 'ti:r', 'poly', [1, 1, 9, 1, 9, 6, 1, 6])];

test('a copy that lost its mark is known as 0.25 by what is in it, and only by that', () => {
  const beam: Row[] = [['ti:b', 'kind', 'beam'], ['ti:b', 'name', 'B']];
  assert.equal(holdsFormat25(store([...page, ...wall, ...room, ...beam])), false);
  for (const x of [[['ti:b', 'bcf', true]], [['ti:r', 'cfw', true]], [['ti:c', 'sk', 'shear'], ['ti:c', 'cst', 0.25]], [['ti:c', 'dfw', true]], [['op:1', 'sh', 'sh:w'], ['op:1', 'sill', 0.9]]] as Row[][])
    assert.equal(holdsFormat25(store([...page, ...wall, ...room, ...beam, ...x])), true, JSON.stringify(x));
  // 0.24 has these too
  for (const x of [[['op:1', 'sh', 'sh:r'], ['op:1', 'sill', 0.9]], [['ti:c', 'sk', 'col'], ['ti:c', 'cst', 0.25]], [['ti:r', 'cfw', null]]] as Row[][])
    assert.equal(holdsFormat25(store([...page, ...wall, ...room, ...beam, ...x])), false, JSON.stringify(x));
});
test('the tick for the faces of cut-outs marks the project when it is set', () => {
  const m = buildQtoModel(store([...page, ...room]), null);
  assert.equal(needsFormat25(m, [['ti:r', 'cfw', true]]), true);
  assert.equal(needsFormat25(m, [['ti:r', 'cfw', null]]), false);
});
test('a door of a private wall is not offered for a room of everybody', () => {
  const at = (extra: Row[]) => roomsBeside(buildQtoModel(store([...page, ...wall, ...room, ...extra]), null), 'sh:w', [5 * M, 0.9 * M]).map((r) => r.name);
  assert.deepEqual(at([]), ['R']);
  assert.deepEqual(at([['ti:w', 'priv', true], ['ti:w', 'owner', 'n']]), []);
});
test('after Undo a quantity surveyor is not told who', () => {
  const r = { refused: true, skipped: 1, who: ['Omar', 'Sara'] } as never;
  assert.match(undoText(r, 'undo')!, /Omar and Sara have changed/);
  assert.equal(undoText(r, 'undo', false), 'Not undone: somebody else has changed the same thing since. Nothing was changed. Ctrl+Z again goes to the step before.');
});
test('a size: 75mm is 0.075, 75 is metres (asked about from 20 m)', () => { assert.equal(readSize('75mm'), 0.075); assert.equal(readSize('75'), 75); });
