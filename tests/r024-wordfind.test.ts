// 0.24.0 a word written on the drawings (the Drawings search): matching, order, several words, tags drawn in
// pieces, and a newer text stopping the older search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findWords, searchTerms, lineAround, whereOn, orderSheets, rankSheets, viewBox, shortWord, runSearch, type Hit, type SheetResult, type SheetWords } from '../src/engine/qto/wordfind';
import type { Word } from '../src/engine/qto/autocount';

/** a word 8 pt high at x, y (top left), 5 pt a character */
const w = (t: string, x: number, y: number): Word => ({ t, x0: x, y0: y, x1: x + 5 * t.length, y1: y + 8 });
/** written upwards (turned a quarter): 8 wide, 5 pt a character high; y is its foot */
const up = (t: string, x: number, y: number): Word => ({ t, x0: x, y0: y - 5 * t.length, x1: x + 8, y1: y });
const texts = (h: Hit[]) => h.map((x) => (x.whole ? '' : '~') + x.text);

test('two characters at least; punctuation alone is nothing', () => {
  assert.deepEqual(searchTerms(' d '), []);
  assert.deepEqual(searchTerms('D-'), []);
  assert.deepEqual(searchTerms('(),'), []);
  assert.deepEqual(searchTerms('d1'), ['d1']);
  assert.deepEqual(searchTerms(' fire   door '), ['fire', 'door']);
  assert.deepEqual(findWords([w('D', 0, 0)], 'D'), []);
});

test('capital letters do not matter; separators and brackets around a tag do not either', () => {
  const words = [w('d01', 0, 0), w('(D01),', 100, 0), w('D-01', 200, 0), w('D02', 300, 0)];
  assert.deepEqual(texts(findWords(words, 'D01')), ['d01', 'D01', 'D-01']);
  assert.equal(findWords(words, 'd 01').length, 3);
});

test('D1: the whole word first, D10, D11 and longer words after it', () => {
  const words = [w('D10', 0, 0), w('D11', 0, 20), w('D1', 0, 40), w('AD1X', 0, 60), w('D2', 0, 80), w('D1.1', 0, 100), w('D1', 50, 120)];
  const h = findWords(words, 'd1');
  assert.deepEqual(h.filter((x) => x.whole).map((x) => x.y0), [40, 120]);
  assert.deepEqual(h.filter((x) => !x.whole).map((x) => x.text), ['D10', 'D11', 'AD1X', 'D1.1']);
  assert.ok(h.findIndex((x) => !x.whole) === 2, 'whole words come first');
});

test('a tag drawn as two pieces that touch is found, whole or inside a longer one', () => {
  const two = (a: string, b: string, y: number): Word[] => [w(a, 0, y), w(b, 5 * a.length + 1, y)];
  const words = [...two('D', '01', 0), ...two('D', '10', 40), w('D', 300, 300), w('01', 500, 300)];
  const h = findWords(words, 'D01');
  assert.deepEqual(texts(h), ['D01']);
  assert.equal(h[0].x1, 16);
  assert.deepEqual(texts(findWords(words, 'D1')), ['~D10']);
});

test('the same word drawn twice on itself is one place', () => {
  assert.equal(findWords([w('D01', 10, 10), w('D01', 10.3, 10)], 'D01').length, 1);
  assert.equal(findWords([w('AD011', 10, 10), w('AD011', 10, 10)], 'D01').length, 1);
});

test('several words: neighbours on one line, in that order', () => {
  const words = [
    w('FIRE', 0, 0), w('DOOR', 23, 0),        // a space apart
    w('FIRE', 0, 50), w('DOOR', 200, 50),     // far apart on the line
    w('FIRE', 0, 100), w('DOOR', 0, 110),     // on two lines
    w('DOOR', 0, 150), w('FIRE', 23, 150),    // the other way round
    w('FIRE', 0, 200), w('DOORS', 23, 200),
  ];
  const h = findWords(words, 'fire door');
  assert.deepEqual(h.map((x) => [x.text, x.y0, x.whole]), [['FIRE DOOR', 0, true], ['FIRE DOORS', 200, false]]);
  assert.equal(h[0].x1, 43);
  const three = findWords([w('DOOR', 0, 0), w('TYPE', 23, 0), w('A', 46, 0)], 'door type a');
  assert.deepEqual(texts(three), ['DOOR TYPE A']);
  // set so close that they read as one word; a tag of two words with a number as one
  assert.deepEqual(texts(findWords([w('FIREDOOR', 0, 0)], 'fire door')), ['FIREDOOR']);
  assert.deepEqual(texts(findWords([w('D01', 0, 0)], 'd 01')), ['D01']);
});

