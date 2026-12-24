// v0.24 (item 6) the one popover for the menus and small panels of the take-off screen. The hand-made ones opened to a fixed
// side of their button and were cut by the window (Finalize "All headings") or by a bar that scrolls (Display, "?").
//
//   const btn = useRef<HTMLButtonElement>(null);
//   <button ref={btn} onClick={() => setOpen((x) => !x)}>People ▾</button>
//   <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={320}>…</Popover>
//
// - It is put into the body of its button's OWN window (the drawing can be in a window of its own, popout.ts), so no bar or
//   dialog cuts it. Styles that start with the parent's class (".finsum .x") do not reach it: give it a class of its own.
// - It opens under the button, or above where there is more room; moved sideways and made narrower as needed, it is always
//   wholly inside the window (8 px), and scrolls inside when it is taller. It follows its button when things move.
// - onClose: Esc (only the last one opened, and nothing behind it sees the key), a press outside it, its button gone from the
//   page. A press on its button is left to the button, so the same click that opens it closes it. A press in something opened
//   from inside it (a colour picker, a second popover, a dialog) is not outside.
// - Nothing pressed in it reaches what lies behind.
// Its styles: r24-pop.css (main.tsx takes every r24-*.css in - a component must not import one, the tests load it in plain node).
import { useLayoutEffect, useRef, useState, useEffect, type CSSProperties, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { allWins } from '../popout';
import { isTopMenu, menuOpened } from './menus';

const EDGE = 8, GAP = 4;
export interface PopSpot { left: number; top: number; maxHeight: number }

/** where it goes: `a` its button, `w` × `h` its own full size, in a window of `vw` × `vh` */
export function popSpot(a: { left: number; right: number; top: number; bottom: number }, w: number, h: number, vw: number, vh: number, align: 'start' | 'end'): PopSpot {
  const left = Math.max(EDGE, Math.min(align === 'end' ? a.right - w : a.left, vw - EDGE - w));
  const under = vh - EDGE - (a.bottom + GAP), over = a.top - GAP - EDGE;
  const below = h <= under || under >= over;
  const maxHeight = Math.min(vh - 2 * EDGE, Math.max(80, below ? under : over));
  const tall = Math.min(h, maxHeight);
  const top = below ? a.bottom + GAP : a.top - GAP - tall;
  // (a button partly out of the window: the popover stays in it all the same)
  return { left, top: Math.max(EDGE, Math.min(top, vh - EDGE - tall)), maxHeight };
}

const stop = (e: SyntheticEvent) => e.stopPropagation();

export function Popover({ anchor, open, onClose, width, align = 'start', className, children }: {
  /** its button */
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** px; not given: as wide as what is in it. Never wider than the window */
  width?: number;
  /** its left edge at the button's left ('start'), or right at right ('end') - as far as the window allows */
  align?: 'start' | 'end';
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [spot, setSpot] = useState<PopSpot | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  /** the press being handled was made in it, or in something opened from it (React passes that on, whatever window it is in) */
  const inside = useRef(false);

  useLayoutEffect(() => { setHost(open ? anchor.current?.ownerDocument.body ?? null : null); setSpot(null); }, [open]);

  useLayoutEffect(() => {
    const el = box.current, win = host?.ownerDocument.defaultView;
    if (!host || !el || !win) return;
    const place = () => {
      const b = anchor.current;
      if (!b?.isConnected || b.ownerDocument !== host.ownerDocument) { close.current(); return; }
      // (its full height, not what an earlier place left of it)
      const h = el.scrollHeight + el.offsetHeight - el.clientHeight;
      const n = popSpot(b.getBoundingClientRect(), el.offsetWidth, h, win.innerWidth, win.innerHeight, align);
      setSpot((o) => (o && o.left === n.left && o.top === n.top && o.maxHeight === n.maxHeight ? o : n));
    };
    place();
    const ro = new win.ResizeObserver(place);
    ro.observe(el);
    if (anchor.current) ro.observe(anchor.current);
    win.addEventListener('resize', place);
    const scrolled = (e: Event) => { if (!el.contains(e.target as Node)) place(); };
    win.addEventListener('scroll', scrolled, true);
    return () => { ro.disconnect(); win.removeEventListener('resize', place); win.removeEventListener('scroll', scrolled, true); };
  }, [host, align]);
  // (its button taken away, or into another window, while it is open)
  useEffect(() => { if (host && (!anchor.current?.isConnected || anchor.current.ownerDocument !== host.ownerDocument)) close.current(); });

  useEffect(() => {
    if (!host) return;
    const off = menuOpened();
    const down = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (t && (box.current?.contains(t) || anchor.current?.contains(t))) return;
      // (this runs before React has the press: asked after it - by the clock of the window pressed in, a covered one's is slow)
      inside.current = false;
      (e.view ?? window).setTimeout(() => { if (!inside.current && box.current) close.current(); }, 0);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isTopMenu(off)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // (what had the focus in here goes: a dialog it was opened from has it again, so the next Esc closes that)
      const d = host.ownerDocument, at = d.activeElement;
      if (!at || at === d.body || box.current?.contains(at)) anchor.current?.closest<HTMLElement>('.modal')?.focus({ preventScroll: true });
      close.current();
    };
    const ws = allWins();
    for (const w of ws) { w.addEventListener('mousedown', down, true); w.addEventListener('keydown', key, true); }
    return () => { off(); for (const w of ws) { w.removeEventListener('mousedown', down, true); w.removeEventListener('keydown', key, true); } };
  }, [host]);

  if (!open || !host) return null;
  const style: CSSProperties = { left: spot?.left ?? 0, top: spot?.top ?? 0, width, maxHeight: spot?.maxHeight };
  return createPortal(
    <div ref={box} className={'pop24' + (className ? ' ' + className : '')} data-pop style={style} onMouseDownCapture={() => { inside.current = true; }}
      onMouseDown={stop} onPointerDown={stop} onClick={stop} onDoubleClick={stop} onContextMenu={stop} onWheel={stop}>
      {children}
    </div>,
    host,
  );
}
