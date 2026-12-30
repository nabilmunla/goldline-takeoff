// v0.24 (review 4.7b B4, C1-C6) Two changes of the BOQ that did not know of each other: made at about the same time on two PCs, or
// one of them offline. NOTHING is taken out or put back by itself. Of what both wrote the later one stands; what only one of them
// has is there as well - too much, and said. This file finds it and says it, from the history alone (every PC finds the same,
// whatever it read first); an administrator answers in the BOQ window: Keep, Remove, Put back. An answer is an ordinary change
// of the BOQ through commitBoq, or a note on the project, so that nobody is asked twice.
import type { HistEntry, Op, Value } from './types';
import type { Store } from './store';
import { buildModel, isPurged, UNFILED, type BoqModel, type BoqNode, type PurgeCheck } from './boq';
import { norm } from './boqimport';
import { changeStamp } from './codec';
import { decodeStamp } from './hlc';
import { applyLocal, boqChanges, cloneStore, unseenPairs, type BoqChange } from './hub';

export interface CrossedBy { user: string; t: number; /** the change, by its stamp */ s: string }
/** one line for the administrators */
export interface Crossed {
  /**
   * `changed`: changed twice. `rows` came in from `by`'s change of the whole BOQ beside `over`'s, the later one; `other`: lines both
   *    have, which are as in the later one and not as in the other (also of two "Add bills…" that woke the same deleted lines).
   * `gone`: `rows` that `by` brought in are not shown: `over`'s later change took them (or a heading over them) out without knowing.
   *    With `undo`: `over` is an "Undo import" of 0.23 on lines a 0.24 had changed since (`by`: the last one); "Put back" gives what
   *    stood just before it.
   * `twice`: the same bill (`rows`: its headings) was added by both.
   * `beside`: `rows` are what `by`'s "Add bills…" brought in, `over` changed the whole BOQ, and neither knew of the other: beside a
   *    Replace only when lines are really doubled (`enough`), beside a Delete or a Put back always. Said once for an Add; never offered
   *    for Remove.
   */
  kind: 'changed' | 'gone' | 'twice' | 'beside';
  /** the field on `project` that remembers the answer: to this question, about these two changes */
  key: string;
  by: CrossedBy; over: CrossedBy;
  rows: string[];
  other: string[];
  /** how many lines (without headings and notes) `rows` are; for `twice`: of one of the bills */
  lines: number;
  bill?: string;
  /** `beside`: how many bills there are after that one, and what the other change was */
  more?: number;
  what?: string;
  /** `beside`: how many of its lines the other change has too, and whether that is worth a line beside a Replace */
  both?: number;
  enough?: boolean;
  undo?: boolean;
  /** `undo`: nothing of the BOQ is left */
  all?: boolean;
  /** `twice`: a line of it has another quantity in the other one */
  figures?: boolean;
}
/** a change of which not every journal line has arrived here yet */
export interface Arriving { by: CrossedBy; whole: boolean }

const KEPT = 'boqKept:';
/** nothing written is not a quantity of 0 */
const says = (v: Value | undefined): Value => (v === undefined || v === '' ? null : v);
const str = (v: Value | undefined | null) => (typeof v === 'string' ? v : '');
const who = (c: BoqChange): CrossedBy => ({ user: c.u, t: c.t, s: c.s });

/** what a change wrote on a row (`c`: the change), and where in time (`s`: of 0.23.2 a line of a big change can be before another change, and
 *  its end after it) */
interface Wrote { c: string; s: string; /** it only put away again what these had taken out, the latest first */ again?: readonly string[] }
/** on a row that a change puts away again as it was (`del` in the same change): the changes that had taken it out before, the latest first. Other versions pass it by */
const OUT = 'boqOut';
/** when there and when not */
interface Life { /** what it is there since */ since: Wrote | null; /** what said that it is there, the latest first */ said: Wrote[]; /** what took it out */ out: Wrote | null; /** what showed it again last */ back: Wrote | null }
function lifeOf(h: readonly HistEntry[], change: (s: string) => string): Life {
  const at = new Map<string, { w: Wrote; whole: boolean; del?: boolean; by?: string }>();
  for (const x of h) {
    if (x.f !== 'del' && x.f !== 'type' && x.f !== OUT) continue;
    const c = change(x.s), e = at.get(c) ?? at.set(c, { w: { c, s: x.s }, whole: false }).get(c)!;
    if (x.f === 'type') e.whole = true; else if (x.f === OUT) e.by = str(x.v); else { e.del = x.v === true; e.w.s = x.s; }
  }
  const l: Life = { since: null, said: [], out: null, back: null };
  let first: Wrote | null = null; // (only taken back out of the bin, an undone import say: it is there since it was brought in)
  for (const { w, whole, del, by } of [...at.values()].sort((a, b) => (a.w.s < b.w.s ? -1 : 1))) {
    if (del ?? !!l.out) { if (l.since) l.out = del && by ? { ...w, again: by.split('|') } : w; else if (del === undefined && whole) l.said.unshift(w); l.since = null; } else { if (!l.since) first = l.since = whole ? w : first ?? w; l.said.unshift(w); if (l.out) l.back = w; l.out = null; }
  }
  return l;
}