test('several words written upwards are one line too', () => {
  const words = [up('FIRE', 10, 100), up('DOOR', 10, 77), up('FIRE', 100, 100), up('DOOR', 112, 100)];
  const h = findWords(words, 'fire door');
  assert.equal(h.length, 1);
  assert.equal(h[0].x0, 10);
});

test('the line a place is in, and where on the sheet', () => {
  const words = [w('SEE', 0, 0), w('DOOR', 18, 0), w('D01', 41, 0), w('TYPE', 59, 0), w('A', 82, 0), w('ELSEWHERE', 400, 0), w('BELOW', 41, 20)];
  const [hit] = findWords(words, 'D01');
  assert.equal(lineAround(words, hit), 'SEE DOOR D01 TYPE A');
  assert.equal(lineAround([w('D01', 41, 0)], hit), 'D01');
  assert.equal(whereOn(hit, 800, 600), 'top left');
  assert.equal(whereOn({ ...hit, x0: 390, x1: 410, y0: 290, y1: 298 }, 800, 600), 'middle');
  assert.equal(whereOn({ ...hit, x0: 780, x1: 795, y0: 590, y1: 598 }, 800, 600), 'bottom right');
  const b = viewBox(hit);
  assert.ok(b.x0 < hit.x0 && b.x1 > hit.x1 && b.x1 - b.x0 >= 260 && b.y1 - b.y0 >= 180);
});

test('the sheet on screen first; sheets with the whole word before those with it inside longer ones', () => {
  const l = [{ dwg: 'a', pg: 0 }, { dwg: 'b', pg: 0 }, { dwg: 'b', pg: 1 }];
  assert.deepEqual(orderSheets(l, { dwg: 'b', pg: 1 }), [l[2], l[0], l[1]]);
  assert.deepEqual(orderSheets(l, null), l);
  const hit = (whole: boolean): Hit => ({ x0: 0, y0: 0, x1: 1, y1: 1, text: 'D1', whole });
  const rows = [{ id: 1, hits: [hit(false)] }, { id: 2, hits: [hit(true)] }, { id: 3, hits: [hit(false)] }, { id: 4, hits: [hit(false), hit(true)] }];
  assert.deepEqual(rankSheets(rows).map((r) => r.id), [2, 4, 1, 3]);
});

test('a long word is cut around what was searched for', () => {
  assert.equal(shortWord('D01', 'd0'), 'D01');
  const s = shortWord('AB12-XYZ-DWG-AR-TD11.1,', 'd1', 12);
  assert.ok(s.startsWith('…') && s.toUpperCase().includes('D1') && s.length <= 14, s);
  assert.equal(shortWord('D100000000000000000000', 'd1', 6), 'D10000…');
});

const sheetsOf = (read: (n: number) => SheetWords) => ({ sheets: [1, 2, 3, 4], read: async (n: number) => read(n) });

test('results come sheet by sheet; a sheet with no text and one that cannot be read are told apart', async () => {
  const got: [number, SheetResult, number][] = [];
  const all = await runSearch({
    ...sheetsOf((n) => {
      if (n === 3) throw new Error('The file was not found');
      return { words: n === 2 ? [] : [w('D01', 0, 0)], w: 100, h: 100 };
    }),
    q: 'd01', stopped: () => false, on: (s, r, done) => got.push([s, r, done]),
  });
  assert.equal(all, true);
  assert.deepEqual(got.map(([s, , d]) => [s, d]), [[1, 1], [2, 2], [3, 3], [4, 4]]);
  assert.deepEqual(got.map(([, r]) => r.hits.length), [1, 0, 0, 1]);
  assert.equal('noText' in got[1][1] && got[1][1].noText, true);
  assert.equal(got[2][1].failed, 'The file was not found');
});

test('a newer text stops the older search: nothing more is read or told', async () => {
  let current = 1;
  const readBy: string[] = [], told: string[] = [];
  const gate: (() => void)[] = [];
  const search = (me: number, q: string) => runSearch({
    sheets: [1, 2, 3],
    q,
    read: (n) => { readBy.push(q + n); return new Promise<SheetWords>((res) => gate.push(() => res({ words: [w(q, 0, 0)], w: 1, h: 1 }))); },
    stopped: () => current !== me,
    on: (n) => told.push(q + n),
  });
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const first = search(1, 'D0');
  gate.shift()!(); await tick(); await tick();
  assert.deepEqual(told, ['D01']);
  current = 2;                       // another letter typed while sheet 2 is being read
  const second = search(2, 'D02');
  gate.shift()!();                   // the old read of sheet 2 ends
  assert.equal(await first, false);
  let ended = false;
  second.then(() => { ended = true; });
  while (!ended) { await tick(); gate.shift()?.(); }
  assert.equal(await second, true);
  assert.deepEqual(told, ['D01', 'D021', 'D022', 'D023']);
  assert.deepEqual(readBy, ['D01', 'D02', 'D021', 'D022', 'D023']);
});
