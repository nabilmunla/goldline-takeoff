// "Copy from the drawing" (0.24.0, 3.3): a schedule boxed on a sheet, as rows and columns. Pure: the words of the
// page and the ruled lines in, the table out. Ruled column lines say where the columns are and which cells are one
// (a heading over two columns); else the gaps between the words. A row whose words do not line up is named, never
// shuffled into place silently. Starting point: the PDF Editor's ui/table.ts.
import type { Box } from './geometry';
import type { XCell, XSheet, XStyle } from '../xlsxwrite';

export interface TWord { t: string; x0: number; y0: number; x1: number; y1: number }
/** a ruled line: a vertical one at x = `at` from y to y, a horizontal one at y = `at` from x to x */
export interface Rule { at: number; from: number; to: number }
export interface Rules { v: Rule[]; h: Rule[] }
/** cells made one, 0-based, both ends included */
export interface Merge { r1: number; c1: number; r2: number; c2: number }
export interface PageTable {
  rows: string[][];
  merges: Merge[];
  /** the columns are those of ruled lines (else of the gaps between words) */
  ruled: boolean;
  /** leading rows that are headings */
  head: number;
  /** rows (0-based) whose words do not line up with the columns */
  off: number[];
  /** wrapped lines joined to the row above */
  joined: number;
  /** headings written again further down, left out (an import would read one as a door) */
  repeated: number;
  /** tables found one under another in the box (usually 1), an empty row between them */
  tables: number;
}

export const NO_RULES: Rules = { v: [], h: [] };

const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);
const midX = (w: TWord) => (w.x0 + w.x1) / 2;
const midY = (w: TWord) => (w.y0 + w.y1) / 2;
/** a word written up or down the page */
const runsUp = (w: TWord) => w.t.length >= 3 && w.y1 - w.y0 > 1.6 * (w.x1 - w.x0);
const hasDigit = (s: string) => /\d/.test(s);

// ---------------------------------------------------------------- the box, and the sheet shown turned

/** the words whose middle is in the box; the same word drawn twice on itself (mock bold) is one */
export function wordsIn(words: TWord[], box: Box): TWord[] {
  const out: TWord[] = [];
  const seen = new Set<string>();
  for (const w of words) {
    const x = midX(w), y = midY(w);
    if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
    const k = w.t + '|' + Math.round(x) + '|' + Math.round(y);
    if (!seen.has(k)) { seen.add(k); out.push(w); }
  }
  return out;
}

/** a point of the sheet as seen with the sheet turned `rot` quarter turns (as the drawing area turns it) */
const turn = (rot: number, x: number, y: number): [number, number] => (rot === 1 ? [-y, x] : rot === 2 ? [-x, -y] : rot === 3 ? [y, -x] : [x, y]);

export function turnWords(words: TWord[], rot: number): TWord[] {
  if (!(rot % 4)) return words;
  return words.map((w) => {
    const a = turn(rot % 4, w.x0, w.y0), b = turn(rot % 4, w.x1, w.y1);
    return { t: w.t, x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
  });
}

export function turnRules(r: Rules, rot: number): Rules {
  if (!(rot % 4)) return r;
  const out: Rules = { v: [], h: [] };
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const a = turn(rot % 4, x0, y0), b = turn(rot % 4, x1, y1);
    if (Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1])) out.v.push({ at: (a[0] + b[0]) / 2, from: Math.min(a[1], b[1]), to: Math.max(a[1], b[1]) });
    else out.h.push({ at: (a[1] + b[1]) / 2, from: Math.min(a[0], b[0]), to: Math.max(a[0], b[0]) });
  };
  for (const l of r.v) add(l.at, l.from, l.at, l.to);
  for (const l of r.h) add(l.from, l.at, l.to, l.at);
  return out;
}

/** most of what is written here runs up or down the page as it is shown: the sheet wants turning first */
export const textRunsUp = (words: TWord[]) => {
  const long = words.filter((w) => w.t.length >= 3);
  return long.length > 0 && long.filter(runsUp).length > 0.6 * long.length;
};

// ---------------------------------------------------------------- ruled lines, from the picture of the box

/**
 * The straight thin lines seen in a picture of the box: `lum` = its brightness, one byte a pixel, `s` pixels per
 * sheet point, its top left corner at (ox, oy). A line is dark along a length no letter has, and lighter on both
 * sides of it (a shaded cell or a black block is not a line). Whatever drew it: a stroke, a thin filled box, a picture.
 */