/** which change a journal line is of. (A big import of 0.23.2 has a stamp for each of its lines, and its revision in the last one) */
function changeOf(done: readonly BoqChange[]): (s: string) => string {
  const whole = new Set(done.map((c) => c.s)), old = done.filter((c) => !c.saw).map((c) => ({ s: c.s, w: decodeStamp(c.s).writer }));
  return (s) => { const c = changeStamp(s); return whole.has(c) ? c : old.find((o) => o.s > c && o.w === decodeStamp(c).writer)?.s ?? c; };
}
function livesOf(hub: Store, change: (s: string) => string): (id: string) => Life {
  const lives = new Map<string, Life>();
  return (id) => { let l = lives.get(id); if (!l) lives.set(id, (l = lifeOf(hub.hist.get(id) ?? [], change))); return l; };
}
/** what took a row out: itself, or the nearest heading over it that is out */
function outOf(hub: Store, life: (id: string) => Life, id: string): Wrote | null {
  if (!life(id).since) return life(id).out;
  for (let p = str(hub.get(id, 'parent')), n = 0; p && n < 64; p = str(hub.get(p, 'parent')), n++) if (!life(p).since && life(p).out) return life(p).out;
  return null;
}

/** what follows from the changes alone, whatever they wrote */
interface Changes {
  done: readonly BoqChange[]; at: ReadonlyMap<string, BoqChange>; last: BoqChange | null; any: boolean;
  /** the answers these are worked out with */ kept: string; /** the changes that put lines back which were not shown */ backs: ReadonlySet<string>; /** `x` against the last change of the whole BOQ: answered */ answered(x: BoqChange): boolean;
  /** the later one (`y`) was made without knowing of `x` */ unseen(x: string, y: string): boolean;
  /** somebody changed the whole BOQ since, with both in front of him: that is an answer too */ settled(x: string, y: string): boolean;
  /** nothing written before `low` matters, and no row that has nothing from `from` on, itself or on a heading over it that is out (null: every pair is settled) */ low: string; from: string | null;
}
const wholeKey = (x: BoqChange, last: BoqChange) => `${KEPT}changed:${x.s}|${last.s}`;
function changesOf(done: readonly BoqChange[], answers: ReadonlySet<string>, backs: ReadonlySet<string>, kept: string): Changes {
  const pairs = unseenPairs(done), crossed = new Set(pairs.map(([x, y]) => x.s + '|' + y.s)), last = done.filter((c) => c.whole).pop() ?? null;
  const unseen = (x: string, y: string) => crossed.has(x + '|' + y);
  const settled = (x: string, y: string) => !!last && x < last.s && y < last.s && !unseen(x, last.s) && !unseen(y, last.s);
  // (a big import of 0.23.2 has lines before the stamp it is known by: from its writer's one before it)
  const starts = new Map<string, string>(), before = new Map<string, string>();
  for (const c of done) { const w = c.saw ? '' : decodeStamp(c.s).writer; starts.set(c.s, c.saw ? c.s : before.get(w) ?? ''); if (!c.saw) before.set(w, c.s); }
  const answered = (x: BoqChange) => !!last && x.whole && answers.has(wholeKey(x, last));
  let low = '', from: string | null = null;
  for (const [x, y] of pairs) {
    if (settled(x.s, y.s) || (y === last && answered(x))) continue;
    // (rows only the first one wrote count beside the last change of the whole BOQ; else both have to have been there)
    const a = starts.get(x.s)!, b = starts.get(y.s)!, l = a < b ? a : b, f = y === last ? l : b;
    if (from === null || l < low) low = l;
    if (from === null || f < from) from = f;
  }
  return { done, at: new Map(done.map((c) => [c.s, c])), last, any: pairs.length > 0, kept, backs, answered, unseen, settled, low, from };
}

