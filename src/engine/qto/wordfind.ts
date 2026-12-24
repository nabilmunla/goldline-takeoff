// 0.24.0 a word written on the drawings (the Drawings search): matching and order only, no engine and no screen.
// A tag is compared as the auto-count compares it (findTags, autocount.ts: without case, "d-01" = "D01",
// a tag drawn as "D" + "01" read together). Places are sheet points, as pageWords gives them.
import { findTags, tagKey, type Word } from './autocount';

export interface Hit {
  x0: number; y0: number; x1: number; y1: number;
  /** what is written there */
  text: string;
  /** the word(s) themselves, not inside a longer word ("D1" in "D10" is not) */
  whole: boolean;
}

/** brackets and sentence marks around a word are not part of it: "(D01)," is D01 */
const bare = (s: string) => s.replace(/^[()[\]{}<>"'“”‘’,;:!?.]+|[()[\]{}<>"'“”‘’,;:!?.]+$/g, '');

/** the words typed; none until there are two characters to look for */
export function searchTerms(q: string): string[] {
  const t = q.trim().split(/\s+/).map(bare).filter((x) => tagKey(x));
  return tagKey(t.join(' ')).length >= 2 ? t : [];
}

type B = { x0: number; y0: number; x1: number; y1: number };
/** written upwards or downwards: a box much taller than wide, of more than one character */
const tall = (w: B & { text?: string; t?: string }) => (w.y1 - w.y0) > 1.3 * (w.x1 - w.x0) && (w.text ?? w.t ?? '').length > 1;

/** how far b is behind a on the same line; null = not the next word of that line */
function gapOnLine(a: B & { t?: string; text?: string }, b: B & { t?: string; text?: string }): number | null {
  const up = tall(a) && tall(b);
  // (text turned a quarter: the line runs up or down, its height is the box's width)
  const [a0, a1, b0, b1] = up ? [a.x0, a.x1, b.x0, b.x1] : [a.y0, a.y1, b.y0, b.y1];
  const ha = a1 - a0, hb = b1 - b0, h = Math.max(ha, hb, 1);
  if (Math.min(a1, b1) - Math.max(a0, b0) <= 0.5 * Math.min(ha, hb)) return null;
  const gap = up ? Math.max(b.y0 - a.y1, a.y0 - b.y1) : b.x0 - a.x1;
  return gap > -0.5 * h && gap <= 1.8 * h ? gap : null;
}

/** two places that lie on each other (the same word found twice) */
function onTop(a: B, b: B): boolean {
  const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (x <= 0 || y <= 0) return false;
  const least = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
  return x * y > 0.3 * least;
}

/** adds what is not there already (the earlier ones win: whole words are added first) */
function add(list: Hit[], more: Hit[], seen: Map<string, Hit[]>): void {
  for (const h of more) {
    // (looked at by where it is: comparing every pair took long on a sheet with a thousand places)
    const cx = Math.floor(h.x0 / 100), cy = Math.floor(h.y0 / 100);
    let dup = false;
    for (let i = cx - 1; i <= cx + 1 && !dup; i++) for (let j = cy - 1; j <= cy + 1 && !dup; j++) dup = !!seen.get(i + ',' + j)?.some((g) => onTop(g, h));
    if (dup) continue;
    const k = cx + ',' + cy;
    (seen.get(k) ?? seen.set(k, []).get(k)!).push(h);
    list.push(h);
  }
}

/** one word typed: whole words first, then the words that begin with it or hold it */
function single(words: Word[], term: string): Hit[] {
  const out: Hit[] = [];
  const seen = new Map<string, Hit[]>();
  const hits = (mode: 'exact' | 'starts' | 'contains') => findTags(words, term, mode).map((f) => ({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1, text: f.text, whole: mode === 'exact' }));
  add(out, hits('exact'), seen);
  // ('starts' also joins pieces: "D" + "10" for "D1"; 'contains' finds it inside any word)
  add(out, hits('starts'), seen);
  add(out, hits('contains'), seen);
  return out;
}

/** Where `q` is written among a sheet's words: whole words first, then reading order (top down, left to right). */
export function findWords(words: Word[], q: string): Hit[] {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const clean = words.map((w) => ({ ...w, t: bare(w.t) }));
  let found: Hit[] = [];
  if (terms.length === 1) found = single(clean, terms[0]);
  else {
    const seen = new Map<string, Hit[]>();
    // "D 01" may be written as one word, or as a tag in two pieces (only with a number in it: the pieces that make a
    // tag may stand above each other, which two words of a sentence must not)
    if (/\d/.test(q)) add(found, findTags(clean, terms.join(' '), 'exact').map((f) => ({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1, text: f.text, whole: true })), seen);
    // (two words set so close that they read as one: "FIREDOOR")
    const key = tagKey(terms.join(' '));
    add(found, clean.filter((w) => tagKey(w.t) === key).map((w) => ({ x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1, text: w.t, whole: true })), seen);
    // several words: neighbours on one line, in the order typed
    const each = terms.map((t) => single(clean, t));
    const chains: Hit[] = [];
    for (const first of each[0]) {
      const chain = [first];
      for (let i = 1; i < each.length; i++) {
        const last = chain[i - 1];
        let next: Hit | null = null, best = Infinity;
        for (const b of each[i]) {
          const g = gapOnLine(last, b);
          if (g !== null && g < best && !onTop(last, b)) { best = g; next = b; }
        }
        if (!next) break;
        chain.push(next);
      }
      if (chain.length < each.length) continue;
      chains.push({
        x0: Math.min(...chain.map((c) => c.x0)), y0: Math.min(...chain.map((c) => c.y0)),
        x1: Math.max(...chain.map((c) => c.x1)), y1: Math.max(...chain.map((c) => c.y1)),
        text: chain.map((c) => c.text).join(' '), whole: chain.every((c) => c.whole),
      });
    }
    add(found, chains.sort((a, b) => Number(b.whole) - Number(a.whole)), seen);
  }
  const row = (h: Hit) => Math.round(h.y0 / 12);
  return found.sort((a, b) => Number(b.whole) - Number(a.whole) || row(a) - row(b) || a.x0 - b.x0);
}

/** the line a place is in: the place with a few words before and after it */
export function lineAround(words: Word[], hit: Hit, n = 3): string {
  const rest = words.filter((w) => w.t.trim() && !onTop(w, hit));
  const next = (from: B & { t?: string; text?: string }, back: boolean) => {
    let best: Word | null = null, d = Infinity;
    for (const w of rest) {
      const g = back ? gapOnLine(w, from) : gapOnLine(from, w);
      if (g !== null && g < d) { d = g; best = w; }
    }
    if (best) rest.splice(rest.indexOf(best), 1);
    return best;
  };
  const out = [hit.text];
  let l: B & { t?: string; text?: string } = hit, r: B & { t?: string; text?: string } = hit;
  for (let i = 0; i < n; i++) {
    const a: Word | null = next(l, true);
    if (a) { out.unshift(a.t); l = a; }
    const b: Word | null = next(r, false);
    if (b) { out.push(b.t); r = b; }
  }
  return out.join(' ');
}

/** roughly where on the sheet: "top left", "middle", "bottom right" ... */
export function whereOn(hit: Hit, w: number, h: number): string {
  const cx = (hit.x0 + hit.x1) / 2, cy = (hit.y0 + hit.y1) / 2;
  const v = cy < h / 3 ? 'top' : cy > (2 * h) / 3 ? 'bottom' : '';
  const x = cx < w / 3 ? 'left' : cx > (2 * w) / 3 ? 'right' : '';
  return [v, x].filter(Boolean).join(' ') || 'middle';
}

/** a long word (a drawing number) cut so that the part searched for is seen */
export function shortWord(text: string, q: string, max = 18): string {
  if (text.length <= max) return text;
  const at = text.toUpperCase().indexOf(q.trim().toUpperCase());
  const from = Math.max(0, Math.min(at - 4, text.length - max));
  return (from ? '…' : '') + text.slice(from, from + max) + (from + max < text.length ? '…' : '');
}

/** what is brought into view for a place: enough of the drawing around it to see where it is */
export function viewBox(hit: Hit): B {
  const cx = (hit.x0 + hit.x1) / 2, cy = (hit.y0 + hit.y1) / 2;
  const rx = Math.max(130, 2 * (hit.x1 - hit.x0)), ry = Math.max(90, 2 * (hit.y1 - hit.y0));
  return { x0: cx - rx, y0: cy - ry, x1: cx + rx, y1: cy + ry };
}

/** the sheet on screen first, the others as they are listed */
export function orderSheets<T extends { dwg: string; pg: number }>(list: T[], cur: { dwg: string; pg: number } | null): T[] {
  const on = (s: T) => !!cur && s.dwg === cur.dwg && s.pg === cur.pg;
  return [...list.filter(on), ...list.filter((s) => !on(s))];
}

/** sheets with the whole word before those that have it only inside longer ones (else as searched) */
export function rankSheets<T extends { hits: Hit[] }>(rows: T[]): T[] {
  const whole = (r: T) => r.hits.some((h) => h.whole);
  return [...rows.filter(whole), ...rows.filter((r) => !whole(r))];
}

/** a sheet's words and its size; no words = no text on it (a scan, a picture) */
export interface SheetWords { words: Word[]; w: number; h: number }
export type SheetResult = { hits: Hit[]; w: number; h: number; noText: boolean; failed?: undefined } | { failed: string; hits: Hit[] };

/**
 * One search, sheet by sheet. A newer text stops it (`stopped`): nothing is told after that. The page is
 * let breathe between sheets, so typing is not held up by sheets whose words are in memory already.
 */
export async function runSearch<S>(o: {
  sheets: S[];
  q: string;
  read: (s: S) => Promise<SheetWords>;
  stopped: () => boolean;
  on: (s: S, r: SheetResult, done: number) => void;
}): Promise<boolean> {
  let since = Date.now(), done = 0;
  for (const s of o.sheets) {
    if (o.stopped()) return false;
    let r: SheetResult;
    try {
      const got = await o.read(s);
      if (o.stopped()) return false;
      r = { hits: findWords(got.words, o.q), w: got.w, h: got.h, noText: !got.words.length };
    } catch (e: any) {
      r = { failed: String(e?.message ?? e), hits: [] };
    }
    if (o.stopped()) return false;
    o.on(s, r, ++done);
    if (Date.now() - since > 15) {
      await new Promise((res) => setTimeout(res, 0));
      since = Date.now();
    }
  }
  return true;
}
