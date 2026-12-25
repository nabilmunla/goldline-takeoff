// what stands above a line in the BOQ: its bill, the headings under it, and the description its text goes on from
import type { QtoModel } from './model';

/** a heading as the bill says it: "SECTION  - SECTION J: FINISHES" → "SECTION J: FINISHES" */
const tidy = (t: string): string => t.replace(/\s+/g, ' ').replace(/^SECTION - (?=SECTION\b)/i, '').trim();
const bare = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, '');

export function boqAbove(m: Pick<QtoModel, 'boqById'>, id: string): { bill: string; heads: string[]; note: string } {
  const row = m.boqById.get(id), up: string[] = [];
  let r = row, guard = 0;
  while (r?.par && guard++ < 20) { r = m.boqById.get(r.par); if (r) up.unshift(tidy(r.depth === 0 && r.ref && !r.desc.startsWith(r.ref) ? r.ref + (r.desc && bare(r.desc) !== bare(r.ref) ? ' ' + r.desc : '') : r.desc || r.ref)); }
  // (a heading that only says again what the one above it says)
  const heads = up.filter((h, i) => h && (i === 0 || bare(h) !== bare(up[i - 1])));
  // the text right above it, in the same place: "Traffic coating system; on concrete slab..." of "to parking area"
  let note = '';
  const sib = (row?.par ? m.boqById.get(row.par)?.children : undefined) ?? [];
  for (let i = sib.indexOf(row!) - 1; i >= 0; i--) if (sib[i].bt === 'note' && sib[i].desc.trim()) { note = tidy(sib[i].desc); break; } else if (sib[i].bt === 'group') break;
  return { bill: heads[0] ?? '', heads: heads.slice(1), note };
}