/** how much is written on every row, and whether it was emptied from the bin: the history only grows, so the same numbers are the same rows.
 *  A take-off's additional items (0) don't count, but as a heading over (`over`) one of the consultant's rows */
function marksOf(hub: Store, admins: PurgeCheck | undefined, over: ReadonlySet<string>): number[] {
  const out: number[] = [];
  for (const [id, ent] of hub.ents) out.push((isRow(ent) && !ent.get('qa')?.v) || over.has(id) ? hub.hist.get(id)!.length * 2 + (isPurged(hub, id, admins) ? 1 : 0) : 0);
  return out;
}
const same = (a: readonly number[], b: readonly number[]) => { for (let i = Math.max(a.length, b.length) - 1; i >= 0; i--) if ((a[i] ?? 0) !== (b[i] ?? 0)) return false; return true; };
const isRow = (ent: ReadonlyMap<string, { v: Value }>) => { const t = ent.get('type')?.v; return t === 'group' || t === 'item' || t === 'note'; };

interface Known { ch: Changes; over: Set<string>; marks: readonly number[]; found: readonly Crossed[] }
const known = new WeakMap<Store, Known>();
/** What the administrators have to be told now. Writes nothing. Worked out again only when a row or a change of the BOQ is new: people
 *  draw meanwhile, and their additional items come in all the time */
export function crossedChanges(hub: Store, admins?: PurgeCheck): Crossed[] {
  const { done } = boqChanges(hub), have = known.get(hub), answers = new Set<string>(), backs = new Set<string>();
  for (const h of hub.hist.get('project') ?? []) if (h.f.startsWith(KEPT) && h.v === true) { answers.add(h.f); if (h.f.startsWith(KEPT + 'gone:')) backs.add(changeStamp(h.s)); }
  const kept = [...[...answers].filter((k) => k.startsWith(KEPT + 'changed:')), ...backs].sort().join('\n');
  const ch = have?.ch.done === done && have.ch.kept === kept ? have.ch : changesOf(done, answers, backs, kept);
  let k = have;
  if (!ch.any) k = { ch, over: new Set(), marks: [], found: [] };
  else {
    const over = have?.over ?? new Set<string>();
    let marks = marksOf(hub, admins, over);
    if (have?.ch !== ch || !same(have.marks, marks)) {
      const n = over.size;
      for (const ent of hub.ents.values()) if (isRow(ent)) over.add(str(ent.get('parent')?.v));
      if (over.size > n) marks = marksOf(hub, admins, over);
      k = { ch, over, marks, found: find(hub, admins, ch) };
    }
  }
  if (k !== have) known.set(hub, k!);
  return k!.found.filter((c) => !answers.has(c.key)).map((c) => (c.kind === 'beside' ? { ...c, what: whatOf(hub, c.over.s) } : c)).filter((c) => c.what !== 'Replace' || c.enough);
}

