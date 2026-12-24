// Deep ritual on 0.24.0: the made-up big project (15,000 BOQ lines, 300 sheets, 1,500 take-offs, 40,000 shapes, 600 rooms).
//   npx tsx tests/r0241-big.ts <data folder> <drawings folder> [scale=1] [xlsx file]
// Writes <data>/Projects/Big-Sample (five people's journals), its BOQ hub, the drawings, and the consultant's BOQ. Only fields that
// 0.23.2 knows too (format 14), so both versions can open it. Numbers of a run: `sizes`.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, statSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateNKeysBetween } from 'fractional-indexing';
import { Store } from '../src/engine/store';
import { encodeLine } from '../src/engine/codec';
import { encodeStamp } from '../src/engine/hlc';
import { writeXlsx } from '../src/engine/xlsxwrite';
import { readXlsx } from '../src/engine/xlsx';
import { analyseFile, planToOps, tidyFileTitles } from '../src/engine/boqimport';
import { buildQtoModel } from '../src/engine/qto/model';
import { scaleFromRatio } from '../src/engine/qto/geometry';
import * as R from '../src/engine/qto/roomops';
import { createHub, pullOps, attachHubOps } from '../src/engine/hub';
import { buildModel } from '../src/engine/boq';
import type { FsApi, Op } from '../src/engine/types';

const require = createRequire(import.meta.url);
export const nodefs: FsApi = require('../electron/nodefs.cjs');
export const PEOPLE = ['Sample Admin', 'Quinn One', 'Quinn Two', 'Quinn Three', 'Quinn Four'];
export const acct = (n: string) => n.toLowerCase().replace(' ', '.');
const S = scaleFromRatio(100), P = (m: number) => Math.round((m / S) * 100) / 100, J = JSON.stringify;
const TRADES = ['Block walls', 'Screed', 'Ceramic tiles', 'Paint', 'Gypsum ceiling', 'Skirting', 'Waterproofing', 'Doors', 'Windows', 'Handrails', 'Insulation', 'Plaster', 'Stone', 'Joinery', 'Cladding'];
const WORDS = ['thick', 'to internal walls', 'to floors', 'in wet areas', 'complete with fixings', 'as drawing', 'externally', 'to soffits', 'over openings', 'laid to falls'];

/** the consultant's workbook: 15 bills, `lines` lines in all */
export function bigBoq(lines: number): Uint8Array {
  const per = Math.ceil(lines / TRADES.length);
  const cols = ['Item', 'Description', 'Unit', 'Quantity', 'Rate', 'Amount'];
  let left = lines;
  return writeXlsx(TRADES.map((t, b) => {
    const rows: any[][] = [[`BILL NO. ${b + 1} - ${t.toUpperCase()}`], [], cols];
    for (let i = 0; i < per && left > 0; i++, left--) {
      if (i % 40 === 0) rows.push([], [null, `${t} section ${i / 40 + 1}`]);
      rows.push([`${b + 1}.${i + 1}`, `${t} type ${i + 1} ${WORDS[i % 10]}, ${100 + (i % 9) * 25} mm ${WORDS[(i * 7) % 10]}`, ['m2', 'm', 'nr', 'm3'][i % 4], 10 + ((i * 37) % 900), null, null]);
    }
    return { name: `Bill ${b + 1}`, rows, widths: [10, 70, 8, 12, 12, 14] };
  }));
}

