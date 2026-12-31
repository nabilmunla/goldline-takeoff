// v0.29.3: are two files with one sheet number the same drawing? The number alone does not say so: a consultant counts
// each discipline from 1, puts "PART A" / "PART B" or a level in the title, or the number was read short. A wrong "new
// revision" puts one drawing over another with its measurements, a wrong "older revision" leaves a drawing out; a wrong
// "new sheet" is only a sheet too many. So the import takes two files as one drawing only when nothing in their names or
// folders speaks against it, and asks for a check otherwise.
import { normName, undated } from './pairkeys';

const DISC: [RegExp, string][] = [
  [/^(AR|A|ARC|ARCH)$/, 'Architectural'],
  [/^(ST|S|SE|STR|STRUC)$/, 'Structural'],
  [/^(ME|M|MEC|MECH|HVAC|MV)$/, 'Mechanical'],
  [/^(EL|E|ELE|ELEC)$/, 'Electrical'],
  [/^(PL|P|PH|PLB|DR)$/, 'Plumbing & drainage'],
  [/^(FF|FP|FS|FA)$/, 'Fire'],
  [/^(MEP|MP)$/, 'MEP'],
  [/^(LA|LS|L|LAND)$/, 'Landscape'],
  [/^(ID|IN|INT)$/, 'Interiors'],
  [/^(CV|C|CI|CIV|INF)$/, 'Civil'],
  [/^(FA[CÇ]|FC|CW)$/, 'Facade'],
];
/** the discipline a code of a drawing number stands for ('' = none) */
export const discOfCode = (c: string): string => DISC.find(([re]) => re.test(c))?.[1] ?? '';

/** a code that says "drawing" in a full number */
const DOC = /^(DWG|DRG|DR|SK|SKT)$/;
/**
 * The full drawing number at the start of a name, as the sender's register has it: at least two codes, then the number of three
 * digits or more, with "DWG" or a discipline just in front ("F1-ABC-DWG-ELE-01201_Lighting", "F1 - ABC - DWG- VT- 00001",
 * "F1-ABC-ZZ-B1-CI-DWG-01100"). Two different full numbers are two drawings. null = the name has none.
 */
export function fullNumber(name: string): { codes: string[]; rest: string } | null {
  const s = undated(name).replace(/\.pdf$/i, '').replace(/^\s*\d+\s*\)\s*/, '');
  const codes: string[] = [];
  const re = /([A-Za-z0-9.]+)([\s_-]*)/y;
  for (let m = re.exec(s); m && codes.length < 10; m = re.exec(s)) {
    const c = m[1].toUpperCase();
    if (c.length > 9) return null;
    const near = codes.slice(-3);
    if (codes.length >= 2 && /^\d{3,7}[A-Z]?$/.test(c) && near.some((x) => DOC.test(x) || (x.length >= 2 && !!discOfCode(x)))) return { codes: [...codes, c], rest: s.slice(m.index + m[1].length) };
    codes.push(c);
  }
  return null;
}

const FOLDER: [RegExp, string][] = [
  [/\bARCHITECT/, 'Architectural'], [/\bSTRUCT/, 'Structural'], [/\bMECH/, 'Mechanical'], [/\bELECT/, 'Electrical'],
  [/\b(PLUMB|DRAIN)/, 'Plumbing & drainage'], [/\bFIRE\b/, 'Fire'], [/\bMEP\b/, 'MEP'], [/\bLANDSC/, 'Landscape'],
  [/\bINTERIOR/, 'Interiors'], [/\bCIVIL\b/, 'Civil'], [/\bFA[CÇ]ADE/, 'Facade'],
];
/** the discipline the nearest folder names ('' = none does) */
function discOfPath(path: string): string {
  for (const s of path.split(/[\\/]/).slice(0, -1).reverse()) {
    const u = s.toUpperCase().trim(), word = FOLDER.find(([re]) => re.test(u))?.[1] ?? (u.length > 1 ? discOfCode(u) : '');
    if (word) return word;
  }
  return '';
}

/** the building, tower, block… its folders name: drawings of two buildings often have the same file names */
const PLACE = new Set(['tower', 'building', 'block', 'wing', 'villa', 'plot', 'zone', 'sector']);

