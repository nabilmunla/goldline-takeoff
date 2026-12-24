// 0.24.0 "Written on the sheets": the Drawings search box also finds a word written on the drawings (a door mark
// "D01"): one row per sheet with its places; a place opens the sheet there and marks it for a moment.
// The words are read by the BACKGROUND drawing engine (never the one that draws and snaps), sheet by sheet, kept
// in memory once read. Nothing is written and nothing changes in the take-off. Styles: r24-W.css.
import { useEffect, useMemo, useRef, useState } from 'react';
import { gt } from '../api';
import { filePage, pageKey, sheetTitle, type Drawing, type QtoModel } from '../../engine/qto/model';
import type { Box, Pt } from '../../engine/qto/geometry';
import { searchTerms, orderSheets, rankSheets, runSearch, viewBox, lineAround, whereOn, shortWord, type Hit, type SheetResult, type SheetWords } from '../../engine/qto/wordfind';
import { locate } from './drawings';
import { fileKind, type FileKind } from './imagepdf';
import { bgEngine } from './pdfengine';

/** typing rests this long before the sheets are searched */
const PAUSE_MS = 300;
const MARK_MS = 3500;
/** words kept in memory, all sheets together (about 100 bytes each); the sheets searched longest ago go first */
const KEEP_WORDS = 400_000;
/** places listed under one sheet */
const LIST_MAX = 100;
/** files that are pictures: nothing written on them can be read */
const PICTURES: FileKind[] = ['png', 'jpeg', 'gif', 'bmp', 'webp', 'tiff'];

// ---------------------------------------------------------------- the words of a sheet

const kept = new Map<string, SheetWords>();
let keptWords = 0;
const waiting = new Map<string, Promise<SheetWords>>();
/** one read at a time, in the order asked */
let turn: Promise<unknown> = Promise.resolve();
/** the file open in the background engine for reading words (the pages of a bound set share it) */
let opened: { client: any; gen: number; key: string; pages: { w: number; h: number }[] } | null = null;

/** a sheet's words are those of its file as measured. NOT by its fingerprint: that is recorded as the sheets are first
 *  read (the preparation behind), the file being the same */
const keyOf = (d: Drawing, fpg: number) => `${d.unc || d.path}|${d.size}|${d.mtime}#${fpg}`;

/** this PC's copy of exactly the file measured, else the file where it is */
async function fileOf(d: Drawing): Promise<string> {
  if (d.hash) {
    const copy = gt().fs.join((await gt().info()).localDir, 'qto-cache', 'pdf', d.hash + '.pdf');
    const st = await gt().files.stat(copy).catch(() => null);
    if (st && !st.isDir && (!d.size || st.size === d.size)) return copy;
  }
  const loc = await locate(d);
  if (!loc) throw new Error('The file was not found');
  return loc.path;
}

// ---- the engine is shared with the preparation of the sheets (prep.ts)

/** searches under way: the preparation waits meanwhile, so that the answers do not queue behind its drawing */
let searches = 0;
export const wordSearchRunning = () => searches > 0;

/** reading words leaves the engine large (hundreds of MB on real drawings): given back once no search has run for this long */
const REST_MS = 10_000;
const REST_MB = 200;
let used: any = null;
let rest: ReturnType<typeof setTimeout> | null = null;
function searchOver() {
  searches--;
  if (rest) clearTimeout(rest);
  rest = setTimeout(() => {
    rest = null;
    const c = used;
    if (searches || !c || c.dead || !c.idle || c.heap <= REST_MB) return;
    used = null;
    // (a planned fresh engine: whatever the preparation asks meanwhile is asked again in the new one)
    c.replace('memory given back after a word search (' + c.heap + ' MB)');
  }, REST_MS);
}

function close() {
  const o = opened;
  opened = null;
  if (o && o.gen === o.client.gen && !o.client.dead) o.client.call('close', { key: o.key }).catch(() => {});
}

