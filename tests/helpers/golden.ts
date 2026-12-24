// Golden totals (PLAN 0.3): every quantity of a project, flattened to "<what> · <measure>" -> value, so two
// versions of the engine can be compared on the same stored input. Used by tests/r024-golden.test.ts (the current
// code) and tests/gen/make-golden.ts (the reference code, 0.23.2): the engine is loaded from a given folder.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

export interface Engine {
  root: string;
  store: any; model: any; finishes: any; structsum: any; additional: any; listops: any; boqfill: any; hub: any;
  projects: any; ops: any; roomops: any; geometry: any; bridge: any; xlsx: any; boqimport: any; nodefs: any;
}

export async function loadEngine(root: string): Promise<Engine> {
  const imp = (f: string) => import(pathToFileURL(join(root, 'src', 'engine', f)).href);
  const names = ['store', 'qto/model', 'qto/finishes', 'qto/structsum', 'qto/additional', 'qto/listops', 'boqfill', 'hub',
    'projects', 'qto/ops', 'qto/roomops', 'qto/geometry', 'qto/bridge', 'xlsx', 'boqimport'];
  const mods = await Promise.all(names.map((n) => imp(n + '.ts')));
  const e: any = { root, nodefs: createRequire(import.meta.url)(join(root, 'electron', 'nodefs.cjs')) };
  names.forEach((n, i) => { e[n.replace('qto/', '')] = mods[i]; });
  return e as Engine;
}

// ---------------------------------------------------------------- the stored input

export interface Batch { s: string; w: string; u: string; t: number; a?: string; m?: unknown; o: [string, string, unknown][] }

/** the cells of a store as the batches that would write them again */
export function storeToBatches(store: any): Batch[] {
  const by = new Map<string, Batch>();
  for (const [eid, ent] of store.ents) {
    for (const [field, c] of ent) {
      const k = [c.s, c.w, c.u, c.a ?? ''].join('\u0000');
      let b = by.get(k);
      if (!b) by.set(k, (b = { s: c.s, w: c.w, u: c.u, t: c.t, ...(c.a !== undefined ? { a: c.a } : {}), o: [] }));
      b.o.push([eid, field, c.v]);
    }
  }
  return [...by.values()].sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : a.w < b.w ? -1 : a.w > b.w ? 1 : 0));
}

export function batchesToStore(E: Engine, batches: Batch[]): any {
  const s = new E.store.Store();
  let n = 0;
  const seen = new Set<string>();
  for (const b of batches) {
    // (two writers with one stamp: the store takes a stamp once)
    const stamp = seen.has(b.s) ? b.s + '.' + ++n : b.s;
    seen.add(stamp);
    s.apply({ ...b, s: stamp });
  }
  return s;
}

// ---------------------------------------------------------------- the record

export type Rec = Record<string, number | string | boolean>;
export interface Recorded { expect: Rec; names: Record<string, string> }

const SEP = ' · ';

class Out {
  expect: Rec = {};
  names: Record<string, string> = {};
  /** a figure; a zero / nothing is left out (compare() takes a missing figure of a known measure as 0) */
  num(what: string, measure: string, v: unknown): void {
    if (v === null || v === undefined || v === 0 || v === false || v === '') return;
    this.put(what, measure, v);
  }
  put(what: string, measure: string, v: unknown): void {
    if (v === null || v === undefined) return;
    const k = what + SEP + measure;
    let key = k;
    for (let i = 2; key in this.expect; i++) key = what + ' #' + i + SEP + measure;
    this.expect[key] = typeof v === 'number' ? (Number.isFinite(v) ? v : String(v)) : (v as string | boolean);
  }
}

const numbers = (o: Out, what: string, obj: any, prefix = '') => {
  for (const [f, v] of Object.entries(obj ?? {})) if (typeof v === 'number') o.num(what, prefix + f, v);
};

function qtyInto(o: Out, what: string, q: any): void {
  numbers(o, what, q);
  o.num(what, 'tags', q.byTag?.size);
  for (const [tag, t] of q.byTag ?? []) numbers(o, `${what}${SEP}tag ${tag || '(none)'}`, t);
}

function lineInto(o: Out, what: string, t: any): void {
  o.num(what, 'linked', t?.total);
  o.num(what, 'parts', t?.parts.length);
  for (const p of t?.parts ?? []) o.num(`${what}${SEP}by ${p.fl ?? p.link.id}`, 'linked', p.v);
}

