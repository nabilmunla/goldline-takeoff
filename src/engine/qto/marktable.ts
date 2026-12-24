// v0.25 "Place from their marks": a schedule printed on the sheet has the same marks (C1, C2) as the plan. Those are offered
// unticked, "in a table?", never left out: only the person looking can be sure.
// A table's rows are close together, one mark right under the other, with sizes beside them or SCHEDULE over them; on a plan
// the marks are a bay apart, also where each has its size written beside it.
import type { Found, Word } from './autocount';

/** "400x600", "500 DIA", "Ø500" - a number alone is as likely a dimension of the plan */
const SIZE = /^\(?(?:\d{2,4}\s*(?:mm)?\s*[xX×*]\s*\d{2,4}|\d{2,4}\s*(?:mm\s*)?(?:dia|[øØ⌀])|[øØ⌀]\s*\d{2,4})/i;
/** marks closer than this many text heights are rows of one table */
const ROWS = 6;

/** for each mark found: is it (likely) in a table */
export function inTable(found: readonly Pick<Found, 'x0' | 'y0' | 'x1' | 'y1'>[], words: readonly Word[]): boolean[] {
  const heads = words.filter((w) => /SCHEDULE/i.test(w.t));
  const h = (f: { y0: number; y1: number }) => Math.max(1, f.y1 - f.y0);
  const midY = (f: { y0: number; y1: number }) => (f.y0 + f.y1) / 2;
  /** a size on its row, close to its right */
  const sized = found.map((f) => SIZE.test(words.filter((w) => w.x0 >= f.x1 - 1 && w.x0 - f.x1 < 12 * h(f) && Math.abs(midY(w) - midY(f)) < h(f) * 0.6).sort((a, b) => a.x0 - b.x0).map((w) => w.t.trim()).join(' ')));
  /** the marks right over or under it, as the rows of a table */
  const rows = found.map((f, i) => found.flatMap((g, j) => (j !== i && Math.abs(g.x0 - f.x0) < 2 * h(f) && Math.abs(midY(g) - midY(f)) > h(f) * 0.6 && Math.abs(midY(g) - midY(f)) < ROWS * h(f) ? [j] : [])));
  /** SCHEDULE written over it: within a few rows of it, or of the marks over it */
  const headed = found.map((f) => heads.some((w) => w.y1 <= f.y0 + 1 && f.y0 - w.y1 < 2 * ROWS * h(f) && w.x1 > f.x0 - 20 * h(f) && w.x0 < f.x1 + 20 * h(f)));
  const table = found.map((_, i) => (headed[i] && (sized[i] || rows[i].length > 0)) || (sized[i] && rows[i].some((j) => sized[j])));
  // (the only one with a size beside it: a line of a legend, "C1 = 400 x 600")
  const few = sized.filter(Boolean).length * 2 < found.length;
  for (let i = 0; i < found.length; i++) if (few && sized[i]) table[i] = true;
  // (a long table: its lower rows are far from its heading)
  for (let again = true; again;) { again = false; found.forEach((_, i) => { if (!table[i] && rows[i].some((j) => table[j])) { table[i] = true; again = true; } }); }
  return table;
}
