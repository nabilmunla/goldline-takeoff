// v0.24 the sheet on screen and the file behind it: when a new version is taken (here or by another PC), what to do about
// the one that is open. One place decides it, for every way it can happen (S3-1: "use the new version" wrote the state of
// the sheet it was pressed on over whatever was open by then; B2-1: a version taken on another PC was not opened here).
import { useEffect, useState } from 'react';

/** the sheet open: its file's fingerprint, whether that differed from the take-off's when it was opened, and which fingerprint
 *  the take-off had then */
export interface ShownFile { key: string; changed: boolean; loadedFor: string }

/**
 * `hash`: the fingerprint the take-off has for the drawing now.
 * 'answered': what is on screen is the current version - "This drawing has changed" goes.
 * 'reload': the take-off is on another version than the one opened. Once per version (loadedFor): where the new file cannot
 * be had yet, the old one with its question stays on screen.
 */
export function afterRevision(hash: string, s: ShownFile | null): 'none' | 'answered' | 'reload' {
  if (!s || !hash) return 'none';
  if (hash === s.key) return s.changed ? 'answered' : 'none';
  return s.loadedFor !== hash ? 'reload' : 'none';
}

/** does it, on every change of either. A shape half drawn is finished first */
export function useFollowRevision(hash: string, shown: ShownFile | null, drawing: () => boolean, answered: () => void, reload: () => void) {
  const [again, setAgain] = useState(0);
  const what = afterRevision(hash, shown);
  useEffect(() => {
    if (what === 'answered') answered();
    if (what !== 'reload') return;
    if (!drawing()) { reload(); return; }
    const t = setTimeout(() => setAgain((x) => x + 1), 1000);
    return () => clearTimeout(t);
  }, [what, hash, shown?.key, again]);
}
