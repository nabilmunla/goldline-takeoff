// v0.16.2 "Filled copy": the consultant's own Excel BOQ, with the take-off quantities written in.
//
// Nabil (5 Nov 2026): the app used by the QS alone (the estimator keeps control of the BOQ); the QS quantities
// go back into the consultant's BOQ as a new column next to theirs, in a NEW copy - never into an existing file.
//
// - Every imported line remembers where it came from (src = importId:file:sheet:row) and every import
//   remembers its files, sheets, header rows and columns (imp:<id> files). So each line finds its row.
// - The copy is the consultant's file untouched except: new columns after the last used one on each sheet that has
//   lines - "<name> Qty" for each person who measured (0.24.0), "Total Measured Qty" (their SUM; a team can give it a name of its own, accounts.ts totalHeadOf) and "Difference" (total -
//   BOQ), live formulas with their values - and one new sheet for lines the consultant's BOQ doesn't have (additional
//   items from a QS, lines added here).
//   Their formulas, merged cells, print setup, macros (.xlsm) stay as they are: nothing is moved.
// - A row is filled only if it still holds that line (its item ref and description as imported): a file that
//   changed since the import never gets numbers in the wrong rows. Lines not measured stay blank, not 0. A few odd
//   rows are left out and listed; when rows have moved there is no copy at all (0.24.0, movedOn).
// No DOM, no Node: the zip and the XML are handled here (fflate), so it runs in the app and in tests.
import { zipSync, strFromU8, strToU8, type Zippable } from 'fflate';
import { readXlsx, unzipWorkbook, colName, cellRef, decodeXml, shiftFormula, type XWorkbook } from './xlsx';
import { analyseSheet, parseNumber, type ColMap, type SheetPlan } from './boqimport';
import type { BoqModel, BoqNode } from './boq';
import { round3, type Split } from './qto/peoplesplit';
import { measureForUnit } from './qto/units';
import { numStyles } from './numstyles';

/** a quantity cell as a number: a figure, or a figure typed as text ("2,298"); null when empty or other text */
const qtyOf = (v: unknown): number | null => (typeof v === 'number' ? (Number.isFinite(v) ? v : null) : typeof v === 'string' ? parseNumber(v) : null);
type Cols = Partial<Record<'ref' | 'desc' | 'qty' | 'unit' | 'rate' | 'amt', number>>;
type RowCells = Map<number, Record<number, { v?: unknown }>>;
type Held = { row: number; ref: string; desc: string; q0: number | null };
const text = (v: unknown) => (v === undefined || v === null ? '' : norm(String(v)));
const alike = (cell: unknown, desc: string) => { const a = text(cell), b = norm(desc).slice(0, 30); return !!b && a.startsWith(b); };
/** a sheet's item rows -> their whole description as the import reads it (norm), and each description's rows */
interface Texts { at: Map<number, string>; rows: Map<string, number[]> }
function textsOf(plan: SheetPlan | null): Texts {
  const at = new Map<number, string>(), rows = new Map<string, number[]>();
  for (const r of plan?.rows ?? []) { const d = r.kind === 'item' ? norm(r.desc) : ''; if (d) { at.set(r.r, d); rows.set(d, [...(rows.get(d) ?? []), r.r]); } }
  return { at, rows };
}

/**
 * Which of a sheet's lines are still in the row they were imported from, read with these columns. What a line IS is
 * its item ref and its description; an equal quantity is never enough (0.24.0, bug hunt A5-2: rows moved by one, and
 * the next line's quantity was the same "1"). Refs start again on every page (A, B, C...) and descriptions repeat
 * ("Ditto"), so either counts alone only when no other line of the sheet has it; both together count. Lines that say
 * nothing of their own stand when the nearest line above and below that does is still in its row.
 * Lines renumbered after one was put in or taken out (0.24.0, A5-2 follow-up: old 1.3 is now 1.4, and 1.3 is another
 * line): a row whose description is not this line's is not this line when this line's stands in another row, or when
 * the row's own is that of another line gone from its row - whatever the ref says. A description that is in neither
 * place (edited in the app, or by the consultant) leaves the ref, and the lines around it, to say so.
 * The quantity cell (0.21): empty, a figure (also typed as text), or text where the import read no figure either;
 * other text there is not this line's quantity, and no difference is worked out on it.
 */
function linesHeld<L extends Held>(lines: L[], rows: RowCells, c: Cols, now: Texts): Set<L> {
  const held = new Set<L>();
  if (!c.qty) return held;
  const count = (k: (l: L) => string) => { const m = new Map<string, number>(); for (const l of lines) m.set(k(l), (m.get(k(l)) ?? 0) + 1); return m; };
  const refs = count((l) => norm(l.ref)), descs = count((l) => norm(l.desc).slice(0, 30));
  /** the rows each description was imported from; is the row's whole description still this line's */
  const home = new Map<string, Set<number>>();
  for (const l of lines) { const d = norm(l.desc); (home.get(d) ?? home.set(d, new Set()).get(d)!).add(l.row); }
  const whole = (row: number, d: string) => !!d && (now.at.get(row) === d || (!!c.desc && text(rows.get(row)?.[c.desc]?.v) === d));
  const moved = (row: number, d: string) => {
    if ((now.rows.get(d) ?? []).some((r) => !home.get(d)!.has(r))) return true;
    const other = home.get(now.at.get(row) ?? text(c.desc ? rows.get(row)?.[c.desc]?.v : ''));
    return !!other && [...other].some((r) => !whole(r, now.at.get(row) ?? text(rows.get(row)?.[c.desc!]?.v)));
  };
  /** (0.30: two "Ditto" lines changed places) another item ref is in its row, and its own ref and description stand in a row no such
   *  line came from - with its quantity, or its row has another quantity now */
  const pair = (ref: string, d: string) => ref + '\u0000' + d, from = new Map<string, Set<number>>(), stands = new Map<string, number[]>();
  for (const l of lines) { const p = pair(norm(l.ref), norm(l.desc)); (from.get(p) ?? from.set(p, new Set()).get(p)!).add(l.row); }
  if (c.ref) for (const [r, d] of now.at) { const p = pair(text(rows.get(r)?.[c.ref]?.v), d); (stands.get(p) ?? stands.set(p, []).get(p)!).push(r); }
  const swapped = (l: L, q: boolean) => {
    const p = pair(norm(l.ref), norm(l.desc));
    return (stands.get(p) ?? []).some((r) => { if (from.get(p)!.has(r)) return false; const n = qtyOf(rows.get(r)?.[c.qty!]?.v); return !q || (n !== null && l.q0 !== null && same(n, l.q0)); });
  };
  /** 1: it is this line; -1: it is not; 0: nothing of its own says so */
  const says = lines.map((l) => {
    const cells = rows.get(l.row);
    const qv = cells?.[c.qty!]?.v, rv = c.ref ? cells?.[c.ref]?.v : undefined, dv = c.desc ? cells?.[c.desc]?.v : undefined;
    const qn = qtyOf(qv);
    if (!(qv === undefined || qv === null || qv === '' || qn !== null || l.q0 === null)) return { l, k: -1 };
    const q = l.q0 !== null && qn !== null && same(qn, l.q0);
    const all = whole(l.row, norm(l.desc));
    // (an amount's words may stand in the Rate column, beside a heading: the import read them there - 0.24.0)
    const r = !!l.ref && text(rv) === norm(l.ref), d = all || alike(dv, l.desc);
    const r1 = r && refs.get(norm(l.ref)) === 1, d1 = d && descs.get(norm(l.desc).slice(0, 30)) === 1;
    if (!all && norm(l.desc) && moved(l.row, norm(l.desc))) return { l, k: -1 };
    if (norm(l.ref) && text(rv) && !r && swapped(l, q)) return { l, k: -1 };
    if (r1 && !all && norm(l.desc)) return { l, k: 0 };
    if ((r && d && (r1 || d1 || q)) || r1 || (d1 && (q || !l.ref || !text(rv)))) return { l, k: 1 };
    if (r || d || (q && !text(rv) && !text(dv))) return { l, k: 0 };
    return { l, k: -1 };
  }).sort((a, b) => a.l.row - b.l.row);
  says.forEach((x, i) => {
    let up = i, dn = i;
    if (x.k === 0) { while (up >= 0 && says[up].k === 0) up--; while (dn < says.length && says[dn].k === 0) dn++; }
    if (x.k === 1 || (x.k === 0 && says[up]?.k !== -1 && says[dn]?.k !== -1)) held.add(x.l);
  });
  return held;
}

