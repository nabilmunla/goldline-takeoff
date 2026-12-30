// Door schedules from Excel (v0.15): find the header row, which column is the tag, the description,
// the location, the structural opening's width / height and the clear opening's width / height.
// Sizes in mm (a number over 20) or m; "900 x 2100" in one cell is a width and a height.
// (0.24.0, item 13: whether the sizes are in two columns or in one is read from the cells, not only the headings)
import { colName, type XWorkbook, type XSheet } from '../xlsx';
import type { DoorIn } from './ops';
import { plainCommas } from '../boqimport';
import { sheetsThatFit, type SheetRead } from './schedsheets';

export type DoorCol = 'tag' | 'desc' | 'loc' | 'sw' | 'sh' | 'cw' | 'ch' | 'ssz' | 'csz';
export const DOOR_COL_LABEL: Record<DoorCol, string> = {
  tag: 'Tag', desc: 'Description', loc: 'Location', sw: 'Structural width', sh: 'Structural height', cw: 'Clear width', ch: 'Clear height',
  ssz: 'Structural size (W × H)', csz: 'Clear size (W × H)',
};
export type DoorCols = Partial<Record<DoorCol, number>>;

/** where width and height are: two columns, or one ("900 x 2100") */
export type SizeMode = 'two' | 'one';
export interface DoorSheetPlan {
  sheet: string;
  /** the (last) header row, 1-based; data starts below it (0: the sheet has no headings) */
  header: number;
  /** column headings as read (1-based column -> text), for choosing a column by hand */
  heads: Map<number, string>;
  /** the columns of the guessed answer */
  cols: DoorCols;
  mode: SizeMode;
  /** every column guessed, of both kinds: the other answer takes its columns from here (doorColsFor) */
  all: DoorCols;
}

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** the heading of each column over one or two rows (merged cells over two columns spread to both) */
export function headsAt(sh: XSheet, r: number): Map<number, string> {
  const out = new Map<number, string>();
  const above = sh.rows.get(r - 1) ?? [];
  const row = sh.rows.get(r) ?? [];
  const mergedAbove = (c: number) => {
    for (const m of sh.merges) if (m.r1 <= r - 1 && m.r2 >= r - 1 && m.c1 <= c && m.c2 >= c) return norm(sh.rows.get(m.r1)?.[m.c1]?.v);
    return norm(above[c]?.v);
  };
  const mergedHere = (c: number) => {
    for (const m of sh.merges) if (m.r1 <= r && m.r2 >= r && m.c1 <= c && m.c2 >= c) return norm(sh.rows.get(m.r1)?.[m.c1]?.v);
    return norm(row[c]?.v);
  };
  let prevA = '', prevH = '';
  for (let c = 1; c <= Math.min(sh.maxCol, 60); c++) {
    let a = mergedAbove(c);
    const h = mergedHere(c);
    // a group heading over two columns written once, not merged ("Structural opening" over Width | Height):
    // the next column only (carried on, it prefixed every column after it)
    const own = a;
    if (!a && h && prevA && prevH) a = prevA;
    // (a group word the column's own heading already starts with is not said twice: "DOOR" over "DOOR NUMBER")
    const t = a && a !== h && !/^\d/.test(a) && !(h.toLowerCase() + ' ').startsWith(a.toLowerCase() + ' ') ? (a + ' ' + h).trim() : h;
    if (t) out.set(c, t);
    prevA = own; prevH = h;
  }
  return out;
}

/** the headings of one row on its own (the row above is a title, not a heading over these) */
export function headsOne(sh: XSheet, r: number): Map<number, string> {
  const out = new Map<number, string>();
  const row = sh.rows.get(r) ?? [];
  for (let c = 1; c <= Math.min(sh.maxCol, 60); c++) {
    let t = norm(row[c]?.v);
    if (!t) for (const m of sh.merges) if (m.r1 <= r && m.r2 >= r && m.c1 <= c && m.c2 >= c) { t = norm(sh.rows.get(m.r1)?.[m.c1]?.v); break; }
    if (t) out.set(c, t);
  }
  return out;
}

const TAG = /^(tag|mark|door ?(no\.?|nos?\.?|nr\.?|number|ref\.?|reference|id|code|tag|mark)|ref\.?|reference|code|no\.?|id|type ?mark|door)$/;
const W = /\b(width|wide|w)\b/;
const H = /\b(height|high|ht|h)\b/;
const CLEAR = /(clear|\bc\.? ?o\b|leaf|nett?|passage|door size|panel)/;
// ---- (0.24.0, A1) headings that say what a column is, and that it is no size. "Door Type | Qty | Width | Height" gave
// doors 0.9 wide and 4 m high: "Door Type" was no mark, so the sizes were taken by position, from the quantity on
/** a type: the mark of a schedule that has no other, when its cells are marks (doorTagCol) */
const TYPE = /^(door ?)?type ?(no\.?|nos?\.?|nr\.?|number|ref\.?|reference|id|code|tag|name)?$/;
/** a mark, or how many there are: its cells tell (doorTagCol) */
const BARE = /^(no\.?|door ?nos\.?)$/;
const COUNT = /\b(qty|qnty|qtty|quantity|quantities|nos|nr|nrs|pcs|pieces|count)\b|\b(no|nr|number)\.? ?(of|off)\b|\btotal\b|^(ea|each)$/;
const LEAVES = /^(door )?(leaf|leafs|leaves|panels?)$/;
/** other things a door has: neither its size nor a guess for one */
const PART = /vision|louv|glass|glazing|side ?light|fan ?light|transom|architrave/;
const NO_SIZE = /area|m²|m2|sqm|price|rate|amount|cost|thick|\bthk\b|weight|\bkg\b|rating|\bdb\b|\bmin\b|\bs\.? ?no\b|\bsr\b|serial/;
const LOC = /locat|room|space|zone|level|floor|from|area/, DESC = /desc|type|leaf|material|finish|fire|rating|remark/;
/** the heading and its last words (a title or a group's name may stand before them) */
const endsOf = (t: string) => { const w = t.split(' '); return [t, w.slice(-1).join(' '), w.slice(-2).join(' '), w.slice(-3).join(' ')]; };
const isTag = (t: string) => endsOf(t).some((x, i) => i !== 1 && TAG.test(x));
/** says how many there are (the doors are counted on the drawing) */
export function countHead(heading: string): boolean {
  const t = tidyHead(heading);
  return COUNT.test(t) && !isTag(t) && !W.test(t) && !H.test(t) && !/size|dimension/.test(t);
}
/** whole numbers up to 20 with no unit, as counts and row numbers are (a size of 1 or 2 is metres, and those have decimals) */
const smallWhole = (v: unknown) => /^\d{1,2}(\.0+)?$/.test(norm(v)) && Number(v) <= 20;
/** cells that read as marks: "D01", "FD-12A", "A", "Type 1", "101" - not "Single leaf, painted" */
const CODE = /^((type )?[a-z]{1,3}|(?=.*\d)[a-z0-9][a-z0-9._/-]{0,14}|(?=.*\d)[a-z]{1,8} [a-z0-9._/-]{1,8})$/i;

