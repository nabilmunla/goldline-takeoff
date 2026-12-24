// v0.24 (2V3, U8) Export ▾ on the tool bar asks the box at the top of the BOQ tab (HubBox) for the combined filled copy. That box
// reads the other take-offs on the BOQ and is only there while its tab is open: the question waits for it.
import { useEffect } from 'react';

let waiting = false;
const listeners = new Set<() => void>();
export function askCombined(): void { waiting = true; for (const f of [...listeners]) f(); }

/** `run` null: not possible yet (the BOQ is being read); the question is kept until it is */
export function useCombinedAsk(run: (() => void) | null): void {
  useEffect(() => {
    if (!run) return;
    const go = () => { if (!waiting) return; waiting = false; run(); };
    listeners.add(go);
    go();
    return () => { listeners.delete(go); };
  });
  // (the tab closed before it could be answered: not brought up days later)
  useEffect(() => () => { waiting = false; }, []);
}
