// Builds docs/interviewer-turn-prompt.html — what the interviewer is sent on every
// turn, without the case story (Ran, 22.12.2026: "תראה לי את ההנחיות שנשלחות
// למראיין בכל תור מלבד המידע של סיפור המקרה").
//
// Nothing on the page is typed by hand: the texts are the ones the app sends,
// assembled by the app's own builder (src/core/promptBuilder.js) from the pack's
// own mapping (src/packs/think-twice-adult/prompts.js, loaded through Vite so the
// `?raw` imports resolve as they do in the build), in the order they are sent.
// The parts that carry the person's story are shown as placeholders that say what
// stands there. After any change to a prompt or to the builder:
//
//   node scripts/build-turn-prompt-page.mjs
//
// and republish docs/interviewer-turn-prompt.html to the same address.

import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(root, process.argv[2] ?? 'docs/interviewer-turn-prompt.html');
const PACK_DIR = 'think-twice-adult';
const SEP = '\n\n---\n\n';

// ── What the app sends, part by part ──
function collect({ pack, prompts, builder, createState, notes }) {
  const stageNumbers = pack.stages.map((_, i) => i + 1);
  // A state the way a turn in mid-stage finds it: three questions in, one topic
  // touched, so the line that names the untouched ones is there to see.
  const at = (n, patch = {}) => {
    const s = createState(pack);
    const key = pack.stages[n - 1].key;
    const first = Object.keys(s.coverage[key] ?? {})[0];
    return {
      ...s,
      coverage: { ...s.coverage, [key]: { ...s.coverage[key], ...(first ? { [first]: 1 } : {}) } },
      meta: { ...s.meta, currentStage: n, questionCount: 3, ...patch },
    };
  };
  const parts = (n, state = at(n), extra = {}) => builder.buildSystemPromptParts({ stage: n, state, prompts, pack, ...extra });

  const perStage = stageNumbers.map((n) => {
    const { stable, volatile } = parts(n);
    const s = stable.split(SEP);
    if (s.length !== 5) throw new Error(`stage ${n}: the fixed half has ${s.length} parts, expected 5 (guidelines · resistance · stage · report · forbidden)`);
    const v = volatile.split(SEP);
    if (v.length !== 2) throw new Error(`stage ${n}: the turn half has ${v.length} parts, expected 2 (state · tail)`);
    return { n, stable: s, volatile: v };
  });
  for (const i of [0, 1, 3, 4]) {
    if (perStage.some((p) => p.stable[i] !== perStage[0].stable[i])) throw new Error(`fixed part ${i} differs between stages`);
  }
  if (perStage.some((p) => p.volatile[1] !== perStage[0].volatile[1])) throw new Error('the tail differs between stages');

  // Which guideline sections are the adult interview's own (they override or add
  // to the shared file), read from the two source files' headings.
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const headings = (text) => new Set([...text.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim()));
  const own = headings(read('src/content/prompts/guidelines/think-twice-adult.md'));

  const [guidelines, resistance, , report, forbidden] = perStage[0].stable;
  const fixed = [
    ...sections(guidelines, 'מי אתה').map((sec) => ({ ...sec, group: 'guidelines', own: own.has(sec.title) })),
    ...sections(resistance).map((sec) => ({ ...sec, group: 'resistance' })),
    ...sections(report).map((sec) => ({ ...sec, group: 'report' })),
    ...sections(forbidden).map((sec) => ({ ...sec, group: 'forbidden' })),
  ];
  const stages = perStage.map((p) => {
    const [sec] = sections(p.stable[2]);
    const meta = pack.stages[p.n - 1];
    return { n: p.n, label: meta.label, name: meta.name, title: sec.title, body: sec.body, chars: p.stable[2].length, state: p.volatile[0] };
  });
  const tail = sections(perStage[0].volatile[1]);

  // The blocks that are there only on some turns, taken from the builder with a
  // state that raises each. The story-bearing values are placeholders.
  const ASKED = '⟨השאלה שהרשם מבקש לשאול⟩';
  const PREV = '⟨השאלה ששאלת בתור הקודם⟩';
  const sometimes = (n, state, extra, heading) => {
    const block = parts(n, state, extra).volatile.split(SEP)[0];
    const sec = sections(block).find((x) => x.title.startsWith(heading));
    if (!sec) throw new Error(`the builder printed no "${heading}" block`);
    return sec;
  };
  const strayedFrom = pack.stages[1].key;
  const strayedTo = `${pack.stages[2].key}.${pack.stages[2].slots[0].id}`;
  const offStage = sometimes(2, at(2, { offStage: { asked: strayedTo, stage: strayedFrom } }), {}, 'תיקון מסלול');
  const registrarAsk = sometimes(2, at(2, { registrarAsk: { id: 'example', question: ASKED, about: 'order' } }), {}, 'שאלת הרשם');
  const continued = sometimes(2, at(2), { continuation: PREV }, 'ההודעה האחרונה ממשיכה');

  const turnChars = tail.reduce((a, x) => a + x.chars, 0);
  return {
    pack: { id: pack.id, name: pack.name, version: pack.version },
    fixed,
    stages,
    tail,
    sometimes: { offStage, registrarAsk, continued },
    notes,
    totals: {
      fixed: fixed.reduce((a, x) => a + x.chars, 0),
      stage: Math.round(stages.reduce((a, x) => a + x.chars, 0) / stages.length),
      turn: turnChars,
    },
  };
}

