// v0.25.0 "QS should not see the activity of the Admins. only admins see the activity of the QS."
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whoIsSeen } from '../src/engine/access';
import type { PresenceInfo } from '../src/engine/types';

const at = (a: string | undefined): PresenceInfo => ({ w: 'w-' + a, u: 'Name of ' + a, a, host: 'PC', color: '#000', seq: 1, ts: 1, seg: null, size: 0, sel: null, col: null, editing: false, detail: null, sheet: 'd.0' });
const admins = new Set(['boss', 'boss2']), all = [at('boss'), at('sara'), at(undefined)];

test('an administrator sees everybody at work, by name', () => {
  assert.deepEqual(whoIsSeen(all, { isAdmin: true, admins }), { named: all, unnamed: [] });
});
test('a quantity surveyor sees nobody by name, another QS as "somebody", an administrator not at all', () => {
  const s = whoIsSeen(all, { isAdmin: false, admins });
  assert.deepEqual(s.named, []);
  assert.deepEqual(s.unnamed.map((o) => o.a), ['sara'], 'nor somebody of whom it is not known');
});
