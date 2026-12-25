// Independent checker for counting tiles and slabs on a floor.
// Written from docs/r026/TILES-DESIGN.md section 2 only, without reading the engine.
//
// Method: the floor (outline less cut-outs) is cut into convex bits by the straight lines of its own
// edges (each bit is a stack of half-planes), a bit is kept when its middle is on the floor; every piece
// then clips the bits by its four sides. Parts are found by walking from bit to bit over their shared
// edges, so parts that only meet in a point stay apart by themselves. No sweep, no polygon library.
// Cells close to a limit are measured a second time with a grid of points; a contradiction throws.
//
//   node tests/pieces-check.mjs              the hand table (4.2)
//   node tests/pieces-check.mjs self 1 500   seeds 1.. : checker against its own point grid

const T = 0.0005;          // margin, m
const CRUMB = T * T;       // m²
const FLAG = 0.02;         // m: short by up to 20 mm, with a tolerance of 0.01 mm; a quarter of a small piece
const EPS = 1e-10;         // m: two lines closer than this are the same line
const TIE = 1e-9;          // m: "at the limit" counts as reached

const r12 = (n) => Math.round(n * 1e12) / 1e12;

// ---------- polygons in the frame of the pieces ----------
function frame(input) {
  const lay = input.lay ?? { dx: 0, dy: 0, at: '++', deg: 0 };
  const c = r12(Math.cos((lay.deg * Math.PI) / 180)), s = r12(Math.sin((lay.deg * Math.PI) / 180));
  const X0 = (input.outline[0] + lay.dx) * input.sx, Y0 = (input.outline[1] + lay.dy) * input.sy;
  const conv = (flat) => {
    const out = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const dX = flat[i] * input.sx - X0, dY = flat[i + 1] * input.sy - Y0;
      out.push([dX * c + dY * s, -dX * s + dY * c]);
    }
    return out;
  };
  return { outline: conv(input.outline), minus: input.minus.map(conv).filter((p) => p.length >= 3), at: lay.at };
}

function inside(poly, x, y) {
  let odd = false;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const [xi, yi] = poly[i], [xk, yk] = poly[k];
    if (yi > y !== yk > y && x < ((xk - xi) * (y - yi)) / (yk - yi) + xi) odd = !odd;
  }
  return odd;
}
const onFloor = (g, x, y) => inside(g.outline, x, y) && !g.minus.some((m) => inside(m, x, y));

function areaOf(p) {
  let a = 0;
  const [x0, y0] = p[0];
  for (let i = 1; i + 1 < p.length; i++) a += (p[i][0] - x0) * (p[i + 1][1] - y0) - (p[i + 1][0] - x0) * (p[i][1] - y0);
  return a / 2;
}

/** Keep the side nx*x + ny*y >= c of a convex polygon. Vertices are [x, y, label of the edge that starts here]. */
function cut(p, nx, ny, c, label, eps) {
  const n = p.length, d = new Array(n);
  let neg = false, pos = false;
  for (let i = 0; i < n; i++) {
    const v = nx * p[i][0] + ny * p[i][1] - c;
    d[i] = Math.abs(v) <= eps ? 0 : v;
    if (d[i] < 0) neg = true; else if (d[i] > 0) pos = true;
  }
  if (!pos) return null;
  if (!neg) return p;
  const out = [];
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n, A = p[i], B = p[k];
    if (d[i] > 0) out.push(A);
    else if (d[i] === 0) out.push([A[0], A[1], d[k] > 0 ? A[2] : label]);
    if ((d[i] > 0 && d[k] < 0) || (d[i] < 0 && d[k] > 0)) {
      const t = d[i] / (d[i] - d[k]);
      out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, d[i] > 0 ? label : A[2]]);
    }
  }
  return out.length >= 3 ? out : null;
}

/** The floor as convex bits, and the shared edges between them. */
function floorBits(g) {
  let segs = [];
  for (const poly of [g.outline, ...g.minus]) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < EPS) continue;
      const nx = -(by - ay) / len, ny = (bx - ax) / len;
      segs.push({ ax, ay, bx, by, nx, ny, ox: ax, oy: ay });
    }
  }
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const [x, y] of g.outline) { u0 = Math.min(u0, x); u1 = Math.max(u1, x); v0 = Math.min(v0, y); v1 = Math.max(v1, y); }
  const box = { u0, v0, u1, v1 };
  const lines = [], bits = [];
  const start = [[u0 - 1, v0 - 1, -1], [u1 + 1, v0 - 1, -1], [u1 + 1, v1 + 1, -1], [u0 - 1, v1 + 1, -1]];
  const todo = [{ region: start, segs }];
  while (todo.length) {
    const { region, segs } = todo.pop();
    if (!segs.length) {
      let x = 0, y = 0;
      for (const p of region) { x += p[0]; y += p[1]; }
      // the middle of a thin bit can sit within rounding of an edge: take the middle of its biggest triangle instead
      let best = -1;
      for (let i = 1; i + 1 < region.length; i++) {
        const t = Math.abs(areaOf([region[0], region[i], region[i + 1]]));
        if (t > best) { best = t; x = (region[0][0] + region[i][0] + region[i + 1][0]) / 3; y = (region[0][1] + region[i][1] + region[i + 1][1]) / 3; }
      }
      if (onFloor(g, x, y)) bits.push(region);
      continue;
    }
    // of a few candidates, the line that cuts the fewest other edges
    let pick = 0, least = Infinity;
    const step = Math.max(1, Math.floor(segs.length / 7));
    for (let k = 0; k < segs.length; k += step) {
      const s = segs[k];
      let l = 0, r = 0, x = 0;
      for (const o of segs) {
        const a = (o.ax - s.ox) * s.nx + (o.ay - s.oy) * s.ny, b = (o.bx - s.ox) * s.nx + (o.by - s.oy) * s.ny;
        if ((a > EPS && b < -EPS) || (a < -EPS && b > EPS)) x++;
        else if (a > EPS || b > EPS) l++;
        else if (a < -EPS || b < -EPS) r++;
      }
      const cost = 4 * x + Math.abs(l - r);
      if (cost < least) { least = cost; pick = k; }
    }
    const s = segs[pick], id = lines.length;
    lines.push(s);
    const L = [], R = [];
    segs.forEach((o, k) => {
      if (k === pick) return;
      const a = (o.ax - s.ox) * s.nx + (o.ay - s.oy) * s.ny, b = (o.bx - s.ox) * s.nx + (o.by - s.oy) * s.ny;
      if (Math.abs(a) <= EPS && Math.abs(b) <= EPS) return;
      if (a >= -EPS && b >= -EPS) L.push(o);
      else if (a <= EPS && b <= EPS) R.push(o);
      else {
        const t = a / (a - b), x = o.ax + (o.bx - o.ax) * t, y = o.ay + (o.by - o.ay) * t;
        const first = { ...o, bx: x, by: y }, second = { ...o, ax: x, ay: y };
        if (a > 0) { L.push(first); R.push(second); } else { R.push(first); L.push(second); }
      }
    });
    const c = s.nx * s.ox + s.ny * s.oy;
    const pos = cut(region, s.nx, s.ny, c, id, EPS), neg = cut(region, -s.nx, -s.ny, -c, id, EPS);
    if (pos) todo.push({ region: pos, segs: L });
    if (neg) todo.push({ region: neg, segs: R });
  }
  // shared edges: the same dividing line, one bit on either side, overlapping
  const on = new Map();
  bits.forEach((p, b) => {
    for (let i = 0; i < p.length; i++) {
      const id = p[i][2];
      if (id < 0) continue;
      const s = lines[id], q = p[(i + 1) % p.length];
      const t1 = (p[i][0] - s.ox) * s.ny - (p[i][1] - s.oy) * s.nx, t2 = (q[0] - s.ox) * s.ny - (q[1] - s.oy) * s.nx;
      if (!on.has(id)) on.set(id, [[], []]);
      on.get(id)[t2 > t1 ? 0 : 1].push([Math.min(t1, t2), Math.max(t1, t2), b]);
    }
  });
  const near = bits.map(() => []);
  for (const [id, [P, Q]] of on) {
    const s = lines[id];
    for (const p of P) for (const q of Q) {
      const a = Math.max(p[0], q[0]), b = Math.min(p[1], q[1]);
      if (b - a <= EPS) continue;
      const seg = [s.ox + a * s.ny, s.oy - a * s.nx, s.ox + b * s.ny, s.oy - b * s.nx];
      near[p[2]].push([q[2], seg]);
      near[q[2]].push([p[2], seg]);
    }
  }
  return { bits, near, box };
}