export function rulesFromPixels(lum: Uint8Array, w: number, h: number, s: number, ox: number, oy: number, minV: number, minH: number): Rules {
  const DARK = 232, CONTRAST = 25, reach = Math.max(3, Math.ceil(2 * s) + 1);
  const scan = (n: number, m: number, idx: (a: number, b: number) => number, step: number, minLen: number) => {
    // a: across the lines (the column of a vertical one), b: along them
    const found: { a: number; b0: number; b1: number }[] = [];
    for (let a = 0; a < n; a++) {
      let b0 = -1, last = -1, thin = 0, ink = 0;
      const end = () => {
        if (b0 >= 0 && last - b0 + 1 >= minLen && thin >= 0.6 * ink) found.push({ a, b0, b1: last + 1 });
        b0 = -1; thin = 0; ink = 0;
      };
      for (let b = 0; b < m; b++) {
        const i = idx(a, b), L = lum[i];
        if (L >= DARK) { if (b0 >= 0 && b - last > 1) end(); continue; }
        if (b0 < 0) b0 = b;
        last = b; ink++;
        let lo = false, hi = false;
        for (let k = 1; k <= reach && !lo; k++) lo = (a - k < 0 ? 255 : lum[i - k * step]) >= L + CONTRAST;
        for (let k = 1; k <= reach && lo && !hi; k++) hi = (a + k >= n ? 255 : lum[i + k * step]) >= L + CONTRAST;
        if (lo && hi) thin++;
      }
      end();
    }
    // a line two or three pixels wide is one line
    const lines: { a0: number; a1: number; b0: number; b1: number }[] = [];
    let open: typeof lines = [];
    for (const f of found) {
      open = open.filter((o) => f.a - o.a1 <= 1);
      const o = open.find((x) => f.b0 <= x.b1 && f.b1 >= x.b0);
      if (o) { o.a1 = f.a; o.b0 = Math.min(o.b0, f.b0); o.b1 = Math.max(o.b1, f.b1); }
      else { const l = { a0: f.a, a1: f.a, b0: f.b0, b1: f.b1 }; lines.push(l); open.push(l); }
    }
    return lines;
  };
  return {
    v: scan(w, h, (x, y) => y * w + x, 1, Math.max(4, minV * s)).map((l) => ({ at: ox + (l.a0 + l.a1 + 1) / 2 / s, from: oy + l.b0 / s, to: oy + l.b1 / s })),
    h: scan(h, w, (y, x) => y * w + x, w, Math.max(4, minH * s)).map((l) => ({ at: oy + (l.a0 + l.a1 + 1) / 2 / s, from: ox + l.b0 / s, to: ox + l.b1 / s })),
  };
}

/** the shortest lines worth looking for among these words */
export function ruleLengths(words: TWord[]): { minV: number; minH: number } {
  const mh = median(words.map((w) => Math.min(w.y1 - w.y0, w.x1 - w.x0))) || 6;
  return { minV: Math.max(5, 1.7 * mh), minH: Math.max(10, 3 * mh) };
}

// ---------------------------------------------------------------- lines of text

interface Line { y: number; words: TWord[] }

/** words in lines, top to bottom, each left to right */
function textLines(words: TWord[], mh: number): Line[] {
  const flat = words.filter((w) => !runsUp(w)).sort((a, b) => midY(a) - midY(b) || a.x0 - b.x0);
  const lines: Line[] = [];
  for (const w of flat) {
    const l = lines[lines.length - 1];
    if (l && midY(w) - l.y < 0.55 * mh) {
      l.y = (l.y * l.words.length + midY(w)) / (l.words.length + 1);
      l.words.push(w);
    } else lines.push({ y: midY(w), words: [w] });
  }
  for (const l of lines) l.words.sort((a, b) => a.x0 - b.x0);
  return lines;
}

/** the text of one cell: its lines top to bottom; a heading written up the page reads in its own order */
function cellText(words: TWord[], mh: number): string {
  const up = words.filter(runsUp).sort((a, b) => a.x0 - b.x0 || b.y0 - a.y0);
  return [...textLines(words, mh).map((l) => l.words.map((w) => w.t).join(' ')), ...up.map((w) => w.t)].join(' ').trim();
}

// ---------------------------------------------------------------- the table

interface Cell { c1: number; c2: number; t: string; /** c1 as it was before the empty columns went */ from?: number }
interface Row { cells: Cell[]; off: boolean; /** its band reaches down from here (cells made one downwards) */ down?: { c: number; rows: number }[] }

/** lines drawn as pieces (cell by cell) are one line */
function joinRules(rules: Rule[], tol: number): { at: number; spans: [number, number][]; len: number }[] {
  const groups: Rule[][] = [];
  for (const r of [...rules].sort((a, b) => a.at - b.at)) {
    const g = groups[groups.length - 1];
    if (g && r.at - g[g.length - 1].at <= tol) g.push(r);
    else groups.push([r]);
  }
  return groups.map((g) => {
    const spans: [number, number][] = [];
    for (const r of [...g].sort((a, b) => a.from - b.from)) {
      const last = spans[spans.length - 1];
      if (last && r.from <= last[1] + tol) last[1] = Math.max(last[1], r.to);
      else spans.push([r.from, r.to]);
    }
    const len = spans.reduce((s, x) => s + x[1] - x[0], 0);
    return { at: g.reduce((s, r) => s + r.at, 0) / g.length, spans, len };
  });
}
/** how much of from..to the line covers (0..1) */
const covers = (l: { spans: [number, number][] }, from: number, to: number) => (to > from ? l.spans.reduce((s, x) => s + Math.max(0, Math.min(to, x[1]) - Math.max(from, x[0])), 0) / (to - from) : 0);

/** which of the pieces between these cuts a place is in: 0 before the first */
const slot = (cuts: number[], v: number) => { let i = 0; while (i < cuts.length && v > cuts[i]) i++; return i; };

/** words of one line that belong together: no wider gap between them than a space or two */
function phrases(words: TWord[], gap: number): TWord[][] {
  const out: TWord[][] = [];
  for (const w of words) {
    const last = out[out.length - 1];
    if (last && w.x0 - Math.max(...last.map((x) => x.x1)) < gap) last.push(w);
    else out.push([w]);
  }
  return out;
}