async function fromEngine(path: string, fpg: number): Promise<SheetWords> {
  for (let again = 0; ; again++) {
    const e = await bgEngine();
    const c = e.clients.draw;
    used = c;
    try {
      // (keys of their own: the preparation's open sheets are never closed under it)
      const key = 'find:' + path;
      if (!opened || opened.client !== c || opened.gen !== c.gen || opened.key !== key) {
        close();
        const r = await c.call('open', { key, file: { path } });
        opened = { client: c, gen: c.gen, key, pages: r.pages };
      }
      const pg = Math.max(0, Math.min(fpg, opened.pages.length - 1));
      const size = opened.pages[pg];
      const { words } = await c.call('words', { key, pg });
      return { words, w: size.w, h: size.h };
    } catch (err: any) {
      close();
      // the engine was let go (the preparation was done with it) or started again (memory): asked once more
      if (again < 2 && (err?.retry || e.dead)) continue;
      throw err;
    }
  }
}

function readSheet(d: Drawing, fpg: number): Promise<SheetWords> {
  const key = keyOf(d, fpg);
  const have = kept.get(key);
  if (have) {
    kept.delete(key);
    kept.set(key, have);
    return Promise.resolve(have);
  }
  let p = waiting.get(key);
  if (p) return p;
  const read = async (): Promise<SheetWords> => {
    const path = await fileOf(d);
    const head = await gt().fs.readFrom(path, 0, 1024);
    if (!head) throw new Error('The file was not found');
    const got = PICTURES.includes(fileKind(head.data)) ? { words: [], w: 1, h: 1 } : await fromEngine(path, fpg);
    kept.set(key, got);
    keptWords += got.words.length + 1;
    for (const [k, v] of kept) {
      if (keptWords <= KEEP_WORDS || k === key) break;
      kept.delete(k);
      keptWords -= v.words.length + 1;
    }
    return got;
  };
  p = turn.then(read, read);
  turn = p.catch(() => {});
  waiting.set(key, p);
  const done = () => waiting.delete(key);
  p.then(done, done);
  return p;
}

// ---------------------------------------------------------------- going to a place

/** the mark of a place: a line under and over the word, a dot at each end (drawn as the canvas draws found marks) */
function marksOf(h: Hit) {
  const up = h.y1 - h.y0 > 1.3 * (h.x1 - h.x0) && h.text.length > 1;
  const t = up ? h.x1 - h.x0 : h.y1 - h.y0, off = Math.max(1.5, 0.3 * t), end = Math.max(5, 0.9 * t);
  const cx = (h.x0 + h.x1) / 2, cy = (h.y0 + h.y1) / 2;
  const side = (p: Pt, a: Pt, b: Pt) => ({ p, to: p, seg: [a, b] as [Pt, Pt], on: true, label: h.text, color: '#e8590c', quiet: true });
  return up
    ? [side([cx, h.y1 + end], [h.x0 - off, h.y0], [h.x0 - off, h.y1]), side([cx, h.y0 - end], [h.x1 + off, h.y0], [h.x1 + off, h.y1])]
    : [side([h.x0 - end, cy], [h.x0, h.y1 + off], [h.x1, h.y1 + off]), side([h.x1 + end, cy], [h.x0, h.y0 - off], [h.x1, h.y0 - off])];
}

/**
 * Going to a place found: `go` opens the sheet with the word in view; `mark` is what the drawing area shows over
 * it for a few seconds (counted from when the sheet is on screen).
 */
export function useWordGo(open: (dwg: string, pg: number, box: Box) => void, pk: string, ready: boolean) {
  const [at, setAt] = useState<{ pk: string; hit: Hit } | null>(null);
  useEffect(() => { setAt((a) => (a && a.pk !== pk ? null : a)); }, [pk]);
  useEffect(() => {
    if (!at || at.pk !== pk || !ready) return;
    const t = setTimeout(() => setAt(null), MARK_MS);
    return () => clearTimeout(t);
  }, [at, pk, ready]);
  const mark = useMemo(() => (at && at.pk === pk ? marksOf(at.hit) : null), [at, pk]);
  return {
    mark,
    go: (dwg: string, pg: number, hit: Hit) => {
      setAt({ pk: pageKey(dwg, pg), hit });
      open(dwg, pg, viewBox(hit));
    },
  };
}