/** every question there is, answered or not (but of two changes of the whole BOQ that are answered: those are not looked at again) */
function find(hub: Store, admins: PurgeCheck | undefined, { done, at, last, answered, backs, unseen, settled, low, from }: Changes): Crossed[] {
  const change = changeOf(done), life = livesOf(hub, change);
  // (the BOQ as it is shown: only when there is something to say)
  let shown: BoqModel | null = null, place: Map<string, number> | null = null;
  const model = () => (shown ??= buildModel(hub, admins)), inBoq = (id: string) => model().byId.has(id);
  /** in the order of the BOQ, and what is not shown after that: the same on every PC */
  const at_ = (id: string) => {
    if (!place) { const p = new Map<string, number>(), walk = (l: BoqNode[]) => { for (const n of l) { p.set(n.id, p.size); walk(n.children); } }; walk(model().roots); place = p; }
    return place.get(id) ?? 1e9;
  };
  const order = (a: string, b: string) => at_(a) - at_(b) || (a < b ? -1 : a > b ? 1 : 0);
  const isItem = (id: string) => hub.get(id, 'type') === 'item';
  const out: Crossed[] = [];
  const say = (c: Omit<Crossed, 'key' | 'lines'>, name: string, lines = c.rows.filter(isItem).length) => out.push({ ...c, key: `${KEPT}${c.kind}:${name}`, lines });
  /** a list for each pair of changes, in the order of their first row */
  const each = (m: ReadonlyMap<string, Set<string>>, f: (x: BoqChange, y: BoqChange, ids: string[], key: string) => void) => {
    const l = [...m].map(([key, ids]) => ({ key, ids: [...ids].sort(order) })).sort((a, b) => order(a.ids[0], b.ids[0]) || (a.key < b.key ? -1 : 1));
    for (const { key, ids } of l) { const [x, y] = key.split('|'); f(at.get(x)!, at.get(y)!, ids, key); }
  };
  const into = (m: Map<string, Set<string>>, key: string, id: string) => { (m.get(key) ?? m.set(key, new Set()).get(key)!).add(id); };

  // the consultant's rows with something written since the first change that is not settled
  const recent = new Map<string, HistEntry[]>(), heads: string[] = [], rest: string[] = [], away = new Set<string>();
  const take = (id: string) => recent.set(id, low ? hub.hist.get(id)!.filter((e) => e.s >= low) : hub.hist.get(id)!);
  for (const [id, ent] of hub.ents) {
    if (!isRow(ent)) continue;
    let now = false;
    if (from !== null) for (const cell of ent.values()) if (cell.s >= from) { now = true; break; }
    if (now && ent.get('type')!.v === 'group' && !life(id).since) away.add(id);
    if (ent.get('qa')?.v || isPurged(hub, id, admins)) continue;
    if (ent.get('type')!.v === 'group' && str(ent.get('src')?.v).split(':').length === 3) heads.push(id);
    if (now) take(id); else rest.push(id);
  }
  if (away.size) for (const id of rest) for (let p = str(hub.get(id, 'parent')), n = 0; p && n < 64; p = str(hub.get(p, 'parent')), n++) if (away.has(p)) { take(id); break; }

  // the whole BOQ changed twice: against the last such change, which stands
  const extra = new Set<string>();
  if (last) for (const x of done) {
    if (!x.whole || !unseen(x.s, last.s)) continue;
    const rows: string[] = [], other: string[] = [], done_ = answered(x); // (answered: only which bills are its own)
    for (const [id, h] of done_ ? heads.map((id) => [id, hub.hist.get(id)!] as const) : recent) {
      const mine = h.filter((e) => changeStamp(e.s) === x.s);
      if (!mine.length) continue;
      const theirs = h.filter((e) => changeStamp(e.s) === last.s);
      if (!theirs.length) {
        if (done_ && life(id).since?.c !== x.s) continue;
        if (!inBoq(id)) { if (isItem(id) && mine.some((e) => e.f === 'type')) other.push(id); } // under a heading the later one took out
        // (an "Add bills…" that brought the same line since, or an import of 0.23.2: it is theirs as well, and never offered)
        else if (life(id).since?.c === x.s && !life(id).said.some((w) => w.s > life(id).since!.s && !at.get(w.c)?.whole)) { rows.push(id); extra.add(id); }
        continue;
      }
      if (isItem(id) && ['del', 'qty', 'unit', 'desc'].some((f) => { const a = mine.find((e) => e.f === f), b = theirs.find((e) => e.f === f); return !!a !== !!b ? f === 'del' && (a ?? b)!.v === true : !!a && says(a.v) !== says(b!.v); })) other.push(id);
    }
    if (!done_ && (rows.length || other.length)) say({ kind: 'changed', by: who(x), over: who(last), rows: rows.sort(order), other: other.sort(order) }, x.s + '|' + last.s);
  }

  // `x` wrote here before `k`, which did not know of it - nor did anybody in between (`all`: who wrote here) whom `k` knew. Of two
  // changes of the whole BOQ the later one stands: said above
  const blind = (x: Wrote, k: Wrote) => unseen(x.c, k.c) || x.c > k.c;
  const lost = (all: readonly Wrote[], x: Wrote, k: Wrote) => x.s < k.s && at.has(x.c) && blind(x, k) && !settled(x.c, k.c) && !(at.get(x.c)!.whole && at.get(k.c)!.whole) && !all.some((z) => z.s > x.s && z.s < k.s && at.has(z.c) && !blind(x, z) && !blind(z, k));
  // written by both, and not the same: whoever wrote it before the one it is from now, and was not known to that one
  const both = new Map<string, Set<string>>();
  for (const [id, h] of recent) if (isItem(id)) for (const f of ['qty', 'unit', 'desc']) {
    const l = h.filter((e) => e.f === f).map((e) => ({ c: change(e.s), s: e.s, v: e.v })).sort((a, b) => (a.s > b.s ? -1 : 1)), k = l[0];
    if (l.length < 2 || !at.get(k.c)?.saw) continue;
    for (const x of l) if (says(x.v) !== says(k.v) && lost(l, x, k) && inBoq(id)) into(both, x.c + '|' + k.c, id);
  }
  each(both, (x, y, other, key) => say({ kind: 'changed', by: who(x), over: who(y), rows: [], other }, key));

  // taken out by "Undo import" of 0.23, which asks nobody, after a 0.24 had changed something of it: all that went with it. (An import
  // nobody touched since is his to take back; and what 0.23 did to 0.23 is not said, as before)
  const undone = new Map<string, Set<string>>(), asked = new Set<string>();
  if (done.some((c) => c.undo)) for (const id of recent.keys()) {
    const k = outOf(hub, life, id), u = k && [k.c, ...(k.again ?? [])].find((c) => at.get(c)?.undo);
    if (u && !inBoq(id)) into(undone, u, id);
  }
  for (const [u, ids] of [...undone].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    let z = '';
    for (const id of ids) for (const e of hub.hist.get(id)!) { const c = change(e.s); if (c > z && c < u && at.get(c)?.saw && !settled(c, u)) z = c; }
    const rows = [...ids].sort(order);
    if (!z || !rows.some(isItem)) continue;
    for (const id of rows) asked.add(id);
    say({ kind: 'gone', by: who(at.get(z)!), over: who(at.get(u)!), rows, other: [], undo: true, all: ![...model().byId.values()].some((n) => n.type === 'item' && !n.qa) }, 'undo|' + u);
  }

  // brought in by one, and taken out by another who did not know of it (of two whole changes the later one stands: said above)
  const gone = new Map<string, Set<string>>();
  for (const id of recent.keys()) {
    const l = life(id), k = asked.has(id) ? null : outOf(hub, life, id);
    if (!k || !at.get(k.c)?.saw) continue;
    // (and what was brought in after that, and stays out: under a heading that was out already, or rewritten by a 0.23.2 that had read a part)
    let by = k.c, x = l.said.find((w) => lost(l.said, w, k) || (w.s > k.s && w.c !== k.c && at.has(w.c) && !settled(w.c, k.c)));
    for (const c of k.again ?? []) if (!x && at.get(c)?.saw) { by = c; x = l.said.find((w) => lost(l.said, w, { c, s: c })); }
    if (x && !inBoq(id)) into(gone, x.c + '|' + by, id);
  }
  each(gone, (x, y, rows, key) => { if (rows.some(isItem)) say({ kind: 'gone', by: who(x), over: who(y), rows, other: [] }, key); });

  // the same bill from both: by its lines (its name comes from the file, or from the sheet when the file is alone)
  const doubled = new Set<string>(), all = (id: string) => { doubled.add(id); for (const n of model().byId.get(id)!.children) all(n.id); };
  const says_ = new Map<string, Map<string, (number | null)[]>>(), lines = (id: string) => says_.get(id) ?? says_.set(id, saysOf(model(), id)).get(id)!;
  const twice = (x: string, y: string) => unseen(x, y) && !!at.get(y)!.saw; // (0.23.2 does not say what it knew of: nothing is claimed)
  const since = (id: string) => life(id).since!.c;
  let bills = heads.filter((id) => !extra.has(id) && life(id).since).map((id) => [id, since(id)] as const).filter(([, x], _, l) => l.some(([, y]) => twice(x, y) || twice(y, x))).map(([id]) => id);
  // (put away or not, do two of them have enough lines the same? Seldom, and only then it is looked at closely)
  if (bills.length) { const l = roughly(hub, bills); if (!bills.some((a) => bills.some((b) => since(a) < since(b) && twice(since(a), since(b)) && alike(hub, l, a, b)))) bills = []; }
  if (bills.length) bills = bills.filter(inBoq).sort((p, q) => (since(p) < since(q) ? -1 : since(p) > since(q) ? 1 : order(p, q)));
  for (let i = 0; i < bills.length; i++) for (let j = i + 1; j < bills.length; j++) {
    const a = bills[i], b = bills[j], x = since(a), y = since(b);
    if (!twice(x, y)) continue;
    const p = lines(a), q = lines(b), small = p.size < q.size ? p : q, large = small === p ? q : p;
    let eq = 0, figures = false;
    for (const [l, qty] of small) if (large.has(l)) { eq++; if (qty.join() !== large.get(l)!.join()) figures = true; }
    const { byId } = model(), named = norm(byId.get(a)!.desc) === norm(byId.get(b)!.desc);
    if (named ? eq && eq * 2 >= small.size : eq >= 3 && eq * 5 >= small.size * 4) {
      all(a); all(b);
      say({ kind: 'twice', by: who(at.get(x)!), over: who(at.get(y)!), rows: [a, b], other: [], bill: byId.get(a)!.desc, figures }, [a, b].sort().join('|'), [...small.values()].flat().length);
    }
  }

  // bills added beside the last change of the whole BOQ, neither knowing of the other. (Not what an administrator put back: that was the answer)
  const putBack = (id: string) => { for (let p = id, n = 0; p && n < 64; p = str(hub.get(p, 'parent')), n++) if (backs.has(life(p).back?.c ?? '')) return true; return false; };
  // (what it doubles: the lines the later one wrote that are there, by their words; their figures)
  let theirs: Map<string, Map<string, number | null>> | null = null;
  const has = (n: BoqNode) => {
    if (!theirs) {
      theirs = new Map();
      for (const m of model().byId.values()) if (m.type === 'item' && !m.qa && hub.hist.get(m.id)?.some((e) => e.f === 'type' && change(e.s) === last!.s)) { const w = wordsOf(m); if (w) (theirs.get(w) ?? theirs.set(w, new Map()).get(w)!).set(m.id, m.qty); }
    }
    return theirs.get(wordsOf(n) ?? '');
  };
  if (last) for (const x of done) {
    if (x.whole || !(x.s < last.s ? unseen(x.s, last.s) : x.saw && unseen(last.s, x.s))) continue;
    const rows = [...recent.keys()].filter((id) => life(id).since?.c === x.s && !doubled.has(id) && !putBack(id) && inBoq(id)).sort(order), named = rows.map((id) => model().byId.get(id)!).filter(isBill);
    if (!rows.some(isItem)) continue;
    const own = new Set(rows);
    let words = 0, both = 0, figure = false;
    for (const id of rows) {
      const n = model().byId.get(id)!;
      if (n.type !== 'item' || !wordsOf(n)) continue;
      words++;
      const l = [...has(n) ?? []].filter(([o]) => !own.has(o));
      if (l.length) both++;
      if (n.qty !== null && l.some(([, qty]) => qty === n.qty)) figure = true;
    }
    say({ kind: 'beside', by: who(x), over: who(last), rows, other: [], bill: named[0]?.desc, more: named.length - 1, both, enough: figure || (both > 0 && both * 2 >= words) }, x.s);
  }
  return out;
}