/** Length of a segment inside a rectangle. */
function lengthIn([ax, ay, bx, by], u0, v0, u1, v1) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [d, lo, hi] of [[dx, u0 - ax, u1 - ax], [dy, v0 - ay, v1 - ay]]) {
    if (Math.abs(d) < 1e-15) { if (lo > 0 || hi < 0) return 0; continue; }
    const a = lo / d, b = hi / d;
    t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dy) : 0;
}

function rect(p, u0, v0, u1, v1) {
  p = p && cut(p, 1, 0, u0, -1, 0);
  p = p && cut(p, -1, 0, -u1, -1, 0);
  p = p && cut(p, 0, 1, v0, -1, 0);
  return p && cut(p, 0, -1, -v1, -1, 0);
}

function groups(frags, near, core, minTouch, minWidth) {
  const at = new Map(), up = [];
  frags.forEach((f, k) => { up.push(k); if (f.area > minWidth * f.size) at.set(f.bit, k); });
  const find = (k) => { while (up[k] !== k) k = up[k] = up[up[k]]; return k; };
  for (const [bit, k] of at) for (const [other, seg] of near[bit]) {
    if (other < bit || !at.has(other)) continue;
    if (lengthIn(seg, ...core) > minTouch) up[find(k)] = find(at.get(other));
  }
  const out = new Map();
  frags.forEach((f, k) => { const r = find(k); if (!out.has(r)) out.set(r, []); out.get(r).push(f); });
  return [...out.values()];
}
const sum = (fr) => fr.reduce((a, f) => a + f.area, 0);
const around = (fr) => fr.reduce((r, f) => [Math.min(r[0], f.u0), Math.min(r[1], f.v0), Math.max(r[2], f.u1), Math.max(r[3], f.v1)], [Infinity, Infinity, -Infinity, -Infinity]);
const longer = (fr) => { const [u0, v0, u1, v1] = around(fr); return Math.max(u1 - u0, v1 - v0); };
/** Rounding between a cut-out and a wall: nothing. The box is the part's own, inside the core. */
const sliver = (fr) => sum(fr) <= Math.max(CRUMB, T * longer(fr)) + 1e-14;

// ---------- pieces from the boxes ----------
const bigFirst = (p, q) => q[0] * q[1] - p[0] * p[1] || q[0] - p[0] || q[1] - p[1];
/** The smallest offcut the box fits: area, then width, then the oldest (the list is in order of age). */
function takeFrom(stock, a, b) {
  let best = -1;
  for (let k = 0; k < stock.length; k++) {
    const s = stock[k];
    if (!s.live || s.w < a || s.h < b) continue;
    if (best < 0) { best = k; continue; }
    const o = stock[best], d = s.w * s.h - o.w * o.h;
    if (d < 0 || (d === 0 && s.w < o.w)) best = k;
  }
  return best;
}
/** Over 1,500 cut positions (2.3a): the quick way, boxes only, two cuts from a piece. */
export function once(boxes, W, H) {
  const stock = [];
  let n = 0;
  for (const [a, b] of [...boxes].sort(bigFirst)) {
    const k = takeFrom(stock, a, b);
    if (k >= 0) { for (const s of stock) if (s.of === stock[k].of) s.live = false; continue; }
    stock.push({ w: W - a, h: H, of: n, live: true }, { w: W, h: H - b, of: n, live: true });
    n++;
  }
  return n;
}

