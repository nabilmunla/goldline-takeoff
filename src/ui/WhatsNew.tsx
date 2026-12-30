// v0.29.2 (Nabil, 30 Dec 2026) an update put on at the start said nothing: once after it, a line at the bottom says so and opens what is
// new. It goes by itself and is in nobody's way. The same list is in the menu under the person's name.
import { useEffect, useState } from 'react';
import allNotes from '../../tools/release-notes.json';
import { cmpVersion } from '../engine/version';
import { useEscClose } from './escape';

const NOTES = allNotes as Record<string, string[]>, SEEN = 'upd:seen', OPEN = 'gt:whatsnew';
/** Goldline was used on this PC before: a first installation has nothing new to tell */
const usedBefore = (() => { try { return localStorage.length > 0; } catch { return false; } })();

/** is `own` newer than what was last seen here? (never noted: 0.29.1 and older did not) */
export const justUpdated = (seen: string | null, own: string, used: boolean): boolean => !!NOTES[own] && (seen ? cmpVersion(own, seen) > 0 : used);
export const openWhatsNew = () => window.dispatchEvent(new Event(OPEN));

export function WhatsNew({ own }: { own: string }) {
  const [said, setSaid] = useState(false), [open, setOpen] = useState(false);
  useEffect(() => {
    let t = 0;
    try {
      const seen = localStorage.getItem(SEEN);
      if (justUpdated(seen, own, usedBefore)) { setSaid(true); t = window.setTimeout(() => setSaid(false), 20000); }
      // (gone back to an older version: the newer one was seen)
      if (!seen || cmpVersion(own, seen) > 0) localStorage.setItem(SEEN, own);
    } catch { /* nothing is said */ }
    const h = () => setOpen(true);
    window.addEventListener(OPEN, h);
    return () => { window.clearTimeout(t); window.removeEventListener(OPEN, h); };
  }, [own]);
  return (
    <>
      {said && !open && (
        <div className="toasts left"><div className="toast" data-updated>
          <span>Updated to <b>{own}</b></span>
          <button className="tbtn" data-whatsnew onClick={() => { setSaid(false); setOpen(true); }}>What’s new</button>
          <button className="tbtn" aria-label="Close" onClick={() => setSaid(false)}>×</button>
        </div></div>
      )}
      {open && <Notes own={own} onClose={() => { setOpen(false); setSaid(false); }} />}
    </>
  );
}

/** this version first, then the ones before it */
function Notes({ own, onClose }: { own: string; onClose: () => void }) {
  const { box, onKeyDown } = useEscClose(onClose);
  const list = Object.keys(NOTES).filter((v) => cmpVersion(v, own) <= 0).sort((a, b) => cmpVersion(b, a)).slice(0, 5);
  return (
    <div className="scrim" onKeyDown={onKeyDown} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal whatsnew" ref={box} tabIndex={-1} role="dialog" aria-label="What’s new" style={{ width: 620 }}>
        <h2>What’s new</h2>
        <div className="wn-list">{list.map((v) => <section key={v} data-wn={v}><h4>{v}{v === own ? ' · this version' : ''}</h4><ul>{NOTES[v].map((x, i) => <li key={i}>{x}</li>)}</ul></section>)}</div>
        <div className="actions"><button className="btn primary" autoFocus onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}
