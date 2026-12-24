// (v0.25.0) "Copy to other sheets": the scale the shapes come out at on each sheet - 40 m² became 10 m² on a 1:50 sheet, and
// nothing on one without a scale, without a word (audit S2). In the list before, and again once copied.
import { centroid, scaleText } from '../../engine/qto/geometry';
import { scaleAt, type QtoModel, type Shape } from '../../engine/qto/model';
import { scaleOnSheet } from '../../engine/qto/scalechange';

type At = { dwg: string; pg: number };
export interface SheetScale { text: string; is: 'same' | 'differs' | 'none' }

/** the scale of a sheet where the shapes go (a viewport there has its own), and whether they measure the same with it */
export function copyScaleOf(m: QtoModel, shapes: readonly Shape[], to: At): SheetScale {
  const s = shapes.find((x) => x.k !== 'pt');
  const h = scaleAt(m, to.dwg, to.pg, s && (s.k === 'poly' ? centroid(s.flat) : s.pts[0]));
  return { text: scaleText(h.sc, h.label, h.scy, h.labelY) || 'no scale', is: scaleOnSheet(m, shapes, to) };
}

/** said after copying; '' = every sheet measures them the same */
export function copyScaleSaid(all: readonly SheetScale[]): string {
  const n = (is: SheetScale['is']) => all.filter((x) => x.is === is);
  const other = n('differs'), none = n('none').length;
  const at = [...new Set(other.map((x) => x.text))];
  const bits = [
    other.length ? `${other.length} sheet${other.length === 1 ? ' has' : 's have'} another scale (${at.slice(0, 3).join(', ')}${at.length > 3 ? '…' : ''}): the quantities differ there` : '',
    none ? `${none} sheet${none === 1 ? ' has' : 's have'} no scale yet: no quantity there until it is set` : '',
  ].filter(Boolean);
  return bits.length ? ' ' + bits.join('. ') + '.' : '';
}
