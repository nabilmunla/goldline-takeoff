// v0.24 (review A3) the filled copy: our columns look like the consultant's quantity cells, but a quantity cell that shows
// whole numbers ("#,##0") would show 12.4 and 7.4 as 12 and 7 with a total of 20. A twin of such a cell style is added at the
// end of xl/styles.xml: the same font, border, fill and alignment, two decimals. Nothing that is there changes.
import { decodeXml } from './xlsx';

// Excel's own formats, by number: those with fewer than two decimals and their twin with two
const BUILTIN_TWIN: Record<number, number> = { 1: 2, 3: 4, 5: 7, 6: 8, 37: 39, 38: 40, 41: 43, 42: 44 };
// (0, General, shows every decimal there is)
const BUILTIN_FINE = new Set([0, 2, 4, 7, 8, 39, 40, 43, 44]);
const TWO = '#,##0.00';

/** a format code split at the characters that count: text in quotes, escaped characters, [colours] are `lit` */
const tokens = (code: string): { t: string; lit: boolean }[] =>
  [...code.matchAll(/"[^"]*"?|\\[\s\S]|[_*][\s\S]|\[[^\]]*\]|[\s\S]/g)].map((m) => ({ t: m[0], lit: m[0].length > 1 }));

/** the format code with two decimals; null: it shows them (or all there are) already */
export function twoDecimals(code: string): string | null {
  const parts: { t: string; lit: boolean }[][] = [[]];
  for (const k of tokens(code)) if (!k.lit && k.t === ';') parts.push([]); else parts[parts.length - 1].push(k);
  let changed = false;
  for (const [i, p] of parts.entries()) {
    const bare = p.filter((k) => !k.lit).map((k) => k.t).join('');
    if (/^\s*general\s*$/i.test(bare)) { if (i) continue; return null; }
    const digits = /[0#]/.test(bare);
    // (what a zero or a text shows as: "-", @)
    if (!digits && i) continue;
    // (a date, a percentage, a fraction, thousands, text: not a quantity's format)
    if (!digits || /[a-z%/@]/i.test(bare) || /[0#?],+[^0#?]*$/.test(bare) || /[0#?],+[^0#?]*$/.test(bare.replace(/\..*$/, ''))) return TWO;
    const dot = p.findIndex((k) => !k.lit && k.t === '.');
    const isDigit = (k?: { t: string; lit: boolean }) => !!k && !k.lit && /[0#?]/.test(k.t);
    if (dot < 0) {
      let last = p.length - 1;
      while (!isDigit(p[last])) last--;
      p.splice(last, 1, { t: '0.00', lit: false });
      changed = true;
    } else {
      let n = 0;
      while (isDigit(p[dot + 1 + n])) n++;
      if (n < 2) { p.splice(dot + 1, n, { t: '00', lit: false }); changed = true; }
    }
  }
  return changed ? parts.map((p) => p.map((k) => k.t).join('')).join(';') : null;
}

const attrOf = (tag: string, name: string) => new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`).exec(tag)?.slice(1).find((x) => x !== undefined);
const withAttr = (tag: string, name: string, v: string) => {
  const re = new RegExp(`(\\s${name}=)(?:"[^"]*"|'[^']*')`);
  return re.test(tag) ? tag.replace(re, (_w, a: string) => `${a}"${v}"`) : tag.replace(/^<[\w:]+/, (w) => `${w} ${name}="${v}"`);
};
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** the cell styles of a workbook, and twins of them with two decimals */
export interface NumStyles {
  /** the style to use in place of `s` for a figure with decimals (`s` itself when it shows two or more) */
  two(s: number): number;
  /** styles.xml with the twins made; null: none were needed */
  xml(): string | null;
}

export function numStyles(xml: string): NumStyles {
  const T = '(?:[^>"\']|"[^"]*"|\'[^\']*\')*?';
  // (an element with its prefix, if any: strict and transitional files write the same names)
  const block = (name: string) => new RegExp(`<(\\w+:)?${name}\\b(${T})(?:/>|>([\\s\\S]*?)</\\1?${name}>)`).exec(xml);
  const cellXfs = block('cellXfs');
  if (!cellXfs?.[3]) return { two: (s) => s, xml: () => null };
  const pre = cellXfs[1] ?? '';
  const xfs = [...cellXfs[3].matchAll(new RegExp(`<${pre}xf\\b${T}(?:/>|>[\\s\\S]*?</${pre}xf>)`, 'g'))].map((m) => m[0]);
  const numFmts = block('numFmts');
  const codes = new Map<number, string>();
  for (const m of (numFmts?.[3] ?? '').matchAll(/<(?:\w+:)?numFmt\b[^>]*>/g)) {
    const id = Number(attrOf(m[0], 'numFmtId')), code = attrOf(m[0], 'formatCode');
    if (Number.isFinite(id) && code !== undefined) codes.set(id, decodeXml(code));
  }
  const newFmts: string[] = [], newXfs: string[] = [], twin = new Map<number, number>();
  const idFor = (code: string): number => {
    if (code === TWO) return 4;
    if (code === '0.00') return 2;
    for (const [id, c] of codes) if (c === code) return id;
    // (Excel's own are below 164)
    const id = Math.max(163, ...codes.keys()) + 1;
    codes.set(id, code);
    newFmts.push(`<${pre}numFmt numFmtId="${id}" formatCode="${escAttr(code)}"/>`);
    return id;
  };
  /** the number format to use instead; null: this one is fine */
  const better = (id: number): number | null => {
    const code = codes.get(id);
    if (code !== undefined) { const c = twoDecimals(code); return c === null ? null : idFor(c); }
    return BUILTIN_FINE.has(id) ? null : BUILTIN_TWIN[id] ?? 4;
  };
  return {
    two(s) {
      const had = twin.get(s);
      if (had !== undefined) return had;
      const open = xfs[s] ? new RegExp(`^<${pre}xf\\b${T}/?>`).exec(xfs[s])![0] : null;
      const fmt = open ? better(Number(attrOf(open, 'numFmtId') ?? 0)) : null;
      let to = s;
      if (open && fmt !== null) {
        to = xfs.length + newXfs.length;
        newXfs.push(withAttr(withAttr(open, 'numFmtId', String(fmt)), 'applyNumberFormat', '1') + xfs[s].slice(open.length));
      }
      twin.set(s, to);
      return to;
    },
    xml() {
      if (!newXfs.length) return null;
      /** the element with more at its end, its count with it */
      const more = (b: RegExpExecArray, name: string, items: string[], had: number) =>
        `<${b[1] ?? ''}${name}${b[2].replace(/(\scount=)(?:"\d*"|'\d*')/, (_w, a: string) => `${a}"${had + items.length}"`)}>${b[3] ?? ''}${items.join('')}</${b[1] ?? ''}${name}>`;
      let out = xml.replace(cellXfs[0], () => more(cellXfs, 'cellXfs', newXfs, xfs.length));
      // (a format of our own is only ever made from one of the file's: a file without numFmts needs none)
      if (newFmts.length && numFmts) out = out.replace(numFmts[0], () => more(numFmts, 'numFmts', newFmts, (numFmts[3].match(/<(?:\w+:)?numFmt\b/g) ?? []).length));
      return out;
    },
  };
}
