// v0.26.0 counting tiles and slabs: the engine against an independent checker (docs/r026/TILES-DESIGN.md 4.3)
//   PIECES_N=20000 PIECES_SEED=1 node --import tsx --test tests/r026-pieces-random.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countPieces } from '../src/engine/qto/pieces';
import { check, checkPlan, corridorRoom, HAND, randomRoom, rng } from './pieces-check.mjs';

type Lay = { dx: number; dy: number; at: string; deg: number };
type Input = { outline: number[]; minus: number[][]; sx: number; sy: number; w: number; h: number; j: number; lay?: Lay; stagger?: number };
type Result = { area: number; full: number; cut: number; parts: number; pieces: number; opt: number; optNoTurn: number; pairs: unknown[]; less: { pieces: number; opt: number; laid: number }; laid: number; thin: number; short: number; waste: number; wasteOpt: number };
type Checked = Result & { joints: number; crumbs: number; partsMin: number; partsMax: number };

const N = Number(process.env.PIECES_N ?? 2000), SEED = Number(process.env.PIECES_SEED ?? 1);
const count = (i: Input) => countPieces(i as never) as unknown as Result;
const COUNTS = ['full', 'cut', 'pieces', 'opt', 'optNoTurn', 'thin', 'short'] as const;
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1e-3, Math.abs(b));

/** What differs, in words; a number of parts may differ only where parts meet in a point (printed). */
function differs(e: Result, c: Checked, say: string): string[] {
  const out: string[] = [];
  for (const k of COUNTS) if (e[k] !== c[k]) out.push(`${k} ${e[k]}, checker ${c[k]}`);
  for (const k of ['area', 'laid'] as const) if (!near(e[k], c[k])) out.push(`${k} ${e[k]}, checker ${c[k]}`);
  for (const k of ['waste', 'wasteOpt'] as const) if (!(Math.abs(e[k] - c[k]) <= 2e-6 * (1 + Math.abs(c[k])))) out.push(`${k} ${e[k]}, checker ${c[k]}`);
  for (const k of ['pieces', 'opt'] as const) if (e.less[k] !== c.less[k]) out.push(`without the thin strips ${k} ${e.less[k]}, checker ${c.less[k]}`);
  if (!near(e.less.laid, c.less.laid)) out.push(`without the thin strips laid ${e.less.laid}, checker ${c.less.laid}`);
  if (e.parts !== c.parts) {
    if (e.parts >= c.partsMin && e.parts <= c.partsMax) console.log(`${say}: parts ${e.parts}, checker ${c.parts}; between ${c.partsMin} and ${c.partsMax} as parts meet in a point`);
    else out.push(`parts ${e.parts}, checker ${c.parts} (${c.partsMin} to ${c.partsMax})`);
  }
  return out;
}
/** The figures against the checker's, and the engine's cutting plan proved tile by tile on the real floor. */
const against = (e: Result, i: Input, say: string) => { const c = check(i) as never; return [...differs(e, c, say), ...(checkPlan(i, e, c) as string[])]; };
/** Runs all, prints the first twenty differences with their input, fails if there is one. */
function all(list: Iterable<[string, Input]>, compare = (i: Input, say: string) => against(count(i), i, say)) {
  let bad = 0, n = 0;
  for (const [say, input] of list) {
    n++;
    let d: string[];
    try { d = compare(input, say); } catch (e) { d = ['threw ' + (e as Error).message]; }
    if (d.length && bad++ < 20) console.log(`${say}: ${d.join('; ')}\n  ${JSON.stringify(input)}`);
  }
  console.log(`${n} compared, ${bad} different`);
  assert.equal(bad, 0, `${bad} of ${n} differ`);
}
function* rooms(n: number): Generator<[string, Input]> { for (let s = SEED; s < SEED + n; s++) yield [`seed ${s}`, randomRoom(s) as Input]; }

test('the rooms counted by hand (4.2)', () => {
  for (const t of HAND) {
    const e = count(t.input as Input);
    assert.deepEqual([e.full, e.cut, e.parts, e.pieces, e.opt, e.thin, e.short], [t.full, t.cut, t.parts, t.pieces, t.opt, t.thin, t.short], t.name);
    assert.ok(Math.abs(e.waste * 100 - t.waste) < 0.00501, `${t.name}: waste ${e.waste * 100}, by hand ${t.waste}`);
  }
});

test(`${N} random rooms from seed ${SEED}: the engine and the checker agree`, () => all(rooms(N)));

// upright staggered pieces once counted with width and height exchanged; and shapes that once lost a corner, so that two cuts
// lay over each other in one tile
test('the rooms that once differed', () => all([4162, 5931, 10893, 54179, 7, 59, 25124, 34995, 56956].map((k): [string, Input] => [`seed ${k}`, randomRoom(k) as Input])));

function* narrow(n: number): Generator<[string, Input]> { for (let s = SEED; s < SEED + n; s++) yield [`narrow seed ${s}`, corridorRoom(s) as Input]; }
test('narrow rooms, cut on both sides: the engine and the checker agree', () => all(narrow(Math.ceil(N / 2))));

