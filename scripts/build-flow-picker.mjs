// Refreshes docs/agents-flow.html — the agents' diagram with a list of flows, where
// choosing a flow leaves only its stations coloured (Ran, 23.12.2026: "אני רוצה אפשרות
// לבחור כל flow ואז יודגשו על התרשים כל התחנות הלרוונטיות ל flow שנבחר").
//
// The page is used twice: as a card on the canvas "לוגיקת עבודת הסוכנים", where it
// reads the canvas and asks it to change its look, and by itself, where it draws the
// diagram from the snapshot this script writes. After any change to the canvas, save
// its elements to a file (the canvas's `elements` collection, one JSON object a line,
// as the artifact server's db_list writes it with as_file) and run:
//
//   node scripts/build-flow-picker.mjs <elements file>
//
// then republish the page to the same address. It fails out loud when a row of the
// canvas's table has no stations here, when a station or a line is gone from the
// canvas, or when a station has no outline: which stations belong to a flow is written
// in the page itself (FLOWS), and a box with no outline of its own keeps its fill on
// the canvas, so it could not fade.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PAGE = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs/agents-flow.html');
const source = process.argv[2];
if (!source) throw new Error('usage: node scripts/build-flow-picker.mjs <elements file>');

const elements = {};
for (const line of readFileSync(source, 'utf8').split('\n')) {
  const at = line.indexOf('{');
  if (at < 0) continue;
  let doc;
  try { doc = JSON.parse(line.slice(at)); } catch { continue; }
  if (doc?.id && doc.data) elements[doc.id] = doc.data;
}
if (!Object.keys(elements).length) throw new Error(`no elements in ${source}`);

const page = readFileSync(PAGE, 'utf8');
const between = (from, to) => { const a = page.indexOf(from); const b = page.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`the page lost its part "${from}"`); return [a, b]; };
const [a, b] = between('// ── which stations each flow goes through', '// ── the words: the table of flows');
const { MANAGED, FLOWS, litOf } = new Function(`${page.slice(a, b)}; return { MANAGED, FLOWS, litOf };`)();
const OPEN = '<script id="snapshot" type="application/json">';
const [from, to] = between(OPEN, '</script>');
const before = JSON.parse(page.slice(from + OPEN.length, to));

// The snapshot holds the look with nothing chosen. While a flow is showing, the canvas's
// own look is that flow's, so for what a choice changes the look comes from the last snapshot.
const ALL = 'מוצג עכשיו: הכול';
const showing = elements.e143 && elements.e143.text !== ALL;
for (const id of MANAGED) {
  const e = elements[id];
  if (!e) throw new Error(`the canvas has no ${id}`);
  if (showing) {
    if (!before[id]) throw new Error(`${id} is new, and a flow is showing on the canvas: choose "הצגת הכול" there and read it again`);
    for (const k of e.type === 'arrow' ? ['color'] : ['hollow', 'stroke']) { if (before[id][k] === undefined) delete e[k]; else e[k] = before[id][k]; }
  }
  if (e.type === 'shape' && !e.stroke) throw new Error(`${id} has no outline: give it a stroke on the canvas, or it cannot fade there`);
}
if (showing) elements.e143.text = ALL;

// Every row of the table has its stations, and every station a flow names is there.
const rows = Object.values(elements.e68.rows).map((r) => r.c4.match(/^([א-ת]{1,2}\d?)\.\s/)?.[1]).filter(Boolean);
const missing = rows.filter((k) => !FLOWS[k]);
const extra = Object.keys(FLOWS).filter((k) => !rows.includes(k));
if (missing.length || extra.length) throw new Error(`rows with no stations: ${missing.join(' ') || '-'} · stations with no row: ${extra.join(' ') || '-'}`);
for (const k of rows) for (const id of litOf(FLOWS[k])) if (!elements[id]) throw new Error(`${k} goes through ${id}, which is not on the canvas`);

// Fields in one fixed order, so that the page changes only where the canvas did.
const inOrder = (e) => Object.fromEntries(Object.entries(e).sort(([x], [y]) => (x < y ? -1 : 1)));
const kept = Object.fromEntries(Object.entries(elements).filter(([, e]) => e.type !== 'link').sort(([x], [y]) => x.slice(1) - y.slice(1)).map(([id, e]) => [id, inOrder(e)]));
writeFileSync(PAGE, page.slice(0, from + OPEN.length) + JSON.stringify(kept).replaceAll('<', '\\u003c') + page.slice(to));
console.log(`docs/agents-flow.html: ${rows.length} flows, ${Object.keys(kept).length} elements`);