/** a revision or status mark: "Rev C", "_R02" at the end, "_C02" at the end */
const REV_WORD = /(?:^|[\s_\-(\[.])rev(?:ision)?[\s_.-]*([0-9]{1,3}(?:\.\d{1,2})?|[a-z]\d{0,2})(?=$|[\s_\-)\].])/i;
const REV_END = /[\s_\-(\[.](?:r\.?(\d{1,3})|((?:P|C|T|D|S|IFC|IFT|IFA)\d{1,2}[A-Z]?))\)?$/i;
/** (a stage with its count is one too: "-DD-02", "_IFC-00", "-PDF-P01-") */
const STAGE = /[\s_-](?:PDF[\s_-]P(\d\d)|(?:DD|TD|SD|CD|IFC|IFT)[\s_-]?(\d\d))(?=[\s_.-]|$)/i;
/** …or right behind the number: "A-101_R1_PLAN" */
const REV_HEAD = /^[_-]+((?:R|P|C|T)\d{1,2})(?=[\s_-]|$)/i;
const clean = (name: string) => undated(name).replace(/\.pdf$/i, '').replace(/([\s_-]*\(\d+\)|[\s_-]*copy|[\s_-]*Layout\d+|[\s_-]*(?:signed|stamped|revised|new)|\.)+$/i, '');
/** the revision a name states, to compare ('' = none) */
export function markOf(name: string): string {
  const s = clean(name), w = REV_WORD.exec(s) ?? STAGE.exec(s) ?? REV_END.exec(s);
  return w ? (w[1] ?? w[2]).toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1') : '';
}
/** the name without its revision: equal for two revisions of a file whose name stayed */
export const unmarked = (name: string) => normName(clean(name).replace(REV_WORD, ' ').replace(STAGE, ' ').trim().replace(REV_END, ''));

const NTH: Record<string, string> = { GROUND: '0', GF: '0', G: '0', FIRST: '1', SECOND: '2', THIRD: '3', FOURTH: '4', FIFTH: '5', SIXTH: '6', SEVENTH: '7', EIGHTH: '8', NINTH: '9', TENTH: '10', BASEMENT: 'B', ROOF: 'R', MEZZANINE: 'M', MEZZ: 'M', PODIUM: 'PD' };
const CLASS: Record<string, string> = { LEVEL: 'level', LVL: 'level', LEV: 'level', FLOOR: 'level', PART: 'part', PT: 'part', ZONE: 'zone', TOWER: 'tower', BLOCK: 'block', BUILDING: 'building', BLDG: 'building', WING: 'wing', PHASE: 'phase', SHEET: 'sheet', SHT: 'sheet', AREA: 'area', SECTOR: 'sector', VILLA: 'villa', TYPE: 'type', UNIT: 'unit', CORE: 'core', STAIR: 'stair', PLOT: 'plot', SECTION: 'section', ELEVATION: 'elevation' };
const DIR = /^(NORTH|SOUTH|EAST|WEST)$/;
const PLAIN = new Set('PLAN PLANS DRAWING DRAWINGS LAYOUT LAYOUTS THE AND FOR WITH FLOOR LEVEL SHEET OVERALL GENERAL DETAIL DETAILS SCHEDULE SCHEDULES NOTES TYPICAL ENLARGED IFC IFT IFA TENDER ISSUE'.split(' '));
const num = (v: string) => v.replace(/^([A-Z]*)0+(?=\d)/, '$1');

interface Said { by: Map<string, Set<string>>; words: Set<string> }
/** what a title says that tells drawings apart: its level, part, zone…, other codes, and its words */
function said(title: string): Said {
  const by = new Map<string, Set<string>>(), words = new Set<string>();
  const add = (k: string, v: string) => (by.get(k) ?? by.set(k, new Set()).get(k)!).add(num(v));
  const t = title.toUpperCase().replace(/\b1\s*[:/]\s*\d+\b/g, ' ').split(/[^A-Z0-9]+/).filter(Boolean);
  for (let i = 0; i < t.length; i++) {
    const w = t[i], c = CLASS[w];
    if (c) {
      let got = false;
      // ("LEVEL 1 & 2", "PART A B")
      while (i + 1 < t.length && (/^[A-Z]{0,2}\d{1,3}[A-Z]?$/.test(t[i + 1]) || /^[A-HJ-Z]$/.test(t[i + 1]))) { add(c, c === 'level' ? t[i + 1].replace(/^L(?=\d)/, '') : t[i + 1]); i++; got = true; }
      if (!got && !PLAIN.has(w)) words.add(w);
    } else if (NTH[w] !== undefined && w !== 'G') add('level', NTH[w]);
    else if (/^(L|LVL|LEVEL)\d{1,3}$/.test(w)) add('level', w.replace(/^\D+/, ''));
    else if (DIR.test(w)) add('side', w);
    else if (/\d/.test(w)) add('code', w);
    else if (w.length >= 3 && !PLAIN.has(w)) words.add(w);
  }
  return { by, words };
}
const equal = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));
/** one word in both, also shortened ("ARRANGEMENT" / "ARR") */
const shares = (a: Set<string>, b: Set<string>) => [...a].some((x) => [...b].some((y) => x.startsWith(y) || y.startsWith(x)));