// ---------- Optimized (2.3a): which two cuts come out of one tile, and the most pairs ----------
const MOST = 1 + 1e-6; // mm two shapes may overlap
const REACH = T * 1000 + 1e-6;
/** Convex hull, anticlockwise. */
function hullOf(points) {
  // rounded to a ten-millionth of a mm first: along an upright side the last digits of x would mix up the order
  const r = (v) => Math.round(v * 1e7) / 1e7, p = points.map((q) => [r(q[0]), r(q[1])]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 1e-9) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
const extent = (p) => p.reduce((r, q) => [Math.min(r[0], q[0]), Math.min(r[1], q[1]), Math.max(r[2], q[0]), Math.max(r[3], q[1])], [Infinity, Infinity, -Infinity, -Infinity]);
const normals = (p) => p.map((q, k) => { const n = p[(k + 1) % p.length], l = Math.hypot(n[0] - q[0], n[1] - q[1]); return [(n[1] - q[1]) / l, (q[0] - n[0]) / l]; });
const shadow = (p, n) => { let lo = Infinity, hi = -Infinity; for (const q of p) { const d = q[0] * n[0] + q[1] * n[1]; if (d < lo) lo = d; if (d > hi) hi = d; } return [lo, hi]; };

/** The ways a cut's hull can lie in the tile: as it is or turned, and slid flush where neither side is at a joint. */
function waysOf(hull, W, H) {
  return [false, true].map((turned) => {
    const p = turned ? hull.map(([x, y]) => [W - x, H - y]) : hull, [u0, v0, u1, v1] = extent(p);
    const xs = u0 <= REACH || u1 >= W - REACH ? [0] : [0, -u0, W - u1], ys = v0 <= REACH || v1 >= H - REACH ? [0] : [0, -v0, H - v1];
    return { turned, p, n: normals(p), slides: xs.flatMap((du) => ys.map((dv) => [du, dv])) };
  });
}
/** A place for each of two cuts in one tile, or null. Turning the whole tile changes nothing, so the first is not turned. */
export function inOneTile(P, Q, turning = true) {
  const a = P.ways[0];
  for (const b of turning ? Q.ways : Q.ways.slice(0, 1)) {
    for (const n of [...a.n, ...b.n]) {
      const [a0, a1] = shadow(a.p, n), [b0, b1] = shadow(b.p, n);
      for (const [x, y] of a.slides) for (const [z, w] of b.slides) {
        const s = x * n[0] + y * n[1], t = z * n[0] + w * n[1];
        // one lies beyond the other but for 1 mm. (Not the length their shadows share: a strip under 1 mm wide would then
        // "fit" in the middle of a whole piece.)
        if (Math.min(a1 + s - b0 - t, b1 + t - a0 - s) <= MOST) {
          return { a: { i: P.i, j: P.j, turned: false, du: x, dv: y }, b: { i: Q.i, j: Q.j, turned: b.turned, du: z, dv: w } };
        }
      }
    }
  }
  return null;
}
/** Which cuts go together: [any way, without turning]. */
export function graphOf(cuts, W, H) {
  const most = W * H + 1.001 * Math.hypot(W, H), size = cuts.map((c) => areaOf(c.hull)), near = cuts.map(() => []), straight = cuts.map(() => []);
  for (let a = 0; a < cuts.length; a++) for (let b = a + 1; b < cuts.length; b++) {
    if (size[a] + size[b] > most) continue;
    if (inOneTile(cuts[a], cuts[b], false)) { straight[a].push(b); straight[b].push(a); } else if (!inOneTile(cuts[a], cuts[b])) continue;
    near[a].push(b); near[b].push(a);
  }
  return [near, straight];
}

const PRIME = 94906249; // the largest whose square a number still holds exactly
/** The most pairs, without looking for them: half the rank of the graph's Tutte matrix with random numbers.
 *  It can only come out too low, about once in a million; so a graph that is not all paired is done twice. */
export function mostPairs(near, dice = rng(near.length + 77)) {
  const seen = new Set();
  let pairs = 0;
  for (let k = 0; k < near.length; k++) {
    if (seen.has(k)) continue;
    const part = [k]; seen.add(k);
    for (const x of part) for (const y of near[x]) if (!seen.has(y)) { seen.add(y); part.push(y); }
    if (part.length < 2) continue;
    // all paired already by taking the loneliest first: nothing left to prove
    const taken = new Set();
    let quick = 0;
    for (const x of [...part].sort((p, q) => near[p].length - near[q].length)) {
      if (taken.has(x)) continue;
      const y = near[x].filter((z) => !taken.has(z)).sort((p, q) => near[p].length - near[q].length)[0];
      if (y !== undefined) { taken.add(x); taken.add(y); quick++; }
    }
    if (quick === Math.floor(part.length / 2)) { pairs += quick; continue; }
    const rank = () => {
      const n = part.length, at = new Map(part.map((x, q) => [x, q])), m = part.map(() => new Float64Array(n));
      part.forEach((x, p) => near[x].forEach((y) => { const q = at.get(y); if (q > p) { const v = 1 + Math.floor(dice() * (PRIME - 1)); m[p][q] = v; m[q][p] = PRIME - v; } }));
      let r = 0;
      for (let c = 0; c < n && r < n; c++) {
        let t = r;
        while (t < n && !m[t][c]) t++;
        if (t === n) continue;
        [m[t], m[r]] = [m[r], m[t]];
        let inv = 1; // power PRIME - 2
        for (let e = PRIME - 2, b = m[r][c]; e; e = Math.floor(e / 2)) { if (e % 2) inv = (inv * b) % PRIME; b = (b * b) % PRIME; }
        for (let q = r + 1; q < n; q++) {
          if (!m[q][c]) continue;
          const w = PRIME - ((m[q][c] * inv) % PRIME), M = m[q], O = m[r];
          for (let z = c; z < n; z++) if (O[z]) M[z] = (M[z] + ((w * O[z]) % PRIME)) % PRIME;
        }
        r++;
      }
      return r / 2;
    };
    let most = rank();
    if (most < Math.floor(part.length / 2)) most = Math.max(most, rank());
    pairs += most;
  }
  return pairs;
}
/** As proof for a few cuts: every pairing there is. Returns the pairs. */
export function allPairings(near) {
  const n = near.length, best = new Int8Array(1 << n), pick = new Int8Array(1 << n).fill(-1);
  for (let set = 1; set < 1 << n; set++) {
    const a = 31 - Math.clz32(set), rest = set & ~(1 << a);
    best[set] = best[rest];
    for (const b of near[a]) if (rest & (1 << b) && 1 + best[rest & ~(1 << b)] > best[set]) { best[set] = 1 + best[rest & ~(1 << b)]; pick[set] = b; }
  }
  const out = [];
  for (let set = (1 << n) - 1; set;) { const a = 31 - Math.clz32(set), b = pick[set]; set &= ~(1 << a); if (b >= 0) { out.push([a, b]); set &= ~(1 << b); } }
  return out;
}

const width = (p) => { const h = hullOf(p); return h.length < 3 ? 0 : Math.min(...normals(h).map((n) => { const [lo, hi] = shadow(h, n); return hi - lo; })); };
/** Without floor thinner than 0.1 mm: the drawing's rounding between a cut-out and a wall, which nobody lays. The bits left out
 *  may not add up to more than such a hair along the piece; otherwise nothing is left out. */
function thickEnough(bits, W, H) {
  const thin = bits.filter((p) => width(p) < 0.1);
  return thin.length < bits.length && thin.reduce((a, p) => a + Math.abs(areaOf(p)), 0) <= 0.1 * (W + H) ? bits.filter((p) => !thin.includes(p)) : bits;
}

/** What is wrong with a plan, in words; nothing = every pair is proved. Uses the real floor (its convex bits), not the
 *  hulls. A place: turned half round about the middle of the cell first, then slid by du, dv (mm along the piece). */
export function checkPlan(input, result, c = check(input)) {
  const W = input.w, H = input.h, out = [], used = new Set(), at = new Map(c.cuts.map((q) => [q.i + ',' + q.j, q])), slack = 0.002;
  for (const pair of result.pairs) {
    const [A, B] = [pair.a, pair.b].map((p) => {
      const key = p.i + ',' + p.j, cut = at.get(key);
      if (!cut) { out.push(`${key} is not a cut position`); return null; }
      if (used.has(key)) out.push(`${key} is used twice`);
      used.add(key);
      const put = ([x, y]) => [(p.turned ? W - x : x) + p.du, (p.turned ? H - y : y) + p.dv];
      const floor = thickEnough(cut.real, W, H), bits = floor.map((q) => q.map(put)), [u0, v0, u1, v1] = extent(bits.flat());
      if (u0 < -slack || v0 < -slack || u1 > W + slack || v1 > H + slack) out.push(`${key} sticks out of the tile`);
      for (const q of floor.flat()) {
        const [x, y] = put(q);
        for (const [is, now] of [[q[0] <= REACH, p.turned ? W - x : x], [q[0] >= W - REACH, p.turned ? x : W - x], [q[1] <= REACH, p.turned ? H - y : y], [q[1] >= H - REACH, p.turned ? y : H - y]]) {
          if (is && Math.abs(now) > REACH + slack) { out.push(`${key}: a side at a joint is not on a factory side (${now.toFixed(3)} mm off)`); return bits; }
        }
      }
      return bits.filter((q) => areaOf(q) > 1e-4); // a hair of floor from the dividing lines cannot overlap by a mm
    });
    if (!A || !B) continue;
    const both = [];
    let overlap = 0;
    for (const p of A) for (const q of B) {
      let x = p;
      for (let k = 0; k < q.length && x; k++) {
        const o = q[k], n = q[(k + 1) % q.length], l = Math.hypot(n[0] - o[0], n[1] - o[1]);
        if (l < 1e-9) continue;
        const nx = -(n[1] - o[1]) / l, ny = (n[0] - o[0]) / l;
        x = cut(x, nx, ny, nx * o[0] + ny * o[1], -1, 0);
      }
      if (x) both.push(...(p === x ? p : x));
    }
    if (both.length > 2) {
      const h = hullOf(both);
      const wide = h.length < 3 ? 0 : Math.min(...normals(h).map((n) => { const [lo, hi] = shadow(h, n); return hi - lo; }));
      overlap = wide;
      if (wide > 1 + slack) out.push(`${pair.a.i},${pair.a.j} and ${pair.b.i},${pair.b.j} overlap by ${wide.toFixed(2)} mm`);
    }
    // what is said to be spare is not more than there is between the two real floors
    if (pair.spare !== undefined) {
      let apart = overlap > slack ? -overlap : Infinity;
      if (apart > 0) for (const p of A) for (const q of B) { for (const x of p) apart = Math.min(apart, toPoly(x, q)); for (const x of q) apart = Math.min(apart, toPoly(x, p)); }
      if (!(pair.spare <= apart + slack) || pair.spare < -MOST - slack) out.push(`${pair.a.i},${pair.a.j} and ${pair.b.i},${pair.b.j}: said to have ${pair.spare} mm to spare, there are ${apart.toFixed(3)}`);
    }
  }
  if (result.optNoTurn != null && (result.optNoTurn < result.opt || result.optNoTurn > result.full + result.cut)) out.push(`without turning ${result.optNoTurn}, with ${result.opt}`);
  if (result.full + result.cut - result.pairs.length !== result.opt) out.push(`full ${result.full} + cut ${result.cut} - pairs ${result.pairs.length} is not ${result.opt}`);
  if (result.opt * W * H < result.laid * 1e6 - 1.01 * Math.hypot(W, H) * result.pairs.length - 1) out.push(`${result.opt} pieces do not cover ${result.laid} m²`);
  return out;
}

/** Part of a module that row r is shifted by (2.2a): whole numbers, so that thirds and halves are exact. */
export function rowShift(stagger, r) {
  if (!stagger) return 0;
  const [n, of] = stagger === 33 ? [1, 3] : stagger === 66 || stagger === 67 ? [2, 3] : [stagger, 100];
  return (((r * n) % of) + of) % of / of;
}

// ---------- the check ----------
export function check(input, forPoints = false) {
  const g = frame(input);
  const W = input.w / 1000, H = input.h / 1000, J = input.j / 1000;
  const { bits, near, box } = floorBits(g);
  const area = bits.reduce((a, p) => a + areaOf(p), 0);
  const first = (at, size) => ({ '+': 0, '-': -size, c: -size / 2, j: J / 2 })[at];
  const pu = first(g.at[0], W), pv = first(g.at[1], H), MU = W + J, MV = H + J;
  const cells = new Map();
  let joints = 0;
  // two directions: across the rows (outer), along the row (inner). Straight, or upright pieces: a row is a
  // strip one piece wide in u. Staggered and not upright: a row is a strip one piece high in v.
  const alongU = { nx: 1, ny: 0, k: 0, from: pu, size: W, step: MU }, alongV = { nx: 0, ny: 1, k: 1, from: pv, size: H, step: MV };
  const lying = !!input.stagger && !(input.h > input.w);
  const [outer, inner] = lying ? [alongV, alongU] : [alongU, alongV];
  const between = (p, d, lo, hi) => { const q = cut(p, d.nx, d.ny, lo, -1, 0); return q && cut(q, -d.nx, -d.ny, -hi, -1, 0); };
  const places = (p, d, from) => {
    let lo = Infinity, hi = -Infinity;
    for (const q of p) { lo = Math.min(lo, q[d.k]); hi = Math.max(hi, q[d.k]); }
    return [Math.floor((lo - from) / d.step) - 1, Math.floor((hi - from) / d.step) + 1];
  };
  const cell = (i, j, u, v) => {
    const key = i + ',' + j;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { i, j, u, v, under: 0, core: 0, frags: [] }));
    return c;
  };
  bits.forEach((p, b) => {
    const [r0, r1] = places(p, outer, outer.from);
    for (let r = r0; r <= r1; r++) {
      const x = outer.from + r * outer.step, from = inner.from + rowShift(input.stagger, r) * inner.step;
      if (J > 0) { const t = between(p, outer, x + outer.size, x + outer.step); if (t) joints += areaOf(t); }
      const strip = between(p, outer, x, x + outer.size);
      if (!strip) continue;
      const [n0, n1] = places(strip, inner, from);
      for (let n = n0; n <= n1; n++) {
        const y = from + n * inner.step;
        if (J > 0) { const t = between(strip, inner, y + inner.size, y + inner.step); if (t) joints += areaOf(t); }
        const whole = between(strip, inner, y, y + inner.size);
        if (!whole) continue;
        const [i, j, u, v] = lying ? [n, r, y, x] : [r, n, x, y];
        const c = cell(i, j, u, v);
        c.under += areaOf(whole);
        const core = rect(whole, u + T, v + T, u + W - T, v + H - T);
        if (!core) continue;
        const a = areaOf(core);
        if (a <= 1e-15) continue;
        const f = { bit: b, area: a, u0: Infinity, v0: Infinity, u1: -Infinity, v1: -Infinity, poly: core, size: 0 };
        for (const q of core) { f.u0 = Math.min(f.u0, q[0]); f.u1 = Math.max(f.u1, q[0]); f.v0 = Math.min(f.v0, q[1]); f.v1 = Math.max(f.v1, q[1]); }
        f.size = Math.hypot(f.u1 - f.u0, f.v1 - f.v0);
        c.core += a;
        c.frags.push(f);
      }
    }
  });

  const coreArea = (W - 2 * T) * (H - 2 * T);
  let full = 0, parts = 0, partsMin = 0, partsMax = 0, laid = 0, crumbs = 0, slivers = 0, strips = 0, thin = 0, short = 0, narrow = 0;
  const cuts = [], boxes = [];
  for (const c of cells.values()) {
    if (c.core <= 4 * CRUMB && c.core >= CRUMB / 4) secondLook(g, c);
    if (c.core <= CRUMB) { crumbs += c.under; continue; }
    if (c.core >= coreArea - CRUMB) { laid += c.under; full++; continue; }
    const core = [c.u + T, c.v + T, c.u + W - T, c.v + H - T];
    const all = groups(c.frags, near, core, EPS, 0);
    const big = all.filter((x) => !sliver(x));
    // a part near the limit of a sliver: measured again by points
    if (all.some((x) => { const m = sum(x) / (T * longer(x)); return m > 0.5 && m < 2; })) secondLook(g, c);
    if (!big.length) { crumbs += c.under; slivers++; continue; }
    // the same with every neck under 0.001 mm opened, and with parts that touch in a point joined:
    // a different number of parts is only acceptable between these two
    const more = Math.max(1, groups(c.frags, near, core, 1e-6, 1e-6).filter((x) => !sliver(x)).length);
    const fewer = big.length > 1 ? joinTouching(big, 1e-6) : 1;
    let [u0, v0, u1, v1] = around(big.flat());
    const wide = around(c.frags); // slivers too: what the points can see
    u0 -= c.u; u1 -= c.u; v0 -= c.v; v1 -= c.v;
    if (u0 <= T + TIE) u0 = 0;
    if (v0 <= T + TIE) v0 = 0;
    if (u1 >= W - T - TIE) u1 = W;
    if (v1 >= H - T - TIE) v1 = H;
    const a = u1 - u0, b = v1 - v0;
    const isThin = a < Math.min(0.02, W / 4) - TIE || b < Math.min(0.02, H / 4) - TIE;
    // a strip along a wall is no piece at all: only the number of such places is kept (and its floor, for the sum of the areas)
    if (isThin) { thin++; strips += c.under; continue; }
    laid += c.under;
    // a straight strip missing: nearly all of the box is floor
    const isShort = c.under >= 0.98 * a * b && ((a >= W - Math.min(FLAG, W / 4) - 1e-5 && a < W - T) || (b >= H - Math.min(FLAG, H / 4) - 1e-5 && b < H - T));
    if (isShort) short++;
    if ([[a, W], [b, H]].some(([x, whole]) => x + TIE < 0.15 && x + TIE < whole / 2)) narrow++;
    parts += big.length; partsMin += Math.min(fewer, big.length); partsMax += Math.max(more, big.length);
    boxes.push([Math.min(input.w, wholeMm(a)), Math.min(input.h, wholeMm(b))]);
    // the parts inside the core (no slivers), in mm from the cell's corner; the shape is the hull of them and
    // of its corners within the margin of a side put on that side
    const side = (x, all) => (x <= REACH ? 0 : x >= all - REACH ? all : x);
    const real = big.flat().map((f) => f.poly.map((q) => [(q[0] - c.u) * 1000, (q[1] - c.v) * 1000]));
    const inner = hullOf(real.flat()), hull = hullOf([...inner, ...inner.map((q) => [side(q[0], input.w), side(q[1], input.h)])]);
    // for the self check only: parts as a grid sees them that is blind to necks under 1.5 mm
    const loose = forPoints ? groups(c.frags, near, core, 1.5e-3, 1.5e-3).length : 0;
    cuts.push({ i: c.i, j: c.j, loose, core: c.core * 1e6, parts: big.length, least: fewer, most: more, a: a * 1000, b: b * 1000, under: c.under, hull, real, ways: waysOf(hull, input.w, input.h), seenA: (wide[2] - wide[0]) * 1000, seenB: (wide[3] - wide[1]) * 1000, short: isShort });
  }
  const cutN = cuts.length, pieces = full + cutN;
  const [graph, straight] = cutN > 1500 ? [null, null] : graphOf(cuts, input.w, input.h);
  const opt = graph ? pieces - mostPairs(graph) : full + once(boxes, input.w, input.h);
  const optNoTurn = straight ? pieces - mostPairs(straight) : null; // over 1,500: the quick way, not compared
  // never under 0: with the box rounded by up to 0.4 mm the pieces can come out a little short of what is laid
  const w = (n) => (laid > 0 ? Math.max(0, (n * W * H - laid) / laid) : 0);
  return {
    area, full, cut: cutN, parts, pieces, opt, optNoTurn, laid, thin, short, narrow, waste: w(pieces), wasteOpt: w(opt),
    // for the tests and for looking into a difference
    joints, crumbs, slivers, strips, partsMin, partsMax, graph, straight, cuts, boxes, cells: cells.size,
  };
}