/** what a line says, in any letters, without its item letter; null when that is too little to know it by ("Ditto") */
function wordsOf(n: BoqNode): string | null {
  const w = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim(), desc = w(n.desc);
  return desc.length < 12 ? null : desc + '|' + w(n.unit);
}
const isBill = (n: BoqNode) => n.type === 'group' && !n.qa && n.src.split(':').length === 3;
/** what the BOQ window noted about a change of the whole BOQ (boqwrite.ts prevBoqOp), as a word */
function whatOf(hub: Store, s: string): string {
  const note = str((hub.hist.get('project') ?? []).find((h) => h.f === 'boqPrev' && changeStamp(h.s) === s)?.v);
  return note.includes('"what":"replaced"') ? 'Replace' : note.includes('"what":"deleted"') ? 'Delete' : note.includes('"what":"put back"') ? 'Put back' : 'change of the whole BOQ';
}

const lineKey = (ref: unknown, desc: unknown, unit: unknown) => [ref, desc, unit].map((v) => norm(String(v ?? ''))).join('|');
/** every line that has these bills over it, deleted ones too: at least what saysOf finds */
function roughly(hub: Store, bills: readonly string[]): Map<string, Set<string>> {
  const out = new Map(bills.map((id) => [id, new Set<string>()]));
  for (const [id, ent] of hub.ents) if (ent.get('type')?.v === 'item') for (let p = str(ent.get('parent')?.v), n = 0; p && n < 64; p = str(hub.get(p, 'parent')), n++) out.get(p)?.add(id);
  return out;
}
function alike(hub: Store, l: Map<string, Set<string>>, a: string, b: string): boolean {
  const keys = (id: string) => new Set([...l.get(id)!].map((x) => lineKey(hub.get(x, 'ref'), hub.get(x, 'desc'), hub.get(x, 'unit'))));
  const p = keys(a), q = keys(b), need = norm(str(hub.get(a, 'desc'))) === norm(str(hub.get(b, 'desc'))) ? 1 : 3;
  let n = 0;
  for (const k of p) if (q.has(k) && ++n >= need) return true;
  return false;
}
/** the lines of a bill by what they say -> the quantities of the lines that say it ("A Ditto" may be there twice) */
function saysOf(model: BoqModel, bill: string): Map<string, (number | null)[]> {
  const out = new Map<string, (number | null)[]>();
  const walk = (id: string) => { for (const n of model.byId.get(id)?.children ?? []) if (n.type === 'item') { if (!n.qa) { const k = lineKey(n.ref, n.desc, n.unit); (out.get(k) ?? out.set(k, []).get(k)!).push(n.qty); } } else walk(n.id); };
  walk(bill);
  for (const l of out.values()) l.sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
  return out;
}