/** the column of the marks: by its heading; "Type" when nothing else is one, or when the "No." beside it is a count */
function doorTagCol(sh: XSheet, r: number, heads: Map<number, string>): number | undefined {
  let tag: number | undefined, bare = false, type: number | undefined;
  for (const [c, h] of heads) {
    const t = tidyHead(h), ends = endsOf(t);
    if (isTag(t)) { if (tag === undefined) { tag = c; bare = ends.some((x) => BARE.test(x)); } }
    else if (type === undefined && !/frame|glass|glaz|lock|handle|fire|finish|wall/.test(t) && ends.some((x) => TYPE.test(x))) type = c;
  }
  if (type === undefined || (tag !== undefined && !bare)) return tag;
  const cells = (c: number) => dataRows(sh, r, c, 60).map((row) => norm(row[c]?.v));
  const marks = cells(type);
  if (!marks.length || marks.filter((v) => CODE.test(v)).length * 2 <= marks.length) return tag;
  if (tag === undefined) return type;
  // ("No." 4, 2, 3 or 1, 1, 2 beside a type is how many; 1, 2, 3 before it numbers the doors)
  const nos = cells(tag);
  const count = nos.length > 0 && nos.every(smallWhole) && (tag > type || nos.some((v, i) => i > 0 && Number(v) <= Number(nos[i - 1])));
  return count ? type : tag;
}

/** the column that says how many of each door there are, which the import does not use (not one of the `used` columns) */
export function countColumn(wb: XWorkbook, sheet: string, header: number, used: readonly (number | undefined)[]): { letter: string; head: string } | null {
  const own = headsOne(wb.sheet(sheet), header);
  for (const [c, head] of own) if (!used.includes(c) && countHead(head) && !/leaf|leaves|panel/i.test(head)) return { letter: colName(c), head };
  return null;
}

// ---------------------------------------------------------------- what a column holds (0.24.0, item 13)
export type ColKind = 'empty' | 'num' | 'pair' | 'round' | 'text';
export interface ColStat {
  kind: ColKind;
  /** the middle one of its single numbers, in metres (0: none) */
  med: number;
  /** the middle one of the shorter side of its pairs, in metres (0: none) */
  short: number;
  /** how many of its cells are single numbers */
  nums?: number;
  /** most of them are small whole numbers without a unit: counts, not sizes */
  counts?: boolean;
}

/** a column's round size: "Ø500", "500 dia", "500Ø", and "D500" when that is the whole cell (A4-2) */
export function roundOf(v: unknown): number | null {
  const t = plainCommas(String(v ?? '').toLowerCase()).trim();
  // ("D01" is a door's tag, "300 x D600" a width and a depth)
  const d = /^d\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?$/.exec(t);
  if (d && (d[2] || (Number(d[1]) >= 100 && !/^d\s*0/.test(t)))) return sizeOf(d[1] + (d[2] ?? ''));
  const m = t.match(/(?:[ø⌀φ]|dia\.?|diameter)\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?|(\d+(?:\.\d+)?)\s*(mm|cm|m)?\s*(?:[ø⌀φ]|dia\b|diameter|circ)/);
  if (!m) return null;
  return sizeOf(m[1] ? m[1] + (m[2] ?? '') : m[3] + (m[4] ?? ''));
}

/** "250 THK", "300mm thick" -> the number as written */
export const noThk = (v: unknown) => (typeof v === 'string' ? v.replace(/\s*(thk|thick(ness)?)\.?\s*$/i, '').trim() : v);

export function cellStat(v: unknown, unit: Unit = ''): { kind: ColKind; m: number } {
  if (typeof v === 'number') return v > 0 ? { kind: 'num', m: inUnitOf(v, unit) ?? sizeOf(v)! } : { kind: 'empty', m: 0 };
  const s = norm(v);
  if (/^(-+|–+|—+|n\/?a|nil|tbc|tba)?$/i.test(s)) return { kind: 'empty', m: 0 };
  const r = roundOf(s);
  if (r) return { kind: 'round', m: r };
  const n = sizeOf(noThk(s));
  if (n) return { kind: 'num', m: inUnitOf(noThk(s), unit) ?? n };
  const p = pairOf(s, unit);
  if (p && Math.min(...p) >= 0.05 && Math.max(...p) <= 100) return { kind: 'pair', m: Math.min(...p) };
  return { kind: 'text', m: 0 };
}

/** the rows of a schedule's table: below the headings, with a mark where its column is known, and more than one
 *  cell filled (a "GROUND FLOOR" line inside the table is not a row) */
function dataRows(sh: XSheet, header: number, tagCol?: number, max = 200, only?: ReadonlySet<number>): { v: unknown }[][] {
  const out: { v: unknown }[][] = [];
  for (let r = header + 1; r <= sh.maxRow && out.length < max; r++) {
    if (sh.hiddenRows.has(r) || (only && !only.has(r))) continue;
    const row = sh.rows.get(r);
    if (!row || (tagCol !== undefined && !norm(row[tagCol]?.v))) continue;
    let n = 0;
    for (const c of row) if (c && norm(c.v) && ++n > 1) break;
    if (n > 1) out.push(row);
  }
  return out;
}

