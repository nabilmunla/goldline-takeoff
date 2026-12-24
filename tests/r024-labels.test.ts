// 0.24.0, 2S3: names on the drawing never over each other; the hints of the bar at most 60 characters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Pt } from '../src/engine/qto/geometry';
import { pointInPoly } from '../src/engine/qto/geometry';
import { insidePoint, LINE_H, LINE_STEP, placeNames, type NameIn } from '../src/ui/takeoff/canvasLabels';
import { hintFor, HINT_MAX, NO_SCALE } from '../src/ui/takeoff/canvasHints';
import type { Tool } from '../src/ui/takeoff/SheetCanvas';

const box = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const width = (t: string) => t.length * 6.5;
const name = (id: string, ring: Pt[], ...texts: string[][]): NameIn => ({ id, ring, at: insidePoint(ring), texts, color: '#000' });
const at = (l: NameIn[], s: number, m: [number, number, number, number] = [s, 0, 0, s]) => placeNames(l, { m, k: 1, width });
/** the boxes as `label` draws them */
const boxes = (l: NameIn[], p: ReturnType<typeof at>, m: number[]) => l.filter((n) => p.get(n.id)!.text >= 0).map((n) => {
  const q = p.get(n.id)!, t = n.texts[q.text], w = Math.max(...t.map(width)) + 10, x = m[0] * q.at[0] + m[2] * q.at[1], y = m[1] * q.at[0] + m[3] * q.at[1];
  return { id: n.id, x0: x - w / 2, x1: x + w / 2, y0: y - LINE_H / 2, y1: y + LINE_H / 2 + LINE_STEP * (t.length - 1) };
});
const over = (b: ReturnType<typeof boxes>) => b.flatMap((p, i) => b.slice(i + 1).filter((q) => p.x0 < q.x1 && p.x1 > q.x0 && p.y0 < q.y1 && p.y1 > q.y0).map((q) => p.id + ' over ' + q.id));

test('200 rooms: no name over another, at any zoom, turned or not', () => {
  const l = Array.from({ length: 200 }, (_, i) => { const x = (i % 20) * 60, y = Math.floor(i / 20) * 70; return name('r' + i, i % 3 ? box(x, y, 20 + (i % 5) * 9, 62) : [[x, y], [x + 55, y], [x + 55, y + 15], [x + 20, y + 15], [x + 20, y + 65], [x, y + 65]], ['Living / Dining ' + i, '24.66 m²'], ['Room ' + i]); });
  for (const s of [0.2, 0.5, 1, 1.7, 3, 8]) for (const m of [[s, 0, 0, s], [0, s, -s, 0]] as [number, number, number, number][]) {
    const p = at(l, s, m);
    assert.equal(p.size, 200);
    assert.deepEqual(over(boxes(l, p, m)), [], 'scale ' + s);
    if (s >= 8) assert.ok(l.every((n) => p.get(n.id)!.text === 0), 'zoomed in: every one in full');
    for (const n of l) assert.ok(pointInPoly(p.get(n.id)!.at, n.ring!), 'in its own room');
  }
});

test('a hall around a bathroom: the hall\'s name makes way inside the hall; too small for a name: a dot', () => {
  const hall = name('hall', box(0, 0, 200, 160), ['Hall']), bath = name('bath', box(70, 60, 60, 40), ['Bath']);
  const p = at([hall, bath], 1);
  assert.deepEqual(p.get('bath'), { at: [100, 80], text: 0 });
  assert.equal(p.get('hall')!.text, 0);
  assert.notDeepEqual(p.get('hall')!.at, [100, 80]);
  const three = [0, 1, 2].map((i) => name('s' + i, box(i * 12, 0, 12, 12), ['Store room ' + i]));
  assert.deepEqual([...at(three, 1).values()].map((x) => x.text), [-1, -1, -1], 'a name would lie on the next room');
  assert.equal(at(three.slice(0, 1), 1).get('s0')!.text, 0, 'alone: over its edge is fine');
  assert.equal(at([name('x', box(0, 0, 80, 30), ['Corridor: no false ceiling'], ['Corridor']), hall], 1).get('x')!.text, 1, 'the shorter one where the longer has no place');
});

test('1,000 rooms placed within a frame', () => {
  const l = Array.from({ length: 1000 }, (_, i) => name('r' + i, box((i % 40) * 60, Math.floor(i / 40) * 70, 55, 62), ['Living / Dining ' + i]));
  at(l, 1);
  const t = performance.now(); for (let i = 0; i < 5; i++) at(l, 0.5 + i / 2);
  const ms = (performance.now() - t) / 5;
  assert.ok(ms < 16, ms.toFixed(1) + ' ms');
});

test('hints: at most 60 characters, for every tool, before and while drawing', () => {
  for (const t of ['select', 'area', 'rect', 'circle', 'line', 'count', 'hole', 'measure', 'scale', 'region', 'note'] as Tool[]) for (const n of [0, 1, 4]) for (const len of [false, true]) {
    const h = hintFor(t, n, len);
    assert.ok(h.length <= HINT_MAX, h);
    if (!n && t !== 'select') assert.ok(h, t);
  }
  assert.equal(hintFor('area', 0, false), 'Click the corners. Double-click to finish.');
  assert.ok(NO_SCALE.length <= HINT_MAX);
});