/** changes that have arrived here in part (a big one is several journal lines), as long as no whole change after them stands complete */
export function arrivingChanges(hub: Store): Arriving[] {
  const { done, open } = boqChanges(hub), last = done.filter((c) => c.whole).pop();
  return open.filter((c) => !last || c.s > last.s).map((c) => ({ by: who(c), whole: c.whole }));
}

/** a line for the list: how it is now, its bill, and how `by` had it (null: taken out) */
export function lineIn(hub: Store, c: Crossed, id: string): { id: string; type: string; bill: string; shown: boolean; ref: string; desc: string; unit: string; qty: number | null; was: { desc: string; unit: string; qty: number | null } | null } {
  const g = (f: string) => str(hub.get(id, f)), q = (v: unknown) => (typeof v === 'number' ? v : null);
  const mine = new Map((hub.hist.get(id) ?? []).filter((h) => changeStamp(h.s) === c.by.s).map((h) => [h.f, h.v]));
  let bill = '', shown = hub.get(id, 'del') !== true;
  for (let p = g('parent'), n = 0; p && n < 64; p = str(hub.get(p, 'parent')), n++) {
    if (hub.get(p, 'del') === true) shown = false;
    if (!bill || str(hub.get(p, 'src')).split(':').length === 3) bill = [str(hub.get(p, 'ref')), str(hub.get(p, 'desc'))].filter(Boolean).join(' · ');
  }
  return { id, type: g('type'), bill, shown, ref: g('ref'), desc: g('desc'), unit: g('unit'), qty: q(hub.get(id, 'qty')), was: mine.get('del') === true ? null : { desc: str(mine.get('desc')), unit: str(mine.get('unit')), qty: q(mine.get('qty')) } };
}

