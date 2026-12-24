// (v0.25.0) Count by tag: the take-off a tag is counted into. The one measured into came first, and the count before had made its
// own the one measured into: D02 went into "D01" (audit M3). A tag's own name first now; the other one only when it is chosen.
import { tagKey } from '../../engine/qto/autocount';
import type { TItem } from '../../engine/qto/model';

/** a count take-off marks can go into - v0.16.2 never the door counter (doors of the schedule only go into it), v0.17 never
 *  columns (their points have a type: "From their marks" places those) */
export const takesMarks = (it: TItem | null | undefined): it is TItem => !!it && it.kind === 'count' && !it.dc && !it.sk;

/** the name for what was found: as written on the drawing ("SCALE", not the "scale" typed) when it is one tag, else as typed */
export function tagName(found: readonly { text: string }[], q: string): string {
  return new Set(found.map((f) => tagKey(f.text))).size === 1 ? found[0].text.replace(/\s+/g, '') : q;
}

/** the count take-off with the tag's name (of two, the one measured into); null = a new one */
export function namedAfter(items: readonly TItem[], name: string, active: TItem | null | undefined): TItem | null {
  const fits = (it: TItem | null | undefined) => takesMarks(it) && tagKey(it.name) === tagKey(name);
  return fits(active) ? active! : items.find(fits) ?? null;
}