/**
 * The columns to read this file's sheet with: the import's, or its header's now (a column put in or taken out since),
 * whichever more lines are found with - then whichever more quantities are as imported (0.24.0, bug hunt S4-2: a
 * column put in before Qty, empty or numbered, leaves every ref findable both ways), then whichever has more figures.
 * Still even: the import's, picked by hand maybe.
 */
function columnsNow<L extends Held>(lines: L[], rows: RowCells, imp: ImportSheet, wb: XWorkbook): { cols: Cols; useNow: boolean; held: Set<L>; headerRow: number } {
  const read = (force?: { headerRow: number; cols: ColMap }) => { try { return analyseSheet(wb, imp.name, force); } catch { return null; } };
  const plan = read(), now = plan?.cols, impC = imp.cols!;
  const alikeCols = (['ref', 'desc', 'qty', 'unit'] as const).every((k) => impC[k] === now?.[k]);
  const rate = (c: Cols, p: SheetPlan | null) => {
    const held = linesHeld(lines, rows, c, textsOf(p));
    let sameQ = 0, figs = 0;
    for (const l of lines) { const n = qtyOf(rows.get(l.row)?.[c.qty!]?.v); if (n !== null) { figs++; if (l.q0 !== null && same(n, l.q0)) sameQ++; } }
    return { held, by: [held.size, sameQ, figs] };
  };
  const a = rate(impC, alikeCols || !impC.desc ? plan : read({ headerRow: imp.headerRow ?? 1, cols: impC as ColMap }));
  const asImp = { cols: impC, useNow: false, held: a.held, headerRow: plan?.headerRow ?? 0 };
  if (!now?.qty || alikeCols) return asImp;
  const b = rate(now, plan);
  const i = a.by.findIndex((v, k) => v !== b.by[k]);
  return i >= 0 && b.by[i] > a.by[i] ? { ...asImp, cols: now, useNow: true, held: b.held } : asImp;
}

export interface ImportSheet { name: string; headerRow?: number; cols?: Partial<Record<'ref' | 'desc' | 'qty' | 'unit' | 'rate' | 'amt', number>> }
export interface ImportFile { name: string; sheets: ImportSheet[] }

/** one BOQ line that came from the file */
export interface FillLine { /** v0.26 its tiles' wastage (0.141), take-off projects only */ waste?: number; si: number; row: number; ref: string; desc: string; q0: number | null; qs: number | null; id?: string; /** qs per person (0.24.0; '' = not known): adds up to qs */ who?: Split; unit?: string }
/** a line the consultant's file doesn't have (an additional item from a QS, a line added in the app) */
export interface FillAdd { waste?: number; kind: 'qs' | 'app'; bill: string; loc: string; ref: string; desc: string; unit: string; qs: number | null; by: string; id?: string; who?: Split }
/** one file of one import, with everything to write into its copy */
export interface FillTarget { key: string; file: ImportFile; lines: FillLine[]; adds: FillAdd[] }

export interface FillResult {
  bytes: Uint8Array;
  /** lines with a quantity written */
  filled: number;
  /** lines found in the file but not measured (left blank) */
  blank: number;
  /** lines not written: their row doesn't hold them any more, or their sheet is gone */
  skipped: { sheet: string; row: number; ref: string; why: string }[];
  /** rows on the extra sheet */
  added: number;
  addSheet: string | null;
}

export const QS_HEAD = 'Total Measured Qty';
export const DIFF_HEAD = 'Difference (QS - BOQ)';
/** v0.26 beside the total, only when a line of the file has tiles / slabs counted; for information, in no sum */
export const WASTE_HEAD = 'Tile wastage %';
const pct1 = (w: number) => Math.round(w * 1000) / 10;
export const ADD_SHEET = 'Added lines';

/** importId:file:sheet:row (sheet / row may be missing on headings) */
export function parseSrc(src: string): { imp: string; fi: number; si: number | null; row: number | null } | null {
  const p = src.split(':');
  if (p.length < 2 || !p[0]) return null;
  const fi = Number(p[1]);
  if (!Number.isInteger(fi) || fi < 0) return null;
  const si = p.length > 2 ? Number(p[2]) : NaN;
  const row = p.length > 3 ? Number(p[3]) : NaN;
  return { imp: p[0], fi, si: Number.isInteger(si) && si >= 0 ? si : null, row: Number.isInteger(row) && row > 0 ? row : null };
}

/** the import records of a project: importId -> its files (as written by planToOps) */
export function parseImports(raw: Map<string, string> | undefined): Map<string, ImportFile[]> {
  const out = new Map<string, ImportFile[]>();
  for (const [id, v] of raw ?? []) {
    try {
      const a = JSON.parse(v);
      if (Array.isArray(a)) out.set(id, a.filter((f) => f && typeof f.name === 'string' && Array.isArray(f.sheets)));
    } catch { /* a damaged record: that import can't be filled */ }
  }
  return out;
}

/** a row of either model, reduced to what filling needs */
interface Row { id: string; par: string | null; kind: 'group' | 'item' | 'note'; src: string; ref: string; desc: string; unit: string; q0: number | null; qs: number | null; qa: '' | 'a' | 'n' | 'g'; loc: string; by: string; gone: boolean }

