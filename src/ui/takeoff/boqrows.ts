// v0.24 (U26) the BOQ tab's rows: one line, or two where the description needs them (or a figure says "of …"). Where each starts is
// kept for all rows, so that thousands of lines scroll with only the ones on screen made.
import { MEASURE_UNIT, type Measure } from '../../engine/qto/model';
import { q as fq } from './numfmt';

export const ROW = 30, ROW2 = 44;
/** how wide a figure is written (Inter, whose digits are as wide in bold): a digit or a letter, and what is narrower (. , a space) */
const figureWidth = (s: string, px = 12) => Math.ceil([...s].reduce((w, c) => w + (/[., ]/.test(c) ? 0.31 : 0.645) * px, 1.5));
/** a column of figures as wide as its longest number, so that none is ever cut: the unit goes under it where it has no room beside it.
    `of` are the figures under them ("of 68.00") */
export const figureColumn = (least: number, figures: readonly string[], of: readonly string[] = []) =>
  Math.max(least, ...new Set([...figures.map((s) => figureWidth(s)), ...of.map((s) => figureWidth('of ' + s, 10.5))]));
/** the figures' columns of the tab with small numbers (r24-P.css) */
export const FIGS = { boq: 64, to: 74 };
/** the grid of a row (r24-P.css .bq-row): what is beside the description and the figures, the gaps and the sides */
const BESIDE = 34 + 3 * 5 + 16;
/** a letter of the 12 px text, on average (a wrong guess costs a line of space or shows "…", never a line over another) */
const LETTER = 5.9;

/** does a description need two lines in a panel `width` wide? `depth` indents it; a heading runs over the figures' columns */
export function twoLines(text: string, width: number, depth: number, head: boolean, figs = FIGS): boolean {
  const room = width - (head ? 34 + 5 + 16 + 15 : BESIDE + figs.boq + figs.to) - depth * 10;
  return text.length * LETTER * (head ? 1.06 : 1) > Math.max(60, room);
}

/** where every row starts, and where the last one ends */
export function rowTops(tall: readonly boolean[]): number[] {
  const out = [0];
  for (let i = 0; i < tall.length; i++) out.push(out[i] + (tall[i] ? ROW2 : ROW));
  return out;
}
/** the row at a height of the list (0 … rows - 1) */
export function rowAt(tops: readonly number[], y: number): number {
  let a = 0, b = tops.length - 2;
  while (a < b) { const k = (a + b + 1) >> 1; if (tops[k] <= y) a = k; else b = k - 1; }
  return Math.max(0, a);
}

/** "m2" of a BOQ as it is written by hand */
export const niceUnit = (u: string) => u.trim().replace(/^(c?m)([23])$/i, (_, m, n) => m.toLowerCase() + (n === '2' ? '²' : '³'));

/** what is linked to a line and not of its unit (otherUnits): "6 nr into a line in m²" */
export const otherUnitText = (of: ReadonlyMap<Measure, number>, unit: string) => `${[...of].map(([q, v]) => `${fq(v, q)} ${MEASURE_UNIT[q]}`).join(' + ')} into a line in ${niceUnit(unit)}`;