const middle = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);

/** what each column's cells are: most of them sizes, pairs of sizes, round ones, or words */
export function colStats(sh: XSheet, header: number, tagCol?: number): Map<number, ColStat> {
  const rows = dataRows(sh, header, tagCol);
  const out = new Map<number, ColStat>();
  // (0.24.0, A6: in the unit of the heading; a heading written once over two columns, "Size (cm)", is over both)
  const heads = rows.length ? headsAt(sh, header) : new Map<number, string>();
  let unit: Unit = '';
  for (let c = 1; c <= Math.min(sh.maxCol, 60); c++) {
    if (heads.has(c)) unit = unitOfHeading(heads.get(c)!);
    const nums: number[] = [], pairs: number[] = [];
    let round = 0, text = 0, small = 0;
    for (const row of rows) {
      const x = cellStat(row[c]?.v, unit);
      if (x.kind === 'num') { nums.push(x.m); if (smallWhole(row[c]?.v)) small++; }
      else if (x.kind === 'pair') pairs.push(x.m);
      else if (x.kind === 'round') round++;
      else if (x.kind === 'text') text++;
    }
    const all = nums.length + pairs.length + round + text;
    const most = (n: number) => n * 2 > all;
    const kind: ColKind = !all ? 'empty' : most(round) ? 'round' : pairs.length && most(pairs.length + round) ? 'pair'
      : nums.length && most(nums.length + round) ? 'num' : 'text';
    out.set(c, { kind, med: middle(nums), short: middle(pairs), nums: nums.length, counts: !unit && small * 2 > nums.length });
  }
  return out;
}

export interface SheetColumn { c: number; letter: string; head: string; samples: string[] }
/** the columns of a sheet for choosing one by hand: its letter, heading and first three values (`only`: of these rows) */
export function columnsOf(wb: XWorkbook, sheet: string, header: number, tagCol?: number, only?: ReadonlySet<number>): SheetColumn[] {
  const sh = wb.sheet(sheet);
  // shown by the column's own words ("STRUCTURAL WIDTH"), not behind a title row's; a bare or repeated one
  // ("Width" under "Structural opening") keeps the group over it
  const heads = headsAt(sh, header), own = headsOne(sh, header);
  const times = new Map<string, number>();
  for (const t of own.values()) times.set(t.toLowerCase(), (times.get(t.toLowerCase()) ?? 0) + 1);
  const shown = (c: number) => {
    const t = own.get(c);
    return t && times.get(t.toLowerCase()) === 1 && !/^(w|h|d|l|width|height|depth|length|size|wide|high|no\.?|number|mark|ref\.?)( ?\(.*\))?$/i.test(t) ? t : heads.get(c) ?? '';
  };
  let rows = dataRows(sh, header, tagCol, 60, only);
  if (!rows.length) rows = dataRows(sh, header, undefined, 60, only);
  const out: SheetColumn[] = [];
  for (let c = 1; c <= Math.min(sh.maxCol, 60); c++) {
    const samples: string[] = [];
    for (const row of rows) {
      const v = norm(row[c]?.v);
      if (v) samples.push(v.length > 30 ? v.slice(0, 29) + '…' : v);
      if (samples.length === 3) break;
    }
    const head = shown(c);
    if (head || samples.length) out.push({ c, letter: colName(c), head, samples });
  }
  return out;
}

/** a mark as schedules write them: D01, FD-12, B1, SW3a */
const MARKV = /^[a-z]{1,4}[-_. ]?\d{1,4}[a-z]?$/i;
/** a sheet with no headings the app knows: the column where marks start, and the row above the first of them */
export function markColumn(sh: XSheet): { header: number; tag: number } | null {
  for (let r = 1; r <= Math.min(sh.maxRow, HEAD_ROWS); r++) {
    const row = sh.rows.get(r);
    if (!row) continue;
    for (let c = 1; c <= Math.min(sh.maxCol, 60); c++) {
      if (!MARKV.test(norm(row[c]?.v))) continue;
      const seen = new Set<string>();
      for (let rr = r; rr <= Math.min(sh.maxRow, r + 60); rr++) { const v = norm(sh.rows.get(rr)?.[c]?.v); if (MARKV.test(v)) seen.add(v.toLowerCase()); }
      if (seen.size > 1) return { header: r - 1, tag: c };
    }
  }
  return null;
}

/** the rows that may hold the headings of marks found by their cells: the one above them, or some rows up over a group's
 *  name ("GROUND FLOOR") */
export function* headsAbove(sh: XSheet, below: number): Generator<[number, Map<number, string>]> {
  for (let r = below; r >= Math.max(1, below - 5); r--) {
    const one = headsOne(sh, r);
    if (one.size > 1) yield* [[r, headsAt(sh, r)], [r, one]] as [number, Map<number, string>][];
  }
}

/** two neighbouring columns of single numbers as width and height: the height is the larger one from 1.8 m
 *  (else the second) */
function widthHeight(c: number, stats: Map<number, ColStat>): [number, number] {
  const a = stats.get(c)!.med, b = stats.get(c + 1)!.med;
  return a > b && a >= 1.8 ? [c + 1, c] : [c, c + 1];
}

const tidyHead = (t: string) => t.toLowerCase().replace(/[()[\]:]/g, ' ').replace(/\s+/g, ' ').trim();

const SIZE_COLS = ['sw', 'sh', 'cw', 'ch', 'ssz', 'csz'] as const;
const hasSizes = (c: DoorCols) => SIZE_COLS.some((k) => c[k] !== undefined);

/** which column is what, from the headings and what the cells under them hold (cells: where no heading names a
 *  size, sizes are looked for in the cells). `tag`: the marks' column (doorTagCol) */