/**
 * Each word with the whole run of text it is part of (words a space apart): a long name over a column line is placed
 * as one. Two words with a column line in the space between them stay apart, unless the run is over a line already.
 */
function runs(words: TWord[], xs: number[], mh: number): { w: TWord; x0: number; x1: number }[] {
  const out: { w: TWord; x0: number; x1: number }[] = words.filter(runsUp).map((w) => ({ w, x0: w.x0, x1: w.x1 }));
  for (const l of textLines(words, mh)) {
    let run: TWord[] = [], a = 0, z = 0;
    const end = () => { for (const w of run) out.push({ w, x0: a, x1: z }); run = []; };
    for (const w of l.words) {
      const apart = !run.length || w.x0 - z > 0.55 * mh || (xs.some((x) => x >= z - 0.5 && x <= w.x0 + 0.5) && !xs.some((x) => x > a + 1 && x < z - 1));
      if (apart) { end(); a = w.x0; z = w.x1; } else z = Math.max(z, w.x1);
      run.push(w);
    }
    end();
  }
  return out;
}

/** the columns of ruled lines: null when none of them stands between words */
function ruledColumns(words: TWord[], rules: Rules, mh: number) {
  const tol = Math.max(1.2, 0.35 * mh);
  let v = joinRules(rules.v, tol).filter((l) => l.len >= 1.6 * mh);
  // (a short upright stroke inside a cell - a door drawn in it - is no column line)
  const longest = Math.max(0, ...v.map((l) => l.len));
  v = v.filter((l) => l.len >= 0.2 * longest);
  const between = v.filter((l) => {
    const beside = words.filter((w) => l.spans.some((s) => midY(w) >= s[0] - mh && midY(w) <= s[1] + mh));
    return beside.some((w) => midX(w) < l.at) && beside.some((w) => midX(w) > l.at);
  });
  return between.length ? v : null;
}

/** the gaps method's columns: where words stand, over all lines but those that run across two of them */
function gapColumns(lines: TWord[][][], mh: number): [number, number][] {
  const span = (p: TWord[]): [number, number] => [p[0].x0, Math.max(...p.map((w) => w.x1))];
  const cells = lines.map((l) => l.map(span));
  const gaps: { row: number; from: number; to: number }[] = [];
  cells.forEach((r, row) => { for (let i = 1; i < r.length; i++) gaps.push({ row, from: r[i - 1][1], to: r[i][0] }); });
  // a heading or a title over two columns covers a gap other lines have: it does not tell where columns are
  const across = (c: [number, number], row: number) => gaps.some((g) => g.row !== row && c[0] < g.from && c[1] > g.to);
  // (a line of one phrase - a title, a group's name - says nothing about columns when others have several)
  const many = cells.some((r) => r.length > 1);
  let spans = cells.flatMap((r, row) => (many && r.length < 2 ? [] : r.filter((c) => !across(c, row))));
  if (!spans.length) spans = cells.flat();
  const cols: [number, number][] = [];
  for (const s of spans.sort((a, b) => a[0] - b[0])) {
    const last = cols[cols.length - 1];
    if (last && s[0] <= last[1] + 0.25 * mh) last[1] = Math.max(last[1], s[1]);
    else cols.push([s[0], s[1]]);
  }
  // a lone phrase off to the side of every column (a remark written once) has a column of its own
  for (const c of cells.flat()) {
    if (cols.some((k) => c[0] < k[1] && c[1] > k[0])) continue;
    cols.push([c[0], c[1]]);
    cols.sort((a, b) => a[0] - b[0]);
  }
  return cols;
}

/**
 * Of the lines of one ruled band (or of an unruled table), which start a row and which are part of one (a
 * description that wraps): the first column is empty and only a few cells of words are written. Such a line carries
 * on the row above where that row has words in the same cells; written close over a row whose cells there are
 * empty (a cell's text set in its middle), it belongs to the row below. `ys` = where each line is.
 */
function rowsOfLines(lines: Cell[][], keyCol: number, width: number, ys: number[], mh: number): { rows: Cell[][]; from: number[][]; joined: number } {
  const rows: Cell[][] = [], from: number[][] = [];
  let joined = 0;
  const part = lines.map((cells) => cells.length <= width && cells.every((c) => c.c1 !== keyCol && c.c1 === c.c2 && !/^[-\d.,\s]+$/.test(c.t)));
  const at = (row: Cell[], c: Cell) => row.find((p) => p.c1 <= c.c1 && p.c2 >= c.c1);
  const add = (row: Cell[], c: Cell, before: boolean) => {
    const p = at(row, c);
    if (p) p.t = (before ? c.t + ' ' + p.t : p.t + ' ' + c.t).trim();
    else { row.push({ ...c }); row.sort((a, b) => a.c1 - b.c1); }
  };
  /** lines waiting for the row below */
  let held: number[] = [];
  lines.forEach((cells, i) => {
    const prev = rows[rows.length - 1];
    if (part[i]) {
      const up = prev && ys[i] - ys[i - 1] < 2.2 * mh && cells.every((c) => { const p = at(prev, c); return p ? p.c1 === c.c1 && p.c2 === c.c2 : ys[i] - ys[i - 1] < 1.3 * mh; });
      let j = i + 1;
      while (j < lines.length && part[j]) j++;
      const down = j < lines.length && ys[j] - ys[i] < 1.5 * mh && cells.every((c) => !at(lines[j], c));
      if (down && (!up || ys[j] - ys[i] < 0.8 * (ys[i] - ys[i - 1]))) { held.push(i); return; }
      if (up) {
        for (const c of cells) add(prev, c, false);
        from[from.length - 1].push(i);
        joined++;
        return;
      }
    }
    const row = cells.map((c) => ({ ...c }));
    for (const h of [...held].reverse()) for (const c of lines[h]) add(row, c, true);
    joined += held.length;
    rows.push(row);
    from.push([...held, i]);
    held = [];
  });
  return { rows, from, joined };
}

