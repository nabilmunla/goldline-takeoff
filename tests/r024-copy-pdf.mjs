// Made-up sheets for "Copy from the drawing" (r024-pagetable.test.ts, e2e-r024-copy.mjs): a door schedule with a
// title, a two-line heading with a merged cell over width and height, a group's name across, empty cells, a wrapped
// description and the heading written again half way down. Ruled or not, upright or drawn sideways.

/** column widths of the schedule, points */
export const COLS = [50, 90, 150, 50, 50, 90];
export const LEFT = 100, TOP = 120;
export const WIDTH = COLS.reduce((a, b) => a + b, 0);
const x = (c) => LEFT + COLS.slice(0, c).reduce((a, b) => a + b, 0);

export const DOORS = [
  ['D01', 'Lobby', 'Timber door, one leaf', '900', '2100', 'FD30'],
  ['D02', 'Store', ['Steel door with louvre,', 'painted both faces'], '1000', '2100', ''],
  ['D03', 'Office 1', 'Glazed door', '900', '2400', ''],
  ['D04', 'Office 2', '', '1200', '2400', 'Pair'],
  ['D05', 'Pantry', 'Timber door, one leaf', '800', '2100', ''],
  ['D06', 'Plant room', 'Steel door, two leaves', '1800', '2200', 'FD60'],
];

/**
 * The schedule as texts and lines, in display points from the top left. `rows` = the lines of the table: all ('grid'),
 * only the upright ones ('cols'), only the level ones ('rows'), 'none'.
 */
export function schedule({ rules = 'grid', note = false, again = true } = {}) {
  const texts = [], lines = [];
  const say = (s, px, py, size = 8) => texts.push({ s, x: px, y: py, size });
  /** a text in the middle of columns c..c2 */
  const mid = (s, c, c2, py, size = 8) => say(s, (x(c) + x(c2 + 1)) / 2 - (s.length * size * 0.27), py, size);
  const hline = (y, c = 0, c2 = COLS.length - 1) => { if (rules === 'grid' || rules === 'rows') lines.push([x(c), y, x(c2 + 1), y]); };
  const vlines = (y0, y1, at) => { if (rules === 'grid' || rules === 'cols') for (const c of at) lines.push([x(c), y0, x(c), y1]); };
  const all = [0, 1, 2, 3, 4, 5, 6];

  if (note) say('NOTES: all sizes are of the structural opening.', LEFT, TOP - 40);
  let y = TOP;
  // the title, across
  hline(y);
  mid('DOOR SCHEDULE - BLOCK T', 0, 5, y + 15, 10);
  vlines(y, y + 22, [0, 6]);
  y += 22;
  // two heading rows: "DOOR / NO." one cell of two lines, one heading over width and height
  hline(y);
  say('DOOR', x(0) + 4, y + 12);
  say('NO.', x(0) + 4, y + 30);
  say('LOCATION', x(1) + 4, y + 21);
  say('DESCRIPTION', x(2) + 4, y + 21);
  mid('OPENING (mm)', 3, 4, y + 12);
  say('REMARKS', x(5) + 4, y + 21);
  hline(y + 18, 3, 4);
  say('WIDTH', x(3) + 6, y + 30);
  say('HEIGHT', x(4) + 6, y + 30);
  vlines(y, y + 18, [0, 1, 2, 3, 5, 6]);
  vlines(y + 18, y + 36, all);
  y += 36;
  const group = (name) => { hline(y); say(name, x(0) + 4, y + 13); vlines(y, y + 18, [0, 6]); y += 18; };
  const door = (d) => {
    const two = Array.isArray(d[2]), h = two ? 28 : 18;
    hline(y);
    d.forEach((v, c) => {
      if (Array.isArray(v)) v.forEach((s, i) => say(s, x(c) + 4, y + 11 + 11 * i));
      else if (v) say(v, x(c) + 4, y + (two ? 17 : 13));
    });
    vlines(y, y + h, all);
    y += h;
  };
  group('GROUND FLOOR');
  DOORS.slice(0, 4).forEach(door);
  if (again) {
    hline(y);
    ['DOOR NO.', 'LOCATION', 'DESCRIPTION', 'WIDTH', 'HEIGHT', 'REMARKS'].forEach((s, c) => say(s, x(c) + 4, y + 13));
    vlines(y, y + 18, all);
    y += 18;
  }
  group('FIRST FLOOR');
  DOORS.slice(4).forEach(door);
  hline(y);
  return { texts, lines, box: { x0: LEFT - 10, y0: note ? TOP - 55 : TOP - 10, x1: LEFT + WIDTH + 10, y1: y + 10 } };
}

const esc = (s) => s.replace(/[\\()]/g, '\\$&');

/**
 * A PDF of these pages. A page: w, h as SEEN, texts, lines, and `turn`: 'rotate' = the page says it is shown turned
 * a quarter (it reads upright), 'sideways' = drawn a quarter turned and not said (the user turns the sheet).
 */
export function pdfOf(pages) {
  const objs = [null, '<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (const p of pages) {
    const { w, h, texts = [], lines = [], turn = null, extra = '' } = p;
    let c = turn ? `0 1 -1 0 ${h} 0 cm\n` : '';
    c += '0.5 w 0 G\n';
    for (const [x0, y0, x1, y1] of lines) c += `${x0} ${h - y0} m ${x1} ${h - y1} l S\n`;
    for (const t of texts) c += `BT /F1 ${t.size ?? 8} Tf ${t.x} ${h - t.y} Td (${esc(t.s)}) Tj ET\n`;
    c += extra;
    const at = objs.length;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${turn ? h : w} ${turn ? w : h}]${turn === 'rotate' ? ' /Rotate 90' : ''} /Resources << /Font << /F1 3 0 R >> >> /Contents ${at + 1} 0 R >>`);
    objs.push(`<< /Length ${c.length} >>\nstream\n${c}endstream`);
    kids.push(at + ' 0 R');
  }
  objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.6\n';
  const offs = [];
  for (let i = 1; i < objs.length; i++) { offs.push(out.length); out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
