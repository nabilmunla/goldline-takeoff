// The segments of a shape picked in the side panel's shape list: a click = that one, Ctrl+click = one more or less,
// Shift+click = the run from the one clicked before.
export interface SegAnchor { shape: string; seg: number }

/** B3-3 (0.24): a run starts anew on another shape - it went on from the segment clicked last on the shape before */
export function pickSegs(anchor: SegAnchor | null, shape: string, picked: Iterable<number>, i: number, key: { shift?: boolean; ctrl?: boolean }): { segs: number[]; anchor: SegAnchor } {
  let segs = new Set(picked);
  const from = anchor?.shape === shape ? anchor.seg : null;
  if (key.shift && from !== null) for (let k = Math.min(from, i); k <= Math.max(from, i); k++) segs.add(k);
  else if (key.ctrl) segs.has(i) ? segs.delete(i) : segs.add(i);
  else segs = segs.has(i) && segs.size === 1 ? new Set() : new Set([i]);
  return { segs: [...segs].sort((a, b) => a - b), anchor: { shape, seg: i } };
}
