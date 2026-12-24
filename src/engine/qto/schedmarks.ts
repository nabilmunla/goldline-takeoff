// v0.24 (task 2D, item 15) one mark on many rows of a schedule file: a real door schedule has a row per door, so its type
// marks repeat hundreds of times, and some of them with more than one size. The same size again says nothing; several
// sizes are listed with their number of rows, the size most rows have is taken (never just the first), and a mark can be
// split into a row per size. Used by the door schedule (ops.ts) and the members' schedules (beamsched.ts).

/** the pick for a mark: one of its sizes' keys, or a row per size */
export const SPLIT = 'split';

export interface SizeIn { key: string; /** "1900 x 2250": also what a split row is called by */ label: string }
export interface MarkSize extends SizeIn { n: number }
export interface MarkSizes {
  /** the mark's key (doorTagKey / tagKey): what `picks` goes by */
  key: string;
  tag: string;
  /** most rows first; the same number: as in the file */
  sizes: MarkSize[];
  /** rows of this mark without a size */
  none: number;
  /** what this import takes: a size's key, or SPLIT */
  pick: string;
  /** the size the schedule has for this mark now, when it is one of these */
  now: string | null;
}
/** a row after merging: what is imported for it, and how many rows of the file it stands for */
export interface MergedRow<R> { row: R; n: number }

/** the value most of them have ('' and undefined left out; as many: the first in the file) */
export function commonest<T>(xs: readonly T[], keyOf: (x: T) => string | undefined): T | undefined {
  const by = new Map<string, { x: T; n: number }>();
  for (const x of xs) { const k = keyOf(x); if (!k) continue; const h = by.get(k); if (h) h.n++; else by.set(k, { x, n: 1 }); }
  let best: { x: T; n: number } | undefined;
  for (const h of by.values()) if (!best || h.n > best.n) best = h;
  return best?.x;
}

/** the name of a split row: "X-04 (1900 x 2250)". The mark comes first, so a search for it finds them all; the size most
 *  doors have keeps the plain mark, which is what the drawings and the next file say */
export const splitName = (tag: string, label: string) => `${tag} (${label})`;
// (a size only: "D01 (2)" or "D01 (left)" is a mark of its own)
const SPLIT_NAME = /^(.*\S)\s*\(((?:ø?[\d.?]+)(?:\s*x\s*[\d.?]+)+|ø[\d.]+|[\d.]+ thk)\)$/i;

export interface MarkReader<R> {
  tagOf: (r: R) => string;
  keyOf: (tag: string) => string;
  /** how the rows of one mark are sized (a file may give structural sizes to some marks and clear ones to others) */
  sizer: (rows: readonly R[]) => (r: R) => SizeIn | null;
  /** one row for `rows` (all of one size, or of the mark), named `tag`; `all`: every row of the mark */
  merge: (rows: readonly R[], tag: string, all: readonly R[]) => R;
}

/**
 * The rows of a file, one per mark (or per size of a split mark), in the file's order. `have`: the schedule as it is - a mark
 * whose size there is one of the file's keeps it (the same file again changes nothing), a mark split there stays split.
 */
export function mergeMarks<R>(rows: readonly R[], have: readonly R[], picks: ReadonlyMap<string, string> | undefined, rd: MarkReader<R>): { rows: MergedRow<R>[]; several: MarkSizes[] } {
  const inSched = new Map<string, R>(), split = new Set<string>();
  for (const h of have) {
    const tag = rd.tagOf(h), k = rd.keyOf(tag);
    if (!inSched.has(k)) inSched.set(k, h);
    const m = SPLIT_NAME.exec(tag.trim());
    if (m) split.add(rd.keyOf(m[1]));
  }
  const marks = new Map<string, R[]>();
  for (const r of rows) {
    const k = rd.keyOf(rd.tagOf(r) || '');
    if (!k) continue;
    const l = marks.get(k);
    if (l) l.push(r); else marks.set(k, [r]);
  }
  const out: MergedRow<R>[] = [], several: MarkSizes[] = [];
  for (const [key, all] of marks) {
    const tag = rd.tagOf(all[0]).trim();
    const sizeOf = rd.sizer(all);
    const by = new Map<string, { s: SizeIn; rows: R[] }>();
    let none = 0;
    for (const r of all) {
      const s = sizeOf(r);
      if (!s) { none++; continue; }
      const h = by.get(s.key);
      if (h) h.rows.push(r); else by.set(s.key, { s, rows: [r] });
    }
    const groups = [...by.values()].sort((a, b) => b.rows.length - a.rows.length);
    const had = inSched.get(key), hadSize = had ? sizeOf(had)?.key : undefined;
    const now = hadSize && by.has(hadSize) ? hadSize : null;
    const asked = picks?.get(key);
    const pick = asked && (asked === SPLIT || by.has(asked)) ? asked : split.has(key) ? SPLIT : now ?? groups[0]?.s.key ?? '';
    if (groups.length > 1) several.push({ key, tag, sizes: groups.map((g) => ({ ...g.s, n: g.rows.length })), none, pick, now });
    if (pick !== SPLIT || !groups.length) { out.push({ row: rd.merge(by.get(pick)?.rows ?? all, tag, all), n: all.length }); continue; }
    // a row per size. The plain mark is for: the size it has in the schedule; else, not split before, the size most have
    // (split before and its size gone from the file: it is left as it is, and named among what the file doesn't have)
    const named = (g: { s: SizeIn }) => splitName(tag, g.s.label);
    const plain = now ?? (split.has(key) && had ? null : groups.find((g) => !inSched.has(rd.keyOf(named(g))))?.s.key ?? null);
    for (const g of groups) out.push({ row: rd.merge(g.rows, g.s.key === plain ? tag : named(g), all), n: g.rows.length });
  }
  return { rows: out, several };
}
