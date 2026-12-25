// r024 task 3.6: the Help list (F1), the room help and the key list say what the app does now.
// Every key named in the Help list must exist in the code: in keymap.ts, in a key handler, or in a label or
// attribute the screen shows for it. Each key names the code it is checked against (EVIDENCE); a new key in
// the list without an entry here fails the test, so it is looked for in the code by hand.
// run: node --import tsx --test --test-force-exit tests/r024-help.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { QTO_KEY_ROWS } from '../src/ui/takeoff/keymap';

const UI = fileURLToPath(new URL('../src/ui', import.meta.url));
const read = (rel: string) => readFileSync(join(UI, rel), 'utf8');

/** all the screen code: key handlers, labels and attributes are looked for here */
const corpus = readdirSync(UI, { recursive: true })
  .map(String)
  .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))
  .map((f) => readFileSync(join(UI, f), 'utf8'))
  .join('\n');

const helpText = read('Help.tsx');
/** the general section (the F1 list's own rows) */
const generalRows = (() => {
  const from = helpText.indexOf('export const SECTIONS');
  const to = helpText.indexOf("id: 'qto'");
  return helpText.slice(from, to);
})();
const generalWhat = [...generalRows.matchAll(/what: '([^']*)'/g)].map((m) => m[1]);
const generalKeys = [...generalRows.matchAll(/keys: \[([^\]]*)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]));
const qtoKeys = QTO_KEY_ROWS.flatMap((r) => r.keys);
const allKeys = [...new Set([...generalKeys, ...qtoKeys])];

/**
 * key or label in the Help list -> the text that must be in the code for it: a key handler, a label, an attribute,
 * or the hint the screen shows. Gestures (click, drag, wheel) are checked by the event or the handler they use.
 */
const EVIDENCE: Record<string, string> = {
  // Everywhere
  'F1': "e.key === 'F1'",
  '?': "e.key === '?'",
  'Ctrl+Z': "(e.key === 'z' || e.key === 'Z')",
  'Ctrl+Y': "(e.key === 'y' || e.key === 'Y')",
  'Esc': "'Escape'",
  'Right-click': 'e.button === 2',
  // Tools (the bar's keys)
  'V': "key: 'V'", 'A': "key: 'A'", 'L': "key: 'L'", 'C': "key: 'C'", 'B': "key: 'B'", 'E': "key: 'E'", 'F': "key: 'F'",
  'H': "key: 'H'", 'Q': "key: 'Q'", 'S': "key: 'S'", 'W': "key: 'W'", 'N': "key: 'N'",
  'P': "mk === 'p'", 'R': "mk === 'r'", 'O': "mk === 'o'", 'T': "mk === 't'", 'D': "k === 'd' || k === 'D'",
  'Scale chip': 'data-scaletext',
  'Right-click an edge': 'data-edge="open"',
  'Height': 'label="Height"',
  // Aids
  'G': "e.key === 'g'", 'F8': "e.key === 'F8'", 'Shift': 'e.shiftKey', 'M': "e.key === 'm'",
  'Alt+wheel': 'e.altKey && aids().loupe', 'Crosshair': "'Crosshair'",
  // Selecting
  'Click': 'onClick', 'Ctrl+A': "k === 'a' || k === 'A'", 'Shift+click': 'e.shiftKey', 'Ctrl+click': 'e.ctrlKey',
  'Drag →': 'window (→)', 'Drag ←': 'crossing (←)', 'Shift+drag': 'e.shiftKey', 'Ctrl+drag': 'e.ctrlKey',
  'Drag a shape': "k: 'move'", 'Del': "k === 'Delete'",
  // Nodes
  'Drag a grip': "k: 'vertex'", 'Double-click': 'onDoubleClick={onDouble}', 'Double-click a node': 'onVertexDelete(d.id',
  'Click an end grip': 'gripLen.current = {', '4.2': 'parseTypedLength', 'Drag a middle dot': 'const bend',
  'Drag a corner': 'Alt: this corner alone',
  // While drawing
  'Backspace': "'Backspace'", 'Enter': "k === 'Enter'", 'Space': "e.key === ' '", 'Shift+C': "k === 'c' || k === 'C'",
  '4200': 'parseTypedLength', '420cm': 'parseTypedLength', '8x5': 'parseTypedSize', '✕ Cancel': '✕ Cancel',
  // Moving around
  'Wheel': "'wheel'", 'Middle-drag': 'e.button === 1', 'Right-drag': 'e.button === 2', 'Space+drag': 'spaceDown.current',
  '←': "'ArrowLeft'", '↑': "'ArrowUp'", '→': "'ArrowRight'", '↓': "'ArrowDown'",
  'Home': "'Home'", '+': "k === '+'", '-': "k === '-'", 'PgUp': "'PageUp'", 'PgDn': "'PageDown'",
  'Ctrl+Tab': "e.key === 'Tab'", 'Ctrl+Shift+Tab': "e.key === 'Tab'", 'Ctrl+W': "(e.key === 'w' || e.key === 'W')",
  'Middle-click': 'e.button === 1',
  // Drawing list
  'Ctrl+Shift+click': 'e.shiftKey', 'F2': "'F2'", 'Find a sheet or a word on it': 'Find a sheet or a word on it',
  // Take-off list
  'Drag': 'onDragStart',
  // Above the drawing: filters
  'Show ▾': 'data-what-btn', 'People ▾': '<span>People</span>', 'Alt+eye': 'e.altKey && onOnly',
  // Export and schedules
  'Export ▾': 'data-exportbtn', 'Subframe': 'data-sub',
  // A room's ceiling on another sheet
  'Room list': 'data-plus={l.plus}', 'Put in place': 'data-putinplace',
};