// ---------------------------------------------------------------- the list

interface Sheet { id: string; dwg: string; pg: number; d: Drawing }
interface State { q: string; order: Sheet[]; res: Record<string, SheetResult>; done: number; finished: boolean }

const nameOf = (s: Sheet) => [s.d.sheet, sheetTitle(s.d)].filter(Boolean).join(' · ') + (s.d.pages > 1 ? ' p' + (s.pg + 1) : '');
const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

function Places({ q, sheet, hits, w, h, on, onPick }: { q: string; sheet: Sheet; hits: Hit[]; w: number; h: number; on: number; onPick: (i: number, hit: Hit) => void }) {
  const rows = useMemo(() => {
    const words = kept.get(keyOf(sheet.d, filePage(sheet.d, sheet.pg)))?.words ?? [];
    return hits.slice(0, LIST_MAX).map((hit) => {
      const line = lineAround(words, hit);
      return { hit, line: line === hit.text ? '' : line, where: whereOn(hit, w, h) };
    });
  }, [sheet.id, hits]);
  const longer = hits.findIndex((x) => !x.whole);
  return (
    <div className="wf-places">
      {rows.map((r, i) => (
        <div key={i}>
          {i === longer && i > 0 && <div className="wf-sub">Inside longer words</div>}
          <button className={'wf-place' + (on === i ? ' on' : '')} title={(r.line || r.hit.text) + ' — ' + r.where} onClick={() => onPick(i, r.hit)}>
            <b>{shortWord(r.hit.text, q)}</b>
            <span className="wf-ctx">{r.line}</span>
            <span className="wf-where">{r.where}</span>
          </button>
        </div>
      ))}
      {hits.length > LIST_MAX && <div className="wf-sub">and {hits.length - LIST_MAX} more: type more of the word</div>}
    </div>
  );
}

