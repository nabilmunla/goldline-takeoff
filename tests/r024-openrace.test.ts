// 0.24.0 (2V4: S3-1, B2-1) a new version of a drawing is taken - here or on another PC - while a sheet is open: what to do
// about the one on screen. The races themselves: e2e-r024-open.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterRevision } from '../src/ui/takeoff/sheetload';

const on = (key: string, changed: boolean, loadedFor: string) => ({ key, changed, loadedFor });

test('nothing open, or a drawing opened for the first time: nothing to do', () => {
  assert.equal(afterRevision('h1', null), 'none');
  assert.equal(afterRevision('', on('h1', false, '')), 'none');
  assert.equal(afterRevision('h1', on('h1', false, '')), 'none', 'its fingerprint written by this very opening');
  assert.equal(afterRevision('h1', on('h1', false, 'h1')), 'none');
});
test('the version on screen is the one taken: only the question goes', () => {
  assert.equal(afterRevision('h2', on('h2', true, 'h1')), 'answered', 'here, or on another PC that saw the new file too');
});
test('another PC took a version this one has not opened: opened again', () => {
  assert.equal(afterRevision('h2', on('h1', false, 'h1')), 'reload');
  assert.equal(afterRevision('h3', on('h2', true, 'h1')), 'reload', 'a third one, while this one was still being asked about');
});
test('... once: the file is not here yet, the old one stays with its question', () => {
  assert.equal(afterRevision('h2', on('h1', true, 'h2')), 'none');
  assert.equal(afterRevision('h2', on('h1', false, 'h2')), 'none', 'the server away: this PC\'s copy');
});
