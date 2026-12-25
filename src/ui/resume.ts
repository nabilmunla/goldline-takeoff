// v0.27 (Nabil, 25 Dec 2026) after an update Goldline opens again where it was: signed in, the same project, sheet and view. What is
// needed is handed to the main process with the restart (electron/resume.cjs: encrypted for this Windows user, used once, five minutes).
// No password in it. The account is read again at the start: gone, deactivated or with another password since, it signs in as always.
import { crc32hex } from '../engine/crc32';
import type { Account } from '../engine/accounts';
import { sheetViews } from './takeoff/SheetCanvas';

export interface Back { username: string; root: string; tag: string; project: { id: string; dir: string } | null; views: unknown }
let who: { username: string; root: string; tag: string } | null = null;
let project: Back['project'] = null;
/** changes with the password */
export const tagOf = (a: Pick<Account, 'username' | 'pw' | 'created'>): string => crc32hex(a.username + '|' + (a.pw ?? '') + '|' + a.created) + crc32hex((a.pw ?? '') + '#' + a.username);

export const back = {
  signedIn: (a: Account, root: string) => { who = { username: a.username, root, tag: tagOf(a) }; },
  /** the person's own new password (an administrator's reset asks for it at the restart) */
  passwordChanged: (a: Account | null | undefined) => { if (who && a?.username === who.username) who = { ...who, tag: tagOf(a) }; },
  signedOut: () => { who = null; project = null; },
  at: (p: { id: string; dir: string } | null) => { project = p && { id: p.id, dir: p.dir }; },
  /** for the restart; null: nobody is signed in. `to`: the project about to be opened */
  now: (to?: { id: string; dir: string }): Back | null => (who ? { ...who, project: to ? { id: to.id, dir: to.dir } : project, views: sheetViews.get() } : null),
  read: (x: unknown): Back | null => {
    const b = x as Back | null, s = (v: unknown) => typeof v === 'string' && v.length > 0;
    return b && s(b.username) && s(b.root) && s(b.tag) && (b.project === null || (typeof b.project === 'object' && s(b.project?.id) && s(b.project?.dir))) ? b : null;
  },
};
