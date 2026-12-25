// v0.27 (Nabil, 25 Dec 2026: updating without chasing people) a new version is taken when nobody is in the middle of anything: when
// Goldline starts, and when a project is opened. Who works in a project keeps working: the yellow Restart button waits at the top.
// Without internet, or when the update does not work, everything opens as usual.
import { useEffect, useRef, useState } from 'react';
import { gt, type UpdateSnapshot } from './api';
import { back } from './resume';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const TRIED = 'upd:tried';
/** tried by itself already within the hour: not again (a version that does not start must not go round and round) */
const triedNow = (v: string): boolean => { try { const j = JSON.parse(localStorage.getItem(TRIED) || 'null'); return !!j && j.v === v && Date.now() - j.at < 3600000; } catch { return false; } };
const noteTry = (v: string) => { try { localStorage.setItem(TRIED, JSON.stringify({ v, at: Date.now() })); } catch { /* */ } };

/** at the start, before anybody signs in: is there a newer version, being fetched by itself? */
export async function newerAtStart(): Promise<string | null> {
  const u = gt().update;
  if (!u?.first) return null;
  const s = await Promise.race([u.first().catch(() => null), wait(3000).then(() => null)]);
  if (!s?.available || !['available', 'downloading', 'installing', 'ready'].includes(s.state) || triedNow(s.available)) return null;
  for (let k = 0; k < 20; k++) { const n = await u.get().catch(() => null); if (n && !n.held && (n.quiet || n.state === 'ready')) return s.available; await wait(50); }
  return null;
}

const mb = (n?: number) => (n ? ` · ${Math.max(1, Math.round(n / 1e6))} MB` : '');
/** the version being fetched, then the restart. `to`: the project to open then; `onOpen`: go on without it */
export function UpdateFirst({ version, to, onOpen, onCancel }: { version: string; to?: { id: string; dir: string; name: string }; onOpen: () => void; onCancel?: () => void }) {
  const [s, setS] = useState<UpdateSnapshot | null>(null);
  const [go, setGo] = useState(!to), [slow, setSlow] = useState(false);
  const done = useRef(false), began = useRef(false);
  useEffect(() => {
    let on = true;
    void gt().update!.get().then((x) => on && setS(x), () => undefined);
    const off = gt().update!.onState((x) => on && setS(x));
    return () => { on = false; off(); };
  }, []);
  // (the close was called off - "Keep the app open": back to where one was)
  useEffect(() => { const h = () => (onCancel ?? onOpen)(); window.addEventListener('gt:close-cancelled', h); return () => window.removeEventListener('gt:close-cancelled', h); }, [onCancel, onOpen]);
  useEffect(() => { if (!go) return; const t = setTimeout(() => setSlow(true), 20000); return () => clearTimeout(t); }, [go]);
  const busy = !!s && (s.state === 'downloading' || s.state === 'installing');
  const failed = go && !!s && (s.state === 'error' || (began.current && s.state === 'available'));
  useEffect(() => {
    if (!s || !go || done.current) return;
    if (busy) began.current = true;
    if (s.state === 'ready') {
      done.current = true; noteTry(version);
      void gt().update!.restart(back.now(to) ?? undefined).then((ok) => { if (!ok) onOpen(); }, onOpen);
    } else if (!began.current && (s.state === 'available' || s.quiet)) { began.current = true; void gt().update!.download(); }
    // (at the start nobody waits for a message: on with it)
    else if (failed && !to) { done.current = true; void gt().update!.later(); onOpen(); }
  }, [s, go]);
  const pct = Math.round((s?.pct ?? 0) * 100);
  return (
    <div className="scrim"><div className="modal updfirst" role="dialog" data-updatefirst style={{ width: 440 }}>
      <h2>{to && !go ? `Goldline Takeoff ${version} is out` : `Updating to ${version}`}</h2>
      {failed ? <p className="sub">The update did not work{s?.err ? ': ' + s.err : '.'} You can open {to ? <b>{to.name}</b> : 'Goldline'} without it; it is tried again later.</p>
        : !go ? <p className="sub">It takes about half a minute{mb(s?.size)}. Goldline then opens again by itself, signed in, in <b>{to!.name}</b>.</p>
        : <p className="sub"><span className="dot busy" /> {s?.state === 'downloading' ? `Downloading… ${pct} %` : s?.state === 'installing' ? 'Checking and unpacking…' : 'Starting the new version…'} Goldline opens again by itself.</p>}
      <div className="actions">
        {!go && onCancel && <button className="btn ghost" onClick={onCancel}>Cancel</button>}
        {!go && <button className="btn primary" data-updatego autoFocus onClick={() => setGo(true)}>Update and open</button>}
        {(failed || (go && slow)) && <button className="btn" data-updateskip onClick={() => { done.current = true; void gt().update!.later(); onOpen(); }}>Open without updating</button>}
      </div>
    </div></div>
  );
}