function guessDoorCols(heads: Map<number, string>, stats: Map<number, ColStat>, tag: number, cells = true): DoorCols {
  const cols: DoorCols = { tag };
  const set = (k: DoorCol, c: number) => { if (cols[k] === undefined) cols[k] = c; };
  const kind = (c: number) => stats.get(c)?.kind ?? 'empty';
  // headed as a size but holding single numbers: "Size" over two columns, width and height
  const group: { c: number; clear: boolean }[] = [];
  /** headed as the opening's width or height and mostly words, with some sizes in it (below) */
  const mixed: ['sw' | 'sh', number][] = [];
  /** the frame's sizes: the opening's when nothing else is */
  const frames: ['sw' | 'sh' | 'ssz', number][] = [];
  /** columns their heading names as something else: never a size by where they stand */
  const not = new Set<number>([tag]);
  for (const [c, t0] of heads) {
    if (c === tag) continue;
    const t = tidyHead(t0);
    const k = kind(c);
    if (isTag(t) || countHead(t0) || (LEAVES.test(t) && stats.get(c)?.counts)) { not.add(c); continue; }
    const part = PART.test(t);
    if (part || NO_SIZE.test(t) || LOC.test(t) || DESC.test(t)) not.add(c);
    const isW = !part && W.test(t), isH = !part && H.test(t);
    const put = (key: 'sw' | 'sh' | 'ssz' | 'cw' | 'ch' | 'csz') => {
      if (/frame/.test(t) && (key === 'sw' || key === 'sh' || key === 'ssz')) frames.push([key, c]); else set(key, c);
    };
    // structural unless it says clear / leaf (one pair of sizes with nothing said = the structural opening)
    const clear = CLEAR.test(t);
    // a size column: "Size", "Dimensions", "W x H", "Size (W x H)" - not "Width" / "Height" alone
    const sizeHead = !part && /size|dimension|\bw ?[x×] ?h\b/.test(t) && !(isW !== isH && !/[x×]/.test(t));
    // "Clear opening" / "Structural opening" / "S.O." with no width or height in the heading: may be both in one cell
    const looseHead = !part && !isW && !isH && /opening|\bs\.? ?o\b|\bc\.? ?o\b|frame/.test(t);
    // a frame's own profile (100 x 50) is not the door
    const profile = k === 'pair' && stats.get(c)!.short < 0.3 && (looseHead || /frame/.test(t));
    if (sizeHead || looseHead) {
      if ((k === 'pair' && !profile) || (k === 'empty' && sizeHead)) { put(clear ? 'csz' : 'ssz'); continue; }
      if (k === 'num') { group.push({ c, clear }); continue; }
      // words ("Frame finish"): a description or a location, never a size
    } else if (isW || isH) {
      if (k === 'pair') { put(clear ? 'csz' : 'ssz'); continue; }
      if (k !== 'text' && isW !== isH) { put(isW ? (clear ? 'cw' : 'sw') : clear ? 'ch' : 'sh'); continue; }
      if (isW !== isH && !clear && stats.get(c)?.nums) mixed.push([isW ? 'sw' : 'sh', c]);
    }
    if (LOC.test(t)) { set('loc', c); continue; }
    if (DESC.test(t)) { set('desc', c); continue; }
  }
  const framed = cols.sw === undefined && cols.sh === undefined && cols.ssz === undefined && !group.some((g) => !g.clear);
  if (framed) for (const [key, c] of frames) set(key, c);
  for (const { c, clear } of group) {
    const [w, h, sz] = clear ? (['cw', 'ch', 'csz'] as const) : (['sw', 'sh', 'ssz'] as const);
    if (cols[w] !== undefined || cols[h] !== undefined || cols[sz] !== undefined) continue;
    // the neighbour: under the same heading, or under none
    if (kind(c + 1) !== 'num' || (heads.has(c + 1) && !group.some((g) => g.c === c + 1 && g.clear === clear))) continue;
    [cols[w], cols[h]] = widthHeight(c, stats);
  }
  // (0.24.0 a table converted from PDF, most of its rows a column further on: "STRUCTURAL WIDTH" over METAL, 1200 ... The
  // heading names it all the same; the rows it doesn't fit are not read, and named: doorSheet)
  if (cols.ssz === undefined && (mixed.length === 2 || cols.sw !== undefined || cols.sh !== undefined)) for (const [k, c] of mixed) set(k, c);
  if (cells && !hasSizes(cols)) sizesFromCells(cols, stats, not);
  return cols;
}

/** headings that say nothing about sizes (or none at all): a column of pairs, or two neighbouring columns of
 *  numbers as wide and as high as doors are. Never one its heading names as something else (`not`), or one of counts */
function sizesFromCells(cols: DoorCols, stats: Map<number, ColStat>, not: ReadonlySet<number>) {
  const free = (c: number) => !not.has(c) && !stats.get(c)?.counts;
  for (const [c, s] of stats) if (free(c) && s.kind === 'pair' && s.short >= 0.3) { cols.ssz = c; return; }
  const door = (c: number) => { const s = stats.get(c); return !!s && free(c) && s.kind === 'num' && s.med >= 0.4 && s.med <= 6; };
  for (const c of stats.keys()) {
    if (!door(c) || !door(c + 1) || Math.max(stats.get(c)!.med, stats.get(c + 1)!.med) < 1.8) continue;
    [cols.sw, cols.sh] = widthHeight(c, stats);
    return;
  }
}

/** two columns when both are there; else one column when there is one */
export function doorModeOf(all: DoorCols): SizeMode {
  if (all.sw !== undefined && all.sh !== undefined) return 'two';
  if (all.ssz !== undefined) return 'one';
  if (all.sw !== undefined || all.sh !== undefined) return 'two';
  if (all.cw !== undefined && all.ch !== undefined) return 'two';
  return all.csz !== undefined ? 'one' : 'two';
}

/** the columns one answer uses (the clear opening in its own form if it has no other) */
export function doorColsFor(mode: SizeMode, all: DoorCols): DoorCols {
  const out: DoorCols = {};
  const take = (...ks: DoorCol[]) => { for (const k of ks) if (all[k] !== undefined) out[k] = all[k]; };
  take('tag', 'desc', 'loc');
  if (mode === 'two') take('sw', 'sh'); else take('ssz');
  const two = all.cw !== undefined || all.ch !== undefined;
  if (two && (mode === 'two' || all.csz === undefined)) take('cw', 'ch'); else take('csz');
  return out;
}