function targetsOf(rows: Row[], imports: Map<string, ImportFile[]>, people?: ReadonlyMap<string, Split>): FillTarget[] {
  const who = (r: Row) => { const s = r.qs === null ? undefined : people?.get(r.id); return s ? { who: s } : {}; };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const targets = new Map<string, FillTarget>();
  const target = (imp: string, fi: number): FillTarget | null => {
    const key = imp + ':' + fi;
    let t = targets.get(key);
    if (!t) {
      const file = imports.get(imp)?.[fi];
      if (!file) return null;
      t = { key, file, lines: [], adds: [] };
      targets.set(key, t);
    }
    return t;
  };
  // the file a line belongs to: its own src, else the nearest heading above that came from a file
  const home = (r: Row): { t: FillTarget | null; bill: string } => {
    let bill = '';
    let cur: Row | undefined = r;
    for (let guard = 0; cur && guard < 64; guard++, cur = cur.par ? byId.get(cur.par) : undefined) {
      if (cur !== r && cur.kind === 'group' && !bill && cur.qa !== 'g') bill = [cur.ref, cur.desc].filter(Boolean).join(' ');
      const s = cur.src ? parseSrc(cur.src) : null;
      if (s) return { t: target(s.imp, s.fi), bill };
    }
    return { t: null, bill };
  };
  const loose: FillAdd[] = [];
  for (const r of rows) {
    if (r.gone || r.kind !== 'item' || r.qa === 'n') continue;
    const s = r.src ? parseSrc(r.src) : null;
    if (s && s.si !== null && s.row !== null && r.qa !== 'a') {
      const t = target(s.imp, s.fi);
      if (t) { t.lines.push({ si: s.si, row: s.row, ref: r.ref, desc: r.desc, q0: r.q0, qs: r.qs, id: r.id, unit: r.unit, ...who(r) }); continue; }
    }
    // not from a file: an additional item from a QS always; a line added here only if it was measured
    if (r.qa !== 'a' && r.qs === null) continue;
    const h = home(r);
    const add: FillAdd = { kind: r.qa === 'a' ? 'qs' : 'app', bill: h.bill, loc: r.loc, ref: r.ref, desc: r.desc, unit: r.unit, qs: r.qs, by: r.by, id: r.id, ...who(r) };
    if (h.t) h.t.adds.push(add); else loose.push(add);
  }
  const list = [...targets.values()].filter((t) => t.lines.length || t.adds.length);
  // lines with no file above them: with the first file (most projects have one)
  if (loose.length && list.length) list[0].adds.push(...loose);
  return list;
}

/** the estimation project: the Take-off column (every linked take-off project). `people`: bridge.ts takeoffPeople of the same
 *  take-offs - a column per person (left out: the total alone) */
export function targetsFromBoq(m: BoqModel, people?: ReadonlyMap<string, Split>): FillTarget[] {
  const rows: Row[] = [];
  for (const n of m.byId.values()) rows.push(rowOfNode(n));
  return targetsOf(rows, parseImports(m.imports), people);
}
function rowOfNode(n: BoqNode): Row {
  return {
    id: n.id, par: n.parent, kind: n.type === 'group' ? 'group' : n.type === 'item' ? 'item' : 'note', src: n.src, ref: n.ref, desc: n.desc, unit: n.unit,
    q0: n.q0, qs: n.tq, qa: n.qa ? n.qa.k : '', loc: n.qa?.loc ?? '', by: n.qa?.by ?? '', gone: n.deleted,
  };
}

/** the take-off project's copy of the BOQ: what this take-off measured per line. `people`: peoplesplit.ts splitTargets */
export function targetsFromMirror(
  mirror: Iterable<{ id: string; bt: 'group' | 'item' | 'note'; par: string | null; src: string; ref: string; desc: string; unit: string; qty: number | null; q0?: number | null; qa: '' | 'a' | 'n' | 'g'; loc: string; qby: string }>,
  imports: Map<string, string>,
  totals: Map<string, number>,
  people?: ReadonlyMap<string, Split>,
  /** v0.26 boqwaste.ts lineWaste */
  waste?: ReadonlyMap<string, number>,
): FillTarget[] {
  const rows: Row[] = [];
  for (const r of mirror) {
    const t = totals.get(r.id);
    // the consultant's quantity at import (a copy made by an older app has none: the BOQ quantity stands in)
    rows.push({ id: r.id, par: r.par, kind: r.bt, src: r.src, ref: r.ref, desc: r.desc, unit: r.unit, q0: r.q0 !== undefined ? r.q0 : r.qty, qs: t === undefined ? null : t, qa: r.qa, loc: r.loc, by: r.qby, gone: false });
  }
  const list = targetsOf(rows, parseImports(imports), people);
  if (waste?.size) for (const t of list) for (const l of [...t.lines, ...t.adds]) { const w = l.id !== undefined && l.qs !== null ? waste.get(l.id) : undefined; if (w !== undefined) l.waste = w; }
  return list;
}

/** a line's shares as they are written, to 3 decimals (a quantity with nobody's name on it: "not known") */
const sharesOf = (qs: number, who?: Split) => round3(who ?? new Map([['', qs]]), qs);
/** who has a column in this file's copy, and for how many of its lines: the people with a quantity in it, by name, "Not
 *  known" last. The same columns on every sheet. Two people with one name: the username is added. */
export interface FillPerson { username: string; head: string; lines: number }
export function peopleOf(t: Pick<FillTarget, 'lines' | 'adds'>, nameOf: (username: string) => string = (u) => u): FillPerson[] {
  const n = new Map<string, number>(), all = [...t.lines, ...t.adds];
  if (!all.some((l) => l.who)) return []; // (worked out without the people: the total alone)
  for (const l of all) if (l.qs !== null) for (const [u, v] of sharesOf(l.qs, l.who)) if (v) n.set(u, (n.get(u) ?? 0) + 1);
  const name = (u: string) => (u ? nameOf(u).trim() || u : 'Not known');
  const same = new Map<string, number>();
  for (const u of n.keys()) { const k = norm(name(u)); same.set(k, (same.get(k) ?? 0) + 1); }
  return [...n].map(([u, lines]) => ({ username: u, head: `${name(u)}${u && same.get(norm(name(u)))! > 1 ? ` (${u})` : ''} Qty`, lines }))
    .sort((a, b) => (a.username ? 0 : 1) - (b.username ? 0 : 1) || a.head.localeCompare(b.head) || (a.username < b.username ? -1 : 1));
}

// ---------------------------------------------------------------- the workbook

// (text that looks like Excel's own escape, "_x0041_", is written so that it reads as typed - 0.24.0, C3-3)
const esc = (s: string) => s.replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (x: number) => String(Number(x.toPrecision(15)));
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
const same = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

/** workbook sheet name -> its part in the zip ("xl/worksheets/sheet3.xml") */
function sheetParts(files: Record<string, Uint8Array>): { parts: Map<string, string>; wbXml: string; relsXml: string } {
  const wbXml = strFromU8(files['xl/workbook.xml'] ?? new Uint8Array());
  const relsXml = strFromU8(files['xl/_rels/workbook.xml.rels'] ?? new Uint8Array());
  const target = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId=(["'])(.*?)\1/.exec(m[0])?.[2];
    const t = /\bTarget=(["'])(.*?)\1/.exec(m[0])?.[2];
    if (id && t) target.set(id, t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, ''));
  }
  const parts = new Map<string, string>();
  for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
    const name = /\bname="([^"]*)"/.exec(m[0])?.[1];
    const rid = /\b\w+:id="([^"]*)"/.exec(m[0])?.[1];
    if (name !== undefined && rid && target.has(rid)) parts.set(decodeXml(name), target.get(rid)!);
  }
  return { parts, wbXml, relsXml };
}

