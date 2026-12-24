import type { CSSProperties } from 'react';

/**
 * v0.17.1 (the audit: messages popped up over the settings fields they talk about) - a take-off's messages sit over
 * the drawing, above its bottom strip, wherever the side panels are: the style for `.toasts.side`
 * v0.24 (review 2, M4) 12 px over the bar under the drawing (`--qto-bar` in r24-V.css), as high as it is: the browser follows
 * it, also when the bar comes or gets a second row after the message. No bar: 62 px over the foot of the drawing.
 */
export function overDrawing(): CSSProperties | undefined {
  const el = document.querySelector('.qto-center[data-place="main"] .qto-stage') as HTMLElement | null;
  const r = el?.getBoundingClientRect();
  if (!r || r.width < 220) return undefined;
  return { left: r.left + r.width / 2, right: 'auto', transform: 'translateX(-50%)', bottom: `calc(anchor(--qto-bar top, ${Math.max(16, window.innerHeight - r.bottom + 62) - 12}px) + 12px)`, alignItems: 'center', maxWidth: Math.min(520, r.width - 24) };
}