/** of the bands that hold text, most hold one line */
const isPerRow = (lines: number[]) => {
  const held = lines.filter((n) => n > 0);
  return held.length >= 3 && held.filter((n) => n === 1).length >= 0.6 * held.length;
};

function ruledRows(words: TWord[], v: ReturnType<typeof joinRules>, rules: Rules, mh: number): { rows: Row[]; cols: number; joined: number } {
  const xs = v.map((l) => l.at);
  const nc = xs.length + 1;
  const left = Math.min(...words.map((w) => w.x0)), right = Math.max(...words.map((w) => w.x1));
  const edges = (c: number): [number, number] => [c ? xs[c - 1] : Math.min(left, xs[0] - 1), c < xs.length ? xs[c] : Math.max(right, xs[xs.length - 1] + 1)];
  // a row line reaches from one column line to the next; a shorter stroke is an underline
  const cuts = [left, ...xs, right];
  const h = joinRules(rules.h, Math.max(1.2, 0.35 * mh)).filter((l) => cuts.some((x, i) => i && x - cuts[i - 1] > mh && covers(l, cuts[i - 1], x) >= 0.8));
  // between them, the lines of text. A line under (nearly) every row: then a band is a row, however many lines it
  // has. Else (ruled round groups of rows, or only under the headings) each line is a band of its own, so that the
  // upright lines are looked for where its words are
  const held: TWord[][] = Array.from({ length: h.length + 1 }, () => []);
  for (const w of words) held[slot(h.map((l) => l.at), midY(w))].push(w);
  const perRow = isPerRow(held.map((ws) => textLines(ws, mh).length));
  const lineAt = perRow ? [] : held.flatMap((ws) => { const ls = textLines(ws, mh); return ls.slice(1).map((l, i) => (l.y + ls[i].y) / 2); });
  const bounds = [...h.map((l) => ({ at: l.at, line: l as (typeof h)[number] | null })), ...lineAt.map((at) => ({ at, line: null }))].sort((a, b) => a.at - b.at);
  const ys = bounds.map((l) => l.at);
  const nb = ys.length + 1;
  const top = Math.min(...words.map((w) => w.y0)), bottom = Math.max(...words.map((w) => w.y1));
  const band = (b: number): [number, number] => [b ? ys[b - 1] : Math.min(top, ys[0] ?? top), b < ys.length ? ys[b] : Math.max(bottom, ys[ys.length - 1] ?? bottom)];
  // the cells of the grid, made one where the line between them is not drawn
  const up = Array.from({ length: nb * nc }, (_, i) => i);
  const root = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const join = (a: number, b: number) => { const x = root(a), y = root(b); if (x !== y) up[Math.max(x, y)] = Math.min(x, y); };
  const vAt: boolean[][] = [];
  for (let b = 0; b < nb; b++) {
    const [y0, y1] = band(b);
    vAt.push(v.map((l) => covers(l, y0, y1) >= 0.6));
    for (let c = 0; c + 1 < nc; c++) if (!vAt[b][c]) join(b * nc + c, b * nc + c + 1);
  }
  for (let b = 0; b + 1 < nb; b++) for (let c = 0; c < nc; c++) {
    const [x0, x1] = edges(c);
    const line = bounds[b].line;
    if (line && covers(line, x0, x1) < 0.6) join(b * nc + c, (b + 1) * nc + c);
  }
  // each region's span of the grid; one that is not a rectangle is left as its cells
  const reg = new Map<number, { r1: number; r2: number; c1: number; c2: number; n: number }>();
  for (let b = 0; b < nb; b++) for (let c = 0; c < nc; c++) {
    const k = root(b * nc + c), g = reg.get(k);
    if (!g) reg.set(k, { r1: b, r2: b, c1: c, c2: c, n: 1 });
    else { g.r2 = Math.max(g.r2, b); g.c1 = Math.min(g.c1, c); g.c2 = Math.max(g.c2, c); g.n++; }
  }
  const rect = (g: { r1: number; r2: number; c1: number; c2: number; n: number }) => g.n === (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1);
  const bands: { w: TWord; key: number; c1: number; c2: number; down: number }[][] = Array.from({ length: nb }, () => []);
  const offBands = new Map<number, TWord[]>();
  const tol = Math.max(1, 0.3 * mh);
  for (const { w, x0, x1 } of runs(words, xs, mh)) {
    const b = slot(ys, midY(w)), crossed = runsUp(w) ? [] : xs.filter((x, i) => vAt[b][i] && x0 < x - tol && x1 > x + tol);
    let c = slot(xs, midX(w)), astride = false;
    if (crossed.length) {
      // over a column line. Text that starts where a column starts is that column's (a long name running on), and
      // so is text that ends where one ends; anything else astride a line goes by its middle, and is said
      const a = slot(xs, x0), z = slot(xs, x1);
      if (a > 0 && x0 - xs[a - 1] <= 1.5 * mh) c = a;
      else if (z < xs.length && xs[z] - x1 <= 1.5 * mh) c = z;
      else { c = slot(xs, (x0 + x1) / 2); astride = true; }
    }
    const k = root(b * nc + c), g = reg.get(k)!;
    const whole = rect(g);
    bands[whole ? g.r1 : b].push({ w, key: whole ? k : b * nc + c, c1: whole ? g.c1 : c, c2: whole ? g.c2 : c, down: whole ? g.r2 - g.r1 : 0 });
    if (astride) offBands.set(b, [...(offBands.get(b) ?? []), w]);
  }
  const cellsOf = (items: (typeof bands)[number]): Cell[] => {
    const by = new Map<number, (typeof bands)[number]>();
    for (const it of items) by.set(it.key, [...(by.get(it.key) ?? []), it]);
    return [...by.values()].map((list) => ({ c1: list[0].c1, c2: list[0].c2, t: cellText(list.map((x) => x.w), mh) })).sort((a, b) => a.c1 - b.c1);
  };
  const keyCol = Math.min(...bands.flatMap((b) => b.filter((x) => x.c1 === x.c2).map((x) => x.c1)), nc);
  const rows: Row[] = [];
  /** the row each band starts at, for cells made one downwards */
  const start: number[] = [];
  const downs: { band: number; c: number; bands: number }[] = [];
  let joined = 0;
  for (let b = 0, last = 0; b < nb; b = last + 1) {
    last = b;
    while (last + 1 < nb && !bounds[last].line) last++;
    for (let k = b; k <= last; k++) start.push(rows.length);
    const items = bands.slice(b, last + 1).flat();
    if (!items.length) continue;
    const off = (ws: TWord[]) => ws.some((w) => { for (let k = b; k <= last; k++) if (offBands.get(k)?.includes(w)) return true; return false; });
    // does this band hold several rows? (a table ruled round groups of rows, or only under its headings)
    const flat = items.filter((x) => !x.down && !runsUp(x.w));
    const itemOf = new Map(flat.map((x) => [x.w, x]));
    const lines = textLines(flat.map((x) => x.w), mh);
    const lineCells = lines.map((l) => cellsOf(l.words.map((w) => itemOf.get(w)!)));
    const most = Math.max(0, ...lineCells.map((c) => c.length));
    const full = lineCells.filter((c) => c.length >= Math.max(2, Math.ceil(0.5 * most)));
    const keyed = full.filter((c) => c.some((x) => x.c1 === keyCol && hasDigit(x.t))).length;
    const several = keyed >= 2 || (perRow ? lines.length >= 4 && full.length >= 3 : full.length >= 2);
    if (several) {
      const got = rowsOfLines(lineCells, keyCol, Math.max(1, Math.floor(most / 3)), lines.map((l) => l.y), mh);
      joined += got.joined;
      got.rows.forEach((cells, n) => rows.push({ cells, off: off(got.from[n].flatMap((i) => lines[i].words)) }));
      // (cells reaching down from here, and words written up the page, go to its first row)
      const rest = cellsOf(items.filter((x) => x.down || runsUp(x.w)));
      const first = rows[start[b]];
      for (const c of rest) first.cells.push(c);
      first.cells.sort((x, y) => x.c1 - y.c1);
    } else rows.push({ cells: cellsOf(items), off: off(items.map((x) => x.w)) });
    for (let k = b; k <= last; k++) for (const it of bands[k]) if (it.down) downs.push({ band: k, c: it.c1, bands: it.down });
  }
  start.push(rows.length);
  for (const d of downs) {
    const at = rows[start[d.band]];
    const last = start[Math.min(nb, d.band + d.bands + 1)] - 1;
    if (last > start[d.band] && !(at.down ??= []).some((x) => x.c === d.c)) at.down.push({ c: d.c, rows: last - start[d.band] });
  }
  return { rows, cols: nc, joined };
}