/** every row of a sheet and its cells as written, one without an address where Excel reads it: after the one before it */
function eachRow(xml: string, f: (r: number, cells: { c: number; x: string }[]) => void): void {
  let r = 0;
  for (const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) { r = rowNo(m[1], r); f(r, cellsIn(m[2] ?? '')); }
}
const rowNo = (attrs: string, before: number) => { const r = /\sr="(\d+)"/.exec(attrs)?.[1]; return r ? Number(r) : before + 1; };
function cellsIn(inner: string): { c: number; x: string }[] {
  let c = 0;
  return [...inner.matchAll(/<c(?=[\s>/])([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g)].map((m) => { const a = /\sr="([A-Z]+)\d+"/.exec(m[1])?.[1]; c = a ? cellRef(a + '1').c : c + 1; return { c, x: m[0] }; });
}

/** the last column used on a sheet: cells (styled empty ones too), merged ranges and the stated dimension */
function lastCol(xml: string): number {
  let max = 0;
  eachRow(xml, (_r, cells) => { for (const x of cells) max = Math.max(max, x.c); });
  for (const m of xml.matchAll(/<mergeCell\b[^>]*\bref="[A-Z]+\d+:([A-Z]+)\d+"/g)) max = Math.max(max, cellRef(m[1] + '1').c);
  const d = /<dimension\b[^>]*\bref="[A-Z]+\d+:([A-Z]+)\d+"/.exec(xml);
  if (d) max = Math.max(max, cellRef(d[1] + '1').c);
  return max;
}

/** `make`: put the row in where the file has none */
interface CellOut { row: number; cells: string; make?: boolean }

/** new cells added at the end of their rows (they are right of every used column, so the order stays right) */
function patchRows(xml: string, out: Map<number, CellOut>): { xml: string; missing: number[] } {
  const done = new Set<number>();
  const make = [...out.values()].filter((o) => o.make).sort((a, b) => a.row - b.row);
  let r = 0;
  const res = xml.replace(/<row\b([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g, (whole, attrs: string, _end: string, inner: string | undefined) => {
    r = rowNo(attrs, r);
    let put = '';
    while (make.length && make[0].row <= r) { const n = make.shift()!; if (n.row < r) { done.add(n.row); put += `<row r="${n.row}">${n.cells}</row>`; } }
    const o = out.get(r);
    if (!o) return put + whole;
    done.add(r);
    // "spans" is a hint of the columns used: it no longer holds
    const a = attrs.replace(/\s+spans="[^"]*"/, '');
    return `${put}<row${a}>${inner ?? ''}${o.cells}</row>`;
  });
  return { xml: res, missing: [...out.keys()].filter((r) => !done.has(r)) };
}

/** the style of each row's cell in a column (so the new cells look like the consultant's quantity cells); null: none, Excel's
 *  own "General", which shows a figure's decimals as they are */
function stylesOf(xml: string, col: number): (row: number) => number | null {
  const at = new Map<number, number>();
  eachRow(xml, (r, cells) => { const s = /^<c\b[^>]*?\ss="(\d+)"/.exec(cells.find((x) => x.c === col)?.x ?? '')?.[1]; if (s) at.set(r, Number(s)); });
  return (row) => at.get(row) ?? null;
}
const sAttr = (s: number | null) => (s === null ? '' : ` s="${s}"`);
/** does this line show whole numbers when the consultant's cell does: counted, or no unit that is measured, and every figure whole */
const isWhole = (l: { unit?: string; who?: Split; qs: number | null }, diff: number): boolean => {
  const ms = measureForUnit(l.unit ?? '');
  return (ms === null || ms === 'cnt') && [diff, l.qs ?? 0, ...(l.who ? sharesOf(l.qs ?? 0, l.who).values() : [])].every((v) => Math.abs(v - Math.round(v)) < 5e-4);
};

const strCell = (ref: string, text: string, s = '') => `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
const numCell = (ref: string, v: number, s = '') => `<c r="${ref}"${s}><v>${num(v)}</v></c>`;

/** a figure per person, their SUM and what follows from it: the new cells of one line. The columns start at `c1` */
function peopleCells(row: number, c1: number, people: FillPerson[], l: { qs: number | null; who?: Split }, s: string): { cells: string; total: number } {
  if (l.qs === null) return { cells: '', total: 0 };
  const T = colName(c1 + people.length) + row;
  if (!people.length) return { cells: numCell(T, l.qs, s), total: l.qs };
  const who = sharesOf(l.qs, l.who);
  // (whole thousandths added up: the total is what the columns come to, digit for digit)
  let k = 0;
  const cells = people.map((p, i) => { const v = who.get(p.username); if (v === undefined) return ''; k += Math.round(v * 1000); return numCell(colName(c1 + i) + row, v, s); }).join('');
  const total = k / 1000, from = colName(c1) + row, to = colName(c1 + people.length - 1) + row;
  return { cells: cells + `<c r="${T}"${s}><f>SUM(${from === to ? from : from + ':' + to})</f><v>${num(total)}</v></c>`, total };
}

const EARLIER = 'This is a filled copy made earlier (it has our quantity columns already). Pick the consultant\'s own file.';
/** a line on row 1 leaves no row for our headings: they are said in one cell after our columns, which ends like this */
const NO_ROW_HEAD = `, ${DIFF_HEAD}`;
/** one of our own filled copies, of this version or an older one: filling it again would put the figures in twice. Told by the headings that
 *  are always ours, never by the total's: that one can have any name, also one the consultant uses */
function isFilledCopy(rows: RowCells): boolean {
  for (const cells of rows.values()) {
    const t = Object.values(cells).map((x) => (typeof x?.v === 'string' ? x.v.trim() : ''));
    if (t.includes(DIFF_HEAD) || t.some((x) => x.endsWith(NO_ROW_HEAD)) || (t.includes('Kind') && t.includes('Added by'))) return true;
  }
  return false;
}

/**
 * Rows put in or taken out since the import (0.24.0): every line below reads as another one, and one that reads like its
 * neighbour would pass for itself and take the neighbour's figure - so there is no copy at all. Told by the lines that
 * are not in their rows standing next to each other, or being more than a handful; fewer, apart, are odd rows (left out
 * and listed, as before). Counted over the whole file.
 */
const ODD_ROWS = 5;
function movedOn(sheets: { lines: FillLine[]; held: Set<FillLine> }[]): string | null {
  let moved = 0, held = 0, together = false;
  for (const x of sheets) {
    let before = true;
    for (const l of [...x.lines].sort((a, b) => a.row - b.row)) {
      const here = x.held.has(l);
      if (here) held++; else { moved++; if (!before) together = true; }
      before = here;
    }
  }
  if (!together && moved <= ODD_ROWS) return null;
  return `This file has changed since it was imported: ${moved.toLocaleString('en-US')} lines are no longer in the rows they were read from, so no copy was made.${held ? '' : ' Is it the same file?'} Use “Replace with a new issue…” in BOQ ▾ with this file first (links stay on the matching items), then make the copy.`;
}

/**
 * The filled copy of one consultant file. `bytes` = the consultant's .xlsx / .xlsm as it is on disk; the
 * result is a new workbook (the caller writes it to a NEW file). `nameOf`: the name people see for a username.
 */
export function fillWorkbook(bytes: Uint8Array, t: FillTarget, nameOf?: (username: string) => string, totalHead = QS_HEAD): FillResult {
  const files = unzipWorkbook(bytes);
  if (!files['xl/workbook.xml']) throw new Error('This is not an Excel workbook (.xlsx / .xlsm).');
  // v0.16.3 (fresh-eyes review): a workbook written by another program in a form this doesn't patch safely
  // (prefixed tags "<x:row>", single-quoted attributes): refused with the way round - never a copy that is
  // half filled, or a sheet added that Excel doesn't list
  const odd = (xml: string) => /<[a-zA-Z]\w*:(workbook|sheets|sheet|worksheet|sheetData|row|c)\b/.test(xml) || /<(sheet|row|c)\b[^>]*\s(r|name|r:id|sheetId)='/.test(xml);
  const OTHER = 'This workbook was saved by another program in a form the Filled Copy does not change safely. Open it in Excel, Save As .xlsx, and pick that copy.';
  if (odd(strFromU8(files['xl/workbook.xml']))) throw new Error(OTHER);
  const wb = readXlsx(bytes);
  const { parts, wbXml, relsXml } = sheetParts(files);
  const res: FillResult = { bytes, filled: 0, blank: 0, skipped: [], added: 0, addSheet: null };
  for (const s of wb.sheetNames) if (s.name.startsWith(ADD_SHEET) || t.file.sheets.some((x) => x.name === s.name)) if (isFilledCopy(wb.sheet(s.name).rows as RowCells)) throw new Error(EARLIER);
  const styles = numStyles(files['xl/styles.xml'] ? strFromU8(files['xl/styles.xml']) : '');
  const people = peopleOf(t, nameOf), wasted = [...t.lines, ...t.adds].some((l) => l.waste !== undefined), heads = [...people.map((p) => p.head), totalHead, ...(wasted ? [WASTE_HEAD] : [])];
  const bySheet = new Map<number, FillLine[]>();
  for (const l of t.lines) { const at = bySheet.get(l.si); if (at) at.push(l); else bySheet.set(l.si, [l]); }
  const read: { lines: FillLine[]; held: Set<FillLine> }[] = [];
  for (const [si, lines] of bySheet) {
    const sp = t.file.sheets[si];
    const part = sp ? parts.get(sp.name) : undefined;
    const qc = sp?.cols?.qty;
    if (!sp || !part || !files[part] || !qc) {
      for (const l of lines) res.skipped.push({ sheet: sp?.name ?? '?', row: l.row, ref: l.ref, why: !qc && part ? 'no quantity column was read at import' : 'the sheet is not in this file' });
      continue;
    }
    const ws = wb.sheet(sp.name);
    let xml = strFromU8(files[part]);
    if (odd(xml)) throw new Error(OTHER);
    // v0.16.2 (QA hunt BUG-001): the columns as they are in THIS file - a column inserted or deleted since the
    // import moves the quantity: found again from the sheet's own header row, as the importer finds it (the
    // import's columns only if the header can't be read)
    const { cols, useNow, held, headerRow } = columnsNow(lines, ws.rows as RowCells, sp, wb);
    read.push({ lines, held });
    const qc2 = cols.qty!;
    const qcol = colName(qc2), c1 = lastCol(xml) + 1, ct = c1 + people.length, Q = colName(ct), W = colName(ct + 1), nd = ct + (wasted ? 2 : 1), D = colName(nd);
    if (nd + 1 > 16384) throw new Error(`The sheet “${sp.name}” is used up to Excel's last column: there is no room for the quantities. Delete the empty columns at its end and save it.`);
    const styleOf = stylesOf(xml, qc2);
    const out = new Map<number, CellOut>();
    for (const l of lines) {
      const cells = ws.rows.get(l.row);
      const qv = cells?.[qc2]?.v;
      if (!held.has(l)) { res.skipped.push({ sheet: sp.name, row: l.row, ref: l.ref, why: 'that row holds something else now (the file changed since the import)' }); continue; }
      if (l.qs === null) { res.blank++; continue; }
      const bq = qtyOf(qv) ?? 0, theirs = styleOf(l.row);
      // (0.24.0: "#,##0" would show 12.4 and 7.4 as 12, 7 and 20)
      const s = sAttr(theirs === null || isWhole(l, l.qs - bq) ? theirs : styles.two(theirs));
      const w = peopleCells(l.row, c1, people, l, s);
      // (0.21 Deep ritual) their quantity typed as text ("2,298"): the difference as a figure - a formula on a
      // text cell depends on Excel's regional settings
      out.set(l.row, { row: l.row, cells: w.cells + (l.waste !== undefined ? numCell(W + l.row, pct1(l.waste), sAttr(theirs === null ? theirs : styles.two(theirs))) : '') + (typeof qv === 'number' || qv == null || qv === '' ? `<c r="${D}${l.row}"${s}><f>${Q}${l.row}-${qcol}${l.row}</f><v>${num(w.total - bq)}</v></c>` : numCell(D + l.row, w.total - bq, s)) });
      res.filled++;
    }
    // our headings, always: a copy without them would not be known as one when it is picked again (0.24.0). No heading row
    // known, or a line on it: the row above the first line; none above it: one cell after our columns
    const at = new Set(lines.map((l) => l.row)), first = Math.min(...at), known = (useNow ? headerRow : 0) || sp.headerRow || headerRow;
    const hr = known > 0 && !at.has(known) ? known : first - 1;
    if (hr > 0) {
      const s = sAttr(styleOf(hr));
      out.set(hr, { row: hr, make: true, cells: [...heads, DIFF_HEAD].map((h, i) => strCell(colName(c1 + i) + hr, h, s)).join('') });
    } else {
      const w = out.get(first), text = strCell(colName(nd + 1) + first, `Columns ${colName(c1)} to ${D}: ${[...heads, DIFF_HEAD].join(', ')}`);
      out.set(first, { row: first, make: true, cells: (w?.cells ?? '') + text });
    }
    const p = patchRows(xml, out);
    xml = widenCols(p.xml, [...heads, DIFF_HEAD].map((_h, i) => colName(c1 + i)), 16);
    for (const r of p.missing) {
      const l = lines.find((x) => x.row === r);
      if (l && l.qs !== null) { res.filled--; res.skipped.push({ sheet: sp.name, row: r, ref: l.ref, why: 'the row is empty in the file' }); }
    }
    xml = xml.replace(/(<dimension\b[^>]*\bref="[A-Z]+\d+:)[A-Z]+(\d+")/, `$1${D}$2`);
    files[part] = strToU8(xml);
  }
  // (nothing has left this function yet: a file whose rows moved gives no copy)
  const changed = movedOn(read);
  if (changed) throw new Error(changed);
  const st = styles.xml();
  if (st !== null) files['xl/styles.xml'] = strToU8(st);
  if (t.adds.length) Object.assign(res, addSheet(files, wbXml, relsXml, ADD_SHEET, {
    title: 'Lines the consultant\'s BOQ does not have (from Goldline Takeoff)',
    head: ['Kind', 'Bill', 'Location', 'Item', 'Description', 'Unit', ...heads, 'Added by'],
    widths: [20, 28, 28, 10, 60, 8, ...heads.map(() => 14), 20],
    rows: t.adds.map((a) => [a.kind === 'qs' ? 'Additional - QS' : 'Added in Goldline Takeoff', a.bill, a.loc, a.ref, a.desc, a.unit, (r: number) => peopleCells(r, 7, people, a, '').cells, ...people.map(() => null), ...(wasted ? [a.waste !== undefined ? pct1(a.waste) : null] : []), a.by]),
  }));
  // the same order as the consultant's zip (the new sheet last); the parts compress as usual
  const z: Zippable = {};
  for (const [k, v] of Object.entries(files)) z[k] = [v, { level: /\.(png|jpe?g|gif|emf|wmf|bin)$/i.test(k) ? 0 : 6 }];
  res.bytes = zipSync(z);
  return res;
}

/** the extra sheet: lines the consultant's BOQ doesn't have */
/** (a function: cells written as they are, for its own column on) */
interface AddTable { title: string; head: string[]; widths: number[]; rows: (string | number | null | ((row: number) => string))[][] }
function addSheet(files: Record<string, Uint8Array>, wbXml: string, relsXml: string, base: string, tbl: AddTable): { added: number; addSheet: string } {
  const names = new Set([...wbXml.matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => decodeXml(m[1]).toLowerCase()));
  let name = base;
  for (let i = 2; names.has(name.toLowerCase()); i++) name = `${base} ${i}`;
  let n = 1;
  while (files[`xl/worksheets/sheet${n}.xml`]) n++;
  const part = `xl/worksheets/sheet${n}.xml`;
  // the same namespaces / relationship type / content type as the consultant's own sheets (transitional or strict)
  const anySheet = Object.keys(files).find((k) => /^xl\/worksheets\/[^/]+\.xml$/.test(k));
  const ns = (anySheet && /<worksheet\b[^>]*\bxmlns="([^"]*)"/.exec(strFromU8(files[anySheet]))?.[1]) || 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relType = /Type="([^"]*\/worksheet)"/.exec(relsXml)?.[1] || 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet';
  const ctXml = strFromU8(files['[Content_Types].xml'] ?? new Uint8Array());
  const ct = /ContentType="([^"]*spreadsheetml\.worksheet\+xml)"/.exec(ctXml)?.[1] || 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
  const rows: string[] = [];
  const row = (r: number, cells: string) => rows.push(`<row r="${r}">${cells}</row>`);
  row(1, strCell('A1', tbl.title));
  row(3, tbl.head.map((h, i) => strCell(colName(i + 1) + 3, h)).join(''));
  tbl.rows.forEach((v, i) => {
    const r = i + 4;
    row(r, v.map((x, j) => (typeof x === 'function' ? x(r) : typeof x === 'number' ? numCell(colName(j + 1) + r, x) : x ? strCell(colName(j + 1) + r, x) : '')).join(''));
  });
  const cols = tbl.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="${ns}"><cols>${cols}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`;
  files[part] = strToU8(sheetXml);
  const rid = 'rIdTakeoffFill' + n;
  if (!relsXml.includes('</Relationships>') || !wbXml.includes('</sheets>') || !strFromU8(files['[Content_Types].xml'] ?? new Uint8Array()).includes('</Types>')) {
    throw new Error('This workbook was saved by another program in a form the Filled Copy does not change safely. Open it in Excel, Save As .xlsx, and pick that copy.');
  }
  files['xl/_rels/workbook.xml.rels'] = strToU8(relsXml.replace('</Relationships>', `<Relationship Id="${rid}" Type="${relType}" Target="worksheets/sheet${n}.xml"/></Relationships>`));
  // the relationships namespace, declared on the new entry itself (Excel declares it on the root, openpyxl on each
  // sheet entry: declaring it again is always valid)
  const pre = /<sheet\b[^>]*\b(\w+):id="/.exec(wbXml)?.[1] ?? 'r';
  const relNs = new RegExp(`xmlns:${pre}="([^"]*)"`).exec(wbXml)?.[1] ?? 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ids = [...wbXml.matchAll(/<sheet\b[^>]*\bsheetId="(\d+)"/g)].map((m) => Number(m[1]));
  const sid = (ids.length ? Math.max(...ids) : 0) + 1;
  files['xl/workbook.xml'] = strToU8(wbXml.replace('</sheets>', `<sheet xmlns:${pre}="${relNs}" name="${esc(name)}" sheetId="${sid}" ${pre}:id="${rid}"/></sheets>`));
  files['[Content_Types].xml'] = strToU8(ctXml.replace('</Types>', `<Override PartName="/${part}" ContentType="${ct}"/></Types>`));
  return { added: tbl.rows.length, addSheet: name };
}