function fillInto(o: Out, what: string, targets: any[]): void {
  o.num(what, 'files', targets.length);
  for (const t of targets) {
    const k = `${what}${SEP}file ${t.key}`;
    o.num(k, 'lines', t.lines.length);
    o.num(k, 'adds', t.adds.length);
    for (const l of t.lines) {
      const lk = `${k}${SEP}line ${l.id}`;
      o.put(lk, 'at', `${l.si}:${l.row}`);
      o.num(lk, 'qs', l.qs);
      o.num(lk, 'q0', l.q0);
    }
    for (const a of t.adds) {
      const ak = `${k}${SEP}added ${a.id}`;
      o.put(ak, 'kind', a.kind);
      o.num(ak, 'qs', a.qs);
      o.num(ak, 'unit', a.unit);
    }
  }
}

function finishesInto(E: Engine, o: Out, m: any): void {
  const fin = m.fin;
  if (!fin) return;
  o.num('rooms', 'count', fin.rooms.length);
  for (const [rid, rq] of fin.qty) {
    const r = `room ${rid}`;
    o.names[rid] = fin.roomById.get(rid)?.name ?? '';
    for (const f of ['A', 'P', 'open', 'N']) o.num(r, f, rq[f]);
    numbers(o, r, rq.ceil, 'ceil.');
    o.num(r, 'openings', rq.openings?.length);
    o.num(r, 'finishes', rq.byKey.size);
    for (const flag of rq.flags ?? []) o.put(r, `flag ${flag}`, true);
    for (const [key, f] of rq.byKey) {
      const k = `${r}${SEP}${key}`;
      o.put(k, 'unit', f.unit);
      o.num(k, 'code', f.code);
      o.num(k, 'qty', f.qty);
      o.num(k, 'raw', f.raw);
    }
  }
  o.num('finishes', 'atoms', fin.atoms.length);
  o.num('finishes', 'no code', fin.noCode);
  for (const a of fin.atoms) {
    const k = `finish ${a.id}`;
    o.put(k, 'unit', a.unit);
    o.num(k, 'code', a.code);
    o.num(k, 'qty', a.qty);
    o.num(k, 'link', a.link);
    o.num(k, 'direct', a.direct?.length);
  }
  for (const a of fin.uncoded) { o.num(`uncoded ${a.id}`, 'qty', a.qty); }
  for (const l of fin.links) {
    const k = `portion link ${l.id}`;
    o.num(k, 'qty', l.qty);
    o.num(k, 'v', l.v);
    o.num(k, 'atoms', l.atoms.length);
  }
  // the Finishes Summary as a list (grouped three ways) and by finish type
  const F = E.finishes;
  const by: string[][] = [[], ['h0', 'head', 'type'], ['type', 'room', 'desc']];
  for (const g of by) {
    const s = F.summarize(m, g);
    const top = `summary[${g.join('/')}]`;
    const walk = (rows: any[]) => {
      for (const r of rows) {
        const k = `${top}${SEP}${JSON.stringify(r.id)}`;
        o.put(k, 'unit', r.unit);
        o.num(k, 'qty', r.qty);
        o.num(k, 'linked', r.linked);
        o.num(k, 'unlinked', r.unlinked);
        walk(r.children);
      }
    };
    o.num(top, 'rows', s.rows.length);
    o.num(top, 'atoms', s.total.atoms);
    walk(s.rows);
  }
  for (const c of F.summarizeByType(m)) {
    for (const r of c.rows) {
      const k = `by type ${c.type}${SEP}${r.key} ${r.unit}`;
      o.num(k, 'qty', r.qty);
      o.num(k, 'linked', r.linked);
      o.num(k, 'n', r.n);
    }
    for (const t of c.totals) o.num(`by type ${c.type}${SEP}total ${t.unit}`, 'qty', t.qty);
  }
  const misc = F.miscSummary(m);
  o.num('misc', 'uncoded', misc.uncoded);
  o.num('misc', 'rows', misc.rows.length);
  for (const r of misc.rows) {
    const k = `misc ${r.key} ${r.unit} ${JSON.stringify([r.descs, r.fins])}`;
    o.num(k, 'qty', r.qty);
    o.num(k, 'linked', r.linked);
    o.num(k, 'rooms', r.rooms);
  }
}