/** 300.4 is 300, 300.41 is 301 (the 0.000001 is for the computer's own rounding). */
const wholeMm = (m) => Math.ceil(m * 1000 - 0.4 - 1e-6);

function joinTouching(list, eps) {
  const up = list.map((_, i) => i), find = (k) => { while (up[k] !== k) k = up[k]; return k; };
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    if (find(a) === find(b)) continue;
    if (list[a].some((f) => list[b].some((h) => f.poly.some((p) => toPoly(p, h.poly) < eps) || h.poly.some((p) => toPoly(p, f.poly) < eps)))) up[find(a)] = find(b);
  }
  return new Set(list.map((_, i) => find(i))).size;
}
function toPoly([x, y], poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
    d = Math.min(d, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return d;
}

/** A cell close to "nothing there": measure each bit again with points laid along the bit. */
function secondLook(g, c) {
  let got = 0, seen = 0;
  for (const f of c.frags) {
    if (f.area < CRUMB / 50) continue;
    const N = 40;
    for (let k = 1; k + 1 < f.poly.length; k++) {
      const [A, B, C] = [f.poly[0], f.poly[k], f.poly[k + 1]], t = Math.abs(areaOf([A, B, C]));
      let hit = 0, n = 0;
      for (let p = 0; p < N; p++) for (let q = 0; q < N; q++) {
        let s = (p + 0.5) / N, r = (q + 0.5) / N;
        if (s + r > 1 - 1e-9) continue; // on the long side itself: neither in nor out
        n++;
        if (onFloor(g, A[0] + (B[0] - A[0]) * s + (C[0] - A[0]) * r, A[1] + (B[1] - A[1]) * s + (C[1] - A[1]) * r)) hit++;
      }
      got += (t * hit) / n; seen += t;
    }
  }
  if (got < seen * 0.98) throw new Error(`checker: points disagree at piece ${c.i},${c.j}: ${got * 1e6} against ${seen * 1e6} mm²`);
}

/** Third way: one piece by points only (n × n over its core, not on its 45° lines). Area in mm², parts by walking over the points. */
export function byPoints(input, i, j, n = 400) {
  const g = frame(input), W = input.w / 1000, H = input.h / 1000, J = input.j / 1000;
  const first = (at, size) => ({ '+': 0, '-': -size, c: -size / 2, j: J / 2 })[at];
  // staggered: along v when upright (row = i), else along u (row = j)
  const du = H > W ? 0 : rowShift(input.stagger, j) * (W + J), dv = H > W ? rowShift(input.stagger, i) * (H + J) : 0;
  const u = first(g.at[0], W) + i * (W + J) + du + T, v = first(g.at[1], H) + j * (H + J) + dv + T, w = W - 2 * T, h = H - 2 * T;
  const m = new Uint8Array(n * n);
  let hit = 0, u0 = n, u1 = -1, v0 = n, v1 = -1;
  for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) {
    if (!onFloor(g, u + ((p + 0.5) * w) / n, v + ((q + 0.4837) * h) / n)) continue;
    m[q * n + p] = 1; hit++;
    u0 = Math.min(u0, p); u1 = Math.max(u1, p); v0 = Math.min(v0, q); v1 = Math.max(v1, q);
  }
  const sizes = [];
  for (let s = 0; s < n * n; s++) {
    if (m[s] !== 1) continue;
    let c = 0;
    const todo = [s]; m[s] = 2;
    while (todo.length) {
      const k = todo.pop(), p = k % n; c++;
      for (const o of [p ? k - 1 : -1, p < n - 1 ? k + 1 : -1, k - n, k + n]) if (o >= 0 && o < n * n && m[o] === 1) { m[o] = 2; todo.push(o); }
    }
    sizes.push((c / (n * n)) * w * h * 1e6);
  }
  return { mm2: (hit / (n * n)) * w * h * 1e6, coreMm2: w * h * 1e6, parts: sizes.length, sizes, a: ((u1 - u0 + 1) / n) * w * 1000, b: ((v1 - v0 + 1) / n) * h * 1000 };
}