/** "BOQ Vol 3.xlsx" -> "BOQ Vol 3 - Filled Copy.xlsx" (.xlsm stays .xlsm); of every take-off on the BOQ: "... - Combined Filled Copy.xlsx" */
export function filledName(name: string, combined = false): string {
  const m = /^(.*?)(\.xlsx|\.xlsm)?$/i.exec(name)!;
  return `${m[1]} - ${combined ? 'Combined ' : ''}Filled Copy${m[2] ?? '.xlsx'}`;
}

// ---------------------------------------------------------------- 0.21 (M3-03 a): the PRICED copy
// The consultant's file, a NEW copy, with our printed selling rates and amounts in their own rate and amount
// columns (amount = printed rate x quantity; a formula they have in the amount cell is kept, with its value).
// Items not priced as such (included, n/a, excluded...) get their wording in the amount cell. The same
// safety as the Filled Copy: a row that no longer holds its line is refused, never written into. Lines the
// consultant's BOQ doesn't have go on their own sheet with their rates. Excel works the totals out again
// when the copy is opened (fullCalcOnLoad).
export const PRICED_SHEET = 'Takeoff priced lines';
export interface PriceOf { rate: number | null; amount: number | null; text: string | null }
export interface PriceLine extends FillLine { p: PriceOf; /** the BOQ quantity here (null: a lump sum) */ qty?: number | null }
export interface PriceAdd extends FillAdd { p: PriceOf; qty: number | null }
export interface PriceTarget { key: string; file: ImportFile; lines: PriceLine[]; adds: PriceAdd[] }
export interface PriceResult {
  bytes: Uint8Array;
  /** lines written with a rate and amount / with a wording */
  priced: number;
  texts: number;
  /** Σ of the amounts written (rows of the consultant's sheets + the extra sheet) */
  total: number;
  skipped: { sheet: string; row: number; ref: string; why: string }[];
  added: number;
  addSheet: string | null;
  /** sheets with no rate / amount column: written in two new columns at the end */
  newCols: string[];
  /** amounts written as figures in place of their formula: a lump sum, or their quantity differs from ours */
  asValues: number;
}