function gapRows(words: TWord[], rules: Rules, mh: number): { rows: Row[]; cols: number; joined: number } {
  const lines = textLines(words, mh);
  const parts = lines.map((l) => phrases(l.words, 0.8 * mh));
  const cols = gapColumns(parts, mh);
  const nc = cols.length;
  const x1 = (p: TWord[]) => Math.max(...p.map((w) => w.x1));
  /** the columns a phrase stands in */
  const place = (p: TWord[]): [number, number] => {
    const a = p[0].x0, b = x1(p);
    const hit = cols.map((k, i) => (Math.min(b, k[1]) - Math.max(a, k[0]) > 0.3 * mh ? i : -1)).filter((i) => i >= 0);
    if (hit.length) return [hit[0], hit[hit.length - 1]];
    let best = 0, d = Infinity;
    cols.forEach((k, i) => { const dist = Math.abs((k[0] + k[1]) / 2 - (a + b) / 2); if (dist < d) { d = dist; best = i; } });
    return [best, best];
  };
  const dataAt = parts.findIndex((l) => l.filter((p) => p.some((w) => hasDigit(w.t))).length >= 2);
  const made: { cells: Cell[]; off: boolean; y: number }[] = lines.map((l, i) => {
    const placed = parts[i].map((p) => ({ p, at: place(p) }));
    // a heading in the gap over two sub-headings of the next line ("SIZE" over WIDTH and HEIGHT)
    if (i < dataAt && parts[i + 1]) {
      const subs = [...parts[i + 1], ...(parts[i + 2] ?? [])].map(place);
      for (const q of placed) {
        if (q.at[0] !== q.at[1]) continue;
        const m = (q.p[0].x0 + x1(q.p)) / 2;
        const c = cols.findIndex((k, j) => j + 1 < nc && m > k[1] - 0.3 * (k[1] - k[0]) && m < cols[j + 1][0] + 0.3 * (cols[j + 1][1] - cols[j + 1][0]));
        if (c < 0 || placed.some((o) => o !== q && o.at[0] <= c + 1 && o.at[1] >= c)) continue;
        if (subs.some((s) => s[0] === c && s[1] === c) && subs.some((s) => s[0] === c + 1 && s[1] === c + 1)) q.at = [c, c + 1];
      }
    }
    const cells: Cell[] = [];
    let off = false;
    for (const q of placed) {
      const t = q.p.map((w) => w.t).join(' ');
      const same = cells.find((c) => q.at[0] <= c.c2 && q.at[1] >= c.c1);
      // two things in one cell, well apart: they may be two columns
      if (same) { same.t += ' ' + t; same.c1 = Math.min(same.c1, q.at[0]); same.c2 = Math.max(same.c2, q.at[1]); off = true; }
      else cells.push({ c1: q.at[0], c2: q.at[1], t });
    }
    // running over two columns among other cells of the table's body
    if (dataAt >= 0 && i >= dataAt && cells.length > 1 && cells.some((c) => c.c2 > c.c1)) off = true;
    const up = words.filter((w) => runsUp(w) && slot(lines.slice(1).map((n, j) => (n.y + lines[j].y) / 2), midY(w)) === i);
    for (const w of up) cells.push({ c1: place([w])[0], c2: place([w])[0], t: w.t });
    return { cells: cells.sort((a, b) => a.c1 - b.c1), off, y: l.y };
  });
  // row lines right across the table, one between (nearly) every two rows: each band is a row
  const left = Math.min(...words.map((w) => w.x0)), right = Math.max(...words.map((w) => w.x1));
  const ys = joinRules(rules.h, Math.max(1.2, 0.35 * mh)).filter((l) => covers(l, left, right) >= 0.8).map((l) => l.at);
  const keyCol = Math.min(...made.flatMap((r) => r.cells.filter((c) => c.c1 === c.c2).map((c) => c.c1)), nc);
  const groups: number[][] = [];
  made.forEach((r, i) => {
    const b = slot(ys, r.y);
    const g = groups[b] ?? (groups[b] = []);
    g.push(i);
  });
  const rows: Row[] = [];
  let joined = 0;
  const width = Math.max(1, Math.floor(nc / 3));
  const perRow = ys.length > 1 && isPerRow(Array.from(groups, (g) => g?.length ?? 0));
  for (const g of groups) {
    if (!g) continue;
    const oneRow = perRow && g.length > 1 && g.length <= 3 && g.filter((i) => made[i].cells.some((c) => c.c1 === keyCol && hasDigit(c.t))).length <= 1;
    if (oneRow) {
      const cells: Cell[] = [];
      for (const i of g) for (const c of made[i].cells) {
        const same = cells.find((x) => x.c1 === c.c1 && x.c2 === c.c2);
        if (same) same.t += ' ' + c.t;
        else cells.push({ ...c });
      }
      joined += g.length - 1;
      rows.push({ cells: cells.sort((a, b) => a.c1 - b.c1), off: g.some((i) => made[i].off) });
    } else {
      const got = rowsOfLines(g.map((i) => made[i].cells), keyCol, width, g.map((i) => made[i].y), mh);
      joined += got.joined;
      got.rows.forEach((cells, n) => rows.push({ cells, off: got.from[n].some((i) => made[g[i]].off) }));
    }
  }
  return { rows, cols: nc, joined };
}