function structInto(E: Engine, o: Out, m: any): void {
  for (const mode of ['struct', 'block']) {
    for (const group of ['el', 'type', 'h0', 'head']) {
      const s = E.structsum.structSummary(m, mode, group);
      const top = `${mode} summary[${group}]`;
      o.num(top, 'rows', s.rows.length);
      const row = (k: string, r: any) => {
        numbers(o, k, r.qty);
        o.num(k, 'measured', r.meas?.qty);
        o.num(k, 'ratio', r.ratio);
      };
      row(`${top}${SEP}total`, s.total);
      // (a group row's id is made from its words: it is named here by the take-offs behind it, which do not change)
      for (const g of s.rows) {
        const gk = `${top}${SEP}of ${[...g.items].sort().join(' ')}`;
        row(gk, g);
        for (const c of g.children) {
          const sub = c.ti ? `take-off ${c.ti}` : `type ${String(c.id).split('|').pop()} of ${[...c.items].sort().join(' ')}`;
          row(`${gk}${SEP}${sub}`, c);
        }
      }
    }
  }
}

/** everything one take-off project says in figures */
export function recordModel(E: Engine, store: any): Recorded {
  const M = E.model;
  const m = M.buildQtoModel(store, null);
  const o = new Out();
  o.num('project', 'take-offs', m.items.length);
  o.num('project', 'shapes', m.shapes.length);
  o.num('project', 'shapes not checked since a new revision', m.stale.size);
  o.num('project', 'shapes on pages gone', [...m.offPage.values()].reduce((a: number, b: any) => a + b, 0));
  o.num('project', 'links', m.links.length);
  o.num('project', 'openings', m.openings.length);
  o.num('project', 'room openings', m.roomOpenings.length);
  o.num('project', 'doors', m.doors.length);
  o.num('project', 'BOQ lines', m.boqById.size);
  o.num('project', 'additional items', m.dummies.length);
  for (const it of m.items) {
    const k = `take-off ${it.id}`;
    o.names[it.id] = it.name;
    o.put(k, 'main measure', M.mainMeasure(it));
    qtyInto(o, k, m.qty.get(it.id) ?? M.itemQty(m, it));
    if (it.waste) qtyInto(o, `${k}${SEP}before waste`, M.itemQty(m, it, 0, true));
  }
  for (const d of m.doors) { o.names[d.id] = d.tag; o.num(`door ${d.id}`, 'count', m.doorCount.get(d.id)); }
  // the Sheet quantities box, sheet by sheet
  for (const key of [...m.shapesByPage.keys()].sort()) {
    const p = m.shapesByPage.get(key)[0];
    if (!p) continue;
    for (const [ti, q] of E.listops.sheetQty(m, p.dwg, p.pg)) qtyInto(o, `sheet ${key}${SEP}take-off ${ti}`, q);
  }
  // BOQ lines and additional items: the linked quantity
  const totals = E.additional.lineTotals(m);
  for (const id of [...new Set<string>([...m.boqById.keys(), ...totals.keys()])].sort()) {
    o.num(`BOQ line ${id}`, 'linked', totals.get(id));
    if (m.boqById.has(id)) o.names[id] = m.boqById.get(id).ref;
  }
  for (const id of [...m.boqQty.keys()].sort()) lineInto(o, `BOQ line quantity ${id}`, m.boqQty.get(id));
  for (const id of [...m.targets.keys()].sort()) lineInto(o, `linked to ${id}`, m.targets.get(id));
  finishesInto(E, o, m);
  structInto(E, o, m);
  if (m.boqById.size) fillInto(o, 'filled copy', E.boqfill.targetsFromMirror(m.boqById.values(), m.boqImports, totals));
  return { expect: o.expect, names: o.names };
}

/** the combined filled BOQ of a hub and its take-offs */
export function recordHub(E: Engine, hub: any, takeoffs: { id: string; store: any }[]): Recorded {
  const r = E.hub.combinedTargets(hub, takeoffs);
  const o = new Out();
  o.num('hub', 'unread take-offs', r.unread);
  for (const n of r.model.byId.values()) {
    o.names[n.id] = n.ref;
    o.num(`hub line ${n.id}`, 'linked', n.tq);
  }
  fillInto(o, 'combined filled copy', r.targets);
  return { expect: o.expect, names: o.names };
}

// ---------------------------------------------------------------- compare

/** the measure of a key (its last part) */
const measureOfKey = (k: string) => k.slice(k.lastIndexOf(SEP) + SEP.length);

/**
 * The differences, naming what moved. Only what the golden record names is compared: a new field, measure or
 * kind of row added later is not looked at. A figure of a known measure (`known`) that was 0 / absent and is now
 * not is also a difference (a quantity appearing where there was none).
 */