/** the priced copy's targets: every item with a price (`priceOf` null = nothing to write) */
export function priceTargetsFromBoq(m: BoqModel, priceOf: (n: BoqNode) => PriceOf | null): PriceTarget[] {
  const rows: Row[] = [];
  const pr = new Map<string, PriceOf>();
  for (const n of m.byId.values()) {
    const r = rowOfNode(n);
    if (n.type === 'item') {
      const p = priceOf(n);
      if (p) pr.set(n.id, p);
      // (the fill rule adds lines made here only when "measured": every priced one is)
      r.qs = p ? 0 : null;
      if (!p && r.qa === 'a') r.gone = true;
    }
    rows.push(r);
  }
  return targetsOf(rows, parseImports(m.imports)).map((t) => ({
    key: t.key, file: t.file,
    lines: t.lines.filter((l) => l.id && pr.has(l.id)).map((l) => ({ ...l, p: pr.get(l.id!)!, qty: m.byId.get(l.id!)?.qty ?? null })),
    adds: t.adds.filter((a) => a.id && pr.has(a.id)).map((a) => ({ ...a, p: pr.get(a.id!)!, qty: m.byId.get(a.id!)?.qty ?? null })),
  })).filter((t) => t.lines.length || t.adds.length);
}

const strInto = (ref: string, text: string, old: string | null) => {
  const s = old ? /\bs="(\d+)"/.exec(old)?.[1] : undefined;
  return strCell(ref, text, s ? ` s="${s}"` : '');
};

