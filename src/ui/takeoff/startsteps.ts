// v0.24 (2V5, U13) the order of work of a new take-off: which steps are done, and when the strip that shows them is there. (Its
// screen: StartStrip.tsx.)
import type { QtoModel } from '../../engine/qto/model';

export type StartStep = 'drawings' | 'scale' | 'boq' | 'measure' | 'finalize';
export const START_STEPS: readonly { k: StartStep; label: string }[] = [
  { k: 'drawings', label: 'Drawings' }, { k: 'scale', label: 'Scale' }, { k: 'boq', label: 'BOQ' }, { k: 'measure', label: 'Measure' }, { k: 'finalize', label: 'Finalize' },
];
type M = Pick<QtoModel, 'drawings' | 'pages' | 'boqById' | 'shapes' | 'links'>;

export function stepsDone(m: M): Set<StartStep> {
  const out = new Set<StartStep>();
  if (m.drawings.length) out.add('drawings');
  if ([...m.pages.values()].some((p) => p.sc)) out.add('scale');
  if (m.boqById.size) out.add('boq');
  if (m.shapes.length) out.add('measure');
  // (what is linked reaches the BOQ and the exports: from there on the person knows the way)
  if (m.links.length) out.add('finalize');
  return out;
}
/** a take-off opened with something measured in it already is nobody's first day */
export const isFresh = (m: M) => !m.shapes.length && !m.links.length;
/** closed for good: per person and project, on this PC */
export const startKey = (user: string, project: string) => `qto.start.off.${user}.${project}`;