/**
 * The words of each table where the box holds several ruled ones, one under another: a band of the box with no
 * word and no upright line parts them, and their column lines are not the same (a heading block drawn a little
 * apart from its rows is one table with them).
 */
function apart(words: TWord[], rules: Rules, mh: number): TWord[][] {
  const spans: [number, number][] = [...words.map((w): [number, number] => [w.y0, w.y1]), ...rules.v.filter((l) => l.to - l.from >= 1.6 * mh).map((l): [number, number] => [l.from, l.to])].sort((a, b) => a[0] - b[0]);
  const cuts: number[] = [];
  let reach = spans[0]?.[1] ?? 0;
  for (const [a, b] of spans) {
    if (a - reach > 1.5 * mh) cuts.push((a + reach) / 2);
    reach = Math.max(reach, b);
  }
  const pieces = Array.from({ length: cuts.length + 1 }, (): TWord[] => []);
  for (const w of words) pieces[slot(cuts, midY(w))].push(w);
  // a title or a note standing by itself is no table of its own: it stays with what follows (the last, with what is before)
  const table = (ws: TWord[]) => textLines(ws, mh).filter((l) => phrases(l.words, 0.8 * mh).length >= 2).length >= 2;
  /** where the column lines of these words stand */
  const lines = (ws: TWord[]) => {
    const top = Math.min(...ws.map((w) => w.y0)), bottom = Math.max(...ws.map((w) => w.y1));
    return joinRules(rules.v.filter((l) => l.to > top && l.from < bottom && l.to - l.from >= 1.6 * mh), Math.max(1.2, 0.35 * mh)).map((l) => l.at);
  };
  const alike = (a: number[], b: number[]) => {
    const [few, many] = a.length <= b.length ? [a, b] : [b, a];
    return few.length > 1 && few.filter((x) => many.some((y) => Math.abs(x - y) <= 2)).length >= 0.8 * few.length;
  };
  const out: TWord[][] = [];
  let held: TWord[] = [], last: number[] = [];
  for (const p of pieces) {
    if (!p.length) continue;
    const xs = lines(p);
    if (out.length && !held.length && alike(last, xs)) { out[out.length - 1].push(...p); last = xs; continue; }
    held = [...held, ...p];
    if (table(p)) { out.push(held); held = []; last = xs; }
  }
  if (held.length) out.length ? out[out.length - 1].push(...held) : out.push(held);
  return out;
}

