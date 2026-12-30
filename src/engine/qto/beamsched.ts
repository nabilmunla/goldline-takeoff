// v0.16.6 (Nabil, 9 Nov: "what about beam schedules? we have a way to see doors and import them easily") - the beam
// schedule from Excel, as the door schedule (doorsched.ts): find the header row, which column is the beam mark, the
// width, the depth (or one "300 x 600" size), and the steel ratio (kg/m³) if the file has one. Types are matched by
// mark ("B-1" = "b1"). And the marks written on a drawing (B1, B2...) tag the beam segments they sit by.
import type { XWorkbook, XSheet } from '../xlsx';
import type { Op } from '../types';
import { cellStat, colStats, countHead, headsAbove, isTableRow, HEAD_ROWS, headsAt, headsOne, holdsSizes, inLentUnit, markColumn, noThk, pairOf, roundOf, sizeOf, unitOfHeading, type ColStat, type SizeMode, type Unit } from './doorsched';
import { tagKey, type Found } from './autocount';
import { plainCommas } from '../boqimport';
import { sheetsThatFit, type SheetRead } from './schedsheets';
import { commonest, mergeMarks, type MarkReader, type MarkSizes } from './schedmarks';
import { beamTypeOps, memberTypeOps, segTagsManyOps } from './ops';
import { segDist, type Pt } from './geometry';
import { tagBase, tagOwn, withTagOwn, type BeamType, type QtoModel, type Shape } from './model';

export type BeamCol = 'mark' | 'w' | 'd' | 't' | 'sz' | 'r' | 'tr' | 'ri';
/** v0.17 one engine for the three schedules: beams (w × d), columns (w × d, or round: Ø), shear walls (thickness) */
// (v0.18: shear walls counted - 'swall': length × thickness; footings - 'ftg': length × width × depth)
// (v0.18.1: retaining walls - 'rwall': thickness, as core walls; stairs - 'stair': tread, riser, flight width, waist,
// landing thickness)
export type MemberCat = 'beam' | 'col' | 'wall' | 'swall' | 'ftg' | 'rwall' | 'stair';
export const MEMBER_PRE: Record<MemberCat, 'bt' | 'ct' | 'wt' | 'st' | 'ft' | 'rt' | 'sy'> = { beam: 'bt', col: 'ct', wall: 'wt', swall: 'st', ftg: 'ft', rwall: 'rt', stair: 'sy' };
/** a schedule of thicknesses only (core walls, retaining walls) */
export const isThk = (cat: MemberCat) => cat === 'wall' || cat === 'rwall';
export const BEAM_COL_LABEL: Record<BeamCol, string> = { mark: 'Mark', w: 'Width', d: 'Depth', t: 'Depth', sz: 'Size (W × D)', r: 'Steel kg/m³', tr: 'Tread', ri: 'Riser' };
export const colLabel = (cat: MemberCat, k: BeamCol) => (isThk(cat) && k === 'w' ? 'Thickness' : cat === 'col' && k === 'sz' ? 'Size (W × D, or Ø)'
  : cat === 'stair' && k === 'sz' ? 'Tread × Riser'
  : cat === 'swall' ? (k === 'w' ? 'Length' : k === 'd' ? 'Thickness' : k === 'sz' ? 'Size (L × T)' : BEAM_COL_LABEL[k])
  : cat === 'ftg' ? (k === 'w' ? 'Length' : k === 'd' ? 'Width' : k === 't' ? 'Depth' : k === 'sz' ? 'Size (L × W × D)' : BEAM_COL_LABEL[k])
  : cat === 'stair' ? (k === 'w' ? 'Flight width' : k === 'd' ? 'Waist' : k === 't' ? 'Landing thickness' : BEAM_COL_LABEL[k]) : BEAM_COL_LABEL[k]);
export type BeamCols = Partial<Record<BeamCol, number>>;
export interface BeamSheetPlan {
  sheet: string;
  /** (0: the sheet has no headings) */
  header: number;
  heads: Map<number, string>;
  /** the columns of the guessed answer */
  cols: BeamCols;
  /** (0.24.0) sizes in separate columns or in one */
  mode: SizeMode;
  /** every column guessed, of both kinds (beamColsFor) */
  all: BeamCols;
}
export interface BeamIn { name: string; w: number | null; d: number | null; r?: number | null; round?: boolean; t?: number | null; tr?: number | null; ri?: number | null }

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
// (v0.17 review: the mark first by what says it - Mark, Type, Beam, Column, Wall - and only then the generic ones (No.,
// Ref, ID): "Sr. No." 1, 2, 3 was taken for the marks and the real "BEAM MARK" left out)
const MARK = /^((beam|column|col|wall|shear ?wall|retaining ?wall|rw|sw|member|footing|ftg|foundation|pad|raft|stair|staircase|st) ?(mark|no\.?|nos?|number|ref\.?|reference|id|type|tag|name|code)?|mark|type|type ?mark)$/;
const MARK2 = /^(ref\.?|reference|tag|name|id|code)$/;

