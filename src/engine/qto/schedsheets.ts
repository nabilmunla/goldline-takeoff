// (0.24.0) which sheet of a workbook holds the schedule asked for. A file with Beams and Columns reads as either: both have
// marks and sizes. What the sheet is called, its title and its headings say whose they are; the rows read decide between equals.
import type { XWorkbook } from '../xlsx';
import type { MemberCat } from './beamsched';

export type SchedKind = 'door' | MemberCat;
type Kind = SchedKind | 'window' | 'block' | 'slab';
const WORDS: [Kind, RegExp][] = [
  ['door', /\bdoors?\b/], ['window', /\bwindows?\b/], ['beam', /\bbeams?\b/], ['col', /\b(columns?|cols)\b/], ['ftg', /\b(footings?|ftgs?|foundations?|fdns?|pile ?caps?)\b/],
  ['stair', /\b(stairs?|staircases?)\b/], ['slab', /\bslabs?\b/], ['wall', /\bcore ?walls?\b/], ['swall', /\bshear ?walls?\b/], ['rwall', /\bretaining ?walls?\b/], ['block', /\b(block|partition|masonry) ?walls?\b/],
];
function kindsIn(text: string): Set<Kind> {
  const t = text.toLowerCase().replace(/[^a-z]+/g, ' ');
  const out = new Set(WORDS.filter(([, w]) => w.test(t)).map(([k]) => k));
  // (just "walls": any of them)
  if (/\bwalls?\b/.test(t) && !['wall', 'swall', 'rwall', 'block'].some((k) => out.has(k as Kind))) for (const k of ['wall', 'swall', 'rwall'] as const) out.add(k);
  return out;
}

/** 1: the words name what is imported, -1: they name something else, 0: they name nothing. The sheet's own name comes first */
export function fitOf(kind: SchedKind, name: string, words = ''): number {
  for (const t of [name, words]) { const k = kindsIn(t); if (k.size) return k.has(kind) ? 1 : -1; }
  return 0;
}

export const visibleSheets = (wb: XWorkbook): string[] => wb.sheetNames.filter((s) => s.state === 'visible').map((s) => s.name);

/** a sheet as it can be read. `level`: 2 by headings the app knows, 1 by the headings over the marks, 0 by the cells alone */
export interface SheetRead<P> { score: number; level: number; plan: P }

/** every sheet that can be read, the one that fits best first. `read` says how, null: it can't */
export function sheetsThatFit<P extends { sheet: string; header: number; heads: Map<number, string> }>(
  wb: XWorkbook, kind: SchedKind, read: (sheet: string, byCells: boolean) => SheetRead<P> | null, own: (p: P) => (number | undefined)[],
): { plan: P; fit: number }[] {
  const names = visibleSheets(wb);
  const by = (sheet: string, byCells: boolean) => { try { return read(sheet, byCells); } catch { return null; } };
  const found = names.map((n) => by(n, false));
  // (without headings the app knows: every sheet where none has them, else only the one called by what is imported)
  const none = found.every((x) => !x);
  return names.flatMap((n, i) => {
    const r = found[i] ?? (none || fitOf(kind, n) === 1 ? by(n, true) : null);
    if (!r) return [];
    // (its title: the few rows over the headings)
    const above: string[] = [], rows = wb.sheet(n).rows;
    for (let k = Math.max(1, r.plan.header - 10); k < r.plan.header; k++) for (const c of rows.get(k) ?? []) if (typeof c?.v === 'string') above.push(c.v);
    const heads = own(r.plan).map((c) => (c === undefined ? '' : r.plan.heads.get(c) ?? ''));
    return [{ ...r, fit: fitOf(kind, n, [...above, ...heads].join(' ')) }];
  }).sort((a, b) => b.fit - a.fit || b.level - a.level || b.score - a.score).map(({ plan, fit }) => ({ plan, fit }));
}

/** no sheet can be read: the one called by what is imported, else the first. The columns are chosen by hand there */
export const firstSheet = (wb: XWorkbook, kind: SchedKind): string | undefined => { const names = visibleSheets(wb); return names.find((n) => fitOf(kind, n) === 1) ?? names[0]; };
