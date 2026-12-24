// 0.24.0 the one line that teaches, on the bar under the drawing: at most 60 characters, never cut (r24-S.css). The rest is in "?".
import { useState } from 'react';
import type { Tool } from './SheetCanvas';

export const HINT_MAX = 60;
/** what to do next with this tool. `nodes` drawn so far; `length`: rectangles and circles give their perimeter */
export function hintFor(tool: Tool, nodes: number, length: boolean, wall = false): string {
  switch (tool) {
    // (once it is begun the first half is known: the bar stays shorter)
    case 'area': return nodes ? 'Double-click to finish' : 'Click the corners. Double-click to finish.';
    case 'line': return nodes ? 'Double-click to finish' : wall ? 'Click along the centre of the wall. Double-click to finish.' : 'Click along the line. Double-click to finish.';
    case 'hole': return nodes ? 'Double-click to finish' : 'Select an area first, then draw the cut-out inside it';
    case 'rect': return nodes ? '' : length ? 'Click one corner, then the opposite one: gives its perimeter' : 'Click one corner, then the opposite one, or type 8x5';
    case 'circle': return nodes ? '' : length ? 'Click the centre, then the circle: gives its circumference' : 'Click the centre, then a point on the circle';
    case 'measure': return nodes ? '' : 'Click from point to point. Nothing is saved.';
    case 'scale': return nodes ? '' : 'Click both ends of a dimension you know';
    case 'count': return nodes ? '' : 'Click each one';
    case 'region': return 'Drag a box around a detail drawn at another scale';
    case 'note': return 'Click where the note belongs';
    default: return '';
  }
}
/** (v0.25.0) an arc side with only its end clicked: the shape waits for its point, or for L */
export const ARC_WAITS = 'Click a point on the arc, or press L for a straight side';
export const NO_SCALE = 'No scale yet: the quantity appears once there is one';

const PATH: [string, string][] = [
  ['Double-click · Enter · Esc', 'finish (an area also: click its first corner)'], ['Backspace', 'take the last corner back'], ['Shift', 'straight across or up (ortho)'],
  ['A length + Enter', 'the next side as long as you type it'], ['A · L', 'next segments as arcs · straight'], ['Space', 'end this run and start the next'],
];
const PATHS: Tool[] = ['area', 'line', 'hole'];
/** "?": the keys while drawing, over the bar until it is clicked again */
export function MoreKeys({ tool, back }: { tool: Tool; back: () => void }) {
  const [on, setOn] = useState(false);
  if (!PATHS.includes(tool)) return null;
  return (
    <span className="bar-more">
      <button className={'bb' + (on ? ' primary' : '')} data-barmore aria-expanded={on} aria-label="Keys while drawing" title="Keys while drawing" onClick={() => { setOn(!on); back(); }}>?</button>
      {on && <span className="bar-keys" role="note">{PATH.filter(([k]) => tool === 'line' || k !== 'Space').map(([k, t]) => <span key={k}><b>{k}</b> {t}</span>)}</span>}
    </span>
  );
}
