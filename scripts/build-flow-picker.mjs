// Refreshes docs/agents-flow.html — the narrow card with a checkbox beside every row of the table of
// flows, on the canvas "לוגיקת עבודת הסוכנים" (Ran, 23.12.2026: "קנבס דינאמי כמו לוגיקת עבודת הסוכנים אבל
// שיש בטבלה בתחתית צקבוקסים שמאפשרים להתמקד ב flow ספציפי"). Checking a flow leaves only its stations
// coloured on the canvas itself.
//
// After any change to the canvas, save its elements to a file (the canvas's `elements` collection, one
// JSON object a line, as the artifact server's db_list writes it with as_file) and run:
//
//   node scripts/build-flow-picker.mjs <elements file> [<heights file>]
//
// then republish the page to the same address: the card on the canvas runs whatever is there. What it
// copies is how things look when nothing is checked, and how tall every row of the table is drawn, so
// that a checkbox stands beside its row. The heights file is a JSON list with one number a row, measured
// on the drawn canvas; without it a row whose words did not change keeps the height it had, and the page
// works out the rest from the table's real height as it runs. Which stations belong to a flow is written
// in the page itself (FLOWS).
//
// It fails out loud, and leaves the page as it was, when a row of the table has no stations there, when
// something the page colours is gone from the canvas or has no outline (a box loses its fill only when it
// has one), and when a flow is checked on the canvas at the moment: the faded look is not the real one.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PAGE = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs/agents-flow.html');
const [source, measured] = process.argv.slice(2);
if (!source) throw new Error('usage: node scripts/build-flow-picker.mjs <elements file> [<heights file>]');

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
const between = (from, to) => { const a = page.indexOf(from); const b = page.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`the page lost its part "${from}"`); return [a + from.length, b]; };
const part = (from, to) => page.slice(...between(from, to));
const { MANAGED, FLOWS, BAR, litOf } = new Function(`${part('// ── which stations each flow goes through', '// ── a row of the table')}; return { MANAGED, FLOWS, BAR, litOf };`.replace(/^[^\n]*\n/, ''))();
const { plain, keyOf, hashOf } = new Function(`${part('// ── a row of the table, by its words', '// ── the canvas')}; return { plain, keyOf, hashOf };`.replace(/^[^\n]*\n/, ''))();

const gone = [...MANAGED, 'e68'].filter((id) => !elements[id]);
if (gone.length) throw new Error(`gone from the canvas: ${gone.join(' ')}`);
if (/^#5a9b[c-f][0-9a-f]$/i.test(elements[BAR].stroke ?? '')) throw new Error('a flow is checked on the canvas now: uncheck it, and read the elements again');
const bare = [...MANAGED].filter((id) => elements[id].type === 'shape' && !elements[id].stroke);
if (bare.length) throw new Error(`no outline on the canvas: ${bare.join(' ')}`);

const table = elements.e68;
const inOrder = (o) => Object.entries(o).sort(([, a], [, b]) => a.at - b.at);
const cols = inOrder(table.cols), rows = inOrder(table.rows).map(([, r]) => cols.map(([c]) => r[c] ?? ''));
const keys = rows.map(keyOf).filter(Boolean);
const missing = keys.filter((k) => !FLOWS[k]), extra = Object.keys(FLOWS).filter((k) => !keys.includes(k));
if (missing.length || extra.length) throw new Error(`rows with no stations: ${missing.join(' ') || '-'} · stations with no row: ${extra.join(' ') || '-'}`);
for (const k of keys) for (const id of litOf(FLOWS[k])) if (!elements[id]) throw new Error(`${k} goes through ${id}, which is not on the canvas`);

const OPEN = '<script id="drawn" type="application/json">';
const old = JSON.parse(part(OPEN, '</script>'));
const heights = measured && JSON.parse(readFileSync(measured, 'utf8'));
if (heights && heights.length !== rows.length) throw new Error(`${heights.length} heights for ${rows.length} rows`);
const had = new Map((old.rows ?? []).map(([, h, hash]) => [hash, h]));
const drawnRows = rows.map((r, i) => [keyOf(r), heights?.[i] ?? had.get(hashOf(r)), hashOf(r)]);
const unknown = drawnRows.filter(([, h]) => h === undefined).length;

const look = Object.fromEntries([...MANAGED].sort((a, b) => a.slice(1) - b.slice(1)).map((id) => {
  const e = elements[id];
  return [id, e.type === 'shape' ? { hollow: !!e.hollow, stroke: e.stroke } : { color: e.color ?? 'ink' }];
}));
const drawn = { cols: cols.map(([, c]) => c.w), rows: drawnRows.filter(([, h]) => h !== undefined), look };
drawn.stamp = hashOf([JSON.stringify(look)]);
const [from, to] = between(OPEN, '</script>');
writeFileSync(PAGE, page.slice(0, from) + JSON.stringify(drawn).replaceAll('<', '\\u003c') + page.slice(to));
console.log(`docs/agents-flow.html: ${keys.length} flows, ${MANAGED.size} things to colour, ${drawnRows.length} rows${unknown ? `, ${unknown} of them with no measured height` : ''}`);
