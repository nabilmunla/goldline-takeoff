/**
 * One question out at a time, and always the newest one last: a spot asked for while the engine is busy waits, a newer
 * one takes its place, and it is asked as soon as the answer is in - so the place where the pointer came to rest always
 * gets its answer. (0.24.0: spots were dropped while the engine was busy; stop there and click, and the point landed
 * unsnapped, or on the snap of a spot the pointer had left. As in Greenline.)
 */
export function askLatest<Q>(ask: (q: Q) => Promise<unknown>): { want: (q: Q) => void; forget: () => void } {
  let busy = false;
  let next: { q: Q } | null = null;
  const want = (q: Q) => {
    if (busy) { next = { q }; return; }
    busy = true;
    const done = () => { busy = false; const n = next; next = null; if (n) want(n.q); };
    ask(q).then(done, done);
  };
  return { want, forget: () => { next = null; } };
}