/** how far down a sheet the headings are looked for: a drawing sheet converted whole has its title block and notes
 *  above the table (row 49 on a real one) */
export const HEAD_ROWS = 300;
/** a row of the table and not its headings: it holds a size itself in a column taken as a size. (A door's own row
 *  reads as headings when a cell of it says "NO" - its vision panel - and the sizes are found in the cells below) */
export const holdsSizes = (row: { v: unknown }[] | undefined, cols: (number | undefined)[]) =>
  !!row && cols.some((c) => c !== undefined && ['num', 'pair', 'round'].includes(cellStat(row[c]?.v).kind));

/** the row of a sheet that looks most like a door schedule's header; `byCells`: no headings the app knows, the marks and sizes are found in the cells */
function readDoorSheet(wb: XWorkbook, name: string, byCells: boolean): SheetRead<DoorSheetPlan> | null {
  const sh = wb.sheet(name);
  let best: SheetRead<DoorSheetPlan> | null = null;
  const weigh = (r: number, heads: Map<number, string>, all: DoorCols, level: number, named = false) => {
    const sizes = SIZE_COLS.filter((k) => all[k] !== undefined).length;
    if (all.tag === undefined || !sizes) return;
    if (holdsSizes(sh.rows.get(r), SIZE_COLS.map((k) => all[k]))) return;
    const mode = doorModeOf(all), cols = doorColsFor(mode, all);
    // rows below with a tag and a size (and, once there are any, the ones off their headings: they are the table's too)
    let data = 0, off = 0;
    for (let rr = r + 1; rr <= Math.min(sh.maxRow, r + 60); rr++) {
      const row = sh.rows.get(rr);
      const d = row && norm(row[all.tag]?.v) ? doorFromRow(row, cols) : null;
      if (isDoor(d)) data++; else if (d) off++;
    }
    // (headings that name the sizes, over rows a column off them: the ones that fit may start further down)
    for (let rr = r + 61; named && !data && rr <= sh.maxRow; rr++) { const row = sh.rows.get(rr); if (row && isDoor(doorFromRow(row, cols))) data++; }
    if (!data) return;
    data += off;
    // (headings that name the sizes come before any guess from the cells: a door's own row has as many doors below it)
    const score = (named ? 10000 : 0) + data * 10 + sizes * 3 + (all.desc !== undefined ? 2 : 0) + (all.loc !== undefined ? 1 : 0);
    // (of two rows that read the same, the lower: a sheet's "Width | Height" row under "Structural opening")
    const b = best as SheetRead<DoorSheetPlan> | null;
    if (!b || score > b.score || (score === b.score && r > b.plan.header)) best = { score, level, plan: { sheet: name, header: r, heads, cols, mode, all } };
  };
  if (!byCells) {
    for (let r = 1; r <= Math.min(sh.maxRow, HEAD_ROWS); r++) {
      const seen = new Map<number | undefined, Map<number, ColStat>>();
      // read over two rows ("Structural opening" over Width | Height) and as one row: a title right above
      // the headings ("DOOR SCHEDULE", merged across or not) made every heading "DOOR SCHEDULE Door No."
      // and nothing was found - the better reading wins
      for (const heads of [headsAt(sh, r), headsOne(sh, r)]) {
        if (heads.size < 2) continue;
        // the tag's column first: what the other columns hold is read on the rows that have one
        const tag = doorTagCol(sh, r, heads);
        if (tag === undefined) continue;
        let stats = seen.get(tag);
        if (!stats) seen.set(tag, stats = colStats(sh, r, tag));
        const all = guessDoorCols(heads, stats, tag, false);
        weigh(r, heads, hasSizes(all) ? all : guessDoorCols(heads, stats, tag), 2, hasSizes(all));
      }
    }
    return best;
  }
  const m = markColumn(sh);
  if (!m) return null;
  // (the marks' own heading is not known, the others may be: "Component | Nos | Width | Height", a group's name below)
  const stats = colStats(sh, m.header, m.tag);
  for (const [r, heads] of headsAbove(sh, m.header)) {
    const all = guessDoorCols(heads, stats, m.tag, false);
    if (hasSizes(all)) weigh(r, heads, all, 1, true);
  }
  if (best) return best;
  const heads = headsAt(sh, m.header);
  const all = guessDoorCols(heads, stats, m.tag);
  if (all.desc === undefined) for (const [c, s] of stats) if (c !== m.tag && c !== all.loc && s.kind === 'text') { all.desc = c; break; }
  weigh(m.header, heads, all, 0);
  return best;
}

/** the sheets that can be read as a door schedule, the one that fits best first (fit -1: it says it is another's) */
export const doorSheetsIn = (wb: XWorkbook): { plan: DoorSheetPlan; fit: number }[] =>
  sheetsThatFit(wb, 'door', (name, byCells) => readDoorSheet(wb, name, byCells), ({ all }) => [all.tag, ...SIZE_COLS.map((k) => all[k])]);
export const analyseDoorSchedule = (wb: XWorkbook): DoorSheetPlan | null => doorSheetsIn(wb)[0]?.plan ?? null;

/** a sheet chosen by hand: its own headings row and columns */
export function startDoorsAt(wb: XWorkbook, sheet: string): { header: number; all: DoorCols; mode: SizeMode } {
  const { header, all, mode } = (readDoorSheet(wb, sheet, false) ?? readDoorSheet(wb, sheet, true))?.plan ?? { header: 1, ...guessDoorsAt(wb, sheet, 1) };
  return { header, all, mode };
}

export type Unit = 'mm' | 'cm' | 'm' | '';
/** a door is between these, wide and high: outside them a size is named in the import (0.24.0, A6), and the unit a heading
 *  gives is doubted */