/** which column is what, from the headings - and, given what the cells hold (0.24.0, item 13), from them. `mark`: the
 *  marks' column when its cells told it, not a heading */
export function guessBeamCols(heads: Map<number, string>, cat: MemberCat = 'beam', stats?: Map<number, ColStat>, mark?: number): BeamCols {
  const cols: BeamCols = mark === undefined ? {} : { mark };
  const set = (k: BeamCol, c: number) => { if (cols[k] === undefined) cols[k] = c; };
  const kind = (c: number) => stats?.get(c)?.kind ?? 'empty';
  // holds sizes of both (or all three) kinds in one cell
  const paired = (c: number) => kind(c) === 'pair' || (cat === 'col' && kind(c) === 'round');
  // may hold one figure (words are never a size)
  const single = (c: number) => kind(c) !== 'text' && kind(c) !== 'pair';
  // headed as a size but holding single numbers: "Size" over two or three columns
  const group: number[] = [];
  let generic: number | undefined;
  for (const [c, t0] of heads) {
    // (0.24.0, A1: how many there are is never a size)
    if (c === mark || countHead(t0)) continue;
    const t = t0.toLowerCase().replace(/[()[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
    const last = t.split(' ').slice(-2).join(' ');
    if (!/size|width|depth|thick|dia|length/.test(t)) {
      if (MARK.test(t) || MARK.test(last)) { set('mark', c); continue; }
      if (generic === undefined && (MARK2.test(t) || MARK2.test(last))) { generic = c; continue; }
    }
    // (a ratio only - kg per m³: "Top reinforcement" holds bars (4T16), "Total steel (kg)" a weight, "ratio (%)" a percentage)
    if (/kg ?(\/|per) ?m ?(3|³|cu)|\bratio\b/.test(t) && !/%/.test(t)) { set('r', c); continue; }
    if (/\bkg\b|%/.test(t)) continue;
    // (v0.18.1 a stair: tread, riser, flight width, waist, landing thickness)
    if (cat === 'stair') {
      if (/tread|going/.test(t) && /riser|\brise\b/.test(t) && kind(c) === 'pair') { set('sz', c); continue; }
      const k: BeamCol | null = /tread|going/.test(t) ? 'tr' : /riser|\brise\b/.test(t) ? 'ri' : /waist/.test(t) ? 'd' : /landing/.test(t) ? 't' : /width|wide|\bw\b/.test(t) ? 'w' : null;
      if (k && single(c)) set(k, c);
      continue;
    }
    // (a size column; with words in it - "Section A-A" - it is not one)
    const sizeHead = (re: RegExp) => {
      if (!re.test(t) || (stats && kind(c) === 'text')) return false;
      if (stats && kind(c) === 'num' && !isThk(cat)) group.push(c); else set('sz', c);
      return true;
    };
    // (v0.18 a counted shear wall: length and thickness; a footing: length, width, depth)
    if (cat === 'swall' || cat === 'ftg') {
      if (sizeHead(/size|dimension|section|[x×*]/)) continue;
      const k: BeamCol | null = /\b(length|long|l)\b/.test(t) ? 'w'
        : cat === 'swall' ? (/thick|\bthk\b|\b(t|b|w|width|breadth)\b/.test(t) ? 'd' : null)
        : /\b(width|wide|breadth|w|b)\b/.test(t) ? 'd' : /\b(depth|deep|height|d|h|t)\b|thick|\bthk\b/.test(t) ? 't' : null;
      if (k) { if (stats && paired(c)) set('sz', c); else if (single(c)) set(k, c); }
      continue;
    }
    // (a shear wall's thickness is its width; a column's diameter too)
    // (a column's "Height" is its storey height, not its section: depth only)
    const isW = /\b(width|wide|breadth|w|b)\b/.test(t) || (isThk(cat) && /thick|\bthk\b|\bt\b/.test(t)) || (cat === 'col' && /diam|\bdia\b|[øØ⌀φ]/.test(t)),
      isD = (cat === 'col' ? /\b(depth|deep|d)\b/ : /\b(depth|deep|height|overall|d|h)\b/).test(t) && !isThk(cat);
    if (!(isW !== isD && !/[x×*]/.test(t)) && sizeHead(/size|dimension|section|\b(b|w|width) ?[x×*] ?(d|h|depth|height)\b/)) continue;
    if (isW !== isD) {
      if (stats && kind(c) === 'pair') set('sz', c);
      else if (single(c)) set(isW ? 'w' : 'd', c);
    } else if (isW && stats && paired(c)) set('sz', c);
  }
  if (cols.mark === undefined && generic !== undefined) cols.mark = generic;
  if (stats) {
    const need = cat === 'ftg' ? 3 : 2;
    for (const c of group) {
      if (cols.w !== undefined || cols.d !== undefined || cols.t !== undefined) break;
      // its neighbours: under the same heading, or under none
      const cs = Array.from({ length: need }, (_, i) => c + i);
      if (!cs.every((x, i) => kind(x) === 'num' && (!i || group.includes(x) || !heads.has(x)))) continue;
      // (a shear wall: the longer side is its length)
      if (cat === 'swall' && stats.get(cs[1])!.med > stats.get(cs[0])!.med) cs.reverse();
      [cols.w, cols.d] = cs;
      if (need === 3) cols.t = cs[2];
    }
    if (cols.sz === undefined && cols.w === undefined && group.length) cols.sz = group[0];
    if (cols.sz === undefined && cols.w === undefined && cat !== 'stair') for (const [c] of stats) if (c !== cols.mark && c !== cols.r && paired(c) && !countHead(heads.get(c) ?? '')) { cols.sz = c; break; }
  }
  return cols;
}

/** separate columns when width and depth are both there; else one column when there is one */
export function beamModeOf(all: BeamCols): SizeMode {
  if (all.w !== undefined && all.d !== undefined) return 'two';
  return all.sz !== undefined ? 'one' : 'two';
}
/** the columns one answer uses (core and retaining walls ask one thickness, a stair every figure: no question) */
export function beamColsFor(cat: MemberCat, mode: SizeMode, all: BeamCols): BeamCols {
  if (isThk(cat) || cat === 'stair') return { ...all };
  const out: BeamCols = {};
  for (const k of (mode === 'two' ? ['mark', 'w', 'd', 't', 'r'] : ['mark', 'sz', 'r']) as BeamCol[]) if (all[k] !== undefined) out[k] = all[k];
  return out;
}

/** no headings: the columns from the cells alone (not for stairs: their four figures cannot be told apart). Never one
 *  headed as a quantity, or that holds counts */
function beamColsFromCells(mark: number, cat: MemberCat, stats: Map<number, ColStat>, heads: Map<number, string>): BeamCols | null {
  if (cat === 'stair') return null;
  const kind = (c: number) => (c === mark || stats.get(c)?.counts || countHead(heads.get(c) ?? '') ? 'empty' : stats.get(c)?.kind ?? 'empty');
  if (!isThk(cat)) for (const c of stats.keys()) if (kind(c) === 'pair' || (cat === 'col' && kind(c) === 'round')) return { mark, sz: c };
  for (const c of stats.keys()) {
    if (kind(c) !== 'num') continue;
    if (isThk(cat)) { if (stats.get(c)!.med <= 1) return { mark, w: c }; continue; }
    if (kind(c + 1) !== 'num' || (cat === 'ftg' && kind(c + 2) !== 'num')) continue;
    const swap = cat === 'swall' && stats.get(c + 1)!.med > stats.get(c)!.med;
    return { mark, w: swap ? c + 1 : c, d: swap ? c : c + 1, ...(cat === 'ftg' ? { t: c + 2 } : {}) };
  }
  return null;
}

/** the figures that are one size together: a unit in the heading of one holds for the others (0.24.0, A6) */
const TOGETHER: Record<MemberCat, BeamCol[]> = { beam: ['w', 'd'], col: ['w', 'd'], wall: [], rwall: [], swall: ['w', 'd'], ftg: ['w', 'd', 't'], stair: ['tr', 'ri'] };
/** what a side of a section can be, in metres (a wall's or a footing's: longer) */
const sideOf = (cat: MemberCat) => (m: number) => m >= 0.05 && m <= (cat === 'ftg' || cat === 'swall' ? 10 : 3);

function beamFromRow(row: { v: unknown }[], cols: BeamCols, units: Partial<Record<BeamCol, Unit>> = {}, cat: MemberCat = 'beam', diameters = false, riserFirst = false): BeamIn | null {
  const cell = (k: BeamCol) => (cols[k] !== undefined ? row[cols[k]!]?.v : undefined);
  const name = norm(cell('mark'));
  // (a mark has a letter: B1, C2, SW3 - a row number is not one)
  if (!name || name.length > 30 || !/[a-z]/i.test(name)) return null;
  const num = (v: unknown) => (typeof v === 'number' ? v : /^\s*\d+(\.\d+)?\s*$/.test(String(v ?? '')) ? Number(v) : NaN);
  // (v0.17 review: "250 THK", "300mm thk" - a thickness written as one)
  const thk = noThk;
  const inUnit = (k: BeamCol, v0: unknown) => {
    const v = thk(v0), cm = (units[k] || (TOGETHER[cat].includes(k) && TOGETHER[cat].map((x) => units[x]).find((u) => u))) === 'cm';
    // (5 to 10 under "(cm)" is a thickness of that many centimetres, never metres; a shear wall's length, a footing's sides: metres)
    if (cm && num(v) >= 5 && num(v) <= 10 && !(cat === 'swall' && k === 'w') && !(cat === 'ftg' && k !== 't')) return num(v) / 100;
    if (!units[k] && TOGETHER[cat].includes(k)) {
      const lent = TOGETHER[cat].map((x) => units[x]).find((u) => u);
      if (lent) return inLentUnit(v, lent, sideOf(cat));
    }
    const u = units[k], n = num(v);
    if (!u || !Number.isFinite(n) || (u === 'm' && n > 20) || (u === 'mm' && n <= 20) || (u === 'cm' && n <= 10)) return sizeOf(v);
    return sizeOf(String(n) + u);
  };
  // (v0.18.1 a stair: a column for each figure)
  if (cat === 'stair') {
    // (fresh eyes: a column not in the file is not "empty": undefined - an update leaves that figure as it is)
    // (nor is an empty cell, or one without a figure, "-" or "TBC": it took the figure in the app away - 0.24.0)
    const g = (k: 'tr' | 'ri' | 'w' | 'd' | 't') => (cols[k] !== undefined && /\d/.test(String(cell(k) ?? '')) ? inUnit(k, cell(k)) : undefined) as number | null;
    const o: BeamIn = { name, w: g('w'), d: g('d'), t: g('t'), tr: g('tr'), ri: g('ri') };
    // (0.24.0 tread and riser in one cell, in the order its heading names them)
    if (cols.sz !== undefined) { const p = pairOf(cell('sz'), units.sz, sideOf(cat)); if (p) { const [tr, ri] = riserFirst ? [p[1], p[0]] : p; o.tr ||= tr; o.ri ||= ri; } }
    if (!o.tr || !o.ri) return null;
    if (cols.r !== undefined) { const t = plainCommas(String(cell('r') ?? '')).match(/^\s*(\d+(?:\.\d+)?)/); o.r = t ? Number(t[1]) : null; }
    return o;
  }
  // (v0.18 a counted shear wall "3000 x 250", a footing "1500 x 1500 x 500" - or a column for each figure)
  if (cat === 'swall' || cat === 'ftg') {
    const nums = plainCommas(String(cell('sz') ?? '').toLowerCase()).split(/[x×*]/).map((p) => { const mm = p.match(/(\d+(?:\.\d+)?)\s*(mm|cm|m)?/); return mm ? sizeOf(mm[1] + (mm[2] ?? (units.sz || ''))) : null; });
    const g = (k: 'w' | 'd' | 't', i: number) => (cols[k] !== undefined ? inUnit(k, cell(k)) : null) ?? (cols.sz !== undefined ? nums[i] ?? null : null);
    const o: BeamIn = { name, w: g('w', 0), d: g('d', 1) };
    if (cat === 'ftg') o.t = g('t', 2);
    if (o.w === null || o.d === null || (cat === 'ftg' && !o.t)) return null;
    if (cols.r !== undefined) { const t = plainCommas(String(cell('r') ?? '')).match(/^\s*(\d+(?:\.\d+)?)/); o.r = t ? Number(t[1]) : null; }
    return o;
  }
  let w = cols.w !== undefined ? inUnit('w', cell('w')) : null;
  let d = cols.d !== undefined && !isThk(cat) ? inUnit('d', cell('d')) : null;
  let round = false;
  // (a column: "Ø500" in its size - or its width - column is round)
  if (cat === 'col') for (const k of ['sz', 'w'] as const) { const r = cols[k] !== undefined ? roundOf(cell(k)) : null; if (r && !round) { w = r; d = null; round = true; } }
  // (a size column in the unit its heading names: "Size (cm)" 60 x 60; a column's size wins over a "depth" read elsewhere)
  // (0.24.0, A7: "30 x 60" holds a letter, the x, and was read as 30 x 60 mm)
  const szc = cell('sz'), szs = units.sz && (typeof szc === 'number' || (typeof szc === 'string' && !/[a-z]/i.test(szc))) ? szc + units.sz : szc;
  if (!round && cols.sz !== undefined && (w === null || d === null || cat === 'col')) { const p = pairOf(szc, units.sz, sideOf(cat)); if (p) { if (w === null || cat === 'col') w = p[0]; if ((d === null || cat === 'col') && !isThk(cat)) d = p[1]; } else if (isThk(cat) && w === null) w = sizeOf(thk(szs)); }
  // (0.24.0 numbers under a heading that says diameter, with no depth: round columns)
  if (diameters && !round && w !== null && d === null) round = true;
  // a heading row inside the table ("FIRST FLOOR"), a note: no size (a shear wall: its thickness alone)
  if (w === null || (d === null && cat === 'beam') || (d === null && cat === 'col' && !round)) return null;
  const out: BeamIn = { name, w, d };
  if (round) out.round = true;
  if (cols.r !== undefined) {
    const t = plainCommas(String(cell('r') ?? '')).match(/^\s*(\d+(?:\.\d+)?)/);
    out.r = t ? Number(t[1]) : null;
  }
  return out;
}

/** the row of a sheet that looks most like a beam schedule's header; `byCells`: no headings the app knows, the marks and sizes are found in the cells */
function readBeamSheet(wb: XWorkbook, name: string, cat: MemberCat, byCells: boolean): SheetRead<BeamSheetPlan> | null {
  const sh = wb.sheet(name);
  let best: SheetRead<BeamSheetPlan> | null = null;
  const weigh = (r: number, heads: Map<number, string>, all: BeamCols, level: number) => {
    const mode = beamModeOf(all), cols = beamColsFor(cat, mode, all);
    if (cols.mark === undefined || !(cat === 'stair' ? cols.sz !== undefined || (cols.tr !== undefined && cols.ri !== undefined) : cols.sz !== undefined || (cols.w !== undefined && (cols.d !== undefined || cat !== 'beam')))) return;
    const opts = rowOptions(heads, cols, cat);
    let data = 0;
    for (let rr = r + 1; rr <= Math.min(sh.maxRow, r + 60); rr++) { const row = sh.rows.get(rr); if (row && beamFromRow(row, cols, {}, cat, ...opts)) data++; }
    if (!data || holdsSizes(sh.rows.get(r), [all.w, all.d, all.t, all.sz])) return;
    const score = data * 10 + (cols.r !== undefined ? 2 : 0);
    // (of two rows that read the same, the lower: the headings right above the figures)
    const b = best as SheetRead<BeamSheetPlan> | null;
    if (!b || score > b.score || (score === b.score && r > b.plan.header)) best = { score, level, plan: { sheet: name, header: r, heads, cols, mode, all } };
  };
  if (!byCells) {
    for (let r = 1; r <= Math.min(sh.maxRow, HEAD_ROWS); r++) {
      const seen = new Map<number, Map<number, ColStat>>();
      for (const heads of [headsAt(sh, r), headsOne(sh, r)]) {
        if (heads.size < 2) continue;
        // the marks' column first: what the other columns hold is read on the rows that have one
        const mark = guessBeamCols(heads, cat).mark;
        if (mark === undefined) continue;
        let stats = seen.get(mark);
        if (!stats) seen.set(mark, stats = colStats(sh, r, mark));
        weigh(r, heads, guessBeamCols(heads, cat, stats), 2);
      }
    }
    return best;
  }
  const m = markColumn(sh);
  if (!m) return null;
  // (the marks' own heading is not known, the others may be: "Element | Nos | Width | Depth" - by position the number of
  // beams was their width)
  const stats = colStats(sh, m.header, m.tag);
  for (const [r, heads] of headsAbove(sh, m.header)) weigh(r, heads, guessBeamCols(heads, cat, stats, m.tag), 1);
  if (best) return best;
  const heads = headsAt(sh, m.header), all = beamColsFromCells(m.tag, cat, stats, heads);
  if (all) weigh(m.header, heads, all, 0);
  return best;
}

/** the sheets that can be read as this schedule, the one that fits best first (fit -1: it says it is another's) */
export const beamSheetsIn = (wb: XWorkbook, cat: MemberCat): { plan: BeamSheetPlan; fit: number }[] =>
  sheetsThatFit(wb, cat, (name, byCells) => readBeamSheet(wb, name, cat, byCells), ({ all }) => [all.mark, all.w, all.d, all.t, all.sz]);
export const analyseBeamSchedule = (wb: XWorkbook, cat: MemberCat = 'beam'): BeamSheetPlan | null => beamSheetsIn(wb, cat)[0]?.plan ?? null;

/** a sheet chosen by hand: its own headings row and columns */
export function startBeamsAt(wb: XWorkbook, sheet: string, cat: MemberCat): { header: number; all: BeamCols; mode: SizeMode } {
  const { header, all, mode } = (readBeamSheet(wb, sheet, cat, false) ?? readBeamSheet(wb, sheet, cat, true))?.plan ?? { header: 1, ...guessBeamsAt(wb, sheet, 1, cat) };
  return { header, all, mode };
}

/** what the headings of the chosen columns add to reading a row: [round columns by diameter, riser before tread] */
function rowOptions(heads: Map<number, string>, cols: BeamCols, cat: MemberCat): [boolean, boolean] {
  const head = (k: BeamCol) => (cols[k] !== undefined ? (heads.get(cols[k]!) ?? '').toLowerCase() : '');
  const w = head('w'), sz = head('sz');
  return [cat === 'col' && /diam|\bdia\b|[ø⌀φ]/.test(w) && !/width|breadth|\bw\b|\bb\b/.test(w) && !(/size/.test(w) && /[x×*\/]|\bor\b/.test(w)),
    cat === 'stair' && /riser|\brise\b/.test(sz) && /tread|going/.test(sz) && sz.search(/riser|\brise\b/) < sz.search(/tread|going/)];
}

/** the columns of a sheet and headings row chosen by hand: the same guess, there */
export function guessBeamsAt(wb: XWorkbook, sheet: string, header: number, cat: MemberCat): { all: BeamCols; mode: SizeMode } {
  const sh = wb.sheet(sheet);
  let all: BeamCols = {};
  for (const heads of [headsAt(sh, header), headsOne(sh, header)]) {
    const mark = guessBeamCols(heads, cat).mark;
    const next = guessBeamCols(heads, cat, colStats(sh, header, mark));
    if (Object.keys(next).length > Object.keys(all).length) all = next;
  }
  if (all.mark === undefined) {
    const m = markColumn(sh);
    if (m) { const stats = colStats(sh, header, m.tag), heads = headsAt(sh, header); all = { ...(beamColsFromCells(m.tag, cat, stats, heads) ?? {}), ...guessBeamCols(heads, cat, stats, m.tag) }; }
  }
  return { all, mode: beamModeOf(all) };
}

/** a new type's name: the next number nothing is called yet (B4-3: after a removal, count + 1 was one in use) */
export function nextTypeName(types: { name: string }[], prefix: string): string {
  const taken = new Set(types.map((t) => tagKey(t.name)));
  let n = types.length + 1;
  while (taken.has(tagKey(prefix + n))) n++;
  return prefix + n;
}

/** the beams of a schedule sheet, with the columns as chosen */
export const beamRows = (wb: XWorkbook, plan: Pick<BeamSheetPlan, 'sheet' | 'header' | 'cols'>, cat: MemberCat = 'beam'): BeamIn[] => beamSheet(wb, plan, cat).rows;

/** the beams, and the numbers of the rows left out because they do not line up with the headings (as doorSheet: words under
 *  one of the sizes and a number under another) */
export function beamSheet(wb: XWorkbook, plan: Pick<BeamSheetPlan, 'sheet' | 'header' | 'cols'>, cat: MemberCat = 'beam'): { rows: BeamIn[]; off: number[] } {
  const sh = wb.sheet(plan.sheet);
  const out: BeamIn[] = [], off: number[] = [];
  if (plan.cols.mark === undefined) return { rows: out, off };
  const sizes = SIZE_FIELDS[cat].map((k) => plan.cols[k]).filter((c): c is number => c !== undefined);
  const isOff = (row: { v: unknown }[]) => {
    const kinds = sizes.map((c) => cellStat(row[c]?.v).kind);
    return kinds.includes('text') && kinds.includes('num') && isTableRow(row, plan.cols.mark);
  };
  const heads = headsAt(sh, plan.header);
  const units: Partial<Record<BeamCol, Unit>> = {};
  for (const k of ['w', 'd', 't', 'sz', 'tr', 'ri'] as const) if (plan.cols[k] !== undefined) units[k] = unitOfHeading(heads.get(plan.cols[k]!) ?? '');
  const opts = rowOptions(heads, plan.cols, cat);
  for (let r = plan.header + 1; r <= sh.maxRow; r++) {
    if (sh.hiddenRows.has(r)) continue;
    const row = sh.rows.get(r);
    const b = row ? beamFromRow(row, plan.cols, units, cat, ...opts) : null;
    if (b) out.push(b); else if (row && isOff(row)) off.push(r);
  }
  return { rows: out, off };
}

// ---------------------------------------------------------------- the import: what is new, what changed
export type BeamField = 'w' | 'd' | 'r' | 'round' | 't' | 'tr' | 'ri';
export interface BeamPlanRow { k: 'new' | 'changed' | 'same'; key: string; row: BeamIn; id?: string; ch: [BeamField, number | boolean | null, number | boolean | null][] }
export interface BeamPlan {
  rows: BeamPlanRow[];
  /** v0.24 marks with more than one size in the file: each size with its rows, and what is taken (schedmarks.ts) */
  several: MarkSizes[];
  missing: BeamType[];
}

/** which figures tell two sizes of a mark apart, as they are written */
const SIZE_FIELDS: Record<MemberCat, ('w' | 'd' | 't' | 'tr' | 'ri')[]> = { beam: ['w', 'd'], col: ['w', 'd'], wall: ['w'], rwall: ['w'], swall: ['w', 'd'], ftg: ['w', 'd', 't'], stair: ['tr', 'ri', 'w', 'd', 't'] };
const memberMarks = (cat: MemberCat): MarkReader<BeamIn> => ({
  tagOf: (r) => r.name || '',
  keyOf: tagKey,
  sizer: (rows) => {
    // (a figure no row of the file has - a stair's waist - tells nothing apart)
    const fs = SIZE_FIELDS[cat].filter((f) => rows.some((r) => r[f]));
    const mm = (v: number | null | undefined) => (v ? String(Math.round(v * 1e4) / 10) : '?');
    return (r) => { const l = r.round ? 'Ø' + mm(r.w) : fs.map((f) => mm(r[f])).join(' x ') + (isThk(cat) ? ' thk' : ''); return { key: l, label: l }; };
  },
  merge: (rows, name, all) => {
    if (all.length === 1) return name === rows[0].name ? rows[0] : { ...rows[0], name };
    const steel = commonest(rows, (r) => (r.r ? String(r.r) : ''));
    return { ...rows[0], name, ...(steel ? { r: steel.r } : {}) };
  },
});
const eq = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 1e-6);

/** the file's rows against the schedule (by mark; a mark on several rows: once, with the size most of them have, or as
 *  `picks` says by tagKey - another of its sizes, or SPLIT) */
export function planBeamImport(m: Pick<QtoModel, 'beamTypes'> | { beamTypes: BeamType[] }, rows: BeamIn[], cat: MemberCat = 'beam', picks?: ReadonlyMap<string, string>): BeamPlan {
  const have = new Map(m.beamTypes.map((t) => [tagKey(t.name), t]));
  const seen = new Set<string>();
  const out: BeamPlanRow[] = [];
  const { rows: merged, several } = mergeMarks<BeamIn>(rows, m.beamTypes, picks, memberMarks(cat));
  for (const { row } of merged) {
    const key = tagKey(row.name);
    if (seen.has(key)) continue;
    seen.add(key);
    const t = have.get(key);
    if (!t) { out.push({ k: 'new', key, row, ch: [] }); continue; }
    const ch: BeamPlanRow['ch'] = [];
    if (row.w !== undefined && !eq(t.w, row.w)) ch.push(['w', t.w, row.w]);
    if (!isThk(cat) && row.d !== undefined && !eq(t.d, row.d)) ch.push(['d', t.d, row.d]);
    if (cat === 'col' && !!t.round !== !!row.round) ch.push(['round', !!t.round, !!row.round]);
    if ((cat === 'ftg' || cat === 'stair') && row.t !== undefined && !eq(t.t ?? null, row.t ?? null)) ch.push(['t', t.t ?? null, row.t ?? null]);
    if (cat === 'stair') for (const k of ['tr', 'ri'] as const) if (row[k] !== undefined && !eq(t[k] ?? null, row[k] ?? null)) ch.push([k, t[k] ?? null, row[k] ?? null]);
    // (a steel column with nothing in that row keeps the ratio typed in the app)
    if (row.r !== undefined && row.r !== null && !eq(t.r, row.r)) ch.push(['r', t.r, row.r]);
    out.push({ k: ch.length ? 'changed' : 'same', key, row, id: t.id, ch });
  }
  return { rows: out, several, missing: m.beamTypes.filter((t) => !seen.has(tagKey(t.name))) };
}

/** the rows taken (by key; a changed row: the fields ticked) as ops; new types get the next colours */
export function applyBeamPlanOps(plan: BeamPlan, take: Map<string, Set<BeamField> | true>, colors: string[], used: number, cat: MemberCat = 'beam'): { ops: Op[]; added: number; updated: number } {
  const ops: Op[] = [];
  let added = 0, updated = 0;
  for (const r of plan.rows) {
    const t = take.get(r.key);
    if (!t) continue;
    if (r.k === 'new') {
      const t = { name: r.row.name, w: r.row.w ?? null, d: isThk(cat) ? null : r.row.d ?? null, r: r.row.r ?? null, color: colors[(used + added) % colors.length], round: r.row.round, t: r.row.t ?? null, tr: r.row.tr ?? null, ri: r.row.ri ?? null };
      ops.push(...(cat === 'beam' ? beamTypeOps(t) : memberTypeOps(MEMBER_PRE[cat], t)).ops);
      added++;
    } else if (r.k === 'changed' && r.id) {
      let n = 0;
      for (const [f, , v] of r.ch) if (t === true || t.has(f)) { ops.push([r.id, f, f === 'round' ? (v ? true : null) : v]); if (f === 'round' && v) ops.push([r.id, 'd', null]); n++; }
      if (n) updated++;
    }
  }
  return { ops, added, updated };
}

// ---------------------------------------------------------------- marks on the drawing -> beam segments
export interface BeamProp {
  shape: string;
  seg: number;
  /** the type it gets */
  bt: string;
  /** the mark as written, and where */
  text: string;
  p: Pt;
  /** its segment's middle (the proposal is drawn between the two) */
  at: Pt;
  /** the segment's tag now; already this type: left out */
  cur: string | null;
  /** the shape's nodes when proposed (changed since: not kept) */
  n: number;
  on: boolean;
  same: boolean;
}

/**
 * Each mark of a beam type found on the sheet goes to the beam segment nearest to it - within a few text heights
 * (a mark sits by its beam: a column's C1 across the room is not a beam's) - and each segment to the mark nearest
 * to it. `beams`: the beam take-offs' shapes on this sheet that can be tagged (shown).
 */
export function beamTagProposals(beams: Shape[], marks: { bt: string; f: Found }[]): BeamProp[] {
  const best = new Map<string, BeamProp & { dist: number }>();
  for (const { bt, f } of marks) {
    const h = Math.max(1, Math.min(f.x1 - f.x0, f.y1 - f.y0));
    const reach = Math.min(60, Math.max(12, h * 6));
    let hit: { s: Shape; seg: number; d: number } | null = null;
    for (const s of beams) {
      if (s.k !== 'line' && s.k !== 'poly') continue;
      const n = s.k === 'poly' ? s.pts.length : s.pts.length - 1;
      for (let i = 0; i < n; i++) {
        const d = segDist(f.p, s.pts[i], s.pts[(i + 1) % s.pts.length]).d;
        if (d <= reach && (!hit || d < hit.d)) hit = { s, seg: i, d };
      }
    }
    if (!hit) continue;
    const k = hit.s.id + ':' + hit.seg;
    const was = best.get(k);
    if (was && was.dist <= hit.d) continue;
    const a = hit.s.pts[hit.seg], b = hit.s.pts[(hit.seg + 1) % hit.s.pts.length];
    const cur = hit.s.sg[hit.seg] ?? null;
    const same = tagBase(cur) === bt;
    best.set(k, { shape: hit.s.id, seg: hit.seg, bt, text: f.text, p: f.p, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cur, same, on: !same, n: hit.s.pts.length, dist: hit.d });
  }
  return [...best.values()].map(({ dist: _d, ...x }) => x);
}

/** the proposals kept: each shape's segments tagged in one go */
export function beamTagOps(shapes: Shape[], props: BeamProp[]): Op[] {
  const by = new Map<string, Map<number, string>>();
  for (const x of props) if (x.on && !x.same) (by.get(x.shape) ?? by.set(x.shape, new Map()).get(x.shape)!).set(x.seg, x.bt);
  const ops: Op[] = [];
  // (v0.18.1 a segment's own figures stay with it)
  for (const [id, tags] of by) { const s = shapes.find((y) => y.id === id); if (s) ops.push(...segTagsManyOps(s, new Map([...tags].map(([i, t]) => [i, withTagOwn(t, tagOwn(s.sg[i]))])))); }
  return ops;
}

/** v0.17 a schedule as Excel rows (export): mark, sizes in mm, steel ratio */
export function memberScheduleRows(types: BeamType[], cat: MemberCat): (string | number | null)[][] {
  const mm = (v: number | null) => (v === null ? null : Math.round(v * 1000 * 10) / 10);
  // (a round column: "Ø500" in its width - read back as round)
  if (cat === 'swall') return [['Mark', 'Length (mm)', 'Thickness (mm)', 'Steel (kg/m3)'], ...types.map((t) => [t.name, mm(t.w), mm(t.d), t.r])];
  if (cat === 'stair') return [['Mark', 'Tread (mm)', 'Riser (mm)', 'Flight width (mm)', 'Waist (mm)', 'Landing thickness (mm)', 'Steel (kg/m3)'], ...types.map((t) => [t.name, mm(t.tr ?? null), mm(t.ri ?? null), mm(t.w), mm(t.d), mm(t.t ?? null), t.r])];
  if (cat === 'ftg') return [['Mark', 'Length (mm)', 'Width (mm)', 'Depth (mm)', 'Steel (kg/m3)'], ...types.map((t) => [t.name, mm(t.w), mm(t.d), mm(t.t ?? null), t.r])];
  const head = isThk(cat) ? ['Mark', 'Thickness (mm)', 'Steel (kg/m3)'] : cat === 'col' ? ['Mark', 'Width / Ø (mm)', 'Depth (mm)', 'Steel (kg/m3)'] : ['Mark', 'Width (mm)', 'Depth (mm)', 'Steel (kg/m3)'];
  return [head, ...types.map((t) => (isThk(cat) ? [t.name, mm(t.w), t.r] : cat === 'col' ? [t.name, t.round ? 'Ø' + mm(t.w) : mm(t.w), t.round ? null : mm(t.d), t.r] : [t.name, mm(t.w), mm(t.d), t.r]))];
}
