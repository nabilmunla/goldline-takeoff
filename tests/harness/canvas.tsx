// The drawing area alone in a window (e2e-r024-canvas.mjs): SheetCanvas with a made-up sheet, a stand-in PDF engine and
// a real model built from ops. What TakeoffView passes, a test sets here - also what it does not pass yet.
// #src = the app's src, or another version's (SRC=...: the same test on the app before a change).
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SheetCanvas } from '#src/ui/takeoff/SheetCanvas';
import { Store } from '#src/engine/store';
import { buildQtoModel } from '#src/engine/qto/model';
import '#new/r24-S.css'; // (first, as the build has it)
import '#src/ui/styles.css';

type Any = any; // eslint-disable-line
const log: Any[] = [];
const PAGE = { w: 1000, h: 700 };

/** a sheet's picture: white paper, a frame, a grid; `mark` a filled box of a colour */
function sheet(mark?: { x: number; y: number; w: number; h: number; color: string }, page = PAGE): ImageBitmap {
  const c = new OffscreenCanvas(page.w, page.h), x = c.getContext('2d')!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, page.w, page.h);
  x.strokeStyle = '#d5dbda'; x.lineWidth = 1;
  for (let i = 50; i < page.w; i += 50) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, page.h); x.stroke(); }
  for (let i = 50; i < page.h; i += 50) { x.beginPath(); x.moveTo(0, i); x.lineTo(page.w, i); x.stroke(); }
  if (mark) { x.fillStyle = mark.color; x.fillRect(mark.x, mark.y, mark.w, mark.h); }
  return c.transferToImageBitmap();
}

/** the stand-in engine: `renders` counts; snaps are answered by hand when `hold` is on */
const engine = {
  renders: 0, n: 100, hold: false, asked: [] as number[][], wait: [] as (() => void)[],
  snapAt: (_x: number, _y: number, _r: number): Any => null,
  async render(k: string, _pg: number, _s: number, _x: number, _y: number, w: number, h: number) { engine.renders++; const c = new OffscreenCanvas(Math.max(1, w), Math.max(1, h)); const x = c.getContext('2d')!; x.fillStyle = k === 'o' ? '#000' : '#fff'; x.fillRect(0, 0, w, h); return { bmp: c.transferToImageBitmap() }; },
  snapReadyNow: () => false,
  snapBuilt: () => true,
  prepareSnap: async () => engine.n,
  async snapNear(_k: string, _pg: number, x: number, y: number, r: number) {
    engine.asked.push([x, y]);
    if (engine.hold) await new Promise<void>((f) => engine.wait.push(f));
    return { hit: engine.snapAt(x, y, r), near: [] };
  },
};

const on = (name: string, ret?: Any) => (...a: Any[]) => { log.push([name, ...a]); return ret; };
let props: Any = {
  engine, dkey: 'k1', pg: 0, page: PAGE, preview: sheet(), previewScale: 1, compare: null, over: null, shapes: [], stale: new Set(), items: new Map(), regions: [], notes: [],
  selected: new Set(), active: null, tool: 'select', snapOn: false, readOnly: false, others: [], scaleAt: () => ({ x: 0.05, y: 0.05 }),
  measure: () => ({ len: 1, area: 1 }), labelFor: () => '12.00 m²', fitToken: 0, focus: null, resume: null, closedAs: 'area',
  onShape: on('shape', 'sh:new'), onReplace: on('replace'), onBulge: on('bulge'), onHole: on('hole'), onSelect: on('select'), onMove: on('move'), onVertex: on('vertex'), onVertexInsert: on('insert'),
  onVertexDelete: on('delete'), onCalibrate: on('calibrate'), onRegion: on('region'), onNote: on('note'), onNoteOpen: on('noteopen'), onCursor: () => {}, onContext: on('context'), onUndo: on('undo'),
  onUndoCount: on('undocount'), onDelete: on('del'), onToolDone: on('tooldone'), onSnapState: on('snapstate'),
};
localStorage.setItem('qto.e2e', '1');
const redraws = new Set<(why: string) => void>();
(window as Any).gt = { onRedraw: (f: (why: string) => void) => { redraws.add(f); return () => redraws.delete(f); }, log: () => {} };
const root = createRoot(document.getElementById('root')!);
const render = () => flushSync(() => root.render(<div style={{ position: 'fixed', inset: 0, display: 'flex' }} className="qto-stage"><SheetCanvas {...props} /></div>));

let stamp = 0;
(window as Any).H = {
  log, engine, sheet, PAGE, on,
  get props() { return props; },
  set(p: Any) { props = { ...props, ...p }; render(); },
  /** the model of these ops, its sheet d1.0 shown */
  model(ops: Any[]) { const s = new Store(); s.apply({ s: String(++stamp).padStart(10, '0') + '~t', w: 't', u: 'n', a: 'n', t: 0, o: ops }); return buildQtoModel(s, null); },
  redraw: (why: string) => { for (const f of redraws) f(why); },
  listeners: () => redraws.size,
  at: (x: number, y: number) => (window as Any).__qtoView.toClient(x, y),
  /** the colour on screen at a point of the sheet: [r, g, b, a] */
  px(x: number, y: number) {
    const c = document.querySelector('canvas')!, r = c.getBoundingClientRect(), q = (window as Any).__qtoView.toClient(x, y), k = c.width / r.width;
    return [...c.getContext('2d')!.getImageData(Math.round((q[0] - r.left) * k), Math.round((q[1] - r.top) * k), 1, 1).data];
  },
  /** the strip TakeoffView gives for Area / Length */
  strip: <span className="segmode modestrip"><button className="on">Polygon <kbd>P</kbd></button><button>Rectangle <kbd>R</kbd></button><button>Circle <kbd>O</kbd></button></span>,
  bar: () => document.querySelector('.qto-bar')?.textContent ?? '',
};
render();