/** "nobody is asked again" (other versions pass the field by) */
export const keepOps = (c: Crossed): Op[] => [['project', c.key, true]];
/** Remove: the lines go, and the headings of that change that have nothing left under them; for commitBoq, after a backup */
export function removeOps(hub: Store, c: Crossed, admins?: PurgeCheck): Op[] {
  if (c.kind !== 'changed') return keepOps(c);
  const model = buildModel(hub, admins), going = new Set(c.rows.filter((id) => model.byId.has(id)));
  // (a heading that change had too and the later one does not, brought in by one before it: it goes when nothing is left under it)
  const has = (id: string, by: string) => (hub.hist.get(id) ?? []).some((h) => changeStamp(h.s) === by);
  for (const id of [...going]) for (let p = str(hub.get(id, 'parent')); p && !going.has(p) && model.byId.has(p) && has(p, c.by.s) && !has(p, c.over.s); p = str(hub.get(p, 'parent'))) going.add(p);
  // (somebody else's line under it: the heading stays)
  const stays = (id: string): boolean => (model.byId.get(id)?.children ?? []).some((n) => !going.has(n.id) || (n.type === 'group' && stays(n.id)));
  return [...[...going].filter((id) => hub.get(id, 'type') !== 'group' || !stays(id)).map((id): Op => [id, 'del', true]), ...keepOps(c)];
}
/** Rows put away as they were: out since the change that took them out, not since this one */
export function outAgain(hub: Store, ids: readonly string[]): Op[] {
  const life = livesOf(hub, changeOf(boqChanges(hub).done));
  return ids.flatMap((id): Op[] => { const k = outOf(hub, life, id); return [[id, 'del', true], ...(k ? [[id, OUT, [k.c, ...(k.again ?? [])].slice(0, 8).join('|')] as Op] : [])]; });
}
/** A heading that comes back brings everything under it back that was hidden by it alone (0.23.2 "Undo import" marked only the top
 *  headings): what is not `named` is marked itself, and stays away. */