/** a short number at the start of a name, with its codes: "A 601 - …", "S6-02 - …", "2345-R-201" (null = none; "P101-ABC-…" starts with a project) */
function leadNumber(name: string): { no: string; rest: string } | null {
  const s = undated(name);
  const m = /^((?:\d{3,5}[\s_-])?[A-Z]{1,4})[\s_-]?(\d{3,5}[A-Z]?)(?![-_][A-Z0-9.]+[-_])(?=[\s_(-]|\.(?!\d)|$)/.exec(s) ?? /^([A-Z]{1,4}\d?)[\s_-](\d{2,5}[A-Z]?)(?=[\s_(-]|\.(?!\d)|$)/.exec(s);
  return m ? { no: m[1].replace(/[\s_-]/g, '-') + '-' + num(m[2]), rest: s.slice(m[0].length) } : null;
}
/** the kind of its codes: only numbers of one kind can be compared ("A-9" with "A-9", not with "9-A-9") */
const shape = (n: string) => n.replace(/[A-Z]+/g, 'A').replace(/\d+/g, '9');

/** a file (or a sheet's file) as the comparison needs it: read once, compared often */
export interface NameRead { short: string; coded: boolean; dir: string; full: string; lead: string; part: string; disc: string; folder: string; place: Said; said: Said; mark: string; bare: string }
/** `codes`: the codes of its drawing number, in order; `title`: what follows the number */
export function readName(name: string, path: string, codes: string[], title: string): NameRead {
  const letters = codes.flatMap((c) => c.toUpperCase().split(/[^A-Z]+/)).filter((c) => c.length >= 2).reverse();
  const no = fullNumber(name), lead = no ? null : leadNumber(name), whole = no ? no.codes.map(num).join('-') : lead?.no ?? '';
  const after = clean(no ? no.rest : lead ? lead.rest : title), head = REV_HEAD.exec(after);
  const plain = (head ? after.slice(head[0].length) : after).replace(REV_WORD, ' ').replace(STAGE, ' ').trim(), says = (' ' + plain).replace(REV_END, '');
  const place: Said = { by: new Map(), words: new Set() };
  // (each folder on its own: "Tower / 01 Tender" is no tower 1)
  for (const f of path.split(/[\\/]/).slice(0, -1)) for (const [k, v] of said(f).by) if (PLACE.has(k)) place.by.set(k, v);
  return { short: codeAndNumber(name), coded: codes.some((c) => /[A-Z]/i.test(c)), dir: (path.split(/[\\/]/).slice(-2)[0] ?? '').toUpperCase(), full: no ? whole : '', lead: lead?.no ?? '', part: /^[\s_-]*\(?([A-H]|[IVX]{1,3}|[a-h])\)?(?=[\s_-]|$)/.exec(plain)?.[1].toUpperCase() ?? '', disc: letters.map(discOfCode).find(Boolean) ?? '', folder: discOfPath(path), place, said: said(says), mark: head ? head[1].toUpperCase() : markOf(name), bare: whole ? normName(whole + says) : unmarked(name) };
}

/** what two titles of one full number say against it: another part, tower…, or nothing in common at all (a number used twice) */
function partOf(a: NameRead, b: NameRead): { why: string; sure: boolean } | null {
  for (const k of ['part', 'sheet', 'tower', 'building', 'block', 'zone']) { const v = a.said.by.get(k), w = b.said.by.get(k); if (v && w && !equal(v, w)) return { why: `another ${k}`, sure: false }; }
  const any = (x: Said) => x.by.size + x.words.size > 0;
  const common = shares(a.said.words, b.said.words) || [...a.said.by].some(([k, v]) => [...(b.said.by.get(k) ?? [])].some((x) => v.has(x)));
  return any(a.said) && any(b.said) && !common ? { why: 'another title', sure: false } : null;
}

/** the discipline's code and the number, as the team's renamed copies start ("CI-01100 BASEMENT LAYOUT") and as a full number has
 *  them ("F1-ABC-ZZ-B1-CI-DWG-01100") ('' = no such number) */
export function codeAndNumber(name: string): string {
  const no = fullNumber(name)?.codes, m = no ? null : /^([A-Z]{2,4})[\s_-]?(\d{3,7}[A-Z]?)(?=[\s_.-])/.exec(undated(name));
  const code = no ? no.slice(0, -1).reverse().find((c) => !DOC.test(c)) : m?.[1], n = no ? no[no.length - 1] : m?.[2];
  return code && n && /^[A-Z]{2,4}$/.test(code) ? code + '|' + num(n) : '';
}

/** the team's short name and the sender's full one, with one code and number: may they be one drawing? Not when the short one (or
 *  its folder) names a building or tower that the full number does not have ("BUILDING A": "4A", "A") */
export function shortOf(a: { name: string; path: string }, b: { name: string; path: string }): boolean {
  const fa = fullNumber(a.name), fb = fullNumber(b.name);
  if (!fa === !fb) return false;
  const codes = (fa ?? fb)!.codes, short = fa ? b : a, folders = (x: string) => x.split(/[\\/]/).slice(0, -1);
  // (a folder both are in - "Plot 5 tender" - tells nothing apart)
  const both = new Set(folders((fa ? a : b).path));
  const places = [...folders(short.path).filter((x) => !both.has(x)), short.name.replace(/[_-]/g, ' ')].flatMap((x) => [...said(x).by].flatMap(([k, v]) => (PLACE.has(k) ? [...v] : [])));
  return places.every((v) => codes.some((c) => c === v || (/^\d[A-Z]$/.test(c) && c[1] === v)));
}

/** what speaks against two files of one sheet number being one drawing (null = nothing). `sure`: they are two; else look */
export function differs(a: NameRead, b: NameRead): { why: string; sure: boolean } | null {
  // (one full number is one drawing whatever its title or folder - unless each names a part of its own)
  if (a.full && b.full) return a.full !== b.full ? { why: 'another number', sure: true } : a.part !== b.part && (a.part || b.part) ? { why: 'another part', sure: false } : partOf(a, b);
  if (a.lead && b.lead && a.lead !== b.lead && shape(a.lead) === shape(b.lead)) return { why: 'another number', sure: true };
  if (a.disc && b.disc && a.disc !== b.disc) return { why: 'another discipline', sure: true };
  // (the folder's discipline: for a number of figures only - "E-101" is the same in "MEP" and in "Electrical")
  if (!a.disc && !b.disc && a.folder && b.folder && a.folder !== b.folder && !(a.coded && b.coded && a.bare === b.bare)) return { why: 'another discipline', sure: !(a.coded && b.coded) };
  for (const [k, v] of a.place.by) { const w = b.place.by.get(k); if (w && !equal(v, w) && !a.said.by.has(k) && !b.said.by.has(k)) return { why: `another ${k}`, sure: true }; }
  if (a.bare === b.bare) return null;
  for (const [k, v] of a.said.by) { const w = b.said.by.get(k); if (w && !equal(v, w)) return k === 'code' ? { why: 'another number in the name', sure: false } : { why: `another ${k}`, sure: true }; }
  if (a.said.words.size && b.said.words.size && !shares(a.said.words, b.said.words)) return { why: 'another title', sure: false };
  return null;
}