const doorSize = (m: number) => m >= 0.3 - 1e-9 && m <= 6 + 1e-9;
export const oddSize = (d: Pick<DoorIn, 'sw' | 'sh' | 'cw' | 'ch'>): boolean => [d.sw, d.sh, d.cw, d.ch].some((x) => !!x && !doorSize(x));
const plainNum = (v: unknown) => (typeof v === 'number' ? v : /^\s*\d+(\.\d+)?\s*$/.test(String(v ?? '')) ? Number(v) : NaN);
/** a plain number in the unit of its heading; null: not a plain number, no unit, or one that can't be right for it (2100
 *  under "(m)", 0.9 under "(mm)" or "(cm)") */
export function inUnitOf(v: unknown, unit: Unit): number | null {
  const n = plainNum(v);
  return !unit || !(n > 0) || (unit === 'm' && n > 20) || (unit === 'mm' && n <= 20) || (unit === 'cm' && n <= 10) ? null : sizeOf(n + unit);
}
/** a size's other half has a unit in its heading and this one has none ("Size (cm)" over two columns, "Width (cm) | Height"):
 *  in that unit too, unless only the plain reading gives a size there is */
export function inLentUnit(v: unknown, unit: Unit, fits: (m: number) => boolean = doorSize): number | null {
  const lent = inUnitOf(v, unit), plain = sizeOf(v);
  return lent && (fits(lent) || !plain || !fits(plain)) ? lent : plain;
}

/** a length in metres from a cell: mm when over 20 ("900", 900), else m ("0.9"); text with units too */
export function sizeOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v > 0 ? (v > 20 ? v / 1000 : v) : null;
  const t = plainCommas(String(v).toLowerCase()).trim();
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!(n > 0)) return null;
  if (m[2] === 'mm') return n / 1000;
  if (m[2] === 'cm') return n / 100;
  if (m[2] === 'm') return n;
  return n > 20 ? n / 1000 : n;
}
/**
 * "900 x 2100", "0.9×2.1m", "900W x 2100H", "W900 x H2100", "900(W) x 2100(H)", "90 x 210 cm";
 * "900 x 2100 x 45" (a leaf's thickness after it); "2 x 900 x 2100" a double door: 2 leaves of 900
 * (read as 2 m wide x 0.9 m high before - deducted and lintelled at that size)
 * `unit`: the heading's, for the numbers written without one (0.24.0, A7: "90 x 210" under "Size (cm)" was 0.09 x 0.21),
 * unless only the plain reading gives a size there is (`fits`): "900 x 2100" under it is mm all the same
 */
export function pairOf(v: unknown, unit: Unit = '', fits: (m: number) => boolean = doorSize): [number, number] | null {
  const plain = pairIn(v, '');
  const p = unit && plain ? pairIn(v, unit) : null;
  return p && (p.every(fits) || !plain!.every(fits)) ? p : plain;
}
/** the cell says itself which is which: "2100H x 900W", "H2100 x W900" (true), "900W x 2100H" (false); null: it doesn't */
export function heightFirst(v: unknown): boolean | null {
  const m = String(v ?? '').toLowerCase().match(/^(.*?\d[^x×*\/]*)[x×*\/](.*\d.*)$/);
  if (!m) return null;
  const says = (t: string) => { const h = /(?:^|[^a-z])h(?:t|eight)?(?![a-z])/.test(t), w = /(?:^|[^a-z])w(?:idth)?(?![a-z])/.test(t); return h === w ? '' : h ? 'h' : 'w'; };
  const one = says(m[1]), two = says(m[2]);
  return one === two ? null : one === 'h' || (!one && two === 'w');
}
function pairIn(v: unknown, lent: Unit): [number, number] | null {
  const t = plainCommas(String(v ?? '').toLowerCase());
  // numbers joined by x / × / * / "/", each with what is written around it (W, H, mm, brackets)
  const m = t.match(/(\d+(?:\.\d+)?)\s*(mm|cm|m)?[\s()wh]*[x×*\/][\s()wh]*(\d+(?:\.\d+)?)\s*(mm|cm|m)?(?:[\s()wh]*[x×*][\s()wh]*(\d+(?:\.\d+)?)\s*(mm|cm|m)?)?/);
  if (!m) return null;
  const nums: [string, string | undefined][] = [[m[1], m[2]], [m[3], m[4]], ...(m[5] ? [[m[5], m[6]] as [string, string | undefined]] : [])];
  // centimetres written once after the last number are for all of them ("90 x 210 cm": unwritten, 90
  // reads as mm); mm and m need not be (a number over 20 is mm anyway; "900 x 2.1 m" is 900 mm)
  const unit = nums[nums.length - 1][1] === 'cm' && nums.every((x, i) => i === nums.length - 1 || !x[1]) ? 'cm' : lent;
  const sz = (x: [string, string | undefined]) => sizeOf(x[0] + (x[1] ?? unit));
  if (nums.length === 3 && /^[1-4]$/.test(nums[0][0])) {
    const leaf = sz(nums[1]), h = sz(nums[2]);
    return leaf && h ? [Math.round(Number(nums[0][0]) * leaf * 1e6) / 1e6, h] : null;
  }
  const a = sz(nums[0]), b = sz(nums[1]);
  return a && b ? [a, b] : null;
}

/** the unit a column's heading names: "Width (cm)", "Height in m", "W [mm]" (none: mm when over 20, else m) */
export function unitOfHeading(h: string): Unit {
  const t = h.toLowerCase();
  if (/\bmm\b/.test(t)) return 'mm';
  if (/\bcm\b/.test(t)) return 'cm';
  if (/[(\[]\s*m\s*[)\]]|\bin m\b|\bm$/.test(t)) return 'm';
  return '';
}

const isDoor = (d: DoorIn | 'off' | 'two' | null): d is DoorIn => !!d && typeof d === 'object';
/** "1900 1900": two rows of the table run into one */
const TWO_ROWS = /^\d[\d.,]*(\s+\d[\d.,]*)+$/;
/** a size and nothing else: "900 x 2100", "900W x 2100H mm" */
const BARE_PAIR = /^\d[\d.,]*\s*(mm|cm|m)?\s*[wh]?\s*[x×*]\s*\d[\d.,]*\s*(mm|cm|m)?\s*[wh]?\s*(mm|cm|m)?$/i;
/** the sizes' cells of a row that does not line up with the headings (a table converted from PDF): words under one of the
 *  two and a number under the other ("METAL | 1200 | 1800" under Width | Height is not a door 1.2 m high). Such a row is
 *  not read, and is named (doorSheet) */