/**
 * Shared formulas (Excel saves a filled-down "=C5*E5" as one master + children): a master cell whose formula
 * is about to go would take every child's formula with it. Its group is written out as plain formulas first,
 * each child's references moved by its offset from the master (review M3 F4).
 */
function expandShared(xml: string, drop: Set<string>): string {
  const groups = new Set<string>();
  const master = new Map<string, { r: number; c: number; f: string }>();
  for (const m of xml.matchAll(/<c\b[^>]*?\br="([A-Z]+\d+)"[^>]*>\s*<f\b([^>]*)>([^<]*)<\/f>/g)) {
    const a = m[2];
    if (!/\bt="shared"/.test(a) || !/\bref="/.test(a)) continue;
    const si = /\bsi="(\d+)"/.exec(a)?.[1];
    if (si === undefined) continue;
    const at = cellRef(m[1]);
    master.set(si, { r: at.r, c: at.c, f: m[3] });
    if (drop.has(m[1])) groups.add(si);
  }
  if (!groups.size) return xml;
  // the master: a plain formula; each child: its own formula, moved
  return xml.replace(/(<c\b[^>]*?\br="([A-Z]+\d+)"[^>]*>\s*)<f\b([^>]*?)(?:\/>|>([^<]*)<\/f>)/g, (whole, head: string, ref: string, a: string) => {
    if (!/\bt="shared"/.test(a)) return whole;
    const si = /\bsi="(\d+)"/.exec(a)?.[1];
    if (si === undefined || !groups.has(si)) return whole;
    const mst = master.get(si)!;
    const at = cellRef(ref);
    return `${head}<f>${shiftFormula(mst.f, at.r - mst.r, at.c - mst.c)}</f>`;
  });
}
/** many rows' cells in one pass over the sheet (review M3 F11: one regex per line was minutes on a big BOQ) */
function setRowsCells(xml: string, rows: Map<number, Map<number, (old: string | null) => string>>): { xml: string; found: Set<number> } {
  const found = new Set<number>();
  let r = 0;
  const out = xml.replace(/<row\b([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g, (whole, attrs: string, _e: string, inner: string | undefined) => {
    r = rowNo(attrs, r);
    const cells = rows.get(r);
    if (!cells) return whole;
    found.add(r);
    // (a cell without an address keeps its place - 0.24.0, bug hunt S4-4: it was dropped. The one before it is always
    // there still: written again at most, never taken out)
    const have = cellsIn(inner ?? '');
    const keep = have.filter((h) => !cells.has(h.c));
    for (const [c, mk] of cells) keep.push({ c, x: mk(have.find((h) => h.c === c)?.x ?? null) });
    keep.sort((a, b) => a.c - b.c);
    return `<row${attrs.replace(/\s+spans="[^"]*"/, '')}>${keep.map((k) => k.x).join('')}</row>`;
  });
  return { xml: out, found };
}
const numAs = (ref: string, v: number, old: string | null, keepF: boolean) => {
  const s = old ? /\bs="(\d+)"/.exec(old)?.[1] : undefined;
  const f = keepF && old ? /<f\b[^>]*\/>|<f\b[^>]*>[\s\S]*?<\/f>/.exec(old)?.[0] : undefined;
  return `<c r="${ref}"${s ? ` s="${s}"` : ''}>${f ?? ''}<v>${num(v)}</v></c>`;
};

/** the priced copy of one consultant file (the caller writes it to a NEW file) */
export function pricedWorkbook(bytes: Uint8Array, t: PriceTarget): PriceResult {
  const files = unzipWorkbook(bytes);
  if (!files['xl/workbook.xml']) throw new Error('This is not an Excel workbook (.xlsx / .xlsm).');
  const OTHER = 'This workbook was saved by another program in a form the priced copy does not change safely. Open it in Excel, Save As .xlsx, and pick that copy.';
  const odd = (xml: string) => /<[a-zA-Z]\w*:(workbook|sheets|sheet|worksheet|sheetData|row|c)\b/.test(xml) || /<(sheet|row|c)\b[^>]*\s(r|name|r:id|sheetId)='/.test(xml);
  if (odd(strFromU8(files['xl/workbook.xml']))) throw new Error(OTHER);
  const wb = readXlsx(bytes);
  const { parts, wbXml, relsXml } = sheetParts(files);
  const res: PriceResult = { bytes, priced: 0, texts: 0, total: 0, skipped: [], added: 0, addSheet: null, newCols: [], asValues: 0 };
  const bySheet = new Map<number, PriceLine[]>();
  for (const l of t.lines) { const at = bySheet.get(l.si); if (at) at.push(l); else bySheet.set(l.si, [l]); }
  for (const [si, lines] of bySheet) {
    const sp = t.file.sheets[si];
    const part = sp ? parts.get(sp.name) : undefined;
    if (!sp || !part || !files[part] || !sp.cols?.qty) {
      for (const l of lines) res.skipped.push({ sheet: sp?.name ?? '?', row: l.row, ref: l.ref, why: !sp?.cols?.qty && part ? 'no quantity column was read at import' : 'the sheet is not in this file' });
      continue;
    }
    const ws = wb.sheet(sp.name);
    let xml = strFromU8(files[part]);
    if (odd(xml)) throw new Error(OTHER);
    // the columns as they are now (as the Filled Copy finds them), else the import's
    const { cols, held, headerRow } = columnsNow(lines, ws.rows as RowCells, sp, wb);
    let rc = cols.rate, ac = cols.amt;
    const plan = new Map<number, Map<number, (o: string | null) => string>>();
    if (!rc || !ac) {
      // no rate / amount column in this sheet: two new columns at the end, headed
      const c1 = lastCol(xml) + 1;
      rc = c1; ac = c1 + 1;
      res.newCols.push(sp.name);
      const hr = headerRow || sp.headerRow || 0;
      if (hr > 0) plan.set(hr, new Map([[rc, (o) => strInto(colName(rc!) + hr, 'Takeoff Rate', o)], [ac, (o) => strInto(colName(ac!) + hr, 'Takeoff Amount', o)]]));
    }
    const drop = new Set<string>();
    const planned: { l: PriceLine; amount: number | null; text: boolean; value: boolean }[] = [];
    for (const l of lines) {
      if (!held.has(l)) { res.skipped.push({ sheet: sp.name, row: l.row, ref: l.ref, why: 'that row holds something else now (the file changed since the import)' }); continue; }
      const R = colName(rc!) + l.row, A = colName(ac!) + l.row;
      const cells = plan.get(l.row) ?? new Map<number, (o: string | null) => string>();
      if (l.p.text !== null) {
        cells.set(ac!, (o) => strInto(A, l.p.text!, o));
        drop.add(A);
        planned.push({ l, amount: null, text: true, value: false });
      } else {
        // their amount formula stays when it gives our amount: their quantity is ours (a lump sum - no
        // quantity - or a quantity that differs would work out something else: the figure is written, F5)
        const theirQ = ws.rows.get(l.row)?.[cols.qty!]?.v;
        const keepF = l.qty !== null && l.qty !== undefined && typeof theirQ === 'number' && same(theirQ, l.qty);
        if (l.p.rate !== null) { cells.set(rc!, (o) => numAs(R, l.p.rate!, o, false)); drop.add(R); }
        if (l.p.amount !== null) { cells.set(ac!, (o) => numAs(A, l.p.amount!, o, keepF)); if (!keepF) drop.add(A); }
        // (0.21 sweep S5) rate only: their amount formula would put our rate x their quantity into their totals
        else if (l.p.rate !== null) { cells.set(ac!, (o) => strInto(A, 'Rate only', o)); drop.add(A); }
        planned.push({ l, amount: l.p.amount, text: false, value: l.p.amount !== null && !keepF });
      }
      plan.set(l.row, cells);
    }
    xml = expandShared(xml, drop);
    const w = setRowsCells(xml, plan);
    xml = w.xml;
    for (const x of planned) {
      if (!w.found.has(x.l.row)) { res.skipped.push({ sheet: sp.name, row: x.l.row, ref: x.l.ref, why: 'the row is empty in the file' }); continue; }
      if (x.text) res.texts++;
      else { res.priced++; if (x.amount !== null) res.total += x.amount; if (x.value) res.asValues++; }
    }
    if (res.newCols.includes(sp.name)) xml = xml.replace(/(<dimension\b[^>]*\bref="[A-Z]+\d+:)[A-Z]+(\d+")/, `$1${colName(ac!)}$2`);
    files[part] = strToU8(xml);
  }
  let wbx = strFromU8(files['xl/workbook.xml']);
  if (t.adds.length) {
    Object.assign(res, addSheet(files, wbx, strFromU8(files['xl/_rels/workbook.xml.rels'] ?? new Uint8Array()), PRICED_SHEET, {
      title: 'Priced lines the consultant\'s BOQ does not have (from Goldline Takeoff)',
      head: ['Bill', 'Item', 'Description', 'Unit', 'Quantity', 'Rate', 'Amount'],
      widths: [28, 10, 60, 8, 12, 14, 16],
      rows: t.adds.map((a) => [a.bill, a.ref, a.desc, a.unit, a.qty, a.p.text ?? a.p.rate, a.p.text ? null : a.p.amount]),
    }));
    for (const a of t.adds) if (!a.p.text && a.p.amount !== null) res.total += a.p.amount;
    wbx = strFromU8(files['xl/workbook.xml']);
  }
  // the calculation chain lists formula cells: some are figures or words now - Excel builds it again (F4)
  if (files['xl/calcChain.xml']) {
    delete files['xl/calcChain.xml'];
    const rels = strFromU8(files['xl/_rels/workbook.xml.rels'] ?? new Uint8Array());
    files['xl/_rels/workbook.xml.rels'] = strToU8(rels.replace(/<Relationship\b[^>]*\bTarget="[^"]*calcChain\.xml"[^>]*\/>/g, ''));
    const ct = strFromU8(files['[Content_Types].xml'] ?? new Uint8Array());
    files['[Content_Types].xml'] = strToU8(ct.replace(/<Override\b[^>]*\bPartName="\/xl\/calcChain\.xml"[^>]*\/>/g, ''));
  }
  // Excel works every total out again on opening (their collection pages, summaries)
  if (/<calcPr\b/.test(wbx)) wbx = wbx.replace(/<calcPr\b([^>]*?)(\/?)>/, (_m, a: string, sl: string) => `<calcPr${a.replace(/\s+fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${sl}>`);
  else {
    const before = /<(oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b/.exec(wbx);
    wbx = before ? wbx.slice(0, before.index) + '<calcPr fullCalcOnLoad="1"/>' + wbx.slice(before.index) : wbx.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  }
  files['xl/workbook.xml'] = strToU8(wbx);
  const z: Zippable = {};
  for (const [k, v] of Object.entries(files)) z[k] = [v, { level: /\.(png|jpe?g|gif|emf|wmf|bin)$/i.test(k) ? 0 : 6 }];
  res.bytes = zipSync(z);
  return res;
}

/** "BOQ Vol 3.xlsx" -> "BOQ Vol 3 - Priced.xlsx" */
export function pricedName(name: string): string {
  const m = /^(.*?)(\.xls[xm])$/i.exec(name);
  return m ? `${m[1]} - Priced${m[2]}` : `${name} - Priced.xlsx`;
}

/** our two new columns get a readable width - only where the sheet doesn't already size them (their own
 *  column widths are never changed); <col> entries stay sorted and apart, as Excel requires */
export function widenCols(xml: string, letters: string[], width: number): string {
  const idx = (l: string) => [...l].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  const want = letters.map(idx).sort((a, b) => a - b);
  const m = /<cols>([\s\S]*?)<\/cols>/.exec(xml);
  // the sheet's own entries are kept exactly as written (either form: <col .../> or <col ...></col>);
  // ours only go in between, in column order
  const cols: { min: number; max: number; tag: string }[] = [];
  if (m) for (const c of m[1].matchAll(/<col\b[^>]*?(?:\/>|>[\s\S]*?<\/col>)/g)) {
    const min = Number(/\bmin="(\d+)"/.exec(c[0])?.[1]), max = Number(/\bmax="(\d+)"/.exec(c[0])?.[1]);
    cols.push({ min: min || 0, max: max || min || 0, tag: c[0] });
  }
  const add = want.filter((i) => !cols.some((c) => i >= c.min && i <= c.max));
  if (!add.length) return xml;
  let body = m ? m[1] : '';
  for (const i of add) {
    const tag = `<col min="${i}" max="${i}" width="${width}" customWidth="1"/>`;
    const next = cols.find((c) => c.min > i);
    body = next ? body.replace(next.tag, () => tag + next.tag) : body + tag;
    cols.push({ min: i, max: i, tag });
    cols.sort((a, b) => a.min - b.min);
  }
  const block = '<cols>' + body + '</cols>';
  if (m) return xml.replace(m[0], () => block);
  return xml.replace(/<sheetData\b/, block + '<sheetData');
}