// ---------- the hand table, 4.2 (1 sheet point = 1 mm) ----------
const box4 = (x, y, w, h) => [x, y, x + w, y, x + w, y + h, x, y + h];
const turned = (flat, deg) => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(flat[i] * c - flat[i + 1] * s, flat[i] * s + flat[i + 1] * c);
  return out;
};
const ring = (r, n) => Array.from({ length: n }, (_, k) => [r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n)]).flat();
const job = (outline, w, h, j, extra = {}) => ({ outline, minus: [], sx: 0.001, sy: 0.001, w, h, j, ...extra });
const row = (name, input, full, cut, parts, pieces, opt, waste, thin = 0, short = 0) => ({ name, input, full, cut, parts, pieces, opt, waste, thin, short });
// Optimized by hand (2.3a): full + cut - the most pairs.
// 2, 3, 10: the 6 strips of 200 and the corner give 3 pairs, two of 400 do not go into 600: 15 - 3. 8: 5 strips of 200 each way, 2 + 2 pairs.
// 9a: 500 + 300 is too much, so the 6 of 500 stay alone; 6 of 300 upright 3 pairs; 7 of 300, 7 of 100 and 4 corners lying 9 pairs: 30 - 12.
// 9c: all 32 in pairs. 14a, 14c: strips of 4 and 10 are no pieces: the 50 full ones alone. 15: 5 strips of 200, 2 pairs. 16: 5 of 1200x200 and 1000x200, 3 pairs. S1, S2: halves in pairs. S3: 400 with 800.
// 11: 12 pieces lack a corner of 279, 16 are triangles of 321 with the right angle at a joint corner: a triangle does not go
//   into 279; two go together when their right angles come to opposite corners (one turned if need be): 4 pairs in each
//   of the two diagonal directions: 28 - 8 = 20, and 12 full = 32.
// 12: of the 7 cuts of a quarter, one through (1800, 2400) and (2400, 1800) and its two neighbours, of 600 going to 0 over 350,
//   can share: the circle's tangent parts the turned one from the other. Each lies with its own quarter or the one opposite: 6 in
//   such a pair of quarters, 3 pairs; the others are over 300 all along: 28 - 6 = 22, and 60 full = 82.
export const HAND = [
  row('1   6.00x3.00, 600, joint 0', job(box4(0, 0, 6000, 3000), 600, 600, 0), 50, 0, 0, 50, 50, 0),
  row('2   5.00x4.00, 600, joint 0', job(box4(0, 0, 5000, 4000), 600, 600, 0), 48, 15, 15, 63, 60, 13.4),
  row('3   the same, joint 2', job(box4(0, 0, 5000, 4000), 600, 600, 2), 48, 15, 15, 63, 60, 14.11),
  row('3b  the same, sheet 1:100 by 1:50', job([0, 0, 50, 0, 50, 80, 0, 80], 600, 600, 2, { sx: 0.1, sy: 0.05 }), 48, 15, 15, 63, 60, 14.11),
  row('4   6.018x3.008, joint 2', job(box4(0, 0, 6018, 3008), 600, 600, 2), 50, 0, 0, 50, 50, 0),
  row('5   6.00x3.00, joint 2', job(box4(0, 0, 6000, 3000), 600, 600, 2), 36, 14, 14, 50, 50, 0.57, 0, 14),
  row('6a  column exactly on a piece', job(box4(0, 0, 6000, 3000), 600, 600, 0, { minus: [box4(600, 600, 600, 600)] }), 49, 0, 0, 49, 49, 0),
  row('6b  column inside a piece', job(box4(0, 0, 6000, 3000), 600, 600, 0, { minus: [box4(750, 750, 300, 300)] }), 49, 1, 1, 50, 50, 0.5),
  row('6c  700 column from a corner', job(box4(0, 0, 6000, 3000), 600, 600, 0, { minus: [box4(600, 600, 700, 700)] }), 46, 3, 3, 49, 49, 0.74),
  row('7   0.60x3.00, column across', job(box4(0, 0, 600, 3000), 600, 600, 0, { minus: [box4(0, 800, 600, 200)] }), 4, 1, 2, 5, 5, 7.14),
  row('8   L 5x5 less 2x2', job([0, 0, 5000, 0, 5000, 3000, 3000, 3000, 3000, 5000, 0, 5000], 600, 600, 0), 55, 10, 10, 65, 61, 11.43),
  row('9a  2 moved by 300, 300', job(box4(0, 0, 5000, 4000), 600, 600, 0, { lay: { dx: 300, dy: 300, at: '++', deg: 0 } }), 42, 30, 30, 72, 60, 29.6),
  row('9b  2, piece in the middle', job(box4(0, 0, 5000, 4000), 600, 600, 0, { lay: { dx: 2500, dy: 2000, at: 'cc', deg: 0 } }), 35, 28, 28, 63, 63, 13.4),
  row('9c  2, joint in the middle', job(box4(0, 0, 5000, 4000), 600, 600, 0, { lay: { dx: 2500, dy: 2000, at: 'jj', deg: 0 } }), 48, 32, 32, 80, 64, 44),
  row('10  2 turned 30, along its edge', job(turned(box4(0, 0, 5000, 4000), 30), 600, 600, 0, { lay: { dx: 0, dy: 0, at: '++', deg: 30 } }), 48, 15, 15, 63, 60, 13.4),
  row('11  3.00x3.00 at 45, joint mid', job(box4(0, 0, 3000, 3000), 600, 600, 0, { lay: { dx: 1500, dy: 1500, at: 'jj', deg: 45 } }), 12, 28, 28, 40, 32, 60),
  row('12  circle 6.00, joint mid', job(ring(3000, 192), 600, 600, 0, { lay: { dx: -3000, dy: 0, at: 'jj', deg: 0 } }), 60, 28, 28, 88, 82, 12.07),
  row('13  1.50x1.00, slab 2400x1200', job(box4(0, 0, 1500, 1000), 2400, 1200, 0), 0, 1, 1, 1, 1, 92),
  row('14a 6.004x3.00', job(box4(0, 0, 6004, 3000), 600, 600, 0), 50, 0, 0, 50, 50, 0, 5, 0),
  row('14b 5.996x3.00', job(box4(0, 0, 5996, 3000), 600, 600, 0), 45, 5, 5, 50, 50, 0.07, 0, 5),
  row('14c 6.010x3.00', job(box4(0, 0, 6010, 3000), 600, 600, 0), 50, 0, 0, 50, 50, 0, 5, 0),
  // 5 x 3 whole pieces with 10 mm of floor before the first joint (and in 14f also after the last): 3 or 6 places, no pieces
  row('14e 3.01x1.80, strip at the left', job(box4(0, 0, 3010, 1800), 600, 600, 0, { lay: { dx: 10, dy: 0, at: '++', deg: 0 } }), 15, 0, 0, 15, 15, 0, 3, 0),
  row('14f 3.02x1.80, strip both sides', job(box4(0, 0, 3020, 1800), 600, 600, 0, { lay: { dx: 10, dy: 0, at: '++', deg: 0 } }), 15, 0, 0, 15, 15, 0, 6, 0),
  row('14d 6.0004x3.00', job(box4(0, 0, 6000.4, 3000), 600, 600, 0), 50, 0, 0, 50, 50, 0),
  row('15  5.00x3.00, stone 1200x600', job(box4(0, 0, 5000, 3000), 1200, 600, 0), 20, 5, 5, 25, 23, 20),
  row('16  7.00x5.00, slab 1200x2400', job(box4(0, 0, 7000, 5000), 1200, 2400, 0), 10, 8, 8, 18, 15, 48.11),
  row('17  0.90x0.90, 100, joint 3', job(box4(0, 0, 900, 900), 100, 100, 3), 64, 17, 17, 81, 81, 5.55),
  row('18  his example 2.90x0.60', job(box4(0, 0, 2900, 600), 600, 600, 0, { lay: { dx: 200, dy: 0, at: '++', deg: 0 } }), 4, 2, 2, 6, 5, 24.14),
  // staggered (2.2a), by hand:
  // S1: 20 upright rows; ten even ones 5 full; ten odd ones 300 + 4 full + 300. Two halves make a piece: 90 + 10
  row('S1  4.00x3.00, 200x600, 50 %', job(box4(0, 0, 4000, 3000), 200, 600, 0, { stagger: 50 }), 90, 20, 20, 110, 100, 10),
  // S2: rows 0, 2, 4 of 10 full; rows 1, 3 of 300 + 9 full + 300
  row('S2  6.00x3.00, 600x600, 50 %', job(box4(0, 0, 6000, 3000), 600, 600, 0, { stagger: 50 }), 48, 4, 4, 52, 50, 4),
  // S3: 3 full; 400 + 2 full + 800; 800 + 2 full + 400: each 400 comes out of the rest of an 800
  row('S3  3.60x0.60, 1200x200, 33 %', job(box4(0, 0, 3600, 600), 1200, 200, 0, { stagger: 33 }), 7, 4, 4, 11, 9, 22.22),
];