export function stillAsleep(hub: Store, ops: Op[], named: ReadonlySet<string>, admins?: PurgeCheck): Op[] {
  if (!ops.some(([e, f, v]) => f === 'del' && v !== true && hub.get(e, 'del') === true)) return [];
  const copy = cloneStore(hub), was = buildModel(hub, admins).byId;
  applyLocal(copy, ops);
  return outAgain(hub, [...buildModel(copy, admins).byId.values()].filter((n) => n.id !== UNFILED && !n.qa && !was.has(n.id) && !named.has(n.id)).map((n) => n.id));
}
/** Put back: the lines are shown again, with the headings over them; what else is under those stays away, and keeps its own line */
export function putBackLostOps(hub: Store, c: Crossed, admins?: PurgeCheck): Op[] {
  const back = new Set<string>();
  for (const id of c.rows) for (let x = id, n = 0; x && x !== UNFILED && n < 64 && !back.has(x); x = str(hub.get(x, 'parent')), n++) back.add(x);
  const ops = [...back].filter((id) => hub.get(id, 'del') === true).map((id): Op => [id, 'del', null]);
  return [...ops, ...stillAsleep(hub, ops, back, admins), ...keepOps(c)];
}

/** what the administrators read. `when`: a time as the app writes it */
export function crossedText(c: Crossed, when: (t: number) => string): string {
  const n = (k: number, one = 'line', many = one + 's') => `${k} ${k === 1 ? one : many}`, a = `${c.by.user} (${when(c.by.t)})`, b = `${c.over.user} (${when(c.over.t)})`;
  if (c.kind === 'twice') return `The bill “${c.bill}” is there twice: added by ${a} and by ${b}, without knowing of each other.${c.figures ? ' The quantities are not the same.' : ''}`;
  if (c.kind === 'beside') return `${c.by.user}'s ${c.bill === undefined ? 'added lines' : c.bill + (c.more ? ` and ${n(c.more, 'other bill')}` : '')} (${n(c.lines)}) came in beside ${c.over.user}'s ${c.what}, which did not know of it.${c.both ? ` ${c.lines === 1 ? 'Its line is' : `${c.both} of its ${c.lines} lines ${c.both === 1 ? 'is' : 'are'}`} in ${c.over.user}'s ${c.what} too.` : ''}`;
  if (c.undo) return `${c.all ? `The whole BOQ (${n(c.lines)})` : n(c.lines)} ${c.all || c.lines === 1 ? 'was' : 'were'} taken out by ${b} with “Undo import” in version 0.23, after ${a} had changed ${c.all || c.lines === 1 ? 'it. Put back brings it back as it' : 'them. Put back brings them back as they'} stood just before.`;
  if (c.kind === 'gone') return `${n(c.lines)} brought in by ${a} ${c.lines === 1 ? 'is' : 'are'} not shown: ${b} took ${c.lines === 1 ? 'it' : 'them'} out, or the heading over ${c.lines === 1 ? 'it' : 'them'}, without knowing of ${c.lines === 1 ? 'it' : 'them'}.`;
  const o = c.other.length, differ = o ? `${n(o)} ${o === 1 ? 'is' : 'are'} as in the later one, not as ${c.by.user} had ${o === 1 ? 'it' : 'them'}.` : '';
  if (c.rows.length) return `${c.lines ? n(c.lines) : n(c.rows.length, 'heading or note', 'headings and notes')} came in from another change of the BOQ at about the same time, by ${a}. The later one, by ${b}, was made without knowing of it.${differ ? ' ' + differ : ''}`;
  return `The BOQ was changed twice at about the same time: by ${a}, and by ${b}. The later one stands: ${differ}`;
}
export function arrivingText(a: Arriving, when: (t: number) => string): string {
  return `A change of the BOQ by ${a.by.user} (${when(a.by.t)}) has arrived in part: what is shown is not complete yet. The rest follows by itself.`;
}
