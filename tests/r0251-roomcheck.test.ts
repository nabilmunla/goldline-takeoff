// v0.25.1 the rooms a person is told to check after 0.25: their own, by name, and why.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roomsToCheck } from '../src/engine/qto/roomcheck';
import { encodeStamp } from '../src/engine/hlc';

const T = (x: string) => encodeStamp(Date.parse(x), 0, 'w'), day = T('2026-12-24T08:30:00Z'), old = T('2026-12-20T08:00:00Z');
const room = (id: string, f: Record<string, unknown> = {}) => ({ id, name: id, it: { owner: 'aysha' }, born: day, cfw: false, rmh: null, hw: null, ...f });
const q = (n = 0, fc: (number | null)[] = [null]) => ({ cuts: { n, len: n * 4, big: 0, bigLen: 0 }, zones: fc.map((x) => ({ len: 1, top: 3, fc: x })) });
const m = (...l: [ReturnType<typeof room>, ReturnType<typeof q>][]) => ({ fin: { rooms: l.map((x) => x[0]), qty: new Map(l.map((x) => [x[0].id, x[1]])) } }) as never;
const got = (x: never, me = 'aysha') => roomsToCheck(x, me).map((r) => [r.name, r.faces, r.soffit]);

test('cut-outs whose faces are not counted: named, whenever the room was made', () => {
  assert.deepEqual(got(m([room('A', { born: old }), q(2)], [room('B', { cfw: true }), q(2)], [room('C'), q(0)])), [['A', 8, null]]);
});
test('walls up to the soffit: only rooms of that day, with no height of their own, where there is no false ceiling', () => {
  assert.deepEqual(got(m([room('A', { rmh: 3.67 }), q()], [room('B', { rmh: 3.67, hw: 2.8 }), q()], [room('C', { rmh: 3.67, born: old }), q()], [room('D', { rmh: 3.67 }), q(0, [2.7])], [room('E', { rmh: 3.8 }), q(1, [2.7, null])])), [['A', null, 3.67], ['E', 4, 3.8]]);
});
test('only the owner is told, and nothing for rooms of next year', () => {
  assert.deepEqual(got(m([room('A'), q(1)]), 'sara'), []);
  assert.deepEqual(got(m([room('A', { it: { owner: '' } }), q(1)]), ''), []);
  assert.deepEqual(got(m([room('A', { rmh: 3.67, born: T('2026-12-24T10:00:00Z') }), q()])), [], 'drawn after 0.25.1');
  assert.deepEqual(got(m([room('A', { born: T('2027-01-05T08:00:00Z') }), q(1)])), []);
});
