// Refreshes docs/agents-flow.html — the agents' diagram, and under it the table of its
// flows with a checkbox beside each: checking a flow leaves only its stations coloured
// (Ran, 23.12.2026: "הממשק של בחירת ה flow צריך להיות עם הטבלה משפרטת את ה flows מתחת
// לתרשים. ליד כל flow בטבלה למטה יהיה צקבוקס. משהו פשוט").
//
// The words and the places are the canvas's, "לוגיקת עבודת הסוכנים": this script copies
// them into the page. After any change to the canvas, save its elements to a file (the
// canvas's `elements` collection, one JSON object a line, as the artifact server's
// db_list writes it with as_file) and run:
//
//   node scripts/build-flow-picker.mjs <elements file>
//
// then republish the page to the same address. Which stations belong to a flow is written
// in the page itself (FLOWS). The script fails out loud when a row of the canvas's table
// has no stations there, or when something the page draws is gone from the canvas.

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

// What the page names by itself: the two frames, the legend, the table with its two lines above
// it, the graph, the agents' names and the model.
const NAMED = ['e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e54', 'e66', 'e67', 'e68', 'e82', 'e100', 'e101'];
const gone = [...MANAGED, ...NAMED].filter((id) => !elements[id]);
if (gone.length) throw new Error(`gone from the canvas: ${gone.join(' ')}`);

// Every row of the table has its stations, and every station a flow names is there.
const rows = Object.values(elements.e68.rows).map((r) => r.c4.match(/^([א-ת]{1,2}\d?)\.\s/)?.[1]).filter(Boolean);
const missing = rows.filter((k) => !FLOWS[k]);
const extra = Object.keys(FLOWS).filter((k) => !rows.includes(k));
if (missing.length || extra.length) throw new Error(`rows with no stations: ${missing.join(' ') || '-'} · stations with no row: ${extra.join(' ') || '-'}`);
for (const k of rows) for (const id of litOf(FLOWS[k])) if (!elements[id]) throw new Error(`${k} goes through ${id}, which is not on the canvas`);

// Fields in one fixed order, so that the page changes only where the canvas did. Links are the
// canvas's own cards, and the page draws none.
const inOrder = (e) => Object.fromEntries(Object.entries(e).sort(([x], [y]) => (x < y ? -1 : 1)));
const kept = Object.fromEntries(Object.entries(elements).filter(([, e]) => e.type !== 'link').sort(([x], [y]) => x.slice(1) - y.slice(1)).map(([id, e]) => [id, inOrder(e)]));
const OPEN = '<script id="snapshot" type="application/json">';
const [from, to] = between(OPEN, '</script>');
writeFileSync(PAGE, page.slice(0, from + OPEN.length) + JSON.stringify(kept).replaceAll('<', '\\u003c') + page.slice(to));
console.log(`docs/agents-flow.html: ${rows.length} flows, ${Object.keys(kept).length} elements`);