/** The table in these words (those of the box, as seen), with the ruled lines seen there; null: no words. */
export function makeTable(words: TWord[], rules: Rules = NO_RULES): PageTable | null {
  if (!words.length) return null;
  const mh = median(words.map((w) => (runsUp(w) ? w.x1 - w.x0 : w.y1 - w.y0))) || 6;
  const pieces = ruledColumns(words, rules, mh) ? apart(words, rules, mh) : [words];
  if (pieces.length < 2) return oneTable(words, rules, mh);
  const got = pieces.map((p) => {
    const top = Math.min(...p.map((w) => w.y0)) - 2 * mh, bottom = Math.max(...p.map((w) => w.y1)) + 2 * mh;
    return oneTable(p, { v: rules.v.filter((l) => l.to > top && l.from < bottom), h: rules.h.filter((l) => l.at > top && l.at < bottom) }, mh);
  });
  const n = Math.max(...got.map((t) => t.rows[0]?.length ?? 0));
  const out: PageTable = { rows: [], merges: [], ruled: true, head: got[0].head, off: [], joined: 0, repeated: 0, tables: got.length };
  got.forEach((t, i) => {
    if (i) out.rows.push(new Array<string>(n).fill(''));
    const at = out.rows.length;
    out.rows.push(...t.rows.map((r) => [...r, ...new Array<string>(n - r.length).fill('')]));
    out.merges.push(...t.merges.map((m) => ({ r1: m.r1 + at, c1: m.c1, r2: m.r2 + at, c2: m.c2 })));
    out.off.push(...t.off.map((r) => r + at));
    out.joined += t.joined;
    out.repeated += t.repeated;
  });
  return out;
}

function oneTable(words: TWord[], rules: Rules, mh: number): PageTable {
  const v = ruledColumns(words, rules, mh);
  const got = v ? ruledRows(words, v, rules, mh) : gapRows(words, rules, mh);
  // columns with nothing of their own go (the margin outside the frame, the gap of a double line)
  const used = new Array<boolean>(got.cols).fill(false);
  for (const r of got.rows) for (const c of r.cells) if (c.t && c.c1 === c.c2) used[c.c1] = true;
  // (a cell over several keeps to those; over none of them, its first column stays)
  for (const r of got.rows) for (const c of r.cells) {
    c.from = c.c1;
    if (!c.t || c.c1 === c.c2) continue;
    while (c.c1 < c.c2 && !used[c.c1]) c.c1++;
    while (c.c2 > c.c1 && !used[c.c2]) c.c2--;
    used[c.c1] = true;
  }
  const to: number[] = [];
  let n = 0;
  for (let c = 0; c < got.cols; c++) { to[c] = n; if (used[c]) n++; }
  const last = (c: number) => (used[c] ? to[c] : to[c] - 1);
  const rows: string[][] = [], merges: Merge[] = [], off: number[] = [];
  got.rows.forEach((r, i) => {
    const line = new Array<string>(n).fill('');
    for (const c of r.cells) {
      if (!c.t) continue;
      const c1 = to[c.c1], c2 = Math.max(c1, last(c.c2));
      line[c1] = line[c1] ? line[c1] + ' ' + c.t : c.t;
      const down = r.down?.find((d) => d.c === c.from)?.rows ?? 0;
      if (c2 > c1 || down) merges.push({ r1: i, c1, r2: i + down, c2 });
    }
    rows.push(line);
    if (r.off) off.push(i);
  });
  // headings: the rows before the first one with numbers in two cells or more (a title and two or three lines)
  const first = rows.findIndex((r) => r.filter(hasDigit).length >= 2);
  let head = first < 0 ? Math.min(1, rows.length) : Math.min(first, 4);
  // (a group's name standing right over the first numbers, "GROUND FLOOR", is not a heading)
  while (first >= 0 && head > 1 && rows[head - 1][0] && rows[head - 1].filter(Boolean).length === 1) head--;
  // a title over the whole table is kept apart from the headings by an empty row: an import that joins a heading
  // to what stands right above it (the door schedule's) would else put the title before every heading
  const title = (i: number) => rows[i].filter(Boolean).length === 1 && merges.some((m) => m.r1 === i && m.r2 === i && m.c2 - m.c1 + 1 >= 0.6 * n);
  let t = 0;
  while (t < head && title(t)) t++;
  if (n > 2 && t && t < rows.length && !title(t)) {
    rows.splice(t, 0, new Array<string>(n).fill(''));
    for (const m of merges) if (m.r1 >= t) { m.r1++; m.r2++; }
    for (let i = 0; i < off.length; i++) if (off[i] >= t) off[i]++;
    head++;
  }
  // the headings written again further down (a schedule carried over): left out, and said
  const same = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const headed = Array.from({ length: n }, (_, c) => new Set(rows.slice(0, head).map((r) => same(r[c])).filter(Boolean)));
  // (also a heading written in one line that the top has in two: "DOOR NO." for "DOOR" over "NO.")
  headed.forEach((set, c) => set.add(same(rows.slice(0, head).filter((_, i) => !title(i)).map((r) => r[c]).join(' '))));
  let repeated = 0;
  for (let i = rows.length - 1; i >= head; i--) {
    const cells = rows[i].map((s, c) => [same(s), c] as const).filter(([s]) => s);
    if (cells.length < 3 || !cells.every(([s, c]) => headed[c].has(s))) continue;
    rows.splice(i, 1);
    repeated++;
    for (let k = merges.length - 1; k >= 0; k--) {
      const m = merges[k];
      if (m.r1 === i && m.r2 === i) merges.splice(k, 1);
      else { if (m.r1 > i) m.r1--; if (m.r2 >= i) m.r2--; }
    }
    for (let k = off.length - 1; k >= 0; k--) { if (off[k] === i) off.splice(k, 1); else if (off[k] > i) off[k]--; }
  }
  return { rows, merges, ruled: !!v, head, off, joined: got.joined, repeated, tables: 1 };
}

