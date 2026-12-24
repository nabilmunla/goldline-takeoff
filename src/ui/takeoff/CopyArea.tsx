// "Copy from the drawing" (0.24.0, 3.3): a box drawn on the sheet, then what to do with it - the picture (copied or
// saved as PNG, drawn afresh from the PDF) or, for a schedule, a table for Excel. Nothing is written in the project
// and nothing in it changes. The box is the drawing area's own (boxAsk); the table is worked out in pagetable.ts.
// Styles: r24-T.css.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { gt } from '../api';
import { notWritten } from './exported';
import type { TItem, Shape } from '../../engine/qto/model';
import type { OutlinePieces } from '../../engine/qto/floorpieces';
import { drawPieces } from './canvasPieces';
import type { Box } from '../../engine/qto/geometry';
import { writeXlsx } from '../../engine/xlsxwrite';
import { wordsIn, turnWords, turnRules, textRunsUp, ruleLengths, rulesFromPixels, makeTable, tableSheet, toTsv, toHtml, rowList, type PageTable } from '../../engine/qto/pagetable';
import type { PdfEngine } from './pdfengine';
import { excelName } from './finexport';
import { Popover } from './Popover';
import { Modal } from './Dialogs';
import { TIcon } from './ticons';

/** the sheet on screen */
export interface CopyFrom {
  engine: PdfEngine | null;
  /** null while the sheet is not open yet */
  dkey: string | null;
  /** the page of the sheet's file */
  pg: number;
  /** its size in sheet points */
  page: { w: number; h: number } | null;
  /** quarter turns it is shown with */
  rot: number;
  /** changes when another sheet is shown, or another tool picked: the box asked for is forgotten */
  at: string;
  tool: string;
  /** the take-off's shapes shown on it, for the picture "with the take-off" */
  shapes: Shape[];
  items: ReadonlyMap<string, TItem>;
  /** v0.26 an outline's tiles / slabs */
  pieces?: (s: Shape) => OutlinePieces | null;
  /** the sheet's name, for the names of files */
  name: string;
  toast: (t: ReactNode) => void;
}

type Step = null | { k: 'ask' } | { k: 'box'; box: Box; at: string };

const NO_TEXT = 'There is no text in this box: it is a scan, or its text is drawn as lines. Copy or save it as a picture instead.';
const RUNS_UP = 'The writing in this box runs up the page. Turn the sheet so that it reads across, then box it again.';
/** the biggest picture made, in pixels, and on its longer side */
const MAX_PX = 16e6, MAX_SIDE = 6000;
/** one render at most this wide and high */
const TILE = 2048;
/** rows shown in the preview (all of them are saved) */
const PREVIEW = 200;

/** pixels per sheet point for a picture of the box: 300 dpi, less for a large box */
export const pictureScale = (w: number, h: number) => Math.min(300 / 72, Math.sqrt(MAX_PX / (w * h)), MAX_SIDE / Math.max(w, h));

const clip = (b: Box, page: { w: number; h: number }): Box => ({ x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(page.w, b.x1), y1: Math.min(page.h, b.y1) });

/** the box drawn from the PDF at `s` pixels per point, piece by piece */
async function drawBox(engine: PdfEngine, dkey: string, pg: number, box: Box, s: number): Promise<HTMLCanvasElement> {
  const x0 = Math.floor(box.x0 * s), y0 = Math.floor(box.y0 * s);
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.ceil(box.x1 * s) - x0);
  cv.height = Math.max(1, Math.ceil(box.y1 * s) - y0);
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  for (let y = 0; y < cv.height; y += TILE) for (let x = 0; x < cv.width; x += TILE) {
    const { bmp } = await engine.render(dkey, pg, s, x0 + x, y0 + y, Math.min(TILE, cv.width - x), Math.min(TILE, cv.height - y), { slot: 'copyarea' });
    ctx.drawImage(bmp, x, y);
    bmp.close();
  }
  return cv;
}