const at = (i: Input): Lay => i.lay ?? { dx: 0, dy: 0, at: '++', deg: 0 };
/** Every corner through one function of real metres from the start point (which stays where it is). */
function moved(i: Input, f: (x: number, y: number) => [number, number], lay: Partial<Lay>): Input {
  const l = at(i), x0 = i.outline[0] + l.dx, y0 = i.outline[1] + l.dy;
  const go = (p: number[]) => { const o: number[] = []; for (let k = 0; k < p.length; k += 2) { const [x, y] = f((p[k] - x0) * i.sx, (p[k + 1] - y0) * i.sy); o.push(x0 + x / i.sx, y0 + y / i.sy); } return o; };
  const outline = go(i.outline);
  return { ...i, outline, minus: i.minus.map(go), lay: { ...l, dx: x0 - outline[0], dy: y0 - outline[1], ...lay } };
}
const same = (a: Result, b: Result, what: string, parts: Checked) => {
  const out = COUNTS.filter((k) => a[k] !== b[k]).map((k) => `${what}: ${k} ${a[k]} became ${b[k]}`);
  if (a.parts !== b.parts && (b.parts < parts.partsMin || b.parts > parts.partsMax)) out.push(`${what}: parts ${a.parts} became ${b.parts}`);
  for (const k of ['area', 'laid'] as const) if (!near(b[k], a[k])) out.push(`${what}: ${k} ${a[k]} became ${b[k]}`);
  return out;
};

test('what must always be true of the engine', () => {
  all(rooms(N), (i) => {
    const out: string[] = [], e = count(i), c = check(i) as Checked, m2 = (i.w * i.h) / 1e6, l = at(i), R = rng(i.outline.length + i.w);
    // laid + joints + the edges too small to count = the floor (joints and edges measured by the checker, not by subtracting)
    if (!near(e.laid + c.joints + c.crumbs, e.area)) out.push(`laid ${e.laid} + joints ${c.joints} + edges ${c.crumbs} is not the floor ${e.area}`);
    if (e.pieces !== e.full + e.cut) out.push('pieces is not full + cut');
    if (e.parts < e.cut) out.push('fewer parts than cut positions');
    if (e.thin + e.short > e.cut) out.push('more flags than cuts');
    if (e.pieces < e.opt || e.opt < e.full || (e.cut && e.opt === e.full)) out.push(`optimized ${e.opt} of ${e.pieces}, full ${e.full}`);
    if (e.waste < -1e-9 || e.wasteOpt < -1e-9 || e.wasteOpt > e.waste + 1e-12) out.push(`wastage ${e.waste}, optimized ${e.wasteOpt}`);
    // the start point moved by whole pieces and joints; staggered, `a` rows across go with a × P of a module along the row
    const r = (l.deg * Math.PI) / 180, P = i.stagger ?? 0, upright = i.h > i.w, MU = (i.w + i.j) / 1000, MV = (i.h + i.j) / 1000;
    const n = Math.floor(R() * 7) - 3, k2 = Math.floor(R() * 7) - 3;
    const shifted = (du: number, dv: number): Input => ({ ...i, lay: { ...l, dx: l.dx + (du * Math.cos(r) - dv * Math.sin(r)) / i.sx, dy: l.dy + (du * Math.sin(r) + dv * Math.cos(r)) / i.sy } });
    const part = P === 33 ? 1 / 3 : P === 66 || P === 67 ? 2 / 3 : P / 100;
    out.push(...same(e, count(upright ? shifted(n * MU, (k2 + n * part) * MV) : shifted((n + k2 * part) * MU, k2 * MV)), 'moved by whole pieces', c));
    if (P === 50) out.push(...same(e, count(upright ? shifted(2 * MU, 0) : shifted(0, 2 * MV)), 'moved by two rows at 50 %', c));
    if (!P) out.push(...same(e, count({ ...i, stagger: 0 }), 'stagger 0', c));
    // room and pieces turned together
    const deg = Math.round(R() * 3600) / 10, co = Math.cos((deg * Math.PI) / 180), si = Math.sin((deg * Math.PI) / 180);
    out.push(...same(e, count(moved(i, (x, y) => [x * co - y * si, x * si + y * co], { deg: l.deg + deg })), 'turned', c));
    // mirrored: a piece that started at the start point now ends there
    const swap = (ch: string) => (ch === '+' ? '-' : ch === '-' ? '+' : ch);
    // staggered: P becomes 100 - P (66 is two thirds as 67 is; for 34 there is no 66 hundredths, so not looked at)
    const back = P === 66 ? 33 : P ? 100 - P : 0;
    if (P !== 34) {
      const m = moved(i, (x, y) => [-x, y], { deg: -l.deg, at: swap(l.at[0]) + l.at[1] }), ml = at(m), mr = (ml.deg * Math.PI) / 180;
      // upright rows with a joint at the start: row 0 becomes row -1, which is shifted by P already
      const dv = upright && l.at[0] === 'j' ? -part * MV : 0;
      out.push(...same(e, count({ ...m, stagger: back, lay: { ...ml, dx: ml.dx - (dv * Math.sin(mr)) / i.sx, dy: ml.dy + (dv * Math.cos(mr)) / i.sy } }), 'mirrored', c));
    }
    // u and v exchanged: lying rows become upright ones (not square, where both lie)
    if (i.w !== i.h) {
      const xy = (p: number[]) => p.map((_, q) => p[q % 2 ? q - 1 : q + 1]);
      const t = count({ ...i, outline: xy(i.outline), minus: i.minus.map(xy), sx: i.sy, sy: i.sx, w: i.h, h: i.w, lay: { dx: l.dy, dy: l.dx, at: l.at[1] + l.at[0], deg: -l.deg } });
      out.push(...same(e, t, 'u and v exchanged', c));
    }
    // the same outline drawn from another corner, the other way round, cut-outs in another order
    const o: number[] = [], k = 2 * Math.floor((R() * i.outline.length) / 2), p = [...i.outline.slice(k), ...i.outline.slice(0, k)];
    for (let q = p.length - 2; q >= 0; q -= 2) o.push(p[q], p[q + 1]);
    out.push(...same(e, count({ ...i, outline: o, minus: [...i.minus].reverse(), lay: { ...l, dx: i.outline[0] + l.dx - o[0], dy: i.outline[1] + l.dy - o[1] } }), 'drawn the other way', c));
    return out;
  });
});

