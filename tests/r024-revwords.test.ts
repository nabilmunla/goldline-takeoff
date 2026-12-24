// 0.24.0 (2V3, U11) what a revision is called: its number, or the day it came in - never "rev" alone, never "as of".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revName, revThat } from '../src/ui/takeoff/RevMenu';

const at = new Date(2026, 11, 23, 10).getTime();
test('with a number or an issue: as before', () => {
  assert.equal(revName({ rev: 'Rev B', issue: '260901 PTA 02', added: at }), 'Rev B · 260901 PTA 02');
  assert.equal(revThat({ rev: 'Rev B', issue: '', added: at }), 'Rev B');
});
test('with neither, or a folder called "rev" for its issue: the day', () => {
  for (const issue of ['', 'rev', 'Revisions', ' Rev. ']) {
    assert.equal(revName({ rev: '', issue, added: at }), 'Revision of 23 Dec 2026');
    assert.equal(revThat({ rev: '', issue, added: at }), 'the one of 23 Dec 2026');
  }
});
test('nothing known at all', () => assert.equal(revName({ rev: '', issue: '' }), 'no revision given'));