/** the take-off's shapes over the picture, plainly: what is measured where */
function drawShapes(cv: HTMLCanvasElement, box: Box, s: number, shapes: Shape[], items: ReadonlyMap<string, TItem>, pieces?: (s: Shape) => OutlinePieces | null) {
  const ctx = cv.getContext('2d')!;
  ctx.save();
  ctx.setTransform(s, 0, 0, s, -Math.floor(box.x0 * s), -Math.floor(box.y0 * s));
  ctx.lineJoin = 'round';
  for (const sh of shapes) {
    const color = items.get(sh.ti)?.color ?? '#127a72';
    ctx.strokeStyle = ctx.fillStyle = color;
    if (sh.k === 'pt') {
      for (const [x, y] of sh.pts) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.globalAlpha = 0.8; ctx.fill(); }
      ctx.globalAlpha = 1;
      continue;
    }
    ctx.beginPath();
    for (const ring of sh.k === 'poly' ? [sh.flat, ...sh.holes] : [sh.flat]) {
      ring.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (sh.k === 'poly') ctx.closePath();
    }
    if (sh.k === 'poly') { ctx.globalAlpha = 0.25; ctx.fill('evenodd'); ctx.globalAlpha = 1; const o = pieces?.(sh); if (o) drawPieces(ctx, o, s, color, false); }
    ctx.lineWidth = sh.k === 'poly' ? 1 : 2;
    ctx.stroke();
  }
  ctx.restore();
}

/** the picture as the sheet is shown */
function turned(cv: HTMLCanvasElement, rot: number): HTMLCanvasElement {
  if (!rot) return cv;
  const out = document.createElement('canvas');
  out.width = rot % 2 ? cv.height : cv.width;
  out.height = rot % 2 ? cv.width : cv.height;
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rot * Math.PI) / 2);
  ctx.drawImage(cv, -cv.width / 2, -cv.height / 2);
  return out;
}

const pngOf = (cv: HTMLCanvasElement) => new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('The picture could not be made (too large?)'))), 'image/png'));

/** the table of the box: null = no text in it, a text = why not */
async function readTable(f: CopyFrom, box: Box): Promise<PageTable | string> {
  const engine = f.engine!, dkey = f.dkey!;
  const words = wordsIn(await engine.words(dkey, f.pg), box);
  if (!words.length) return NO_TEXT;
  if (textRunsUp(turnWords(words, f.rot))) return RUNS_UP;
  // the ruled lines, from a drawing of the box: whatever drew them, what is seen counts
  const s = Math.min(2.5, Math.sqrt(14e6 / ((box.x1 - box.x0) * (box.y1 - box.y0))));
  const cv = await drawBox(engine, dkey, f.pg, box, s);
  const px = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data;
  const lum = new Uint8Array(cv.width * cv.height);
  for (let i = 0; i < lum.length; i++) lum[i] = (px[4 * i] * 77 + px[4 * i + 1] * 150 + px[4 * i + 2] * 29) >> 8;
  const len = ruleLengths(words);
  const rules = rulesFromPixels(lum, cv.width, cv.height, s, Math.floor(box.x0 * s) / s, Math.floor(box.y0 * s) / s, len.minV, len.minH);
  return makeTable(turnWords(words, f.rot), turnRules(rules, f.rot)) ?? NO_TEXT;
}

/** what a table says of itself, the doubtful first */
function notes(t: PageTable): { warn: string[]; info: string } {
  const warn: string[] = [];
  if (t.off.length) warn.push(`Check ${rowList(t.off)}: the words there do not line up with the columns.`);
  if (t.tables > 1) warn.push(`The box holds ${t.tables} tables, one under another, each with its own columns. Box one at a time to import it.`);
  const info = `${t.rows.length} row${t.rows.length === 1 ? '' : 's'} × ${t.rows[0]?.length ?? 0} column${t.rows[0]?.length === 1 ? '' : 's'} · columns ${t.ruled ? 'from the ruled lines' : 'from the gaps between words'}`
    + (t.joined ? ` · ${t.joined} wrapped line${t.joined === 1 ? '' : 's'} joined to the row above` : '')
    + (t.repeated ? ` · the headings written again further down left out (${t.repeated})` : '');
  return { warn, info };
}

