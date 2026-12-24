// The scale of a sheet, set: the one place that writes it (moved out of TakeoffView in v0.24, the same rules), for the typed
// "1 : 75", for two points measured, for this sheet, this folder's or every sheet without one. Pure: no screen, no store.
import type { Op } from '../types';
import { scaleText, yRatio } from './geometry';
import { pageKey, type QtoModel } from './model';

export type ScaleScope = 'page' | 'group' | 'all';
export type ScaleDirection = 'both' | 'x' | 'y';
export interface PageAt { dwg: string; pg: number }

/** the sheets a scale goes on: the one open, and with a wider choice every other one that has none. `kept`: those of the wider
 *  choice left alone because they have a scale (never overwritten) */
export function scaleTargetsOf(m: QtoModel, cur: PageAt, sheets: readonly PageAt[], scope: ScaleScope): { targets: PageAt[]; kept: number } {
  const targets: PageAt[] = [cur];
  let kept = 0;
  if (scope === 'page') return { targets, kept };
  const grp = m.dwgById.get(cur.dwg)?.grp ?? '';
  for (const s of sheets) {
    if (s.dwg === cur.dwg && s.pg === cur.pg) continue;
    if (scope === 'group' && m.dwgById.get(s.dwg)?.grp !== grp) continue;
    if (m.pages.get(pageKey(s.dwg, s.pg))?.sc) { kept++; continue; }
    targets.push(s);
  }
  return { targets, kept };
}

/**
 * The changes. `y`: another scale up-down in the same step (dir 'both' only). `page`: the size of the page the scale was
 * measured or typed on - it goes with the scale, so a later revision on other paper is flagged, and so is a sheet on other
 * paper given this one's scale. `xy`: an up-down scale of its own is written (the take-off then needs the format that has it).
 */
export function pageScaleOps(m: QtoModel, o: { targets: readonly PageAt[]; sc: number; label: string; dir?: ScaleDirection; y?: { sc: number; label: string } | null; page?: { w: number; h: number } | null }): { ops: Op[]; text: string; xy: boolean } {
  const { targets, sc, label, dir = 'both', page } = o;
  // across (X) or up-down (Y) only: the other direction stays as the sheet has it (a sheet without
  // a scale yet gets it both ways: there is nothing to keep). The same both ways: one scale.
  const ops: Op[] = [];
  let text = label;
  for (const t of targets) {
    const k = 'pg:' + pageKey(t.dwg, t.pg);
    const pi = m.pages.get(pageKey(t.dwg, t.pg));
    const has = !!pi?.sc;
    let x = sc, xl = label, y: number | null = dir === 'both' ? o.y?.sc ?? null : null, yl: string | null = dir === 'both' ? o.y?.label ?? null : null;
    if (dir === 'x' && has) { y = pi!.scy ?? pi!.sc!; yl = pi!.scy ? pi!.scyl : pi!.scl; }
    else if (dir === 'y' && has) { x = pi!.sc!; xl = pi!.scl; y = sc; yl = label; }
    if (y !== null && yRatio(x, y) === 1) { y = null; yl = null; }
    // only what changes is written, so someone setting the other direction of the same sheet at the
    // same time keeps theirs: across alone writes across - and on a sheet that had one scale, the
    // up-down one as it was goes to scy0, which an up-down scale set meanwhile (scy) wins over
    if (dir === 'x' && has) {
      ops.push([k, 'sc', x], [k, 'scl', xl]);
      if (pi!.scyOwn) { if (y === null) ops.push([k, 'scy', null], [k, 'scyl', null], [k, 'scy0', null], [k, 'scyl0', null]); }
      else if ((pi!.scy ?? null) !== y) ops.push([k, 'scy0', y], [k, 'scyl0', yl]);
    } else if (dir === 'y' && has) {
      ops.push([k, 'scy', y], [k, 'scyl', yl]);
      if (y === null) ops.push([k, 'scy0', null], [k, 'scyl0', null]); // the same both ways now: one scale
    } else ops.push([k, 'sc', x], [k, 'scl', xl], [k, 'scy', y], [k, 'scyl', yl], [k, 'scy0', null], [k, 'scyl0', null]);
    if (page) ops.push([k, 'w', Math.round(page.w)], [k, 'h', Math.round(page.h)]);
    if (t === targets[0]) text = scaleText(x, xl, y, yl ?? '');
  }
  return { ops, text, xy: ops.some((p) => (p[1] === 'scy' || p[1] === 'scy0') && p[2] !== null) };
}

/** a typed scale: "75", "1:75", "1 / 75", "1:7.5" -> 75; null when it is none */
export function typedRatio(text: string, num: (t: string) => number | null | undefined = (t) => (/^\d+(\.\d+)?$/.test(t) ? Number(t) : null)): number | null {
  const n = num(text.trim().replace(/^1\s*[:/]\s*(?=\d)/, '').trim());
  return n != null && n > 0 && n <= 100000 ? n : null;
}

const ISO: [string, number, number][] = [['A0', 1189, 841], ['A1', 841, 594], ['A2', 594, 420], ['A3', 420, 297], ['A4', 297, 210], ['B1', 1000, 707], ['B2', 707, 500]];
/** the paper a page is on, as a person says it: "A1, 841 × 594 mm" - a typed scale is right only on the drawing's own paper size */
export function paperText(page: { w: number; h: number }): string {
  const mm = (pt: number) => Math.round((pt / 72) * 25.4);
  const w = mm(page.w), h = mm(page.h), a = Math.max(w, h), b = Math.min(w, h);
  const iso = ISO.find(([, x, y]) => Math.abs(a - x) <= 4 && Math.abs(b - y) <= 4);
  return (iso ? iso[0] + ', ' : '') + `${w} × ${h} mm`;
}
