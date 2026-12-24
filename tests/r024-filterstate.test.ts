// 0.24.0 (2V1) the filter's state: what a take-off opens with, and ids that are deleted meanwhile. What it does to figures: r024-filter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startFilter, tidyFilter } from '../src/ui/takeoff/FilterBar';
import { NO_FILTER, isOn, type ShowFilter } from '../src/engine/qto/showfilter';
import type { QtoModel } from '../src/engine/qto/model';

const m = { itemById: new Map([['ti:a', {}], ['ti:r', {}]]), headingById: new Map([['hd:1', {}]]), fin: { qty: new Map([['ti:r', { byKey: new Map([['floor', {}]]) }]]) } } as unknown as QtoModel;
const f = (p: Partial<ShowFilter>): ShowFilter => ({ ...NO_FILTER, ...p });

test('opens with nothing filtered; a QS with his own, unless he switched the others on', () => {
  assert.equal(startFilter(false, 'sara', false), NO_FILTER);
  assert.deepEqual([...startFilter(true, 'sara', false).people!], ['sara']);
  assert.equal(isOn(startFilter(true, 'sara', true)), false);
});
test('what is deleted leaves the filter; nothing deleted: the same object', () => {
  const same = f({ only: new Set(['ti:a', 'ti:r/floor']), heads: ['', 'hd:1'], people: new Set(['x']) });
  assert.equal(tidyFilter(m, same), same);
  assert.deepEqual(tidyFilter(m, f({ only: new Set(['ti:a', 'ti:gone', 'ti:r/skirting']), heads: ['hd:2', 'hd:1'] })), f({ only: new Set(['ti:a']), heads: ['hd:1'] }));
  assert.equal(isOn(tidyFilter(m, f({ only: new Set(['ti:gone']) }))), false, 'the last one gone: everything is shown, not nothing');
});