// ---------- random rooms ----------
export function rng(seed) { // mulberry32
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const SIZES = [[100, 100], [150, 150], [200, 200], [300, 300], [300, 600], [600, 300], [600, 600], [800, 800], [1200, 600], [600, 1200], [1200, 2400], [1600, 3200]];
const JOINTS = [0, 0, 0.1, 1.5, 2, 3, 5, 10];
const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 500];

/** A seed's straight room, about every second one staggered (its own dice, so the room itself stays as it was). */
export function randomRoom(seed) {
  const input = straightRoom(seed), R = rng(seed + 31e6);
  if (R() < 0.5) return input;
  const p = [50, 50, 33, 25, 67, 10, 0][Math.floor(R() * 7)] || 1 + Math.floor(R() * 99);
  return { ...input, stagger: p };
}

/** Narrow rooms: a passage of 0.1 to 1.4 pieces, straight or with a bend, at any angle, with columns at and off the walls. */
export function corridorRoom(seed) {
  const R = rng(seed + 57e6), pick = (l) => l[Math.floor(R() * l.length)], between = (a, b) => a + (b - a) * R();
  const [w, h] = pick(SIZES), j = pick(JOINTS), wide = between(0.1, 1.4) * pick([w, h]), L = between(2, 9) * Math.max(w, h), M = between(1.5, 5) * Math.max(w, h);
  const pts = R() < 0.55 ? box4(0, 0, L, wide) : [0, 0, L, 0, L, M, L - wide, M, L - wide, wide, 0, wide], minus = [];
  for (let k = Math.floor(R() * 4); k > 0; k--) {
    const a = between(0.1, 0.7) * wide, x = between(0, L - a);
    minus.push(box4(x, pick([0, wide - a, between(0, wide - a)]), a * between(0.5, 2), a));
  }
  const deg = pick([0, 0, 30, 45, Math.round(between(-90, 90))]), turn = R() < 0.6 ? deg : pick([0, 90, 45, Math.round(between(0, 360))]);
  const m = (0.0254 / 72) * pick(SCALES), sheet = (flat) => turned(flat, turn).map((v) => Math.round((700 + v / 1000 / m) * 1000) / 1000);
  const outline = sheet(pts), from = sheet([between(0, L), between(0, wide)]);
  const input = { outline, minus: minus.map(sheet), sx: m, sy: m, w, h, j, lay: { dx: R() < 0.5 ? 0 : from[0] - outline[0], dy: R() < 0.5 ? 0 : from[1] - outline[1], at: pick('+-cj') + pick('+-cj'), deg } };
  return R() < 0.4 ? { ...input, stagger: pick([50, 33, 25, 67, 10]) } : input;
}