/** the ops of one room with ceilings, a gap, a bulkhead, doors, under template ids; cloned with other ids and places */
function roomTemplate(): Op[] {
  const st = new Store();
  let n = 0;
  const all: Op[] = [];
  const add = (ops: Op[]) => { all.push(...ops); st.apply({ s: encodeStamp(1, ++n, 't'), w: 't', u: 't', t: 1, o: ops }); };
  const m = () => buildQtoModel(st, null);
  const rect = (x: number, y: number, w: number, h: number) => J([x, y, x + w, y, x + w, y + h, x, y + h].map(P));
  const sh = (id: string, ti: string, k: string, p: string): Op[] => [[id, 'ti', ti], [id, 'dwg', '@D'], [id, 'pg', 0], [id, 'k', k], [id, 'p', p], [id, 'by', '@U']];
  add([['dwg:t', 'name', 't'], ['pg:@D.0', 'sc', S], ['ds:1', 'tag', 'D1'], ['ds:1', 'sw', 0.9], ['ds:1', 'sh', 2.1]]);
  all.length = 0;
  const r = R.newRoomOps(m(), '@U', { name: '@N', settings: { fc: 'FL-01', wc: 'PT-01', kc: 'SK-01', hs: 0.1, cs: true, cc: 'PT-05', rmh: 3.3, fe: 0.1, plc: 'PL-01', gm: 'all', gc: 'SG-01' } as any });
  add(r.ops);
  add(sh('sh:o', r.id, 'poly', rect(0, 0, 6, 4)));
  const part = (x: any): string => { if (!x) throw new Error('refused'); add(x.ops); return x.id; };
  const c1 = part(R.addFinishOps(m(), '@U', r.id, 'ceiling', { name: 'Gypsum', code: 'GY-01' }));
  add([[c1, 'lv', 2.7], ...sh('sh:c1', c1, 'poly', rect(0, 0, 3, 4))]);
  const c2 = part(R.addFinishOps(m(), '@U', r.id, 'ceiling', { name: 'Tiles', code: 'CT-60' }));
  add([[c2, 'lv', 2.55], ...sh('sh:c2', c2, 'poly', rect(3, 0, 3, 4))]);
  const b = part(R.addBulkheadOps(m(), '@U', r.id, { bh: 2.4, bp: c1 }));
  add([[b, 'fcode', 'BH-01'], ...sh('sh:b', b, 'line', J([3, 0, 3, 4].map(P)))]);
  add([['op:1', 'sh', 'sh:o'], ['op:1', 'x', P(1)], ['op:1', 'y', 0], ['op:1', 'k', 'door'], ['op:1', 'door', 'ds:1'], ['op:1', 'tag', 'D1']]);
  return all;
}