export function compare(golden: Recorded, actual: Recorded, known: ReadonlySet<string>, tol = 1e-9): string[] {
  const out: string[] = [];
  const say = (k: string) => k.replace(/(take-off|room|door|BOQ line|hub line) ([^ ]+)/g, (s, what, id) => (golden.names[id] ? `${what} "${golden.names[id]}" [${id}]` : s));
  const same = (a: unknown, b: unknown) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b)));
  for (const [k, v] of Object.entries(golden.expect)) {
    const a = actual.expect[k];
    if (!same(v, a)) out.push(`${say(k)}: was ${v}, now ${a ?? 'nothing / 0'}`);
  }
  // (only under things the record already has: a whole new kind of row is an addition, not a change)
  const things = new Set(Object.keys(golden.expect).map((k) => k.slice(0, k.lastIndexOf(SEP))));
  for (const [k, a] of Object.entries(actual.expect)) {
    if (k in golden.expect || !known.has(measureOfKey(k)) || !things.has(k.slice(0, k.lastIndexOf(SEP)))) continue;
    out.push(`${say(k)}: was nothing / 0, now ${a}`);
  }
  return out;
}

export const knownMeasures = (records: Recorded[]): string[] => {
  const s = new Set<string>();
  for (const r of records) for (const k of Object.keys(r.expect)) s.add(measureOfKey(k));
  return [...s].sort();
};

// ---------------------------------------------------------------- the golden files

export interface GoldenProject extends Recorded {
  name: string;
  /** the stored input: batches, or a take-off project folder under tests/fixtures */
  batches?: Batch[];
  fixture?: string;
  /** a hub and its take-offs */
  hub?: { batches: Batch[]; takeoffs: { id: string; batches?: Batch[]; fixture?: string }[] };
}
export interface GoldenFile { made: string; known: string[]; projects: GoldenProject[] }

/** one line per batch and per figure: a change in a golden file reads as a change */
export function goldenText(g: GoldenFile): string {
  const j = (v: unknown) => JSON.stringify(v);
  const list = (b: unknown[], pad: string) => (b.length ? `[\n${b.map((x) => pad + j(x)).join(',\n')}\n${pad}]` : '[]');
  const obj = (o: Record<string, unknown>) => `{\n${Object.keys(o).map((k) => `${j(k)}:${j(o[k])}`).join(',\n')}\n}`;
  const projects = g.projects.map((p) => {
    const f = [`"name":${j(p.name)}`];
    if (p.fixture) f.push(`"fixture":${j(p.fixture)}`);
    if (p.batches) f.push(`"batches":${list(p.batches, ' ')}`);
    if (p.hub) f.push(`"hub":{"batches":${list(p.hub.batches, ' ')},"takeoffs":${list(p.hub.takeoffs, ' ')}}`);
    f.push(`"names":${j(p.names)}`, `"expect":${obj(p.expect)}`);
    return `{${f.join(',\n')}}`;
  });
  return `{"made":${j(g.made)},\n"known":${j(g.known)},\n"projects":[\n${projects.join(',\n')}\n]}\n`;
}

/** the figures of one golden project, worked out by engine E from its stored input */
export async function recordProject(E: Engine, p: GoldenProject, fixtures: string): Promise<Recorded> {
  const open = async (x: { batches?: Batch[]; fixture?: string }) => (x.fixture ? E.projects.readProjectStore(E.nodefs, join(fixtures, x.fixture)) : batchesToStore(E, x.batches ?? []));
  if (p.hub) {
    const takeoffs = [];
    for (const t of p.hub.takeoffs) takeoffs.push({ id: t.id, store: await open(t) });
    return recordHub(E, batchesToStore(E, p.hub.batches), takeoffs);
  }
  return recordModel(E, await open(p));
}

// ---------------------------------------------------------------- real BOQs (local only, never in git)

/** what an import of one BOQ workbook reads: line count, and row / ref / unit / quantity (descriptions hashed) */
export function recordBoqFile(E: Engine, name: string, bytes: Uint8Array): Recorded {
  const plan = E.boqimport.analyseFile(name, E.xlsx.readXlsx(bytes));
  const o = new Out();
  let lines = 0;
  plan.sheets.forEach((s: any, si: number) => {
    const items = s.rows.filter((r: any) => r.kind === 'item');
    const k = `sheet ${si}`;
    if (s.include) lines += items.length;
    o.put(k, 'included', !!s.include);
    o.num(k, 'lines', items.length);
    for (const r of items) {
      const rk = `${k} row ${r.r}`;
      o.put(rk, 'ref', r.ref);
      o.put(rk, 'unit', r.unit);
      o.num(rk, 'qty', r.qty);
      o.put(rk, 'desc', createHash('sha256').update(r.desc).digest('hex').slice(0, 16));
    }
  });
  o.num('file', 'lines', lines);
  return { expect: o.expect, names: {} };
}