function straightRoom(seed) {
  const R = rng(seed), pick = (l) => l[Math.floor(R() * l.length)], between = (a, b) => a + (b - a) * R();
  const [w, h] = pick(SIZES), j = pick(JOINTS);
  const most = w * h <= 40000 ? 22 : 14;
  // a side in mm: whole pieces, a few mm off, or anything
  const side = (s, lo = 0.6, hi = most) => {
    const n = Math.max(1, Math.round(between(lo, hi))), what = R();
    const whole = n * (s + j) - (R() < 0.7 ? j : 0);
    if (what < 0.4) return whole;
    if (what < 0.62) return Math.max(20, whole + between(-7.5, 7.5));
    return Math.max(20, between(lo, hi) * (s + j));
  };
  const far = R() < 0.6 ? 5 : most;
  const A = side(w, 0.6, far), B = side(h, 0.6, far);
  const shape = pick(['rect', 'rect', 'L', 'U', 'T', 'plus', 'irregular', 'circle', 'bay', 'strip', 'off']);
  const part = (len, s, a, b) => { const x = R() < 0.4 ? Math.round(between(a, b) * len / (s + j)) * (s + j) : between(a, b) * len; return x > len * 0.08 && x < len * 0.92 ? x : between(a, b) * len; };
  // rounding to whole pieces must not close the gap between two corners: the outline has to stay simple
  const beyond = (a, c, len) => (c > a + len * 0.03 ? c : a + (len - a) * 0.5);
  let pts;
  if (shape === 'rect') pts = box4(0, 0, A, B);
  else if (shape === 'off') pts = box4(0, 0, Math.max(1, Math.round(between(1, far))) * (w + j) + between(-8, 8), Math.max(1, Math.round(between(1, far))) * (h + j) + between(-8, 8));
  else if (shape === 'strip') pts = R() < 0.5 ? box4(0, 0, A, between(3, h)) : box4(0, 0, between(3, w), B);
  else if (shape === 'L') { const a = part(A, w, 0.2, 0.8), b = part(B, h, 0.2, 0.8); pts = [0, 0, A, 0, A, b, a, b, a, B, 0, B]; }
  else if (shape === 'U') { const a = part(A, w, 0.15, 0.45), c = beyond(a, part(A, w, 0.55, 0.85), A), b = part(B, h, 0.2, 0.8); pts = [0, 0, A, 0, A, B, c, B, c, b, a, b, a, B, 0, B]; }
  else if (shape === 'T') { const a = part(A, w, 0.15, 0.45), c = beyond(a, part(A, w, 0.55, 0.85), A), b = part(B, h, 0.2, 0.8); pts = [a, 0, c, 0, c, b, A, b, A, B, 0, B, 0, b, a, b]; }
  else if (shape === 'plus') {
    const a = part(A, w, 0.15, 0.45), c = beyond(a, part(A, w, 0.55, 0.85), A), b = part(B, h, 0.15, 0.45), d = beyond(b, part(B, h, 0.55, 0.85), B);
    pts = [a, 0, c, 0, c, b, A, b, A, d, c, d, c, B, a, B, a, d, 0, d, 0, b, a, b];
  } else if (shape === 'circle') { const n = pick([24, 36, 48, 64, 96]), r = Math.min(A, B) / 2; pts = ring(r, n).map((v) => v + r); }
  else if (shape === 'bay') {
    const a = part(A, w, 0.1, 0.4), c = beyond(a, part(A, w, 0.6, 0.9), A), n = pick([2, 3, 8, 16]), deep = between(0.1, 0.5) * (c - a);
    pts = [0, 0, a, 0];
    for (let k = 1; k < n; k++) { const t = Math.PI * (1 - k / n); pts.push((a + c) / 2 + ((c - a) / 2) * Math.cos(t), -deep * Math.sin(t)); }
    pts.push(c, 0, A, 0, A, B, 0, B);
  } else {
    const n = 5 + Math.floor(R() * 9); pts = [];
    for (let k = 0; k < n; k++) { const t = ((k + between(0.1, 0.9)) / n) * 2 * Math.PI, r = between(0.35, 1) / 2; pts.push(A * (0.5 + r * Math.cos(t)), B * (0.5 + r * Math.sin(t))); }
  }
  // cut-outs, in the same frame
  const minus = [], many = R() < 0.35 ? 0 : 1 + Math.floor(R() * 4);
  let last = null;
  for (let k = 0; k < many; k++) {
    const cw = R() < 0.3 ? w : between(0.1, 1.6) * w, ch = R() < 0.3 ? h : between(0.1, 1.6) * h;
    let x = between(0, Math.max(1, A - cw)), y = between(0, Math.max(1, B - ch));
    const how = R();
    if (how < 0.15) x = 0;
    else if (how < 0.25) x = A - cw;
    else if (how < 0.35) y = 0;
    else if (how < 0.42) y = B - ch;
    else if (how < 0.55) { x = R() < 0.5 ? -cw * R() : A - cw * R(); }
    else if (how < 0.7 && last) { x = last[0] + between(-0.8, 0.8) * last[2]; y = last[1] + between(-0.8, 0.8) * last[3]; }
    else if (how < 0.8 && last) { x = last[0] + last[2]; y = last[1] + between(-0.5, 0.5) * last[3]; }
    else if (how < 0.9) { x = Math.round(x / (w + j)) * (w + j); y = Math.round(y / (h + j)) * (h + j); }
    last = [x, y, cw, ch];
    const kind = R();
    if (kind < 0.7) minus.push(box4(x, y, cw, ch));
    else if (kind < 0.85) { const r = Math.min(cw, ch) / 2; minus.push(ring(r, 24).map((v, q) => v + (q % 2 ? y + ch / 2 : x + cw / 2))); }
    else minus.push(turned(box4(-cw / 2, -ch / 2, cw, ch), between(0, 90)).map((v, q) => v + (q % 2 ? y + ch / 2 : x + cw / 2)));
  }
  // laying, the building's own angle, the sheet
  let deg = pick([0, 0, 0, 30, 45, 90, Math.round(between(-180, 180) * 10) / 10]);
  const turn = R() < 0.65 ? deg : pick([0, 0, 30, Math.round(between(0, 360) * 10) / 10]);
  const m = (0.0254 / 72) * pick(SCALES);
  const sx = m, sy = R() < 0.25 ? m * pick([0.5, 2, 1.01, 0.98]) : m;
  const ox = between(50, 1500), oy = between(50, 1000), r3 = (n) => Math.round(n * 1000) / 1000;
  const flip = R() < 0.3;
  const sheet = (flat) => {
    const t = turned(flat, turn), out = [];
    for (let i = 0; i < t.length; i += 2) out.push(r3(ox + t[i] / 1000 / sx), r3(oy + t[i + 1] / 1000 / sy));
    return out;
  };
  let outline = sheet(pts);
  const start = 2 * Math.floor((R() * outline.length) / 2);
  outline = [...outline.slice(start), ...outline.slice(0, start)];
  if (flip) { const o = []; for (let i = outline.length - 2; i >= 0; i -= 2) o.push(outline[i], outline[i + 1]); outline = o; }
  const input = { outline, minus: minus.map(sheet), sx, sy, w, h, j };
  if (R() < 0.8) {
    const at = pick('+-cj') + pick('+-cj'), how = R();
    let px, py;
    if (how < 0.45) { const k = 2 * Math.floor((R() * outline.length) / 2); px = outline[k]; py = outline[k + 1]; }
    else { const p = sheet(how < 0.75 ? [A / 2, B / 2] : [between(-0.2, 1.2) * A, between(-0.2, 1.2) * B]); [px, py] = p; }
    input.lay = { dx: r3(px - outline[0]), dy: r3(py - outline[1]), at, deg };
  }
  return input;
}

