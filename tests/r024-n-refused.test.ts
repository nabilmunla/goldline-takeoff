// 0.24.0, real drawings A2: a link the app refuses (a QS, somebody else's shapes counted in it). The link buttons say so beforehand:
// exactly for what a commit of the link would refuse. And no caller of a commit says "done" without asking what came of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Store } from '../src/engine/store';
import type { Op } from '../src/engine/types';
import { buildQtoModel } from '../src/engine/qto/model';
import { notMineIn, ownership } from '../src/engine/qto/owners';
import { linkOps } from '../src/engine/qto/ops';

const of = (id: string, f: Record<string, string | number | boolean>): Op[] => Object.entries(f).map(([k, v]) => [id, k, v] as Op);
const shape = (id: string, ti: string, k: string, p: number[], by: string, f: Record<string, string> = {}) => of('sh:' + id, { ti: 'ti:' + ti, dwg: 'dwg:p', pg: 0, k, p: JSON.stringify(p), by, ...f });

test('what the buttons say is what a commit refuses: walls, rooms, door counters, other take-offs', () => {
  const s = new Store();
  s.apply({ s: '0000000001~t', w: 't', u: 'asha', a: 'asha', t: 0, o: [['dwg:p', 'name', 'A-101.pdf'], ['pg:dwg:p.0', 'sc', 1],
    ...['1', '2', '3', '4', '5'].flatMap((n) => of('ds:' + n, { tag: 'D0' + n, sw: 1, sh: 2, ord: 'a' + n })),
    ...of('ti:mine', { kind: 'wall', name: 'Wall A', ord: 'a0', by: 'asha' }), ...shape('a', 'mine', 'line', [0, 0, 9, 0], 'asha'),
    ...of('ti:both', { kind: 'wall', name: 'Wall B', ord: 'a1', by: 'asha' }), ...shape('b', 'both', 'line', [0, 5, 9, 5], 'asha'), ...shape('c', 'both', 'line', [0, 9, 9, 9], 'bilal'),
    ...of('ti:room', { kind: 'room', name: 'Lobby', ord: 'a2', by: 'bilal' }), ...shape('r', 'room', 'poly', [20, 0, 26, 0, 26, 4, 20, 4], 'bilal'),
    ...of('ti:dc', { kind: 'count', dc: true, name: 'Doors (not on walls)', ord: 'a3', by: 'bilal' }), ...shape('d', 'dc', 'pt', [3, 3], 'bilal', { door: 'ds:4' }),
    ...of('op:1', { sh: 'sh:a', k: 'door', door: 'ds:1', x: 3, y: 0 }), ...of('op:2', { sh: 'sh:c', k: 'door', door: 'ds:2', x: 3, y: 9 }), ...of('op:3', { sh: 'sh:r', k: 'door', door: 'ds:3', x: 22, y: 0 }),
    ...of('ti:joint', { kind: 'area', name: 'Screed', ord: 'a4', by: 'bilal' }), ...shape('j', 'joint', 'poly', [40, 0, 46, 0, 46, 4, 40, 4], 'bilal'), ['sh:j', 'co:asha', true]] });
  const m = buildQtoModel(s, null), no = notMineIn(m, 'asha');
  const ids = [...m.items.map((x) => x.id), ...m.doors.map((x) => x.id)];
  const refused = (id: string) => ownership(m, linkOps(id, 'b:line', 'cnt', 1).ops, 'asha', false, { boq: false }).locked.length > 0;
  assert.deepEqual(ids.filter((x) => no.has(x)), ids.filter(refused).filter((x) => x !== 'ti:room' || no.has(x)));
  assert.deepEqual(ids.filter((x) => no.has(x)).sort(), ['ds:2', 'ds:3', 'ds:4', 'ti:both', 'ti:dc', 'ti:room']);
  assert.equal(notMineIn(m, 'bilal').has('ti:joint'), false);
});

test('no message of success follows a commit whose result nobody looked at', () => {
  const dir = 'src/ui/takeoff/', bad: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.tsx'))) {
    const lines = readFileSync(dir + f, 'utf8').split('\n');
    lines.forEach((l, i) => {
      // a commit as a statement of its own (no "if", no "return", nothing made of the result), and a message right after it
      const at = l.search(/(^|[;{>]) *(p\.|o\.)?(onC|c)ommit\(/);
      if (at < 0 || /const |=> *(p\.|o\.)?(onC|c)ommit\([^;]*$/.test(l)) return;
      const rest = l.slice(at) + '\n' + lines.slice(i + 1, i + 3).join('\n');
      if (/^[^\n]*\)[;,]?[^\n]*(\n[^\n]*){0,2}\b(p\.)?(toast|onToast)\??\.?\(/.test(rest) && !/^\s*(const|if \(!)/.test(lines[i + 1] ?? '')) bad.push(`${f}:${i + 1} ${l.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(bad, []);
});