export function WordSearch({ q, model, cur, onGo }: { q: string; model: QtoModel; cur: { dwg: string; pg: number } | null; onGo?: (dwg: string, pg: number, hit: Hit) => void }) {
  const text = q.trim();
  const wanted = searchTerms(text).length > 0;
  const sheets = useMemo(() => model.drawings.flatMap((d) => Array.from({ length: Math.max(1, d.pages) }, (_, pg): Sheet => ({ id: d.id + '#' + pg, dwg: d.id, pg, d }))), [model]);
  // (the model is made anew on every change of the take-off: searched again only when the sheets or their files change)
  const files = sheets.map((s) => s.id + ':' + keyOf(s.d, filePage(s.d, s.pg))).join('|');
  const [st, setSt] = useState<State | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<{ id: string; i: number } | null>(null);
  const now = useRef({ sheets, cur });
  now.current = { sheets, cur };
  const asked = useRef('');

  useEffect(() => { setOpen(new Set()); setPicked(null); }, [text]);
  useEffect(() => {
    if (!wanted) { setSt(null); asked.current = ''; return; }
    let stopped = false, begun = false;
    searches++;
    // (started while the typing rests: the first answer is not held up by it)
    bgEngine().catch(() => {});
    const t = setTimeout(async () => {
      begun = true;
      asked.current = text;
      const order = orderSheets(now.current.sheets, now.current.cur);
      // (the same word, the sheets changed: what was found stays until each sheet is read again)
      setSt((p) => ({ q: text, order, res: p?.q === text ? p.res : {}, done: 0, finished: false }));
      const all = await runSearch({
        sheets: order,
        q: text,
        read: (s) => readSheet(s.d, filePage(s.d, s.pg)),
        stopped: () => stopped,
        on: (s, r, done) => setSt((p) => (p?.q === text ? { ...p, res: { ...p.res, [s.id]: r }, done } : p)),
      });
      turn = turn.then(close, close);
      searchOver();
      if (all) setSt((p) => (p?.q === text ? { ...p, finished: true } : p));
      // (the pause is for typing: the same word with other sheets is searched at once)
    }, asked.current === text ? 0 : PAUSE_MS);
    return () => { stopped = true; clearTimeout(t); if (!begun) searchOver(); };
  }, [wanted, text, files]);

  if (!wanted || !sheets.length) return null;
  const s = st?.q === text ? st : null;
  const found = s ? rankSheets(s.order.map((sheet) => ({ sheet, r: s.res[sheet.id], hits: s.res[sheet.id]?.hits ?? [] })).filter((x) => x.hits.length)) : [];
  const read = s ? s.order.map((sheet) => ({ sheet, r: s.res[sheet.id] })).filter((x) => x.r) : [];
  const scans = read.filter((x) => !x.r.failed && 'noText' in x.r && x.r.noText);
  const failed = read.filter((x) => x.r.failed);
  const total = sheets.length;
  const searched = total - scans.length - failed.length;
  const places = found.reduce((n, x) => n + x.hits.length, 0);
  const line = !s ? 'Searching…'
    : !s.finished ? `Searching: ${s.done} of ${count(total, 'sheet')}`
      : places ? `${count(places, 'place')} on ${count(found.length, 'sheet')} · ${searched} of ${count(total, 'sheet')} searched`
        : searched ? `“${text}” is not written on ${searched === total ? (total === 1 ? 'the sheet' : `any of the ${total} sheets`) : `the ${count(searched, 'sheet')} that could be searched`}.`
          : 'No sheet could be searched.';
  return (
    <section className="wf" data-wordsearch data-done={s?.finished ? '' : undefined}>
      <h5>Written on the sheets</h5>
      <div className="wf-line" role="status">{!s?.finished && <span className="dot busy" />}{line}</div>
      {scans.length > 0 && <div className="wf-warn" title={scans.map((x) => nameOf(x.sheet)).join('\n')}>{count(scans.length, 'sheet has', 'sheets have')} no text (a scan or picture): not searched</div>}
      {failed.length > 0 && <div className="wf-warn" title={failed.map((x) => nameOf(x.sheet) + ': ' + x.r.failed).join('\n')}>{count(failed.length, 'sheet')} could not be read: not searched</div>}
      {found.map(({ sheet, r, hits }) => {
        const isOpen = open.has(sheet.id);
        const whole = hits.filter((h) => h.whole).length;
        return (
          <div key={sheet.id} className="wf-group">
            <button className="wf-sheet" data-sheet={sheet.dwg} aria-expanded={isOpen} title={nameOf(sheet)}
              onClick={() => setOpen((o) => { const n = new Set(o); if (!n.delete(sheet.id)) n.add(sheet.id); return n; })}>
              <span className="wf-tw">{isOpen ? '▾' : '▸'}</span>
              <span className="wf-name">{nameOf(sheet)}</span>
              {whole > 0 && <span className="wf-n">{whole}</span>}
              {hits.length > whole && <span className="wf-part" title={count(hits.length - whole, 'place') + ' inside longer words'}>{whole ? '+' + (hits.length - whole) : `${hits.length} in longer words`}</span>}
            </button>
            {isOpen && !r.failed && 'w' in r && (
              <Places q={text} sheet={sheet} hits={hits} w={r.w} h={r.h} on={picked?.id === sheet.id ? picked.i : -1}
                onPick={(i, hit) => { setPicked({ id: sheet.id, i }); onGo?.(sheet.dwg, sheet.pg, hit); }} />
            )}
          </div>
        );
      })}
    </section>
  );
}