// ---------------------------------------------------------------- out: Excel, and a paste into Excel

/** (a cell Excel would read as a formula, but a plain number like -1,200) */
const formulaLike = (c: string) => /^\s*[=+\-@]/.test(c) && !/^\s*[-+]?\d[\d,]*(\.\d+)?%?\s*$/.test(c);

/** 1,234.50 -> a number; "007", "D01", "900 x 2100" stay text */
export function cellValue(s: string): number | string {
  const m = s.match(/^-?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/);
  if (!m) return s;
  const int = m[1].replace(/,/g, '');
  if ((int.length > 1 && int.startsWith('0')) || int.length > 15) return s;
  return Number(s.replace(/,/g, ''));
}
/** a cell as Excel gets it, saved or pasted: headings are words, also "2024" */
const outValue = (t: PageTable, r: number, c: number): number | string => (r < t.head ? t.rows[r][c] : cellValue(t.rows[r][c]));
function excelCell(s: string, v: number | string): XCell {
  if (typeof v !== 'number') return v;
  const d = s.split('.')[1]?.length ?? 0;
  const st: XStyle | undefined = d === 2 ? 'n2' : d === 3 ? 'n3' : d === 0 && s.includes(',') ? 'n0' : undefined;
  return st ? { v, s: st } : v;
}

const colLetters = (c: number) => { let s = ''; for (c++; c; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + ((c - 1) % 26)) + s; return s; };

export function tableSheet(t: PageTable): XSheet {
  const n = t.rows[0]?.length ?? 0;
  return {
    name: 'Table',
    rows: t.rows.map((r, i) => r.map((c, k): XCell => (i < t.head ? (c ? { v: c, s: 'h' } : null) : excelCell(c, outValue(t, i, k))))),
    widths: Array.from({ length: n }, (_, c) => Math.max(8, Math.min(50, 2 + Math.max(0, ...t.rows.map((r, i) => (t.merges.some((m) => m.r1 === i && m.c1 === c && m.c2 > c) ? 0 : r[c].length)))))),
    merges: t.merges.map((m) => colLetters(m.c1) + (m.r1 + 1) + ':' + colLetters(m.c2) + (m.r2 + 1)),
  };
}

const clean = (c: string) => c.replace(/[\t\r\n]+/g, ' ');
export const toTsv = (rows: string[][]) => rows.map((r) => r.map((c) => (formulaLike(c) ? "'" : '') + clean(c)).join('\t')).join('\r\n');
export function toHtml(t: PageTable): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const inside = (r: number, c: number) => t.merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
  return '<table>' + t.rows.map((row, r) => '<tr>' + row.map((c, i) => {
    const m = inside(r, i);
    if (m && (m.r1 !== r || m.c1 !== i)) return '';
    const span = m ? (m.c2 > m.c1 ? ` colspan="${m.c2 - m.c1 + 1}"` : '') + (m.r2 > m.r1 ? ` rowspan="${m.r2 - m.r1 + 1}"` : '') : '';
    // (Excel reads a paste as if typed: 1-2 would become a date, 2E05 a number)
    const text = c && typeof outValue(t, r, i) === 'string' ? ' style="mso-number-format:\'\\@\'"' : '';
    return `<td${span}${text}>${esc(c)}</td>`;
  }).join('') + '</tr>').join('') + '</table>';
}

/** rows by their number in Excel, in words: "rows 4, 9 and 12" */
export function rowList(rows: number[]): string {
  const n = rows.map((r) => String(r + 1));
  const shown = n.length > 8 ? [...n.slice(0, 7), `${n.length - 7} more`] : n;
  return (rows.length === 1 ? 'row ' : 'rows ') + (shown.length > 1 ? shown.slice(0, -1).join(', ') + ' and ' + shown[shown.length - 1] : shown[0] ?? '');
}
