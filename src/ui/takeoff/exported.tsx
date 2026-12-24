// (0.24.0) a file written for the user (Excel, a picture), and what is said about it: in the same words everywhere, and never
// two of them at once - "Exported to…" of a moment ago stood beside a file that could not be written.
import type { ReactNode } from 'react';
import { gt } from '../api';

type Say = (t: ReactNode, opts?: { about?: string; ms?: number; action?: { label: string; fn: () => void } }) => void;
const nameOf = (p: string) => p.split(/[\\/]/).pop()!;

/** mostly: the file is open in its program. (Node adds both paths it was moved between: left out) */
export const notWritten = (p: string, e: unknown) => `Could not write ${nameOf(p)} (open in ${/\.xls[xm]$/i.test(p) ? 'Excel' : 'another program'}?): ${String((e as Error)?.message ?? e).replace(/, \w+ '.*$/s, '')}`;

/** writes it and says so. False: not written (said too) */
export async function writeExport(say: Say, p: string, bytes: () => Uint8Array, done: { text?: ReactNode; action?: { label: string; fn: () => void } } = {}): Promise<boolean> {
  try { await gt().files.writeBytes(p, bytes()); }
  catch (e) { say(notWritten(p, e), { about: 'export', ms: 7000 }); return false; }
  say(done.text ?? <span>Exported to <b>{nameOf(p)}</b>.</span>, { about: 'export', action: done.action });
  return true;
}
