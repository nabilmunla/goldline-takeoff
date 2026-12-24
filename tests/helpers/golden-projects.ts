// Golden totals: the invented projects that cover every kind of take-off at once (tests/gen/make-golden.ts).
// Written with the reference engine's own op builders, with a seeded random so the ids are the same every time.
// All names are invented.
import { generateNKeysBetween } from 'fractional-indexing';
import { demoBoqOps } from './demoboq';
import { storeToBatches, type Engine, type GoldenProject } from './golden';

type Op = [string, string, unknown];

/** run fn with crypto.getRandomValues replaced by a seeded generator (mulberry32) */
export function seeded<T>(seed: number, fn: () => T): T {
  const c = globalThis.crypto as any;
  const real = c.getRandomValues;
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  Object.defineProperty(c, 'getRandomValues', { configurable: true, value: (arr: Uint8Array) => { for (let i = 0; i < arr.length; i++) arr[i] = next() & 255; return arr; } });
  try { return fn(); } finally { Object.defineProperty(c, 'getRandomValues', { configurable: true, value: real }); }
}

function world(E: Engine) {
  const st = new E.store.Store();
  let seq = 0;
  const add = (ops: Op[], u = 'qs1') => {
    if (!ops.length) return;
    const s = String(++seq).padStart(10, '0') + '~' + u;
    st.apply({ s, w: 'w-' + u, u, a: u, t: seq, o: ops });
  };
  const model = () => E.model.buildQtoModel(st, null);
  const S = E.geometry.scaleFromRatio(100);
  const P = (m: number) => m / S;
  const J = JSON.stringify;
  const pts = (a: number[]) => J(a.map(P));
  const rect = (x: number, y: number, w: number, h: number) => [x, y, x + w, y, x + w, y + h, x, y + h];
  const item = (id: string, kind: string, name: string, f: Record<string, unknown> = {}): Op[] =>
    [[id, 'kind', kind], [id, 'name', name], [id, 'ord', 'a0'], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
  const sh = (id: string, ti: string, k: 'poly' | 'line' | 'pt', a: number[], f: Record<string, unknown> = {}, dwg = 'd1', pg = 0): Op[] =>
    [[id, 'ti', ti], [id, 'dwg', dwg], [id, 'pg', pg], [id, 'k', k], [id, 'p', pts(a)], [id, 'by', 'qs1'], ...Object.entries(f).map(([k2, v]) => [id, k2, v] as Op)];
  const opening = (id: string, shp: string, x: number, y: number, f: Record<string, unknown>): Op[] =>
    [[id, 'sh', shp], [id, 'x', P(x)], [id, 'y', P(y)], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
  return { E, st, add, model, S, P, J, pts, rect, item, sh, opening };
}
type World = ReturnType<typeof world>;

function sheets(w: World): void {
  const { E, add, P, J } = w;
  const dwg = (id: string, name: string, f: Record<string, unknown> = {}): Op[] => [[id, 'name', name], [id, 'path', 'C:/drawings/' + name], [id, 'hash', 'h1'], [id, 'pages', 2], ...Object.entries(f).map(([k, v]) => [id, k, v] as Op)];
  add([
    ...dwg('d1', 'AR-101 Ground floor.pdf'), ...dwg('d2', 'AR-102 Sections.pdf'), ...dwg('d3', 'AR-103 Roof.pdf', { hash: 'h2', pages: 1 }), ...dwg('d4', 'AR-104 Details.pdf'),
    ['rv:1', 'dwg', 'd3'], ['rv:1', 'hash', 'h1'], ['rv:1', 'name', 'AR-103 Roof rev A.pdf'], ['rv:1', 'pages', 2], ['rv:1', 'rev', 'A'], ['rv:1', 'superseded', 5],
    ['pg:d1.0', 'sc', w.S], ['pg:d1.1', 'sc', E.geometry.scaleFromRatio(50)],
    ['pg:d2.0', 'sc', w.S], ['pg:d2.0', 'scy', E.geometry.scaleFromRatio(50)],
    ['pg:d3.0', 'sc', w.S],
    // a viewport at 1:20 on the ground floor sheet
    ['sr:v1', 'dwg', 'd1'], ['sr:v1', 'pg', 0], ['sr:v1', 'r', J([40, 0, 50, 10].map(P))], ['sr:v1', 'sc', E.geometry.scaleFromRatio(20)], ['sr:v1', 'scl', '1:20'],
  ]);
}

function doors(w: World): void {
  w.add([
    ['ds:1', 'tag', 'D1'], ['ds:1', 'desc', 'Flush door'], ['ds:1', 'sw', 0.9], ['ds:1', 'sh', 2.1], ['ds:1', 'cw', 0.8], ['ds:1', 'ch', 2.03], ['ds:1', 'ord', 'a0'],
    ['ds:2', 'tag', 'D2'], ['ds:2', 'desc', 'Double door'], ['ds:2', 'sw', 1.8], ['ds:2', 'sh', 2.4], ['ds:2', 'ord', 'a1'],
    ['ds:3', 'tag', 'D3'], ['ds:3', 'desc', 'Hatch without a size'], ['ds:3', 'ord', 'a2'],
  ]);
}

function arch(w: World): void {
  const { add, item, sh, rect, opening, J, P } = w;
  add([['hd:gf', 'name', 'Ground floor'], ['hd:gf', 'ord', 'a0'], ['hd:fl', 'name', 'Flat A'], ['hd:fl', 'par', 'hd:gf'], ['hd:fl', 'ord', 'a0'], ['hd:ex', 'name', 'External'], ['hd:ex', 'ord', 'a1']]);
  add([
    ...item('ti:floor', 'area', 'Floor screed', { d: 0.075, waste: 5, dmin: 0.5, par: 'hd:fl', owner: 'qs1' }),
    ...sh('sh:f1', 'ti:floor', 'poly', rect(0, 0, 10.37, 8.21), { holes: J([rect(1, 1, 0.5, 0.5).map(P), rect(4, 3, 2.15, 1.85).map(P)]) }),
    ...sh('sh:f2', 'ti:floor', 'poly', rect(12, 0, 3.33, 2.77), { b: J([0, 0.6, 0, 0]), m: 3 }),
    ...sh('sh:f3', 'ti:floor', 'poly', rect(42, 2, 3, 2)), // in the viewport
    ...sh('sh:f4', 'ti:floor', 'poly', rect(38, 5, 6, 2)), // across its edge
    ...sh('sh:f5', 'ti:floor', 'poly', rect(0, 0, 4.4, 3.1), {}, 'd1', 1), // 1:50
    ...sh('sh:f6', 'ti:floor', 'poly', [0, 0, 6, 1, 5, 4.5, 1, 3], {}, 'd2'), // different scales across and up
    // a cut-out outside its area (not deducted)
    ...sh('sh:f7', 'ti:floor', 'poly', rect(20, 0, 2, 2), { holes: J([rect(25, 0, 1, 1).map(P)]) }),
  ]);
  add([...sh('sh:f8', 'ti:floor', 'poly', rect(20, 5, 2.5, 2.5), { by: 'qs2' })], 'qs2');
  add([['sh:f2', 'co:qs2', 1]], 'qs2');
  add([
    ...item('ti:win', 'count', 'Window W1', { ow: 1.5, oh: 1.2, owner: 'qs1' }),
    ...sh('sh:w1', 'ti:win', 'pt', [2, 21]), ...sh('sh:w2', 'ti:win', 'pt', [5, 21]), ...sh('sh:w3', 'ti:win', 'pt', [8, 21], { m: 2 }),
    ...item('ti:ceil', 'area', 'Soffit paint', { x: 2, waste: 7.5, ded: J(['ti:win']), owner: 'qs2' }),
    ...sh('sh:c1', 'ti:ceil', 'poly', rect(0, 20, 12, 4)), ...sh('sh:c2', 'ti:ceil', 'poly', rect(0, 26, 1.23, 4.56), { m: 4 }),
    ...item('ti:glaz', 'line', 'Glazing', { h: 2.7, ded: J(['ti:win']), dmin: 2, par: 'hd:ex' }),
    ...sh('sh:g1', 'ti:glaz', 'line', [0, 20, 12, 20, 12, 24]),
    ...item('ti:skirt', 'line', 'Skirting board', { h: 0.1, d: 0.018, par: 'hd:fl' }),
    ...sh('sh:s1', 'ti:skirt', 'line', [0, 0, 10, 0, 10, 8, 0, 8]),
    ...opening('op:s1', 'sh:s1', 3, 0, { k: 'door', door: 'ds:1', ln: true }), ...opening('op:s2', 'sh:s1', 10, 4, { k: 'open', w: 1.2, h: 2.1, ln: true }),
    ...item('ti:pipe', 'line', 'Cable tray', { waste: 10 }),
    ...sh('sh:p1', 'ti:pipe', 'line', [0, 30, 7.77, 30, 9, 33], { b: J([0.4, 0]) }), ...sh('sh:p2', 'ti:pipe', 'line', [0, 0, 3, 4], {}, 'd2'),
    ...item('ti:mark', 'count', 'Floor drain'), ...sh('sh:m1', 'ti:mark', 'pt', [1, 1]), ...sh('sh:m2', 'ti:mark', 'pt', [2, 1], { m: 6 }),
    ...item('ti:rail', 'count', 'Curtain track', { ow: 2.4 }), ...sh('sh:r1', 'ti:rail', 'pt', [3, 1]), ...sh('sh:r2', 'ti:rail', 'pt', [4, 1]),
    ...item('ti:dc', 'count', 'Core doors', { dc: true }),
    ...sh('sh:d1', 'ti:dc', 'pt', [1, 2], { door: 'ds:1' }), ...sh('sh:d2', 'ti:dc', 'pt', [2, 2], { door: 'ds:2', m: 2 }), ...sh('sh:d3', 'ti:dc', 'pt', [3, 2], { door: 'ds:3' }),
  ]);
  add([
    ...item('ti:wall', 'wall', 'Block wall 200', { h: 3.05, d: 0.2, lb: 0.15, ld: 0.2, par: 'hd:gf', owner: 'qs1' }),
    ...sh('sh:wa1', 'ti:wall', 'line', [0, 40, 12.4, 40, 12.4, 46.3]),
    ...opening('op:1', 'sh:wa1', 2, 40, { k: 'door', door: 'ds:1' }), ...opening('op:2', 'sh:wa1', 6, 40, { k: 'door', door: 'ds:2' }),
    ...opening('op:3', 'sh:wa1', 10, 40, { k: 'open', w: 1.2, h: 1.35, lint: false }), ...opening('op:4', 'sh:wa1', 12.4, 43, { k: 'open', w: 0.6, h: 0.4 }),
    ...item('ti:wall2', 'wall', 'Partition', { h: 2.8, waste: 3, dmin: 0.5, lw: 0.12 }),
    ...sh('sh:wa2', 'ti:wall2', 'line', [0, 50, 9.9, 50], { m: 2 }),
    ...opening('op:5', 'sh:wa2', 3, 50, { k: 'door', door: 'ds:3' }), ...opening('op:6', 'sh:wa2', 6, 50, { k: 'door', door: 'ds:9', tag: 'D9', w: 1, h: 2.2 }),
    ...opening('op:7', 'sh:wa2', 8, 50, { k: 'open', w: 0.5, h: 0.5 }),
    ...item('ti:wall3', 'wall', 'Kerb', { d: 0.1 }), ...sh('sh:wa3', 'ti:wall3', 'line', [0, 55, 4, 55]),
    ...item('ti:priv', 'area', 'Own check', { priv: true, owner: 'qs2' }), ...sh('sh:pv', 'ti:priv', 'poly', rect(30, 30, 3, 3)),
    ...item('ti:noscale', 'area', 'On an unscaled sheet'), ...sh('sh:ns', 'ti:noscale', 'poly', rect(0, 0, 5, 5), {}, 'd4'),
    ...item('ti:roof', 'area', 'Roof finish', { d: 0.05, par: 'hd:ex' }),
    ...sh('sh:ro1', 'ti:roof', 'poly', rect(0, 0, 14, 9), { rv: 'h1' }, 'd3'), ...sh('sh:ro2', 'ti:roof', 'poly', rect(15, 0, 2, 2), { rv: 'h2' }, 'd3'),
    ...sh('sh:ro3', 'ti:roof', 'poly', rect(0, 0, 3, 3), { rv: 'h1' }, 'd3', 1),
  ]);
}

function struct(w: World): void {
  const { E, add, item, sh, rect, J, P } = w;
  const O = E.ops;
  const type = (pre: string, id: string, t: Record<string, unknown>) => add(O.memberTypeOps(pre, { color: '#364fc7', r: null, w: null, d: null, ...t }, id).ops);
  add(O.beamTypeOps({ name: 'B1', w: 0.3, d: 0.6, r: 150, color: '#111' }, 'bt:1').ops);
  add(O.beamTypeOps({ name: 'B2', w: 0.2, d: 0.45, r: null, color: '#222' }, 'bt:2').ops);
  type('ct', 'ct:1', { name: 'C1', w: 0.4, d: 0.6, r: 200 });
  type('ct', 'ct:2', { name: 'C2', w: 0.5, round: true, r: 180 });
  type('wt', 'wt:1', { name: 'SW1', w: 0.25, r: 120 });
  type('st', 'st:1', { name: 'SW2', w: 3, d: 0.25, r: 180 });
  type('ft', 'ft:1', { name: 'F1', w: 1.5, d: 1.8, t: 0.5, r: 90 });
  type('ft', 'ft:2', { name: 'F2', w: 2, d: 1.2 });
  type('rt', 'rt:1', { name: 'RW1', w: 0.3, r: 110 });
  type('sy', 'sy:1', { name: 'ST1', w: 1.4, d: 0.25, t: 0.25, tr: 0.28, ri: 0.175, r: 150 });
  add([
    ...item('ti:beam', 'beam', 'Floor beams', { bt: 'bt:1', st: 0.2, sr: 100 }),
    ...sh('sh:b1', 'ti:beam', 'line', [0, 60, 6, 60, 6, 64, 11, 64], { sg: J(['bt:1', 'bt:2', 'hand written']) }),
    ...sh('sh:b2', 'ti:beam', 'line', [0, 66, 7.3, 66], { m: 3 }), ...sh('sh:b3', 'ti:beam', 'line', [0, 68, 4, 68], { xw: 0.35, xh: 0.7, xr: 90 }),
    ...item('ti:ub', 'beam', 'Upstand beams', { bt: 'bt:2', up: true, st: 0.2 }), ...sh('sh:ub', 'ti:ub', 'line', [0, 70, 5, 70]),
    ...item('ti:nob', 'beam', 'Beams without a type'), ...sh('sh:nb', 'ti:nob', 'line', [0, 71, 5, 71]),
    ...item('ti:col', 'count', 'Columns GF', { sk: 'col', h: 3.2, cst: 0.2, bt: 'ct:1', sr: 160 }),
    ...sh('sh:c01', 'ti:col', 'pt', [1, 72]), ...sh('sh:c02', 'ti:col', 'pt', [4, 72], { mt: 'ct:2' }), ...sh('sh:c03', 'ti:col', 'pt', [7, 72], { xw: 0.5, xd: 0.5, xh: 4.1, xr: 220, m: 2 }),
    ...item('ti:swc', 'count', 'Shear walls counted', { sk: 'sw', h: 3, cst: 0.25, bt: 'st:1' }), ...sh('sh:sw1', 'ti:swc', 'pt', [1, 74]), ...sh('sh:sw2', 'ti:swc', 'pt', [8, 74]),
    ...item('ti:shear', 'wall', 'Core walls', { sk: 'shear', h: 3.4, bt: 'wt:1', sr: 130 }), ...sh('sh:sh1', 'ti:shear', 'line', [0, 76, 5, 76, 5, 79]), ...sh('sh:sh2', 'ti:shear', 'line', [6, 76, 9, 76], { xh: 2.2, xw: 0.3 }),
    ...item('ti:ftg', 'count', 'Footings', { sk: 'ftg', bt: 'ft:1', sr: 100, wb: true, wsd: true, bln: true, pe: true }),
    ...sh('sh:ft1', 'ti:ftg', 'pt', [1, 82]), ...sh('sh:ft2', 'ti:ftg', 'pt', [5, 82], { mt: 'ft:2', xt: 0.6 }), ...sh('sh:ft3', 'ti:ftg', 'pt', [9, 82], { mt: 'ft:2', m: 2 }),
    ...item('ti:raft', 'area', 'Raft', { sk: 'raft', d: 0.6, sr: 110, wb: true, wsd: true, wvh: 0.45, bln: true, blt: 0.075, blx: 0.1, pe: true }),
    ...sh('sh:ra', 'ti:raft', 'poly', rect(0, 85, 10, 8), { holes: J([rect(3, 87, 2, 2).map(P)]) }),
    ...item('ti:sog', 'area', 'Slab on grade', { sk: 'sog', d: 0.15, sr: 60, mesh: true, pe: true, waste: 4 }), ...sh('sh:so', 'ti:sog', 'poly', rect(12, 85, 8.6, 5.4)),
    ...item('ti:slab', 'area', 'First floor slab', { sk: 'slab', d: 0.22, sr: 100, fdx: true, mesh: true, dmin: 1 }),
    ...sh('sh:sl', 'ti:slab', 'poly', rect(0, 58, 14, 14), { holes: J([rect(9, 61, 0.8, 0.8).map(P), rect(2, 61, 2.5, 2).map(P)]) }),
    ...item('ti:drop', 'area', 'Drop panels', { sk: 'drop', d: 0.15, sr: 90 }), ...sh('sh:dp', 'ti:drop', 'poly', rect(3, 62, 2, 2), { m: 1 }), ...sh('sh:dp2', 'ti:drop', 'poly', rect(8, 62, 2.2, 1.8)),
    ...item('ti:stair', 'area', 'Stair typed', { sk: 'stair', tr: 0.28, ri: 0.18, ow: 1.4, d: 0.25, st: 0.25, sr: 150 }),
    ...sh('sh:sf', 'ti:stair', 'poly', rect(0, 95, 1.68, 1.4)), ...sh('sh:sf2', 'ti:stair', 'poly', rect(3, 95, 2.24, 1.4), { xn: 9 }), ...sh('sh:la', 'ti:stair', 'poly', rect(6, 95, 1.41, 1.46), { sp: 'l' }),
    ...item('ti:stair2', 'area', 'Stair by type', { sk: 'stair', bt: 'sy:1' }), ...sh('sh:sg', 'ti:stair2', 'poly', rect(0, 98, 2.8, 1.4), { m: 2 }),
    ...item('ti:rw', 'wall', 'Retaining wall', { sk: 'rw', h: 3.6, bt: 'rt:1', wb: true, wsd: true, wfc: 2, bln: true, pe: true }),
    ...sh('sh:rw', 'ti:rw', 'line', [0, 101, 14, 101, 14, 106]), ...sh('sh:rw2', 'ti:rw', 'line', [0, 108, 5, 108], { xh: 2.1 }),
    ...item('ti:vol', 'area', 'Hardcore', { d: 0.3, waste: 12 }), ...sh('sh:hc', 'ti:vol', 'poly', rect(22, 85, 6.25, 4.2)),
  ]);
}

function rooms(w: World): void {
  const { E, add, model, item, sh, rect, opening, J, P } = w;
  const R = E.roomops;
  const room = (name: string, settings: Record<string, unknown>, o: Record<string, unknown> = {}): string => {
    const r = R.newRoomOps(model(), 'qs1', { name, settings, ...o });
    add(r.ops);
    return r.id;
  };
  const outline = (id: string, rm: string, a: number[], f: Record<string, unknown> = {}) => add(sh(id, rm, 'poly', a, f));
  const part = (r: { id: string; ops: Op[] } | null): string => {
    if (!r) throw new Error('a room part was refused');
    add(r.ops);
    return r.id;
  };
  const shape = (rid: string) => model().shapes.find((s: any) => s.id === rid);
  const door = (shp: string, x: number, y: number, o: Record<string, unknown>) => {
    const r = R.roomOpeningOps(model(), shp, { x: P(x), y: P(y), ...o });
    if ('error' in r) throw new Error(r.error);
    add(r.ops);
  };

  // --- a plain bedroom: floor, skirting, walls to a typed height, ceiling, cornice gap all round, plaster
  const bed = room('Bedroom', { fc: 'FL-01', wc: 'PT-01', hw: 2.9, kc: 'SK-01', hs: 0.1, cc: 'CL-01', cs: false, gm: 'all', gc: 'SG-01', plc: 'PL-01' }, { par: 'hd:fl', times: 3 });
  outline('sh:bed', bed, rect(0, 120, 5.2, 4.1), { b: J([0, 0, 0.25, 0]) });
  door('sh:bed', 1, 120, { k: 'door', door: 'ds:1' });
  door('sh:bed', 2.5, 124.1, { k: 'open', w: 1.5, h: 1.5, sill: 0.9 });
  add(R.setEdgeOps(shape('sh:bed'), [3], 'open', true));
  add(R.setShadowGapOps(model(), bed, 'all', 'SG-01'));

  // --- a bathroom: waterproofing on the floor with an upturn, a higher upturn in the shower
  const bath = room('Bathroom', { fc: 'CT-01', wc: 'CT-02', cc: 'CL-02', rmh: 3.1, fe: 0.15 });
  outline('sh:bath', bath, rect(8, 120, 2.6, 2.2), { b: J([0, 0, 0, 0]) });
  door('sh:bath', 8.6, 120, { k: 'door', door: 'ds:1' });
  add(R.setWaterproofingOps(model(), bath, { mode: 'up', code: 'WP-01', upturn: 0.15, hcode: 'WP-01H', vcode: 'WP-01V' }));
  const up = part(R.addUpturnOps(model(), 'qs1', bath, { h: 1.8, code: 'WP-02' }));
  add(sh('sh:up', up, 'line', [8, 120, 8, 122.2]));

  // --- a shower: full height waterproofing to a level
  const wet = room('Shower', { fc: 'CT-01', wc: 'CT-02', hw: 2.4 });
  outline('sh:wet', wet, rect(12, 120, 1.8, 1.5));
  add(R.setWaterproofingOps(model(), wet, { mode: 'full', code: 'WP-01', level: 2.1 }));
  door('sh:wet', 12.9, 120, { k: 'open', w: 0.8, h: 2 });

  // --- a living room measured under its ceilings: false ceilings (zones), bulkheads, upstands, shadow gap, extras
  const liv = room('Living room', { fc: 'FL-02', wc: 'PT-02', kc: 'SK-02', hs: 0.12, cs: true, cc: 'PT-05', rmh: 3.3, fe: 0.1, php: 3.3, plc: 'PL-01', bc: 'AF-01', ch: 2.7 });
  outline('sh:liv', liv, rect(16, 120, 7.4, 5.6));
  add(R.setEdgeOps(shape('sh:liv'), [1], 'gap', true));
  add(R.setShadowGapOps(model(), liv, 'pick', 'SG-02'));
  door('sh:liv', 18, 120, { k: 'door', door: 'ds:2' });
  door('sh:liv', 23.4, 123, { k: 'open', w: 2.4, h: 2.1, sill: 0.3 });
  const fc1 = part(R.addFinishOps(model(), 'qs1', liv, 'ceiling', { name: 'Gypsum ceiling', code: 'GY-01' }));
  add([[fc1, 'lv', 2.7], [fc1, 'fa', true], [fc1, 'fac', 'AF-02']]);
  add(sh('sh:fc1', fc1, 'poly', rect(16, 120, 4, 5.6)));
  const fc2 = part(R.addFinishOps(model(), 'qs1', liv, 'ceiling', { name: 'Moisture board', code: 'GY-02' }));
  add([[fc2, 'lv', 2.55]]);
  add(sh('sh:fc2', fc2, 'poly', rect(20, 120, 2, 2)));
  const bh = part(R.addBulkheadOps(model(), 'qs1', liv, { bh: 2.4, bp: fc1 }));
  add([[bh, 'fcode', 'BH-01']]);
  add(sh('sh:bh', bh, 'line', [16, 123, 20, 123]));
  const bh2 = part(R.addBulkheadOps(model(), 'qs1', liv, { bh: 2.45 }));
  add(sh('sh:bh2', bh2, 'line', [20, 122, 22, 122]));
  const fl2 = part(R.addFinishOps(model(), 'qs1', liv, 'floor', { name: 'Stone border', code: 'FL-03' }));
  add(sh('sh:fl2', fl2, 'poly', rect(16.5, 121, 2, 1)));
  const wp = part(R.addFinishOps(model(), 'qs1', liv, 'wall', { name: 'Wallpaper', code: 'WC-01', h: 2.6, bl: 0.12 }));
  add(sh('sh:wpp', wp, 'line', [16, 120, 16, 125.6]));
  const clad = part(R.addFinishOps(model(), 'qs1', liv, 'wall', { name: 'Stone cladding', code: 'ST-01', wa: true }));
  add([[clad, 'wr', true]]);
  add(sh('sh:clad', clad, 'poly', rect(30, 120, 2.2, 2.4)));
  const sk2 = part(R.addFinishOps(model(), 'qs1', liv, 'skirting', { name: 'Metal skirting', code: 'SK-03' }));
  add(sh('sh:sk2', sk2, 'line', [23.4, 120, 23.4, 122]));
  const mnr = part(R.addMiscOps(model(), 'qs1', liv, { name: 'Access panel', code: 'MS-01', mu: 'nr', mq: 3, mf: 'painted' }));
  const mm = part(R.addMiscOps(model(), 'qs1', liv, { name: 'Curtain pocket', code: 'MS-02', mu: 'm' }));
  add(sh('sh:mm', mm, 'line', [16, 125.6, 21, 125.6]));
  const mm2 = part(R.addMiscOps(model(), 'qs1', liv, { name: 'Mirror', code: 'MS-03', mu: 'm2', h: 2.1 }));
  add(sh('sh:mm2', mm2, 'poly', rect(17, 121, 1.2, 0.9)));
  const mnc = part(R.addMiscOps(model(), 'qs1', liv, { name: 'Unnamed extra', mu: 'nr', mq: 2 }));
  void mnr; void mnc;
  // take-offs measured elsewhere, linked into the room
  add([...item('ti:rug', 'area', 'Rug recess', {}), ...sh('sh:rug', 'ti:rug', 'poly', rect(17, 122, 2.1, 1.3)),
    ...item('ti:trim', 'line', 'Feature trim', { h: 1.1 }), ...sh('sh:trim', 'ti:trim', 'line', [16, 120, 19.5, 120])]);
  for (const [ti, to] of [['ti:rug', 'floor'], ['ti:trim', 'wall']]) {
    const r = R.linkToRoomOps(model(), ti, liv, to);
    if ('error' in r) throw new Error(r.error);
    add(r.ops);
  }

  // --- a hall with a manual ceiling area, a second outline, times 2
  const hall = room('Hall', { fc: 'FL-02', wc: 'PT-01', hw: 2.8, cc: 'CL-01', ch: 2.6 }, { times: 2 });
  outline('sh:hall', hall, rect(0, 130, 6, 3));
  outline('sh:hall2', hall, rect(7, 130, 1.5, 1.5));
  const cm = R.setCeilingModeOps(model(), 'qs1', hall, 'manual');
  add(cm.ops);
  if (cm.ceil) add(sh('sh:ceil', cm.ceil, 'poly', rect(0, 130, 4, 3)));

  // --- walls above the finish left bare, plaster stopping with the finish; a room with no codes; one not drawn
  const lob = room('Lobby', { fc: 'FL-04', wc: 'PT-03', cc: 'CL-03', cs: true, rmh: 3.6, plc: 'PL-02', ppf: true, bn: true }, { par: 'hd:gf' });
  outline('sh:lob', lob, rect(10, 130, 4.4, 3.3));
  const lfc = part(R.addFinishOps(model(), 'qs1', lob, 'ceiling', { name: 'Ceiling tiles', code: 'GY-03', full: true }));
  add([[lfc, 'lv', 2.9]]);
  const plain = room('Store', {});
  outline('sh:store', plain, rect(16, 130, 2, 2));
  room('Plant room', { fc: 'FL-05', wc: 'PT-01', hw: 3 });
  add(opening('op:room-loose', 'sh:store', 17, 130, { k: 'door', door: 'ds:3' }));
}

/** a BOQ copy in the take-off, and a link of every measure */
function boqAndLinks(w: World): void {
  const { E, add, model, item } = w;
  const files = [{ name: 'Invented BOQ.xlsx', sheets: [{ name: 'Bill 3', headerRow: 3, cols: { ref: 0, desc: 1, unit: 2, qty: 3 } }] }];
  const line = (id: string, ref: string, unit: string, row: number, ord: string, f: Record<string, unknown> = {}): Op[] =>
    [['b:' + id, 'bt', 'item'], ['b:' + id, 'par', 'g1'], ['b:' + id, 'ord', ord], ['b:' + id, 'ref', ref], ['b:' + id, 'desc', 'Invented line ' + ref], ['b:' + id, 'unit', unit],
      ['b:' + id, 'qty', 100 + row], ['b:' + id, 'q0', 100 + row], ['b:' + id, 'src', `i1:0:0:${row}`], ...Object.entries(f).map(([k, v]) => ['b:' + id, k, v] as Op)];
  const links: [string, string, string, number?][] = [
    ['ti:floor', 'area', 'm2'], ['ti:floor', 'vol', 'm3'], ['ti:floor', 'perim', 'm'], ['ti:pipe', 'len', 'm'], ['ti:mark', 'cnt', 'nr'],
    ['ti:slab', 'form', 'm2'], ['ti:slab', 'kg', 't', 0.001], ['ti:beam', 'vol', 'm3'], ['ti:beam', 'form', 'm2'], ['ti:col', 'kg', 'kg'], ['ti:col', 'cnt', 'nr'], ['ti:col', 'len', 'm'],
    ['ti:wall', 'area', 'm2'], ['ti:wall', 'lvol', 'm3'], ['ti:wall', 'llen', 'm'], ['ti:wall', 'lcnt', 'nr'], ['ti:wall', 'vol', 'm3'],
    ['ti:raft', 'wph', 'm2'], ['ti:raft', 'wpv', 'm2'], ['ti:raft', 'blv', 'm3'], ['ti:raft', 'pea', 'm2'], ['ti:ftg', 'vol', 'm3'], ['ti:rw', 'wpv', 'm2'],
    ['ti:ceil', 'area', 'm2', 1.05], ['ds:1', 'cnt', 'nr'], ['ds:2', 'cnt', 'nr'], ['ti:dc', 'cnt', 'nr'], ['ti:win', 'area', 'm2'], ['ti:rail', 'len', 'm'],
  ];
  add([['bi:i1', 'files', JSON.stringify(files)], ['b:g1', 'bt', 'group'], ['b:g1', 'ord', 'a0'], ['b:g1', 'ref', '3'], ['b:g1', 'desc', 'Invented bill']]);
  const keys = generateNKeysBetween(null, null, links.length + 4);
  links.forEach(([ti, q, unit, f], i) => {
    const id = `L${i + 1}`;
    add([...line(id, String(i + 1), unit, 5 + i, keys[i]), ['lk:' + id, 'ti', ti], ['lk:' + id, 'to', 'b:' + id], ['lk:' + id, 'q', q], ...(f ? [['lk:' + id, 'f', f] as Op] : [])]);
  });
  const n = links.length;
  add([
    // one line fed by two take-offs, one of them twice (the second link is shown, not counted)
    ...line('M', 'M', 'm2', 60, keys[n]), ['lk:m1', 'ti', 'ti:roof'], ['lk:m1', 'to', 'b:M'], ['lk:m1', 'q', 'area'], ['lk:m2', 'ti', 'ti:vol'], ['lk:m2', 'to', 'b:M'], ['lk:m2', 'q', 'area'],
    ['lk:m3', 'ti', 'ti:roof'], ['lk:m3', 'to', 'b:M'], ['lk:m3', 'q', 'area'],
    // lines for the finishes, one with nothing linked
    ...line('F1', 'F1', 'm2', 61, keys[n + 1]), ...line('F2', 'F2', 'm', 62, keys[n + 2]), ...line('E', 'E', 'm2', 63, keys[n + 3]),
    // a line added by a QS in the app
    ['b:qa1', 'bt', 'item'], ['b:qa1', 'par', 'g1'], ['b:qa1', 'ord', 'b0'], ['b:qa1', 'ref', 'X1'], ['b:qa1', 'desc', 'Invented added line'], ['b:qa1', 'unit', 'm'], ['b:qa1', 'qa', 'a'], ['b:qa1', 'qby', 'qs1'],
    ['lk:qa1', 'ti', 'ti:skirt'], ['lk:qa1', 'to', 'b:qa1'], ['lk:qa1', 'q', 'len'],
  ]);
  // an additional item not in the BOQ, and a temporary line matched to a BOQ line
  const extra = E.additional.additionalItemOps(model(), { desc: 'Extra kerb (invented)', unit: 'm', bill: '3', loc: 'Roof' }, { username: 'qs2', name: 'QS Two' });
  add(extra.ops, 'qs2');
  add([['lk:dm1', 'ti', 'ti:wall3'], ['lk:dm1', 'to', extra.id], ['lk:dm1', 'q', 'len']], 'qs2');
  add([['dm:tmp', 'ref', 'T1'], ['dm:tmp', 'desc', 'Temporary line'], ['dm:tmp', 'unit', 'm2'], ['dm:tmp', 'map', 'E'], ['dm:tmp', 'ord', 'z0'],
    ['lk:dm2', 'ti', 'ti:noscale'], ['lk:dm2', 'to', 'dm:tmp'], ['lk:dm2', 'q', 'area'], ['lk:dm3', 'ti', 'ti:sog'], ['lk:dm3', 'to', 'dm:tmp'], ['lk:dm3', 'q', 'area']]);
  // finishes linked by portion: by code, and by code and room
  add([['b:FL', 'bt', 'item'], ['b:FL', 'par', 'g1'], ['b:FL', 'ord', 'c0'], ['b:FL', 'ref', 'FL'], ['b:FL', 'desc', 'Invented finish line'], ['b:FL', 'unit', 'm2'], ['b:FL', 'src', 'i1:0:0:70']]);
  const portion = (pred: Record<string, unknown>, to: string) => {
    const r = E.finishes.portionLinkOps(model(), pred, to);
    if (!r.ok) throw new Error('portion link ' + JSON.stringify(pred) + ': ' + r.reason);
    add(r.ops);
  };
  portion({ code: 'FL-01', unit: 'm²', g: [] }, 'b:F1');
  portion({ code: 'SK-02', unit: 'm', g: [] }, 'b:F2');
  portion({ code: 'PT-01', unit: 'm²', g: [] }, 'b:FL');
  portion({ code: 'CT-02', unit: 'm²', g: [] }, 'b:M');
  // a take-off with a finish code of its own, not in a room
  add([...item('ti:paint', 'area', 'Fence paint', { fcode: 'PT-09', x: 2 }), ...w.sh('sh:pt', 'ti:paint', 'poly', w.rect(40, 130, 3, 2))]);
}

/** the invented projects, as stored input (expect is filled by the generator) */
export function inventedProjects(E: Engine): GoldenProject[] {
  const out: GoldenProject[] = [];
  const make = (name: string, seed: number, ...parts: ((w: World) => void)[]) =>
    seeded(seed, () => {
      const w = world(E);
      for (const p of parts) p(w);
      out.push({ name, batches: storeToBatches(w.st), expect: {}, names: {} });
      return w;
    });
  make('invented: everything (architecture, structure, rooms, BOQ links)', 2024, sheets, doors, arch, struct, rooms, boqAndLinks);

  // ---- a hub: the demo BOQ, two take-offs by two people linked to its lines
  seeded(77, () => {
    const hw = world(E);
    const demo: Op[] = demoBoqOps() as Op[];
    const itemsOfDemo = demo.filter(([, f, v]) => f === 'type' && v === 'item').map(([id]) => id);
    const unitOf = new Map(demo.filter(([, f]) => f === 'unit').map(([id, , v]) => [id, String(v)]));
    const files = [{ name: 'Demo BOQ.xlsx', sheets: [{ name: 'Bill 1', headerRow: 2, cols: { ref: 0, desc: 1, unit: 2, qty: 3 } }] }];
    let row = 4;
    hw.add([['project', 'creator', 'qs1'], ['project', 'fmt', 14], ['imp:i1', 'files', JSON.stringify(files)], ...demo,
      ...itemsOfDemo.flatMap((id) => [[id, 'src', `i1:0:0:${row++}`], [id, 'q0', demo.find((o) => o[0] === id && o[1] === 'qty')![2]]] as Op[])], 'admin');
    const pick = (unit: string, k: number) => itemsOfDemo.filter((id) => unitOf.get(id) === unit)[k];
    const takeoffs: { id: string; batches: any[] }[] = [];
    for (const [tid, user, size] of [['qa', 'qs1', 1], ['qb', 'qs2', 1.37]] as [string, string, number][]) {
      const w = world(E);
      w.add(E.hub.pullOps(hw.st, w.st) as Op[], user);
      sheets(w);
      w.add([...w.item(`ti:${tid}-a`, 'area', 'Slab area', { d: 0.25, waste: 5 }), ...w.sh(`sh:${tid}-a`, `ti:${tid}-a`, 'poly', w.rect(0, 0, 10 * size, 7.3)),
        ...w.item(`ti:${tid}-l`, 'line', 'Hoarding'), ...w.sh(`sh:${tid}-l`, `ti:${tid}-l`, 'line', [0, 9, 33.3 * size, 9]),
        ...w.item(`ti:${tid}-c`, 'count', 'Signboards'), ...w.sh(`sh:${tid}-c`, `ti:${tid}-c`, 'pt', [1, 1]), ...w.sh(`sh:${tid}-c2`, `ti:${tid}-c`, 'pt', [2, 1])], user);
      const link = (n: string, ti: string, unit: string, k: number, q: string) => {
        const to = pick(unit, k);
        if (to) w.add([[`lk:${tid}-${n}`, 'ti', ti], [`lk:${tid}-${n}`, 'to', 'b:' + to], [`lk:${tid}-${n}`, 'q', q]], user);
      };
      link('1', `ti:${tid}-a`, 'm2', 0, 'area'); link('2', `ti:${tid}-a`, 'm3', 0, 'vol'); link('3', `ti:${tid}-l`, 'm', 0, 'len'); link('4', `ti:${tid}-c`, 'nr', 0, 'cnt');
      // each also feeds a line of their own
      link('5', `ti:${tid}-a`, 'm2', tid === 'qa' ? 1 : 2, 'area');
      const extra = E.additional.additionalItemOps(w.model(), { desc: `Extra item of ${user} (invented)`, unit: 'm', bill: '1', loc: 'Site' }, { username: user, name: user.toUpperCase() });
      w.add([...extra.ops, [`lk:${tid}-x`, 'ti', `ti:${tid}-l`], [`lk:${tid}-x`, 'to', extra.id], [`lk:${tid}-x`, 'q', 'len']], user);
      takeoffs.push({ id: tid, batches: storeToBatches(w.st) });
    }
    out.push({ name: 'invented: a BOQ hub (demo BOQ) with two take-offs', hub: { batches: storeToBatches(hw.st), takeoffs }, expect: {}, names: {} });
    for (const t of takeoffs) out.push({ name: 'invented: hub take-off ' + t.id, batches: t.batches, expect: {}, names: {} });
  });
  return out;
}
