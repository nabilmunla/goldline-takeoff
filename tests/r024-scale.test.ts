// 0.24.0 (2V2, item 2) the scale of a sheet: typed or measured, on which sheets, and what is written (qto/pagescale.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageScaleOps, paperText, scaleTargetsOf, typedRatio } from '../src/engine/qto/pagescale';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import type { QtoModel } from '../src/engine/qto/model';

const model = (pages: Record<string, object>, grps: Record<string, string> = {}) =>
  ({ pages: new Map(Object.entries(pages)), dwgById: new Map(Object.entries(grps).map(([id, grp]) => [id, { id, grp }])) }) as unknown as QtoModel;
const A1 = { w: (841 / 25.4) * 72, h: (594 / 25.4) * 72 };
const S75 = scaleFromRatio(75), S100 = scaleFromRatio(100), S20 = scaleFromRatio(20);
const at = (dwg: string) => ({ dwg, pg: 0 });

test('what a person types', () => {
  for (const [t, n] of [['75', 75], ['1:75', 75], [' 1 : 75 ', 75], ['1/100', 100], ['12.5', 12.5], ['', null], ['0', null], ['-5', null], ['abc', null], ['1:', null], ['999999', null]] as const) assert.equal(typedRatio(t), n, t);
});
test('1:75 on A1: a metre on site is 13.33 mm of paper', () => {
  assert.ok(Math.abs(S75 * (72 / 25.4) * (1000 / 75) - 1) < 1e-9);
  assert.equal(paperText(A1), 'A1, 841 × 594 mm');
  assert.equal(paperText({ w: A1.h, h: A1.w }), 'A1, 594 × 841 mm');
  assert.equal(paperText({ w: 1000, h: 500 }), '353 × 176 mm');
});
test('a wider choice never touches a sheet that has a scale, and counts it', () => {
  const m = model({ 'b.0': { sc: 1 } }, { a: 'Arch', b: 'Arch', c: 'Arch', d: 'Str' }), all = ['a', 'b', 'c', 'd'].map(at);
  assert.deepEqual(scaleTargetsOf(m, at('a'), all, 'page'), { targets: [at('a')], kept: 0 });
  assert.deepEqual(scaleTargetsOf(m, at('a'), all, 'group'), { targets: [at('a'), at('c')], kept: 1 });
  assert.deepEqual(scaleTargetsOf(m, at('a'), all, 'all'), { targets: [at('a'), at('c'), at('d')], kept: 1 });
});
test('typed: the scale both ways, with the page it was typed on', () => {
  const r = pageScaleOps(model({}), { targets: [at('a')], sc: S75, label: '1:75', page: A1 });
  assert.deepEqual(r.ops, [['pg:a.0', 'sc', S75], ['pg:a.0', 'scl', '1:75'], ['pg:a.0', 'scy', null], ['pg:a.0', 'scyl', null], ['pg:a.0', 'scy0', null], ['pg:a.0', 'scyl0', null], ['pg:a.0', 'w', 2384], ['pg:a.0', 'h', 1684]]);
  assert.equal(r.text, '1:75'); assert.equal(r.xy, false);
});
test('typed across and up-down in one step', () => {
  const r = pageScaleOps(model({}), { targets: [at('a')], sc: S100, label: '1:100', y: { sc: S20, label: '1:20' } });
  assert.deepEqual(r.ops.slice(0, 4), [['pg:a.0', 'sc', S100], ['pg:a.0', 'scl', '1:100'], ['pg:a.0', 'scy', S20], ['pg:a.0', 'scyl', '1:20']]);
  assert.equal(r.text, 'X 1:100 · Y 1:20'); assert.equal(r.xy, true);
  assert.equal(pageScaleOps(model({}), { targets: [at('a')], sc: S100, label: '1:100', y: { sc: S100, label: '1:100' } }).xy, false, 'the same both ways: one scale');
});
test('measured one way: the other stays as the sheet has it (as before 0.24)', () => {
  const m = model({ 'a.0': { sc: S100, scl: '1:100' } });
  const x = pageScaleOps(m, { targets: [at('a')], sc: S75, label: '1:75', dir: 'x' });
  assert.deepEqual(x.ops, [['pg:a.0', 'sc', S75], ['pg:a.0', 'scl', '1:75'], ['pg:a.0', 'scy0', S100], ['pg:a.0', 'scyl0', '1:100']]);
  assert.equal(x.xy, true); assert.equal(x.text, 'X 1:75 · Y 1:100');
  const y = pageScaleOps(m, { targets: [at('a')], sc: S20, label: '1:20', dir: 'y' });
  assert.deepEqual(y.ops, [['pg:a.0', 'scy', S20], ['pg:a.0', 'scyl', '1:20']]);
  const same = pageScaleOps(m, { targets: [at('a')], sc: S100, label: '1:100', dir: 'y' });
  assert.deepEqual(same.ops, [['pg:a.0', 'scy', null], ['pg:a.0', 'scyl', null], ['pg:a.0', 'scy0', null], ['pg:a.0', 'scyl0', null]]);
});