export interface Sizes { lines: number; sheets: number; items: number; shapes: number; rooms: number }
export async function makeBig(data: string, dwgDir: string, z: Sizes, boq: Uint8Array, name = 'Big Sample'): Promise<{ dir: string; id: string; hub: string }> {
  const id = 'big0sample01';
  const root = nodefs.join(data, 'Projects');
  await nodefs.mkdirp(root);
  // --- the BOQ in its hub
  const plan = [analyseFile('Big BOQ.xlsx', readXlsx(boq))];
  tidyFileTitles(plan);
  const built = planToOps(plan, { withRates: false, groupByFile: false, by: PEOPLE[0] }, { afterOrd: null, beforeOrd: null });
  const folder = name.replace(/ /g, '-');
  const hubId = 'q-' + id;
  const at = attachHubOps({ id: hubId, name: name + ' BOQ' }, { id, name, folder });
  const hub = await createHub(nodefs, root, { hubId, name: name + ' BOQ', user: PEOPLE[0], account: acct(PEOPLE[0]), initialOps: [...built.ops, ['project', 'rev', 1000], ...at.hub] });
  const hs = new Store();
  hs.apply({ s: encodeStamp(1, 1, 'h'), w: 'h', u: 'h', t: 1, o: [...built.ops, ['project', 'rev', 1000], ['project', 'fmt', 14]] });
  // --- the take-off
  const t0 = Date.UTC(2026, 10, 1, 6);
  const journals = PEOPLE.map(() => [] as string[]);
  const writers = PEOPLE.map((n, i) => n.replace(' ', '-') + '@PC' + i + '~aaaa' + i);
  let tick = 0;
  const add = (u: number, ops: Op[], m?: string) => {
    const t = t0 + ++tick * 1000;
    for (let k = 0, c = 0; k < ops.length; k += 4000, c++) journals[u].push(encodeLine({ s: encodeStamp(t, c, writers[u]), w: writers[u], u: PEOPLE[u], a: acct(PEOPLE[u]), t, o: ops.slice(k, k + 4000), ...(m ? { m } : {}) }));
  };
  add(0, [['project', 'name', name], ['project', 'fmt', 14], ['project', 'fmtBy', '0.23.2'], ...at.qto]);
  const mirror = pullOps(hs, new Store());
  add(0, mirror);
  // drawings
  mkdirSync(dwgDir, { recursive: true });
  const pdf = readFileSync(new URL('./fixtures/snap-shapes.pdf', import.meta.url));
  const dords = generateNKeysBetween(null, null, z.sheets), dops: Op[] = [];
  for (let i = 0; i < z.sheets; i++) {
    const nm = `A-${1001 + i} Level ${Math.floor(i / 10)} plan ${(i % 10) + 1}.pdf`, f = join(dwgDir, nm), bytes = Buffer.concat([pdf, Buffer.from(`\n% big ${i}\n`)]);
    writeFileSync(f, bytes);
    const st = statSync(f), d = 'dwg:s' + i;
    dops.push([d, 'name', nm], [d, 'path', f], [d, 'hash', createHash('sha256').update(bytes).digest('hex')], [d, 'size', st.size], [d, 'mtime', Math.round(st.mtimeMs)], [d, 'pages', 1], [d, 'grp', 'Architectural'], [d, 'added', t0], [d, 'addedBy', PEOPLE[0]], [d, 'dord', dords[i]],
      [`pg:${d}.0`, 'sc', S], [`pg:${d}.0`, 'scl', '1:100'], [`pg:${d}.0`, 'w', 1190.551], [`pg:${d}.0`, 'h', 841.89]);
  }
  add(0, dops, 'Added drawings');
  const doorOrd = generateNKeysBetween(null, null, 60);
  add(0, Array.from({ length: 60 }, (_, i) => [[`ds:${i + 1}`, 'tag', 'D' + (i + 1)], [`ds:${i + 1}`, 'desc', 'Timber door ' + (i + 1)], [`ds:${i + 1}`, 'sw', 0.8 + (i % 5) * 0.1], [`ds:${i + 1}`, 'sh', 2.1], [`ds:${i + 1}`, 'ord', doorOrd[i]]] as Op[]).flat());
  // headings: 30 levels, each with the 5 people's
  const hk = generateNKeysBetween(null, null, 30);
  add(0, Array.from({ length: 30 }, (_, i) => [[`hd:${i}`, 'name', 'Level ' + i], [`hd:${i}`, 'ord', hk[i]]] as Op[]).flat());
  // --- take-offs, their links
  const lines = [...buildModel(hs).byId.values()].filter((n: any) => n.type === 'item');
  const byUnit = (re: RegExp) => lines.filter((n: any) => re.test(String(n.unit)));
  const L = { area: byUnit(/m2|m²/i), line: byUnit(/^m$/i), count: byUnit(/nr|no/i), wall: byUnit(/m2|m²/i) };
  const ords = generateNKeysBetween(null, null, z.items + z.rooms), KINDS = ['area', 'line', 'count', 'wall'] as const;
  const shp = (id: string, ti: string, d: string, k: string, p: number[], u: number): Op[] => [[id, 'ti', ti], [id, 'dwg', d], [id, 'pg', 0], [id, 'k', k], [id, 'p', J(p.map((v) => Math.round(v * 100) / 100))], [id, 'by', acct(PEOPLE[u])]];
  for (let i = 0; i < z.items; i++) {
    const u = i % 5, k = KINDS[i % 4], ti = 'ti:i' + i, to = L[k][(i * 3) % L[k].length] as any;
    add(u, [[ti, 'kind', k], [ti, 'name', `${TRADES[i % 15]} ${i + 1}`], [ti, 'color', ['#e03131', '#1971c2', '#2f9e44', '#f08c00', '#9c36b5'][i % 5]], [ti, 'owner', acct(PEOPLE[u])], [ti, 'ord', ords[i]], [ti, 'par', 'hd:' + (i % 30)],
      ...(k === 'wall' ? [[ti, 'h', 3], [ti, 'd', 0.2]] as Op[] : []), ...(to ? [[`lk:${i}`, 'ti', ti], [`lk:${i}`, 'to', 'b:' + to.id], [`lk:${i}`, 'q', k === 'line' ? 'len' : k === 'count' ? 'cnt' : 'area'], [`lk:${i}`, 'f', null]] as Op[] : [])]);
  }
  // --- rooms
  const tpl = roomTemplate(), ids = [...new Set(tpl.map((o) => o[0]))];
  const perRoom = tpl.filter((o) => o[0].startsWith('sh:') && o[1] === 'k').length;
  for (let i = 0; i < z.rooms; i++) {
    const u = i % 5, d = 'dwg:s' + (i % z.sheets), dx = 20 + (Math.floor(i / z.sheets) % 5) * 200, dy = 20;
    const map = new Map(ids.map((x) => [x, x + 'r' + i]));
    const sub = (v: any) => (typeof v !== 'string' ? v : map.get(v) ?? (v === '@D' ? d : v === '@U' ? acct(PEOPLE[u]) : v === '@N' ? 'Room ' + (i + 1) : v === 'ds:1' ? 'ds:' + ((i % 60) + 1) : v === 'D1' ? 'D' + ((i % 60) + 1) : v));
    add(u, tpl.map(([e, f, v]) => {
      if (f === 'p') { const a = JSON.parse(v as string) as number[]; return [map.get(e)!, f, J(a.map((x, k) => Math.round((x + (k % 2 ? dy : dx)) * 100) / 100))] as Op; }
      if (e.startsWith('op:') && (f === 'x' || f === 'y')) return [map.get(e)!, f, (v as number) + (f === 'x' ? dx : dy)] as Op;
      if (f === 'par') return [map.get(e)!, f, 'hd:' + (i % 30)] as Op;
      if (f === 'ord' && e.startsWith('ti:') && v) return [map.get(e)!, f, ords[z.items + i]] as Op;
      return [map.get(e)!, f, sub(v)] as Op;
    }), 'New room');
  }
  // --- shapes, each its own change; every third one moved once afterwards
  const n = z.shapes - z.rooms * perRoom;
  for (let i = 0; i < n; i++) {
    const it = i % z.items, u = it % 5, k = KINDS[it % 4], sheet = (it * 7 + Math.floor(i / z.items)) % z.sheets, d = 'dwg:s' + sheet, sid = 'sh:s' + i;
    const x = 30 + ((i * 53) % 1050), y = 200 + ((i * 31) % 560), w = 20 + (i % 60), h = 15 + (i % 40);
    const pts = (dx: number) => (k === 'area' ? [x + dx, y, x + dx + w, y, x + dx + w, y + h, x + dx + w / 2, y + h, x + dx, y + h * 0.8] : k === 'count' ? [x + dx, y] : [x + dx, y, x + dx + w, y, x + dx + w, y + h]);
    add(u, shp(sid, 'ti:i' + it, d, k === 'area' ? 'poly' : k === 'count' ? 'pt' : 'line', pts(0), u));
    if (i % 3 === 0) add(u, [[sid, 'p', J(pts(3).map((v) => Math.round(v * 100) / 100))]]);
  }
  const dir = nodefs.join(root, folder);
  await nodefs.mkdirp(nodefs.join(dir, 'journals'));
  await nodefs.mkdirp(nodefs.join(dir, 'presence'));
  journals.forEach((j, i) => { const f = join(dir, 'journals', `j_${acct(PEOPLE[i]).replace('.', '_')}_big.log`); writeFileSync(f, ''); for (let k = 0; k < j.length; k += 2000) appendFileSync(f, j.slice(k, k + 2000).join('')); });
  await nodefs.writeAtomic(nodefs.join(dir, 'project.json'), J({ format: 'takeoff', formatVersion: 1, id, name, created: t0, createdBy: PEOPLE[0], owner: acct(PEOPLE[0]) }));
  return { dir, id, hub: hub.dir };
}
export const FULL: Sizes = { lines: 15000, sheets: 300, items: 1500, shapes: 40000, rooms: 600 };
export const scaled = (k: number): Sizes => ({ lines: Math.round(FULL.lines * k), sheets: Math.max(5, Math.round(FULL.sheets * k)), items: Math.round(FULL.items * k), shapes: Math.round(FULL.shapes * k), rooms: Math.round(FULL.rooms * k) });

if (process.argv[1]?.replace(/\\/g, '/').endsWith('r0241-big.ts')) {
  const [, , data, dwg, k = '1', x] = process.argv, z = scaled(Number(k));
  const boq = bigBoq(z.lines);
  if (x) writeFileSync(x, boq);
  const t = Date.now();
  const r = await makeBig(data, dwg, z, boq);
  console.log(JSON.stringify({ ...z, ...r, ms: Date.now() - t }));
}