// A text cut at its level-two headings: [{ title, body, chars }]. What stands
// before the first heading gets `lead` as its title.
function sections(text, lead = '') {
  const out = [];
  let cur = null;
  for (const line of String(text).split('\n')) {
    const m = /^##\s+(.+)$/.exec(line);
    if (m) {
      cur = { title: m[1].trim(), lines: [] };
      out.push(cur);
    } else {
      if (!cur) {
        if (!line.trim()) continue;
        cur = { title: lead, lines: [] };
        out.push(cur);
      }
      cur.lines.push(line);
    }
  }
  return out.map((s) => {
    const body = s.lines.join('\n').trim();
    return { title: s.title, body, chars: s.title.length + body.length };
  });
}

// ── A small Markdown reader: just what the prompt files use ──
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function inline(s) {
  const bits = String(s).split('`');
  if (bits.length % 2 === 0) return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  return bits
    .map((bit, i) => (i % 2 ? `<code dir="auto">${esc(bit)}</code>` : esc(bit).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')))
    .join('');
}
function md(text) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const out = [];
  let list = null;
  const flush = () => {
    if (!list) return;
    out.push(`<${list.type}>${list.items.map((x) => `<li>${x}</li>`).join('')}</${list.type}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) buf.push(lines[i++]);
      out.push(`<pre dir="ltr"><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    let m;
    if ((m = /^(#{3,5})\s+(.*)$/.exec(line))) {
      flush();
      out.push(`<h4>${inline(m[2])}</h4>`);
    } else if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) {
      if (!list || list.type !== 'ul') {
        flush();
        list = { type: 'ul', items: [] };
      }
      list.items.push(inline(m[1]));
    } else if ((m = /^\s*\d+\.\s+(.*)$/.exec(line))) {
      if (!list || list.type !== 'ol') {
        flush();
        list = { type: 'ol', items: [] };
      }
      list.items.push(inline(m[1]));
    } else {
      flush();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  flush();
  return out.join('\n');
}

// ── The page ──
const num = (n) => Number(n).toLocaleString('en-US');
const clean = (title) => title.replace(/\s*\(hidden from user\)\s*$/, '');
let anchors = 0;
const anchor = () => `p${++anchors}`;

const GROUPS = {
  guidelines: 'הנחיות המראיין',
  resistance: 'כשהמרואיין מתנגד',
  report: 'מה המראיין מדווח',
  forbidden: 'מה אסור',
};

// One part that is shown in full.
function card({ id, title, body, chars, chips = [], open = true, pre = false }) {
  const chipHtml = chips.map(([kind, textOf]) => `<span class="chip ${kind}">${esc(textOf)}</span>`).join('');
  return `<details class="part" id="${id}"${open ? ' open' : ''}>
<summary><span class="t">${esc(clean(title))}</span>${chipHtml}<span class="n">${num(chars)} תווים</span></summary>
<div class="body">${pre ? `<pre dir="ltr"><code>${esc(body)}</code></pre>` : md(body)}</div>
</details>`;
}

// One part that carries the person's story: named, described, not shown.
function story({ id, title, what, when }) {
  return `<div class="part story" id="${id}">
<div class="shead"><span class="t">${esc(title)}</span><span class="chip story">סיפור המקרה · לא מוצג כאן</span><span class="chip when">${esc(when)}</span></div>
<p>${esc(what)}</p>
</div>`;
}

const STATE_LINES = [
  ['stage', 'באיזה שלב הראיון נמצא.'],
  ['interview_path', 'מסלול הראיון במילים פשוטות: מה עברנו, איפה אנחנו ומה הלאה. בשביל מרואיין ששואל "ומה עכשיו?".'],
  ['questions_this_stage', 'כמה שאלות כבר נשאלו בשלב הזה.'],
  ['saturation', 'כמה תורות ברצף עברו בלי מידע חדש לשלב.'],
  ['question_aperture', 'שאלה פתוחה או סגורה. הקוד קובע את זה, לא המראיין.'],
  ['resistance', 'דפוס התנגדות שזוהה: הימנעות, בריחת נושא, הצפה או ציניות.'],
  ['coverage', 'הציון של כל נושא בכל שלב: 0 לא נגעו, 1 חלקי, 2 ברור, U לא ידוע.'],
  ['untouched_this_stage', 'נושאי השלב שאף שאלה עוד לא נגעה בהם.'],
  ['recorded_not_scored_this_stage', 'נושאים שכבר רשום עליהם משהו מפי המרואיין ועוד לא קיבלו ציון. מופיע רק בשני התורות הראשונים של השלב.'],
];

const NOTE_NAMES = {
  not_json: 'התשובה לא הייתה בפורמט הנכון',
  second_question: 'יותר משאלה אחת',
  long_preamble: 'הקדמה ארוכה לפני השאלה',
  no_question: 'תור בלי שאלה',
  instrument_talk: 'ההודעה מדברת על הפורמט ולא אל המרואיין',
  unanswered_question: 'המרואיין שאל שאלה ולא קיבל מענה',
  same_question: 'חזרה לשאלה הקודמת באותן מילים',
  unanswered_same_question: 'שאלה של המרואיין בלי מענה, וגם חזרה באותן מילים',
  asked_before: 'שאלה שכבר נשאלה בראיון, מילה במילה',
  handed_back: 'חזרו מילים שלא מחזירים למרואיין',
};

function render(p) {
  const toc = [];
  const add = (label, id, cls = '') => toc.push(`<li class="${cls}"><a href="#${id}">${esc(label)}</a></li>`);

  // 1 — the fixed half
  let fixedHtml = '';
  let lastGroup = null;
  for (const sec of p.fixed) {
    if (sec.group !== lastGroup) {
      fixedHtml += `<h3 class="grp">${esc(GROUPS[sec.group])}</h3>`;
      lastGroup = sec.group;
    }
    const id = anchor();
    const chips = [];
    if (sec.group === 'guidelines') chips.push(sec.own ? ['own', 'של הראיון האישי'] : ['shared', 'משותף לכל הראיונות']);
    const isStrategy = /מיצוי/.test(sec.body) && /הרחבה/.test(sec.body) && sec.title === 'השאלה הבאה';
    if (isStrategy) chips.push(['new', 'שתי האסטרטגיות']);
    // The report's field-by-field instructions are long and technical: closed until asked for.
    fixedHtml += card({ id, title: sec.title, body: sec.body, chars: sec.chars, chips, open: sec.group !== 'report' });
    add(clean(sec.title), id, isStrategy ? 'hot' : '');
  }

  // 2 — the stage's own text
  const stageTabs = p.stages
    .map((s, i) => `<button type="button" class="tab" role="tab" id="tab-${s.n}" aria-selected="${i === 0}" aria-controls="stage-${s.n}" data-stage="${s.n}">${s.n} · ${esc(s.label)}</button>`)
    .join('');
  const stagePanels = p.stages
    .map(
      (s, i) => `<div class="panel" role="tabpanel" id="stage-${s.n}" aria-labelledby="tab-${s.n}"${i === 0 ? '' : ' hidden'}>
<div class="part open-part"><div class="shead"><span class="t">${esc(s.title)}</span><span class="n">${num(s.chars)} תווים</span></div>
<div class="body">${md(s.body)}</div></div>
</div>`
    )
    .join('\n');

  // 3 — what changes every turn, in the order sent
  const turn = [];
  const storyPart = (title, what, when) => {
    const id = anchor();
    turn.push(story({ id, title, what, when }));
    add(title, id, 'dim');
  };
  const shown = (sec, chips, open = true) => {
    const id = anchor();
    turn.push(card({ id, title: sec.title, body: sec.body, chars: sec.chars, chips, open }));
    add(clean(sec.title), id);
  };
  storyPart('רקע מהפתיחה', 'תשובות המרואיין לשאלות הפתיחה: לשון הפנייה, כינוי, גיל, האירוע בשורה אחת, מתי קרה, והאם כבר הגיב.', 'כל תור');
  storyPart('המאורע כפי שנאסף עד כה', 'הסיפור כולו כפי שהרשם רשם אותו עד עכשיו: הדמויות, מה קרה ובאיזה סדר, מה המרואיין חשב ומה הרגיש. זו התמונה הגדולה.', 'כל תור');
  storyPart('מה התחדש מאז השאלה הקודמת שלך', 'מה שהתשובה האחרונה הוסיפה לסיפור. מכאן יוצאת שאלה של מיצוי.', 'כל תור');
  storyPart('מה כבר רשום בנושאים של השלב הזה', 'שורה לכל נושא של השלב שכבר רשום עליו משהו, מכל רגע בראיון. מכאן המראיין יודע מה לא לשאול שוב ועל מה להישען.', 'כל תור');
  storyPart('שאלות ששאלת קודם בשיחה', 'עד 12 שאלות שהמראיין כבר שאל, מלפני ההודעות שהוא רואה.', 'כשהשיחה ארוכה');
  shown(p.sometimes.offStage, [['when', 'רק אחרי שאלה שחרגה מהשלב']]);

  const stateId = anchor();
  const statePanels = p.stages
    .map((s, i) => `<pre dir="ltr" class="stateex" data-stage-state="${s.n}"${i === 0 ? '' : ' hidden'}><code>${esc(sections(s.state).find((x) => x.title.startsWith('STATE SUMMARY'))?.body ?? '')}</code></pre>`)
    .join('\n');
  turn.push(`<details class="part" id="${stateId}" open>
<summary><span class="t">סיכום המצב</span><span class="chip when">כל תור</span><span class="chip book">הנהלת חשבונות, לא הנחיה</span></summary>
<div class="body">
<p>שורות קצרות שהקוד כותב: איפה הראיון עומד ומה כבר כוסה. הדוגמה היא של ראיון ריק בשלב שנבחר למעלה, אחרי שלוש שאלות.</p>
${statePanels}
<dl class="legend">${STATE_LINES.map(([k, v]) => `<div><dt><code dir="ltr">${k}</code></dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
<p class="fine">כשיש בסיפור דמויות, קשרים או שאלות פתוחות, נוספות כאן שורות שלהם. הן חלק מסיפור המקרה ולא מוצגות.</p>
</div>
</details>`);
  add('סיכום המצב', stateId);

  shown(p.sometimes.registrarAsk, [['when', 'רק כשהרשם מבקש לשאול']]);
  shown(p.sometimes.continued, [['when', 'רק כשההודעה ממשיכה את התשובה הקודמת']]);
  for (const sec of p.tail) shown(sec, [['when', 'כל תור'], ['last', 'נקרא אחרון']]);
  storyPart('השיחה עצמה', 'שש ההודעות האחרונות, כפי שנאמרו. אחריהן המראיין כותב את התור שלו.', 'כל תור');

  // 4 — the notes of a repair
  const notes = Object.entries(p.notes)
    .map(([k, textOf]) => `<div class="note"><h4>${esc(NOTE_NAMES[k] ?? k)}</h4><p>${esc(textOf)}</p></div>`)
    .join('\n');
  const notesId = anchor();
  add('הודעות תיקון', notesId);

  const total = p.totals.fixed + p.totals.stage + p.totals.turn;
  return `<title>ההנחיות למראיין בכל תור</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="claude:search" content="כל מה שהמראיין של Think Twice מקבל מהמערכת בכל תור של הראיון, בסדר שבו זה נשלח, בלי סיפור המקרה. הנחיות קבועות, הנחיות לכל שלב, ומה שמתחלף בכל תור. עמוד קריאה עם תוכן עניינים ובחירת שלב. interviewer prompt, system prompt.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Hebrew:wght@400;500;600;700&family=Secular+One&display=swap">
<!-- GENERATED by scripts/build-turn-prompt-page.mjs — do not edit by hand. Every text here is what the app sends,
     assembled by src/core/promptBuilder.js from the pack's own prompts. Rebuild after any prompt change. -->
<style>
/* Layout: a reading column of the parts in the order sent, with the contents beside it on a wide screen. */
:root {
  --bg: #f2f4f8;
  --surface: #ffffff;
  --ink: #141c2b;
  --muted: #56617a;
  --line: #d5dbe7;
  --accent: #2f4fb3;
  --accent-soft: #e2e8f8;
  --warm: #b8640b;
  --warm-soft: #fbeedb;
  --ok: #1d7a4e;
  --ok-soft: #dcf1e6;
  --plan: #6d5a9e;
  --plan-soft: #ece7f7;
  --code-bg: #e8ecf4;
  --font-display: "Secular One", "IBM Plex Sans Hebrew", "Arial Hebrew", "Noto Sans Hebrew", sans-serif;
  --font-body: "IBM Plex Sans Hebrew", "Assistant", "Arial Hebrew", "Noto Sans Hebrew", system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #0e1320; --surface: #151c2c; --ink: #e2e7f2; --muted: #9aa6bf; --line: #27314a;
    --accent: #8aa6ff; --accent-soft: #1c2747; --warm: #f0aa58; --warm-soft: #33240f;
    --ok: #5fd39a; --ok-soft: #12301f; --plan: #b9a7ec; --plan-soft: #261f3d; --code-bg: #1d2538; color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --bg: #0e1320; --surface: #151c2c; --ink: #e2e7f2; --muted: #9aa6bf; --line: #27314a;
  --accent: #8aa6ff; --accent-soft: #1c2747; --warm: #f0aa58; --warm-soft: #33240f;
  --ok: #5fd39a; --ok-soft: #12301f; --plan: #b9a7ec; --plan-soft: #261f3d; --code-bg: #1d2538; color-scheme: dark;
}
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.65 var(--font-body); }
.page { direction: rtl; max-width: 1180px; margin-inline: auto; display: grid; gap: 18px; padding-block: 22px 56px;
  padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.mast { display: grid; gap: 6px; }
.mast h1 { margin: 0; font: 1.7rem/1.25 var(--font-display); text-wrap: balance; }
.mast p { margin: 0; max-width: 70ch; }
.mast .meta { color: var(--muted); font-size: .86rem; }
.sum { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; }
.sum > div { border: 1px solid var(--line); border-radius: 10px; background: var(--surface); padding: 10px 12px; display: grid; gap: 2px; }
.sum b { font: 1.25rem/1.2 var(--font-display); font-variant-numeric: tabular-nums; }
.sum span { font-size: .84rem; color: var(--muted); }
.sum .k { font-size: .92rem; color: var(--ink); font-weight: 600; }
.cols { display: grid; gap: 22px; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 980px) { .cols { grid-template-columns: 250px minmax(0, 1fr); align-items: start; } .toc { position: sticky; top: calc(env(safe-area-inset-top, 0px) + 12px); max-height: calc(100vh - 24px); overflow: auto; } }
.toc { border: 1px solid var(--line); border-radius: 10px; background: var(--surface); padding: 10px 12px; font-size: .86rem; }
.toc > summary { cursor: pointer; font-size: .82rem; color: var(--muted); font-weight: 700; }
.toc[open] > summary { margin-bottom: 6px; }
.toc > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
.toc ol { margin: 0; padding: 0; list-style: none; display: grid; gap: 1px; }
.toc a { display: block; padding: 2px 6px; border-radius: 6px; color: var(--ink); text-decoration: none; }
.toc a:hover, .toc a:focus-visible { background: var(--accent-soft); outline: none; }
.toc li.dim a { color: var(--muted); }
.toc li.hot a { color: var(--warm); font-weight: 700; }
.main { min-width: 0; display: grid; gap: 26px; }
.band { display: grid; gap: 8px; min-width: 0; }
.band > h2 { margin: 0; font: 1.25rem/1.3 var(--font-display); display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.band > h2 small { font: 400 .84rem/1.4 var(--font-body); color: var(--muted); }
.band > .lede { margin: 0 0 4px; max-width: 70ch; color: var(--muted); font-size: .92rem; }
h3.grp { margin: 12px 0 0; font-size: .82rem; color: var(--muted); font-weight: 700; }
.part { border: 1px solid var(--line); border-radius: 10px; background: var(--surface); min-width: 0; }
.part > summary, .part > .shead { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 9px 12px; }
.part > summary { cursor: pointer; list-style: none; }
.part > summary::-webkit-details-marker { display: none; }
.part > summary::before { content: "+"; font: 500 1rem/1 var(--font-mono); color: var(--muted); width: 1ch; }
.part[open] > summary::before { content: "–"; }
.part > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 10px; }
.part .t { font-weight: 700; }
.part .n { margin-inline-start: auto; font: 400 .76rem/1 var(--font-mono); color: var(--muted); font-variant-numeric: tabular-nums; }
.part .body { padding: 2px 14px 12px; border-top: 1px solid var(--line); }
.part .body > * { max-width: 78ch; }
.part .body > pre { max-width: none; }
.part .body > :first-child { margin-top: 10px; }
.part p { margin: 7px 0; }
.part ul, .part ol { margin: 7px 0; padding-inline-start: 22px; display: grid; gap: 4px; }
.part h4 { margin: 14px 0 2px; font-size: .95rem; }
.part.story { border-style: dashed; background: transparent; }
.part.story p { margin: 0; padding: 0 12px 10px; color: var(--muted); font-size: .92rem; max-width: 70ch; }
.chip { font-size: .72rem; font-weight: 600; padding: 1px 8px; border-radius: 999px; white-space: nowrap; }
.chip.shared { background: var(--accent-soft); color: var(--accent); }
.chip.own { background: var(--plan-soft); color: var(--plan); }
.chip.when, .chip.last { background: var(--code-bg); color: var(--muted); }
.chip.book { background: var(--ok-soft); color: var(--ok); }
.chip.story { background: transparent; border: 1px dashed var(--line); color: var(--muted); }
.chip.new { background: var(--warm-soft); color: var(--warm); }
code { font-family: var(--font-mono); font-size: .86em; background: var(--code-bg); padding: 0 4px; border-radius: 4px; unicode-bidi: isolate; }
pre { margin: 8px 0; padding: 10px 12px; background: var(--code-bg); border-radius: 8px; overflow-x: auto; font: 400 .8rem/1.55 var(--font-mono); text-align: left; }
pre code { background: none; padding: 0; font-size: 1em; white-space: pre; }
pre.stateex code { white-space: pre-wrap; overflow-wrap: anywhere; }
.tabs { display: flex; flex-wrap: wrap; gap: 6px; }
.tab { font: 600 .86rem/1 var(--font-body); padding: 7px 11px; border-radius: 999px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); cursor: pointer; }
.tab[aria-selected="true"] { background: var(--plan); border-color: var(--plan); color: var(--surface); }
.tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.legend { margin: 10px 0 0; display: grid; gap: 6px; }
.legend > div { display: grid; grid-template-columns: minmax(0, 15rem) minmax(0, 1fr); gap: 10px; align-items: baseline; }
@media (max-width: 620px) { .legend > div { grid-template-columns: minmax(0, 1fr); gap: 0; } }
.legend dt { margin: 0; overflow-wrap: anywhere; }
.legend dd { margin: 0; font-size: .9rem; }
.fine { color: var(--muted); font-size: .86rem; }
.notes { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
.note { border: 1px solid var(--line); border-radius: 10px; background: var(--surface); padding: 9px 12px; min-width: 0; }
.note h4 { margin: 0 0 3px; font-size: .9rem; }
.note p { margin: 0; font-size: .86rem; color: var(--muted); }
.tools { display: flex; flex-wrap: wrap; gap: 8px; }
.tools button { font: 600 .82rem/1 var(--font-body); padding: 6px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface); color: var(--ink); cursor: pointer; }
.tools button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>

<div class="page">
  <header class="mast">
    <h1>ההנחיות למראיין בכל תור</h1>
    <p>כל מה שהמראיין מקבל מהמערכת לפני שהוא כותב שאלה, בסדר שבו זה נשלח. סיפור המקרה עצמו לא מוצג: במקום שבו הוא עומד כתוב מה נמצא שם.</p>
    <p class="meta">${esc(p.pack.name)} · מודל ראיון גרסה ${esc(p.pack.version)} · נבנה מהקוד, לא הוקלד ביד</p>
  </header>

  <div class="sum">
    <div><span class="k">קבוע לכל הראיון</span><b>${num(p.totals.fixed)}</b><span>תווים · ${p.fixed.length} פרקים</span></div>
    <div><span class="k">מתחלף עם השלב</span><b>${num(p.totals.stage)}</b><span>תווים בממוצע · פרק אחד לכל שלב</span></div>
    <div><span class="k">נשלח מחדש בכל תור</span><b>${num(p.totals.turn)}</b><span>תווים · ${p.tail.length} פרקים, ועוד סיפור המקרה</span></div>
    <div><span class="k">סך הכול בלי הסיפור</span><b>${num(total)}</b><span>תווים בכל תור, בממוצע</span></div>
  </div>

  <div class="cols">
    <details class="toc" id="toc">
      <summary>הסדר שבו זה נשלח</summary>
      <ol>${toc.slice(0, p.fixed.length).join('')}<li><a href="#stage-band">הנחיות השלב</a></li>${toc.slice(p.fixed.length).join('')}</ol>
    </details>

    <div class="main">
      <div class="tools">
        <button type="button" id="open-all">לפתוח את כל הפרקים</button>
        <button type="button" id="close-all">לסגור את כולם</button>
      </div>

      <section class="band">
        <h2>1 · קבוע לכל הראיון <small>נשלח בכל תור, אותו נוסח מהשאלה הראשונה עד האחרונה</small></h2>
        ${fixedHtml}
      </section>

      <section class="band" id="stage-band">
        <h2>2 · הנחיות השלב <small>מתחלפות כשהראיון עובר שלב</small></h2>
        <p class="lede">לכל שלב מראיין משלו: המטרה, הנושאים שעליו לכסות, ומה אסור לו. בחירת שלב כאן מחליפה גם את הדוגמה של סיכום המצב למטה.</p>
        <div class="tabs" role="tablist" aria-label="שלב">${stageTabs}</div>
        ${stagePanels}
      </section>

      <section class="band">
        <h2>3 · מה שמתחלף בכל תור <small>בסדר הזה, אחרי ההנחיות הקבועות</small></h2>
        <p class="lede">קודם סיפור המקרה כפי שהוא רשום עכשיו, אחריו סיכום המצב, ובסוף ארבעה פרקים קצרים שהמראיין קורא אחרונים, ממש לפני השיחה.</p>
        ${turn.join('\n')}
      </section>

      <section class="band" id="${notesId}">
        <h2>4 · הודעות תיקון <small>נשלחות רק כשתשובה של המראיין לא עמדה בכלל</small></h2>
        <p class="lede">הקוד בודק כל תשובה לפני שהמרואיין רואה אותה. תשובה שלא עומדת בכלל חוזרת למראיין פעם אחת, עם אחת מההודעות האלה.</p>
        <div class="notes">${notes}</div>
      </section>
    </div>
  </div>
</div>

<script>
(function () {
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  function pick(n) {
    tabs.forEach(function (t) { t.setAttribute('aria-selected', String(t.dataset.stage === n)); });
    document.querySelectorAll('.panel').forEach(function (el) { el.hidden = el.id !== 'stage-' + n; });
    document.querySelectorAll('[data-stage-state]').forEach(function (el) { el.hidden = el.dataset.stageState !== n; });
  }
  tabs.forEach(function (t) { t.addEventListener('click', function () { pick(t.dataset.stage); }); });
  function all(open) { document.querySelectorAll('details.part').forEach(function (d) { d.open = open; }); }
  document.getElementById('open-all').addEventListener('click', function () { all(true); });
  document.getElementById('close-all').addEventListener('click', function () { all(false); });
  // A link from the contents opens the part it points at.
  function reveal() {
    var id = location.hash.slice(1);
    var el = id && document.getElementById(id);
    if (el && el.tagName === 'DETAILS') el.open = true;
  }
  window.addEventListener('hashchange', reveal);
  reveal();
  // The contents stand open beside the text on a wide screen, folded on a phone.
  if (window.matchMedia && window.matchMedia('(min-width: 980px)').matches) document.getElementById('toc').open = true;
})();
</script>
`;
}

// ── Load the interview the way the build does, build, write ──
async function main() {
  const vite = await createServer({
    configFile: false,
    root,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  let page;
  try {
    const load = (p) => vite.ssrLoadModule(p);
    const packMod = await load(`/src/packs/${PACK_DIR}/pack.js`);
    const promptsMod = await load(`/src/packs/${PACK_DIR}/prompts.js`);
    const builder = await load('/src/core/promptBuilder.js');
    const stateMod = await load('/src/core/state.js');
    const adapter = await load('/src/adapters/model.js');
    const pack = Object.values(packMod).find((v) => v && typeof v === 'object' && Array.isArray(v.stages));
    const prompts = Object.values(promptsMod).find((v) => v && typeof v === 'object' && v.stages && v.guidelines);
    if (!pack || !prompts) throw new Error('could not find the pack or its prompts');
    page = collect({ pack, prompts, builder, createState: stateMod.createState, notes: adapter.TURN_REPAIR_NOTES ?? {} });
  } finally {
    await vite.close();
  }

  writeFileSync(OUT, render(page));
  console.log(`wrote ${OUT.startsWith(root) ? OUT.slice(root.length + 1) : OUT} — ${page.totals.fixed} fixed + ~${page.totals.stage} per stage + ${page.totals.turn} every turn (characters, story left out)`);
}

await main();
