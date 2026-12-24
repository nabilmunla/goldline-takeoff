// v0.24 (2V5) for whoever starts: the five steps of a new take-off over the drawing (U13), and the line on a sheet that has no scale
// yet (U14: it could be drawn on, and the quantities turned out as "not scaled").
import { useState } from 'react';
import type { QtoModel } from '../../engine/qto/model';
import { scaleFromRatio } from '../../engine/qto/geometry';
import { typedRatio } from '../../engine/qto/pagescale';
import { parseNum } from '../format';
import { START_STEPS, isFresh, startKey, stepsDone, type StartStep } from './startsteps';

/** is it wanted: asked once, as the project opens (it stays while the first shapes are drawn), and closed for good */
export function useStartStrip(model: QtoModel, user: string, projectId: string): { on: boolean; off: () => void } {
  const key = startKey(user, projectId);
  const [on, setOn] = useState(() => { try { return isFresh(model) && localStorage.getItem(key) !== '1'; } catch { return isFresh(model); } });
  return { on, off: () => { setOn(false); try { localStorage.setItem(key, '1'); } catch { /* */ } } };
}

export function StartStrip({ model, start: { on, off }, onStep }: { model: QtoModel; start: { on: boolean; off: () => void }; onStep: (k: StartStep) => void }) {
  const done = stepsDone(model);
  if (!on || done.has('finalize')) return null;
  const next = START_STEPS.find((s) => !done.has(s.k))!.k;
  const tip: Record<StartStep, string> = {
    drawings: 'Bring in the drawings: a file or a folder, linked where they are',
    scale: 'Set the scale of the sheet: type it, or measure two points',
    boq: 'The BOQ the quantities go into: import it, or go on without one',
    measure: 'Draw areas, lengths, counts, walls and rooms on the sheet',
    finalize: 'The totals of every finish, linked to the lines of the BOQ',
  };
  return (
    <div className="startstrip" data-startstrip role="group" aria-label="Start here">
      {START_STEPS.map((s, i) => (
        <button key={s.k} className={'st' + (done.has(s.k) ? ' done' : '') + (s.k === next ? ' next' : '')} data-startstep={s.k} data-done={done.has(s.k) ? '' : undefined} title={tip[s.k]} onClick={() => onStep(s.k)}>
          <span className="n">{done.has(s.k) ? '✓' : i + 1}</span> {s.label}
        </button>
      ))}
      <button className="btn icon ghost sm" data-startoff title="Close: not shown again for this take-off" onClick={off}>✕</button>
    </div>
  );
}

/** the line over the top of a drawing with no scale. Over it, not above it: setting the scale must not move the drawing */
export function NoScaleLine({ detected, picture, onSet, onMeasure }: { detected: readonly number[]; picture: boolean; onSet: (sc: number, label: string) => void; onMeasure: () => void }) {
  const [text, setText] = useState('');
  const n = typedRatio(text, parseNum);
  const set = (x: number) => onSet(scaleFromRatio(x), '1:' + x);
  return (
    <div className="noscale">
      <form data-noscale onSubmit={(e) => { e.preventDefault(); if (n) set(n); }}>
        <b>No scale yet:</b>
        {!picture && <label>1 : <input className="input sm" data-noscaletext inputMode="decimal" aria-label="Scale, 1 to" placeholder="e.g. 75" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setText(''); e.currentTarget.blur(); } }} /></label>}
        {!picture && text.trim() !== '' && <button className="btn sm primary" data-noscalego disabled={!n}>Set</button>}
        {!picture && detected[0] > 0 && <button type="button" className="btn sm" data-noscaleuse onClick={() => set(detected[0])}>Use 1:{detected[0]} (from the sheet)</button>}
        <button type="button" className="btn sm ghost" data-noscalemeasure onClick={onMeasure}>Measure two points</button>
      </form>
    </div>
  );
}