test('every key named in the Help list has a place in the code (EVIDENCE)', () => {
  const missing = allKeys.filter((k) => !(k in EVIDENCE));
  assert.deepEqual(missing, [], 'keys with no entry in EVIDENCE: check them in the code and add one');
});

test('every entry of EVIDENCE is found in the screen code', () => {
  const gone = Object.entries(EVIDENCE).filter(([, needle]) => !corpus.includes(needle)).map(([k, n]) => `${k} -> ${n}`);
  assert.deepEqual(gone, [], 'the code no longer has these: the Help line is stale or the code moved');
});

test('the key list has no entry that is not on the Help list (EVIDENCE is current)', () => {
  const unused = Object.keys(EVIDENCE).filter((k) => !allKeys.includes(k));
  assert.deepEqual(unused, [], 'EVIDENCE entries no Help line names: remove them');
});

test('the F1 list shows the one key list (keymap.ts) in its take-off section', () => {
  assert.match(helpText, /QTO_KEY_ROWS/);
  assert.match(helpText, /title: 'Take-off \(drawings\)'/);
  assert.ok(allKeys.includes('F1') && allKeys.includes('?'));
});

test('the scale, rectangle, height, filter, ceiling-on-another-sheet and export lines are in the key list', () => {
  const find = (w: string) => QTO_KEY_ROWS.find((r) => r.keys.includes(w));
  assert.ok(find('Scale chip')!.what.includes('1 : 75'));
  assert.ok(find('Scale chip')!.what.includes('Another scale for part of the sheet'));
  assert.ok(/rectangle \(in Area and in Length\)/.test(find('P')!.what));
  assert.ok(find('Drag a corner')!.what.includes('Alt+drag'));
  assert.ok(find('Height')!.what.includes('perimeter × height'));
  assert.ok(find('Show ▾')!.what.includes('ceilings, bulkheads, shadow gaps'));
  assert.ok(find('Alt+eye')!.what.includes('show only this'));
  assert.ok(find('Room list')!.what.includes('+ False ceiling'));
  assert.ok(find('Export ▾')!.what.includes('consultant’s BOQ filled in'));
  assert.ok(/Automatic.*Yes or No/.test(find('Subframe')!.what));
  assert.ok(find('Find a sheet or a word on it')!.what.includes('words written on the sheets'));
});

test('the Help text is plain: no dash used as decoration, no "simply"', () => {
  const lines = [
    ...generalWhat,
    ...QTO_KEY_ROWS.flatMap((r) => [r.what, ...r.keys]),
  ];
  for (const l of lines) {
    assert.ok(!/ - | — | – /.test(l), 'dash in: ' + l);
    assert.ok(!/simply/i.test(l), 'simply in: ' + l);
  }
  const room = read('takeoff/RoomHelp.tsx');
  for (const m of room.matchAll(/\{ t: '([^']*)', d: '([^']*)'/g)) {
    assert.ok(!/ - | — | – /.test(m[2]), 'dash in room help: ' + m[2]);
    assert.ok(!/simply/i.test(m[2]), 'simply in room help: ' + m[2]);
  }
});

test('the room help names the field as the panel shows it', () => {
  const room = read('takeoff/RoomHelp.tsx');
  const panel = read('takeoff/RoomPanel.tsx');
  assert.ok(panel.includes('label="Finish above ceiling"'), 'the field is called Finish above ceiling');
  assert.ok(room.includes("t: 'Finish above ceiling'"));
  assert.ok(panel.includes("'Finish top'"), 'the override field is called Finish top when the room has false ceilings');
  assert.ok(room.includes("t: 'Finish top (override)'"));
  assert.ok(panel.includes('behind it {part.wa && <Help k="elev" />}'), 'one dropdown (0.27.2)');
  assert.ok(room.includes("t: 'The main wall finish behind it'"));
});