function offSizes(a: unknown, b: unknown): boolean {
  const x = cellStat(a).kind, y = cellStat(b).kind;
  return (x === 'text' && y === 'num') || (x === 'num' && y === 'text');
}
/** a row of the table (a mark, or at least four cells filled) */
export const isTableRow = (row: { v: unknown }[], tagCol: number | undefined) => (tagCol !== undefined && !!norm(row[tagCol]?.v)) || row.filter((c) => c && norm(c.v)).length > 3;
function offHeadings(row: { v: unknown }[], cols: DoorCols): 'off' | 'two' | null {
  if (!isTableRow(row, cols.tag)) return null;
  for (const [w, h] of [['sw', 'sh'], ['cw', 'ch']] as const) {
    if (cols[w] === undefined || cols[h] === undefined) continue;
    const a = row[cols[w]!]?.v, b = row[cols[h]!]?.v;
    if (offSizes(a, b)) return 'off';
    if (TWO_ROWS.test(norm(a)) && TWO_ROWS.test(norm(b))) return 'two';
  }
  // (a cell missing before the sizes: each stands a column to the left, the first under the description and the last empty -
  // the clear opening was read as the structural one)
  const words = cols.desc !== undefined ? norm(row[cols.desc]?.v) : '';
  const st = (k: DoorCol) => cellStat(row[cols[k]!]?.v).kind;
  if (cols.sw !== undefined && cols.cw !== undefined && cols.ch !== undefined && st('ch') === 'empty' && st('cw') === 'num' && plainNum(words) > 20 && doorSize(plainNum(words) / 1000)) return 'off';
  if (cols.sw === undefined && cols.ssz !== undefined && cols.csz !== undefined && st('csz') === 'empty' && st('ssz') === 'pair' && BARE_PAIR.test(words)) return 'off';
  // (both sizes in one cell: something else there, and the sizes a column or two away)
  const c = cols.ssz ?? cols.csz;
  return c !== undefined && cols.sw === undefined && !['pair', 'empty'].includes(cellStat(row[c]?.v).kind)
    && [c - 2, c - 1, c + 1, c + 2].some((x) => x !== cols.ssz && x !== cols.csz && cellStat(row[x]?.v).kind === 'pair') ? 'off' : null;
}

/** `lent`: for a column whose heading names no unit, the one of the other half of its size; `hw`: "Size (H x W)" */
interface RowRead { units: Partial<Record<DoorCol, Unit>>; lent: Partial<Record<DoorCol, Unit>>; hw: { ssz: boolean; csz: boolean } }
function doorFromRow(row: { v: unknown }[], cols: DoorCols, { units, lent, hw }: RowRead = { units: {}, lent: {}, hw: { ssz: false, csz: false } }): DoorIn | 'off' | 'two' | null {
  const cell = (k: DoorCol) => (cols[k] !== undefined ? row[cols[k]!]?.v : undefined);
  // (first: a row that is off its headings may have nothing under the tag's)
  const amiss = offHeadings(row, cols);
  if (amiss) return amiss;
  const tag = norm(cell('tag'));
  if (!tag || tag.length > 40) return null;
  const r: DoorIn = { tag };
  if (cols.desc !== undefined) r.desc = norm(cell('desc'));
  // v0.16.2 a number is never a location (an "Area" column of m² taken for the location gave locations like 19.294249999999998)
  if (cols.loc !== undefined && typeof cell('loc') !== 'number' && !/^[-+]?\d+(\.\d+)?$/.test(norm(cell('loc')))) r.loc = norm(cell('loc'));
  // a plain number in a column whose heading names its unit: in that unit ("Width (cm)": 90 = 0.9 m - read
  // as mm it was a 0.09 m door); a cell that writes its own unit keeps it
  // (a heading that can't be right for the number - 2100 under "(m)", 0.9 under "(mm)" - is ignored)
  const num = plainNum;
  // "(cm)" too (BH-042): 0.9 (a 9 mm door) or 2100 (21 m) can't be centimetres. And one row's sizes are in
  // one unit: mm typed under "(cm)" headings (900 | 2100) - the 2100 shows it, so the 900 is not a 9 m door
  const sizes = ['sw', 'sh', 'cw', 'ch'] as const;
  // (a height over 600 under "(cm)" - a 6 m door - is mm too: 1000 x 2000 mm became a 10 x 20 m opening -
  // 0.23.2, DeepSeek #16)
  const mmRow = sizes.some((k) => units[k] === 'cm' && cols[k] !== undefined && (num(cell(k)) > 2000 || ((k === 'sh' || k === 'ch') && num(cell(k)) > 600)));
  const inUnit = (k: DoorCol, v: unknown) => {
    const u = units[k], n = num(v);
    if (!u || !Number.isFinite(n) || (u === 'm' && n > 20) || (u === 'mm' && n <= 20) || (u === 'cm' && (mmRow || n <= 20))) return sizeOf(v);
    return sizeOf(String(n) + u);
  };
  for (const k of sizes) if (cols[k] !== undefined) r[k] = !units[k] && lent[k] ? inLentUnit(cell(k), lent[k]!) : inUnit(k, cell(k));
  // (900 under "Width (cm)" beside a height of 2100 with no unit: mm, both of them)
  for (const [w, h] of [['sw', 'sh'], ['cw', 'ch']] as const) {
    if ((!lent[w] && !lent[h]) || !r[w] || !r[h] || (doorSize(r[w]!) && doorSize(r[h]!))) continue;
    const a = sizeOf(cell(w)), b = sizeOf(cell(h));
    if (a && b && doorSize(a) && doorSize(b)) { r[w] = a; r[h] = b; }
  }
  const both = (k: 'ssz' | 'csz') => { const p = pairOf(cell(k), units[k]); return p && (heightFirst(cell(k)) ?? hw[k]) ? [p[1], p[0]] : p; };
  if (cols.ssz !== undefined) { const p = both('ssz'); if (p) { if (r.sw == null) r.sw = p[0]; if (r.sh == null) r.sh = p[1]; } }
  if (cols.csz !== undefined) { const p = both('csz'); if (p) { if (r.cw == null) r.cw = p[0]; if (r.ch == null) r.ch = p[1]; } }
  // a heading row inside the table ("GROUND FLOOR"): a tag and nothing else
  if (![r.sw, r.sh, r.cw, r.ch].some((x) => x) && !r.desc) return null;
  return r;
}