function Preview({ t, name, toast, win, onBack }: { t: PageTable; name: string; toast: CopyFrom['toast']; win: Window & typeof globalThis; onBack: () => void }) {
  const [said, setSaid] = useState('');
  const n = notes(t);
  const off = new Set(t.off);
  const inside = (r: number, c: number) => t.merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
  const copy = async () => {
    const tsv = toTsv(t.rows);
    try {
      await win.navigator.clipboard.write([new win.ClipboardItem({ 'text/plain': new win.Blob([tsv], { type: 'text/plain' }), 'text/html': new win.Blob([toHtml(t)], { type: 'text/html' }) })]);
    } catch {
      if (!gt().clipboard(tsv)) { setSaid('The clipboard could not be written.'); return; }
    }
    setSaid('Copied. Paste it into Excel (Ctrl+V).');
  };
  const save = async () => {
    const p = await gt().saveFile({ title: 'Save the table', name: excelName((name ? name + ' - ' : '') + 'table'), filters: [{ name: 'Excel workbook', extensions: ['xlsx'] }] });
    if (!p) return;
    const file = p.split(/[\\/]/).pop();
    try { await gt().files.writeBytes(p, writeXlsx([tableSheet(t)])); }
    catch (e) { setSaid(notWritten(p, e)); return; }
    toast(<span>Saved <b>{file}</b>.{t.off.length ? ` Check ${rowList(t.off)}: not lined up.` : ''}</span>);
    onBack();
  };
  return (
    <Modal title="Table to Excel" sub={n.info} onClose={onBack} cls="copy-modal">
      {n.warn.map((w) => <p key={w} className="copy-warn" data-copywarn>{w}</p>)}
      <div className="copy-scroll">
        <table className="copy-table" data-copytable>
          <tbody>
            {t.rows.slice(0, PREVIEW).map((row, r) => (
              <tr key={r} className={(r < t.head ? 'h' : '') + (off.has(r) ? ' off' : '')}>
                <th>{r + 1}</th>
                {row.map((c, i) => {
                  const m = inside(r, i);
                  if (m && (m.r1 !== r || m.c1 !== i)) return null;
                  return <td key={i} colSpan={m ? m.c2 - m.c1 + 1 : 1} rowSpan={m ? Math.min(m.r2, PREVIEW - 1) - m.r1 + 1 : 1}>{c}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {t.rows.length > PREVIEW && <p className="faint">The first {PREVIEW} rows are shown; all {t.rows.length} are saved and copied.</p>}
      </div>
      <div className="copy-foot">
        <button className="btn" data-copyback onClick={onBack}>Back</button>
        <span className="grow" role="status" data-copysaid>{said}</span>
        <button className="btn" data-copytsv onClick={copy}>Copy for Excel</button>
        <button className="btn primary" data-copyxlsx onClick={save}><TIcon k="excel" /> Save as Excel…</button>
      </div>
    </Modal>
  );
}

/** the small bar over the drawing once the box is drawn */
function Bar({ f, box, onAgain, onClose }: { f: CopyFrom; box: Box; onAgain: () => void; onClose: () => void }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);
  const [marks, setMarks] = useState(false);
  const [thumb, setThumb] = useState('');
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState('');
  const [table, setTable] = useState<PageTable | null>(null);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; setReady(true); return () => { gone.current = true; }; }, []);
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0, s = pictureScale(bw, bh);
  const px = `${Math.round((f.rot % 2 ? bh : bw) * s).toLocaleString('en-GB')} × ${Math.round((f.rot % 2 ? bw : bh) * s).toLocaleString('en-GB')} px`;

  const picture = async (scale: number) => {
    const cv = await drawBox(f.engine!, f.dkey!, f.pg, box, scale);
    if (marks) drawShapes(cv, box, scale, f.shapes, f.items, f.pieces);
    return turned(cv, f.rot);
  };
  useEffect(() => {
    let off = false;
    picture(Math.min(s, 2 * 330 / Math.max(f.rot % 2 ? bh : bw, 1), 2 * 170 / Math.max(f.rot % 2 ? bw : bh, 1)))
      .then((cv) => { if (!off) setThumb(cv.toDataURL('image/png')); }, () => {});
    return () => { off = true; };
  }, [marks, f.rot]);

  const run = async (what: string, job: () => Promise<string>) => {
    setBusy(what);
    setSaid('');
    let got = '';
    try { got = await job(); }
    catch (e: any) { got = 'That did not work: ' + String(e?.message ?? e); }
    if (!gone.current) { setBusy(''); setSaid(got); }
  };
  const copy = () => run('Drawing the picture…', async () => {
    const png = await pngOf(await picture(s));
    // (the window the drawing is in: it has the keyboard)
    const w = (anchor.current?.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
    await w.navigator.clipboard.write([new w.ClipboardItem({ 'image/png': png })]);
    return 'Copied. Paste it into your email or document (Ctrl+V).';
  });
  const save = () => run('Drawing the picture…', async () => {
    const clean = (f.name || 'drawing').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    const p = await gt().saveFile({ title: 'Save the picture', name: clean + '.png', filters: [{ name: 'PNG picture', extensions: ['png'] }] });
    if (!p) return '';
    const png = new Uint8Array(await (await pngOf(await picture(s))).arrayBuffer());
    try { await gt().files.writeBytes(p, png); } catch (e) { return notWritten(p, e); }
    return 'Saved ' + p.split(/[\\/]/).pop() + '.';
  });
  const excel = () => run('Reading the table…', async () => {
    const got = await readTable(f, box);
    if (typeof got === 'string') return got;
    if (!gone.current) setTable(got);
    return '';
  });

  const win = (anchor.current?.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
  return (
    <>
      <span ref={anchor} className="copy-anchor" />
      {ready && !table && (
        <Popover anchor={anchor} open onClose={onClose} width={400} className="copy-bar">
          <div data-copybar>
            <div className="copy-head"><b>Copy from the drawing</b><span className="grow" /><button className="btn icon ghost" data-copyclose title="Close (Esc)" onClick={onClose}><TIcon k="x" /></button></div>
            <div className="copy-thumb">{thumb ? <img src={thumb} alt="The boxed part of the drawing" data-copythumb /> : <span className="dot busy" />}</div>
            <div className="copy-row">
              <button className="btn sm" data-copypic disabled={!!busy} onClick={copy} title={'Copy it as a picture, ' + px}><TIcon k="copy" /> Copy picture</button>
              <button className="btn sm" data-savepic disabled={!!busy} onClick={save} title={'Save it as a PNG picture, ' + px}>Save picture…</button>
              <label className="copy-marks" title="The picture shows what is measured there too"><input type="checkbox" data-copymarks checked={marks} onChange={(e) => setMarks(e.target.checked)} /> with the take-off</label>
            </div>
            <div className="copy-row">
              <button className="btn sm" data-copyxls disabled={!!busy} onClick={excel} title="A schedule in the box, as rows and columns: shown first, then saved or copied"><TIcon k="excel" /> Table to Excel…</button>
              <span className="grow" />
              <button className="btn sm ghost" data-copyagain onClick={onAgain}>Box again</button>
            </div>
            <div className="copy-said" role="status" data-copysaid>{busy ? <><span className="dot busy" /> {busy}</> : said || (s < 2 ? 'A large box: small writing may not be readable in the picture. Box a smaller part.' : 'Picture: ' + px)}</div>
          </div>
        </Popover>
      )}
      {table && anchor.current && createPortal(<Preview t={table} name={f.name} toast={f.toast} win={win} onBack={() => setTable(null)} />, anchor.current.ownerDocument.body)}
    </>
  );
}

/**
 * The screen's side of it: the menu entry, the box asked of the drawing area (boxAsk / onBox) and what is shown over
 * the drawing once it is drawn.
 */
export function useCopyArea(f: CopyFrom) {
  const [step, setStep] = useState<Step>(null);
  const [n, setN] = useState(0);
  const ready = !!(f.engine && f.dkey && f.page);
  useEffect(() => { setStep(null); }, [f.at, f.tool]);
  return {
    item: {
      id: 'copyarea', label: 'Copy from the drawing', text: 'Copy from the drawing…', icon: 'copy', disabled: !ready,
      hint: 'Draw a box on the sheet: copy or save it as a picture, or take a schedule in it to Excel',
      run: () => setStep({ k: 'ask' }),
    },
    boxAsk: step?.k === 'ask' ? { text: 'Copy from the drawing: drag a box round it' } : null,
    onBox: (b: Box | null) => {
      if (!b || !f.page) { setStep(null); return; }
      const box = clip(b, f.page);
      if (box.x1 - box.x0 < 1 || box.y1 - box.y0 < 1) { setStep(null); f.toast('The box was outside the sheet.'); return; }
      setN((x) => x + 1);
      setStep({ k: 'box', box, at: f.at });
    },
    el: step?.k === 'box' && step.at === f.at && ready ? <Bar key={n} f={f} box={step.box} onAgain={() => setStep({ k: 'ask' })} onClose={() => setStep(null)} /> : null,
  };
}