// ---------- by itself ----------
const direct = typeof process !== 'undefined' && process.argv[1] && /pieces-check\.mjs$/.test(process.argv[1]);
if (direct && process.argv[2] === 'self') {
  const from = Number(process.argv[3] ?? 1), n = Number(process.argv[4] ?? 500), G = 160;
  let looked = 0, bad = 0, kinds = { none: 0, parts2: 0, thin: 0, short: 0, narrow: 0, fits: 0, brute: 0 }, ms = 0;
  for (let seed = from; seed < from + n; seed++) {
    const input = (process.argv[5] === 'narrow' ? corridorRoom : randomRoom)(seed), t0 = performance.now(), r = check(input, true);
    ms += performance.now() - t0;
    if (!r.cut && !r.full) kinds.none++;
    if (r.parts > r.cut) kinds.parts2++;
    if (r.thin) kinds.thin++;
    if (r.short) kinds.short++;
    if (r.partsMin !== r.partsMax) kinds.narrow++;
    // every two cuts the rule lets out of one tile, proved on the real floor; and the most pairs against every pairing there is
    const one = (p) => ({ full: 0, cut: 2, opt: 1, laid: 0, pairs: [p] });
    r.graph.forEach((l, a) => l.forEach((b) => { if (b > a && kinds.fits++ % 5 === 0) for (const w of checkPlan(input, one(inOneTile(r.cuts[a], r.cuts[b])), r)) { bad++; console.log('seed', seed, w); } }));
    if (r.cut <= 14) { kinds.brute++; const all = allPairings(r.graph); if (r.pieces - all.length !== r.opt) { bad++; console.log('seed', seed, 'every pairing gives', all.length, 'against', r.pieces - r.opt); }
      const some = allPairings(r.straight).length; if (r.pieces - some !== r.optNoTurn) { bad++; console.log('seed', seed, 'not turned: every pairing gives', some, 'against', r.pieces - r.optNoTurn); } }
    if (Math.abs(r.laid + r.joints + r.crumbs + r.strips - r.area) > 1e-9) { bad++; console.log('seed', seed, 'areas do not add up', r.laid + r.joints + r.crumbs + r.strips - r.area); }
    if (!input.minus.length) { const want = Math.abs(areaOf(frame(input).outline)); if (Math.abs(want - r.area) > 1e-9) { bad++; console.log('seed', seed, 'floor area', r.area, 'shoelace', want); } }
    const R = rng(seed + 7e6);
    for (let k = 0; k < Math.min(2, r.cuts.length); k++) {
      const c = r.cuts[Math.floor(R() * r.cuts.length)];
      looked++;
      const off = (n) => {
        const p = byPoints(input, c.i, c.j, n), border = p.coreMm2 * (12 / n); // what so coarse a grid can miss along the edges
        const partsOff = c.a > 60 && c.b > 60 && p.sizes.filter((s) => s > border / 8).length > Math.max(c.parts, c.loose);
        return Math.abs(p.mm2 - c.core) > border / 4 || p.a > c.seenA + 1 + (1.01 * input.w) / n || p.b > c.seenB + 1 + (1.01 * input.h) / n || partsOff ? p : null;
      };
      // a neck narrower than the grid looks like two parts: look again with finer points
      const p = off(G) && off(G * 4) && off(G * 16);
      if (p) { bad++; console.log('seed', seed, 'piece', c, 'points', { ...p, sizes: p.sizes.slice(0, 9) }); }
    }
  }
  console.log(`self: ${n} rooms from seed ${from}, ${looked} cut pieces looked at by points, ${bad} contradictions, ${(ms / n).toFixed(2)} ms a room`, kinds);
  if (bad) process.exitCode = 1;
} else if (direct) {
  let bad = 0;
  console.log('row                                full  cut parts pieces  opt  waste%   (thin short)');
  for (const t of HAND) {
    const r = check(t.input);
    const ok = r.full === t.full && r.cut === t.cut && r.parts === t.parts && r.pieces === t.pieces && r.opt === t.opt && r.thin === t.thin && r.short === t.short && Math.abs(r.waste * 100 - t.waste) < 0.00501;
    if (!ok) bad++;
    console.log(t.name.padEnd(34), [r.full, r.cut, r.parts, r.pieces, r.opt].map((n) => String(n).padStart(4)).join(' '), (r.waste * 100).toFixed(2).padStart(7),
      `  (${r.thin} ${r.short})`, ok ? 'ok' : `DIFFERENT: hand ${t.full} ${t.cut} ${t.parts} ${t.pieces} ${t.opt} ${t.waste} flags ${t.thin} ${t.short}`);
  }
  console.log(bad ? `${bad} rows differ` : `all ${HAND.length} rows agree`);
  if (bad) process.exitCode = 1;
}