/** the columns of a sheet and headings row chosen by hand: the same guess, there */
export function guessDoorsAt(wb: XWorkbook, sheet: string, header: number): { all: DoorCols; mode: SizeMode } {
  const sh = wb.sheet(sheet);
  let all: DoorCols = {};
  for (const heads of [headsAt(sh, header), headsOne(sh, header)]) {
    const tag = doorTagCol(sh, header, heads) ?? markColumn(sh)?.tag;
    // (no mark's column at all: the sizes all the same, the mark is chosen by hand)
    const { tag: _, ...rest } = guessDoorCols(heads, colStats(sh, header, tag), tag ?? 0);
    const next: DoorCols = tag === undefined ? rest : { tag, ...rest };
    if (Object.keys(next).length > Object.keys(all).length) all = next;
  }
  return { all, mode: doorModeOf(all) };
}

/** how many rows of the table have a mark: what was not read of them had no size */
export function markRows(wb: XWorkbook, sheet: string, header: number, markCol: number): number {
  return dataRows(wb.sheet(sheet), header, markCol, 100000).filter((row) => /[a-z]/i.test(norm(row[markCol]?.v))).length;
}

/** the doors of a schedule sheet, with the columns as chosen */
export const doorRows = (wb: XWorkbook, plan: Pick<DoorSheetPlan, 'sheet' | 'header' | 'cols'>): DoorIn[] => doorSheet(wb, plan).rows;

/** the doors, and the numbers of the rows left out: `off` do not line up with the headings, `two` hold two rows run into
 *  one ("1900 1900"), which no choice of columns can read; `odd` are read, with a size no door has (oddSize). `only`: of
 *  these rows; `named`: the columns whose headings name the units, when these rows stand off them (colsForOff) */
export function doorSheet(wb: XWorkbook, plan: Pick<DoorSheetPlan, 'sheet' | 'header' | 'cols'>, only?: ReadonlySet<number>, named: DoorCols = plan.cols): { rows: DoorIn[]; off: number[]; two: number[]; odd: number[] } {
  const sh = wb.sheet(plan.sheet);
  const out: DoorIn[] = [], off: number[] = [], two: number[] = [], odd: number[] = [];
  if (plan.cols.tag === undefined) return { rows: out, off, two, odd };
  const heads = headsAt(sh, plan.header);
  const head = (k: DoorCol) => heads.get(named[k] ?? plan.cols[k] ?? -1) ?? '';
  const units: RowRead['units'] = {}, lent: RowRead['lent'] = {};
  for (const k of SIZE_COLS) units[k] = unitOfHeading(head(k));
  for (const [w, h] of [['sw', 'sh'], ['cw', 'ch']] as const) { if (!units[w]) lent[w] = units[h]; if (!units[h]) lent[h] = units[w]; }
  const isHW = (k: DoorCol) => /\bh(eigh)?t? ?[x×*/] ?w(idth)?\b/.test(tidyHead(head(k)));
  const how: RowRead = { units, lent, hw: { ssz: isHW('ssz'), csz: isHW('csz') } };
  for (let r = plan.header + 1; r <= sh.maxRow; r++) {
    if (sh.hiddenRows.has(r) || (only && !only.has(r))) continue;
    const row = sh.rows.get(r);
    if (!row) continue;
    const d = doorFromRow(row, plan.cols, how);
    if (isDoor(d)) { out.push(d); if (oddSize(d)) odd.push(r); } else if (d) (d === 'off' ? off : two).push(r);
  }
  return { rows: out, off, two, odd };
}

/** columns for the rows that are off the headings: the same ones, as many columns to the side as most of them are (a table
 *  converted from PDF gains or loses a column part of the way down). A location before the mark stays: it stands before the gap */
export function colsForOff(wb: XWorkbook, plan: Pick<DoorSheetPlan, 'sheet' | 'header' | 'cols'>, off: readonly number[]): DoorCols {
  const only = new Set(off);
  let best = plan.cols, most = 0;
  for (const by of [1, -1, 2, -2, 3, -3]) {
    const cols: DoorCols = { ...plan.cols };
    for (const k of Object.keys(cols) as DoorCol[]) if (k !== 'loc' || cols.loc! > plan.cols.tag!) cols[k] = cols[k]! + by;
    if (Object.values(cols).some((c) => c! < 1)) continue;
    const n = doorSheet(wb, { ...plan, cols }, only, plan.cols).rows.filter((d) => /[a-z]/i.test(d.tag) && ((d.sw && d.sh) || (d.cw && d.ch))).length;
    if (n > most) { best = cols; most = n; }
  }
  return best;
}

/** row numbers in plain words: "rows 12, 40 to 52 and 60", at most `max` pieces */
export function rowsInWords(rows: readonly number[], max = 6): string {
  const runs: [number, number][] = [];
  for (const r of rows) { const l = runs[runs.length - 1]; if (l && r === l[1] + 1) l[1] = r; else runs.push([r, r]); }
  const say = runs.slice(0, max).map(([a, b]) => (a === b ? String(a) : b === a + 1 ? a + ', ' + b : a + ' to ' + b));
  if (runs.length > max) say.push((runs.length - max) + (runs.length === max + 1 ? ' more place' : ' more places'));
  return (rows.length === 1 ? 'row ' : 'rows ') + (say.length > 1 ? say.slice(0, -1).join(', ') + ' and ' + say[say.length - 1] : say[0] ?? '');
}