// Times and Repeat are not known to countPieces: they multiply its figures afterwards, and are tested there.
test('the scenario matrix (4.3, 5): shape × size × joint × position × angle × cut-out × scale', () => {
  const mm = 0.0254 / 72; // metres on paper of one sheet point
  function* matrix(): Generator<[string, Input]> {
    for (const [w, h] of [[100, 100], [300, 600], [600, 600], [1200, 2400], [1200, 200]]) for (const stagger of [0, 50, 33]) {
      if (w > h && !stagger) continue; // planks lying: only staggered
      const [A, B] = w === 100 ? [1250, 870] : h === 2400 ? [7000, 5000] : [5000, 4000];
      const box = (x: number, y: number, a: number, b: number) => [x, y, x + a, y, x + a, y + b, x, y + b];
      const arc = (cx: number, cy: number, r: number, n: number, a0: number, a1: number) => Array.from({ length: n }, (_, k) => { const t = a0 + ((a1 - a0) * k) / n; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; }).flat();
      const shapes: Record<string, number[]> = {
        rectangle: box(0, 0, A, B),
        L: [0, 0, A, 0, A, B * 0.6, A * 0.6, B * 0.6, A * 0.6, B, 0, B],
        U: [0, 0, A, 0, A, B, A * 0.7, B, A * 0.7, B * 0.4, A * 0.3, B * 0.4, A * 0.3, B, 0, B],
        circle: arc(B / 2, B / 2, B / 2, 96, 0, 2 * Math.PI),
        bay: [0, 0, ...arc(A / 2, 0, A / 5, 24, Math.PI, 2 * Math.PI), A * 0.7, 0, A, 0, A, B, 0, B],
        strip: box(0, 0, A, h * 0.45),
      };
      for (const [name, flat] of Object.entries(shapes)) if (!stagger || ['rectangle', 'L', 'circle'].includes(name)) for (const j of [0, 2, 5]) for (const place of ['corner', 'moved', 'middle']) for (const deg of [0, 30, 45])
        for (const hole of ['none', 'inside', 'wall', 'splits']) for (const [scale, sx, sy] of [['1:100', 100 * mm, 100 * mm], ['1:100 by 1:50', 100 * mm, 50 * mm], ['1:33.3', 33.3 * mm, 33.3 * mm]] as const) {
          if (stagger && scale !== '1:100') continue; // staggered: a part of the matrix
          const top = name === 'strip' ? h * 0.45 : B;
          const cut = hole === 'inside' ? [box(w * 1.2, Math.min(h * 1.2, top * 0.3), w * 0.4, Math.min(h, top) * 0.4)] : hole === 'wall' ? [box(0, top * 0.3, w * 0.7, top * 0.2)] : hole === 'splits' ? [box(-10, top * 0.5, w + j + 10, Math.min(h * 0.2, top * 0.2))] : [];
          const sheet = (f: number[]) => f.map((v, q) => Math.round((100 + v / 1000 / (q % 2 ? sy : sx)) * 1000) / 1000);
          const outline = sheet(flat);
          const from = place === 'corner' ? [0, 0] : place === 'moved' ? [w * 0.37, h * 0.21] : [A / 2, top / 2], p = sheet(from);
          yield [[name, `${w}×${h}`, `joint ${j}`, place, `${deg}°`, hole, scale, ...(stagger ? [`staggered ${stagger} %`] : [])].join(', '), { outline, minus: cut.map(sheet), sx, sy, w, h, j, lay: { dx: p[0] - outline[0], dy: p[1] - outline[1], at: place === 'middle' ? 'cc' : '++', deg }, ...(stagger ? { stagger } : {}) }];
        }
    }
  }
  all(matrix());
});
