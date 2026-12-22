// What one stage's interviewer already has on record under its own topics, and
// what the last answer added to the record.
//
// Ran, 22.12.2026: "המראיין חייב להכיר את התמונה הגדולה העדכנית ביותר נכון לתחילה של
// כל תור + את תמונת המידע העדכנית בתחום האחריות שלו וכל זה כרקע שיאפשר לו לבנות את
// השאלה הבאה בצורה הכי אפקטיבית." And, the same day: "יחד עם הסיפור המלא והעדכני אני
// רוצה שהרשם יעביר למראיין גם סיכום של ה-GAP — מה התווסף בתור הקודם של הראיון. מה
// המידע החדש שהתווסף לתמונת המאורע הכללית."
//
// The registrar files every thing the person says under one slot ("stageN.slot",
// eventRecord.js), from the first answer on and whatever stage the interview is
// in. Until this module the drawing was the only reader of that filing: the
// interviewer was handed the story by actor and by order (eventView.js) and had to
// work out for itself what of it already answered its own topics. On a live run of
// a fictional interview (16.12.2026) the stage-4 interviewer asked again for the
// reaction the person had told in stage 1.
//
// So, at the start of every turn the interviewer has three things:
//   1. the whole story, up to date        — renderEvent (the registrar runs first)
//   2. what is on record under ITS topics — renderStagePicture, here
//   3. what the last answer added         — renderDelta, here
//
// ── WHAT THIS IS NOT ──
// Not a score. The registrar files content; the stage's own interviewer still
// reports each slot's score, and the Router still decides every transition
// (principle 1; Ran's limit 1 of 22.12.2026). Nothing here is read by the Router
// and nothing here writes to the state: both renderers are projections of it.
//
// ── THE BARRED SLOTS ──
// What is filed under a barred slot (Think Twice: the wound, the ADHD pattern) is
// never printed here as text — a count, and nothing else, and only for the
// interviewer's own turn (`full`). Ran's limit 3: the interviewer sees that it was
// already said, and does not quote it back. The opener, whose words reach the
// person as written, is told nothing of it, exactly as its account is redacted
// (eventView.js). pack.js keeps a barred slot out of every `also`.
//
// The one guard is `displayable()` (eventRecord.js), as in every other projection
// of the record: an entity whose slot is barred, or does not parse, is never
// printed as text.
//
// ── WHOSE IT IS ──
// A stance or a feeling is the person's own when an actor said it or the person
// says it of another (vocabulary.js, OWNED_SOURCES — the protocol's מבחן הבעלות,
// and the drawing's rule). What the interviewer offered and the person has not
// taken into their own words (`inferred`), and what nobody claims (`unknown`),
// is printed with a mark and COUNTS FOR NOTHING: it does not put a slot on the
// "score it from the record" line, and it is not in a barred slot's count.
// Otherwise the interviewer's own offer would come back to it as something the
// person had said, and a slot would be scored on it (router-guard, 22.12.2026).
// A beat is something that happened, and has no claimant.
//
// The words printed here are labels and facts about the record. What the
// interviewer DOES with a line — not asking again, scoring from it, asking a step
// anyway, never handing a barred topic back — is the guidelines' to say
// (src/content/prompts, prompt-editor), not this file's.
import { displayable, isSelf } from './eventRecord.js';
import { nameOf, relationLine } from './eventView.js';
import {
  DEFAULT_PACK,
  castOf,
  hasComponent,
  isStep,
  parseSlotRef,
  slotFeeds,
  stageAt,
  stageKey,
} from './pack.js';
import { OWNED_SOURCES } from './vocabulary.js';

const has = (v) => typeof v === 'string' && v.trim().length > 0;

// A bound on the prompt, never a judgement: a slot that holds more shows the
// first of them in the order they were told, and how many more there are.
export const PICTURE_LINES_PER_SLOT = 8;

const STORES = [
  ['beats', 'beat'],
  ['stances', 'stance'],
  ['emotions', 'emotion'],
];

// Every entity of the record with its kind, in the order it was told (`told` is
// one counter across the three stores, eventRecord.js).
function entities(state) {
  const record = state?.eventRecord ?? {};
  return STORES.flatMap(([store, kind]) => Object.values(record[store] ?? {}).map((e) => ({ kind, e }))).sort(
    (a, b) => (a.e.told ?? 0) - (b.e.told ?? 0)
  );
}

// Whose an entity is (see the header). The mark on what is not the person's own:
// the account's own words for an offer of the interviewer's (eventView.js), and
// a second one for a claim nobody owns.
const owned = ({ kind, e }) => kind === 'beat' || OWNED_SOURCES.has(e?.source);
const UNOWNED_MARK = { inferred: ' (הצעת המראיין — טרם אומצה)', unknown: ' (לא ברור מי אמר)' };

// One entity as the interviewer reads it. The person's own entries are already
// written to them in the second person; anyone else's carries the name. The
// ownership test shows, as it does in the account: a reading or a feeling the
// interviewer offered and the person has not taken into their own words is
// marked, and so is one nobody claims.
function entityLine({ kind, e }, actorMap) {
  const who = has(e.actor) && !isSelf(e.actor) ? `${nameOf(actorMap, e.actor)}: ` : '';
  const mark = kind === 'beat' ? '' : (UNOWNED_MARK[e.source] ?? '');
  if (kind === 'emotion') return `${who}${e.name}${e.intensity == null ? '' : ` (${e.intensity}/10)`}${mark}`;
  return `${who}${e.text}${mark}`;
}

// The cast, as the topic that asks who was there reads it: everyone but the
// person, with what they are to them, and a mark on anyone still unclear.
function castLines(actorMap) {
  return Object.entries(actorMap ?? {})
    .filter(([id, a]) => !isSelf(id) && a)
    .map(([id, a]) => {
      const name = has(a.label) ? a.label.trim() : id;
      const relation = has(a.relation) ? ` (${a.relation.trim()})` : '';
      return `${name}${relation}${a.clear === false ? ' ⚠ לא ברור' : ''}`;
    });
}

// What the record holds under each slot of one stage. A row per slot that has
// something; a slot nothing was filed under has no row — the picture says what IS
// known, and what is still open is the coverage's to say.
//   { slot, score, step, owned, lines, fed: [{ from, lines }] }   an ordinary slot
//   { slot, barred: true, count }                                  a barred one (`full` only)
// `owned`: something of it is the person's own (see the header) — the row of a
// slot that holds only the interviewer's offers is printed, and scores nothing.
// A barred slot's count is of the person's own entries alone, for the same
// reason: "נאמר" is what the person said.
export function stagePicture(state, { stage, pack = DEFAULT_PACK, full = false } = {}) {
  const def = stageAt(pack, stage);
  if (!def) return [];
  const key = stageKey(stage);
  const actorMap = state?.actorMap ?? {};
  const filed = new Map();
  for (const item of entities(state)) {
    const list = filed.get(item.e.slot) ?? [];
    list.push(item);
    filed.set(item.e.slot, list);
  }
  const cast = castOf(pack);
  const scores = state?.coverage?.[key] ?? {};
  const rows = [];
  for (const slot of Array.isArray(def.slots) ? def.slots : []) {
    const ref = `${key}.${slot.id}`;
    const own = filed.get(ref) ?? [];
    if (!displayable({ slot: ref }, pack)) {
      const said = own.filter(owned).length;
      if (full && said) rows.push({ slot: slot.id, barred: true, count: said });
      continue;
    }
    const lines = own.map((item) => entityLine(item, actorMap));
    const isCast = cast && cast.stage === stage && cast.slot === slot.id;
    const who = isCast ? castLines(actorMap) : [];
    lines.unshift(...who);
    const feeds = slotFeeds(slot)
      // validatePack refuses a barred slot here, and a reference that does not
      // parse; a pack that was never validated still gets neither printed.
      .filter((from) => displayable({ slot: from }, pack))
      .map((from) => ({ from, items: filed.get(from) ?? [] }))
      .filter((f) => f.items.length);
    if (!lines.length && !feeds.length) continue;
    rows.push({
      slot: slot.id,
      score: scores[slot.id] ?? 0,
      step: isStep(slot),
      owned: who.length > 0 || own.some(owned) || feeds.some((f) => f.items.some(owned)),
      lines,
      fed: feeds.map((f) => ({ from: f.from, lines: f.items.map((item) => entityLine(item, actorMap)) })),
    });
  }
  return rows;
}

const capped = (lines) =>
  lines.length > PICTURE_LINES_PER_SLOT
    ? [...lines.slice(0, PICTURE_LINES_PER_SLOT), `+${lines.length - PICTURE_LINES_PER_SLOT}`]
    : lines;

// The mark on a step is there while the step is still to be made: at 0 or 1. Once
// the stage's interviewer scored it 2, or the person could not say (U), it is a
// slot like any other and the mark would only ask for the same thing again.
const stepPending = (row) => row.step && (row.score === 0 || row.score === 1);

// The options already collected, in the stage that collects them (Think Twice:
// stage 6). The basket is the code's store — filled from what the interviewer
// reports in `alternatives`, and what the board is built from — and until this
// line its own interviewer never saw it: it counted the options from the last few
// messages, and could not tell what of the record was already in. On a live run
// of a fictional interview (16.12.2026) the plan the person stated before this
// stage was not on the board they then chose from. Null in any other stage.
export function collected(state, { stage, pack = DEFAULT_PACK } = {}) {
  const def = stageAt(pack, stage);
  if (!def || !hasComponent(def, 'collector')) return null;
  return (state?.basket ?? []).map((o) => o?.text).filter(has);
}

export function renderStagePicture(state, opts = {}) {
  const rows = stagePicture(state, opts);
  const basket = collected(state, opts);
  if (!rows.length && basket === null) return '';
  const out = rows.map((row) => {
    if (row.barred) return `- ${row.slot}: נאמר (${row.count}), הטקסט לא מוצג כאן`;
    const parts = [];
    if (row.lines.length) parts.push(capped(row.lines).join(' · '));
    for (const f of row.fed) parts.push(`גם תחת ${f.from}: ${capped(f.lines).join(' · ')}`);
    return `- ${row.slot}${stepPending(row) ? ' [צעד]' : ''}: ${parts.join(' | ')}`;
  });
  // Every option, uncapped: the interviewer reports an option once, and can only
  // do that if it sees all of what is in.
  if (basket !== null) out.push(`- basket (מה שכבר במאגר): ${basket.length ? basket.join(' · ') : 'ריק'}`);
  return `## מה כבר רשום בנושאים של השלב הזה (hidden from user)\n${out.join('\n')}`;
}

// For how many of a stage's questions a slot the record already holds something
// under is put to the interviewer as one to score from the record. After them a
// slot still at 0 goes back to the untouched ones, to be asked about: a model
// that never wrote the score would otherwise leave the slot at 0 for good — off
// the line that says "ask", with the stage unable to close on anything but its
// load guard (router-guard, 22.12.2026). The cost of the way back is one
// question the person may have answered already; the cost of no way back is a
// stage that ends on its backstop.
export const RECORDED_UNSCORED_TURNS = 2;

// The slots of the current stage the interviewer has not scored (still at 0)
// although the record already holds something of the person's own under them —
// its own, or what feeds it. Named to the interviewer on a line of their own,
// beside the slots nobody touched: these it scores from the record instead of
// asking again. Not a step (asked anyway, so it stays with the untouched), not a
// barred slot (never put to the model as a gap to close), not the cast's slot
// (the code scores it from the cast's clarity), and nothing in the stage that
// decides, whose routing is the code's — which covers the board's slot too: a
// pack may put it in no other stage (validatePack). Only in the stage's first
// questions (RECORDED_UNSCORED_TURNS). Read-only: the Router never reads it.
export function recordedUnscored(state, pack = DEFAULT_PACK) {
  const stage = state?.meta?.currentStage;
  const def = stageAt(pack, stage);
  if (!def || hasComponent(def, 'decision')) return [];
  if ((state?.meta?.questionCount ?? 0) >= RECORDED_UNSCORED_TURNS) return [];
  const cast = castOf(pack);
  return stagePicture(state, { stage, pack, full: false })
    .filter((row) => row.score === 0 && !row.step && row.owned)
    .filter((row) => !(cast && cast.stage === stage && cast.slot === row.slot))
    .map((row) => row.slot);
}

// ── WHAT THE LAST ANSWER ADDED ──
// The difference between the record as the turn opened and the record after the
// registrar's pass on the person's answer: what is new, what was corrected, who
// joined the cast or became clear, what the setting gained, which relations the
// person stated, what the story left open or settled. Computed, not asked for:
// the registrar's report already is the delta, and a second call to describe it
// would cost a call and could disagree with what was stored.
//
// Not here: the registrar's own open questions (the interviewer is handed one at a
// time, as an instruction — promptBuilder.js) and the contradictions (internal
// intelligence, in the account under their own rule — eventView.js).
//
// What makes an entity "the same as before": everything the story reads off it —
// its words, whose it is, and for a beat when it happened and toward whom (a
// beat moved in time, or re-aimed, is the registrar setting the story straight,
// and that is news). Each field with the word the delta names the change by.
const FIELDS = {
  beat: [['slot', 'נושא'], ['actor', 'מי'], ['text', 'ניסוח'], ['phase', 'מתי'], ['toward', 'אל מי']],
  stance: [['slot', 'נושא'], ['actor', 'מי'], ['text', 'ניסוח'], ['source', 'של מי'], ['type', 'סוג']],
  emotion: [['slot', 'נושא'], ['actor', 'מי'], ['name', 'ניסוח'], ['intensity', 'עוצמה'], ['source', 'של מי']],
};
const differing = (kind, prev, e) =>
  FIELDS[kind].filter(([field]) => (prev?.[field] ?? '') !== (e?.[field] ?? '')).map(([, label]) => label);

export function recordDelta(before, after, { pack = DEFAULT_PACK } = {}) {
  const was = before?.eventRecord ?? {};
  const now = after?.eventRecord ?? {};
  const changed = [];
  for (const [store, kind] of STORES) {
    for (const e of Object.values(now[store] ?? {})) {
      const prev = was[store]?.[e.id];
      if (!prev) {
        changed.push({ kind, e, change: 'new' });
        continue;
      }
      const fields = differing(kind, prev, e);
      if (fields.length) changed.push({ kind, e, change: 'updated', fields });
    }
  }
  // New things in the order they were told; a correction keeps the place its
  // entity was first told at, so it reads where the thing sits in the story.
  changed.sort((a, b) => (a.e.told ?? 0) - (b.e.told ?? 0));

  const actors = [];
  for (const [id, a] of Object.entries(after?.actorMap ?? {})) {
    if (isSelf(id) || !a) continue;
    const prev = before?.actorMap?.[id];
    if (!prev) actors.push({ id, change: 'new' });
    else if (prev.clear === false && a.clear !== false) actors.push({ id, change: 'cleared' });
  }

  const setting = [];
  const s0 = was.setting ?? {};
  const s1 = now.setting ?? {};
  for (const field of ['place', 'time', 'precedent']) {
    if (has(s1[field]) && s1[field] !== s0[field]) setting.push({ field, value: s1[field] });
  }
  for (const c of s1.conditions ?? []) {
    if (!(s0.conditions ?? []).includes(c)) setting.push({ field: 'condition', value: c });
  }

  // Relations the person stated: an edge that is confirmed now and was not before.
  // Resolved against the record with the barred slots' entities left out, so a
  // relation that touches one has no line, in any prompt.
  const open = (store) => Object.fromEntries(Object.entries(store ?? {}).filter(([, e]) => displayable(e, pack)));
  const shown = { ...now, beats: open(now.beats), stances: open(now.stances), emotions: open(now.emotions) };
  const relations = [];
  for (const [key, e] of Object.entries(after?.edges ?? {})) {
    if (!e?.confirmed || before?.edges?.[key]?.confirmed) continue;
    const line = relationLine(after, shown, after?.actorMap ?? {}, e, pack);
    if (line) relations.push(line);
  }

  const forks = [];
  for (const [id, f] of Object.entries(after?.openForks ?? {})) {
    if (!f || !has(f.question)) continue;
    const prev = before?.openForks?.[id];
    if (!prev && !f.settled) forks.push({ question: f.question, change: 'open' });
    else if (prev && !prev.settled && f.settled) forks.push({ question: f.question, change: 'settled' });
  }

  return { changed, actors, setting, relations, forks };
}

const SETTING_LABEL = { place: 'מקום', time: 'זמן', precedent: 'תקדים', condition: 'ברקע' };

// `recorded: false` — the registrar ran on this answer and its report could not be
// used, so the record, and the account above, do not hold the answer. Said,
// because otherwise an empty delta would read as "nothing new was said"; and
// said without a promise: an answer the registrar could not fit into one report
// is given up, and is never recorded (session.js, `dropped`).
// `caughtUp` — how many EARLIER answers this pass recorded with the last one (an
// earlier pass had failed on them): what is listed is then more than the last
// answer added, and the list says so.
//
// A barred slot's entry — never its text. In the slot's own stage the line names
// the slot, as the picture's row does: that stage's guidelines say what is done
// with it. In any other stage it is one line with a count and no slot: the
// interviewer of stage 4 has no rule for "the wound", and naming it there would
// hand it a label for words it has no business handling (router-guard,
// 22.12.2026). Only what is the person's own is listed at all ("נאמר").
export function renderDelta(before, after, { pack = DEFAULT_PACK, recorded = true, caughtUp = 0 } = {}) {
  const head = '## מה התחדש מאז השאלה הקודמת שלך (hidden from user)';
  if (!recorded) {
    return `${head}\nהתשובה האחרונה לא נרשמה: היא מופיעה בשיחה בלבד, והסיפור שלמעלה בלעדיה.`;
  }
  const delta = recordDelta(before, after, { pack });
  const actorMap = after?.actorMap ?? {};
  const stage = after?.meta?.currentStage;
  const lines = [];
  // Barred entries of another stage, by what happened to them: one that was only
  // corrected is not "new" (router-guard, 22.12.2026).
  const elsewhere = { new: 0, updated: 0 };
  // What changed and has no line: an entry under a barred slot that is not the
  // person's own. The record did gain it, so an otherwise empty list does not say
  // that nothing was added.
  let unlisted = 0;
  for (const item of delta.changed) {
    const what = item.change === 'new' ? 'חדש' : `עודכן (${item.fields.join(', ')})`;
    if (displayable(item.e, pack)) {
      lines.push(`- ${what} · ${item.e.slot}: ${entityLine(item, actorMap)}`);
      continue;
    }
    if (!owned(item)) {
      unlisted += 1;
      continue;
    }
    if (parseSlotRef(pack, item.e.slot ?? '')?.stage === stage) lines.push(`- ${what} · ${item.e.slot}: נאמר, הטקסט לא מוצג כאן`);
    else elsewhere[item.change === 'new' ? 'new' : 'updated'] += 1;
  }
  if (elsewhere.new) lines.push(`- חדש: נאמר (${elsewhere.new}), הטקסט לא מוצג כאן`);
  if (elsewhere.updated) lines.push(`- עודכן: נאמר (${elsewhere.updated}), הטקסט לא מוצג כאן`);
  for (const a of delta.actors) {
    const entry = actorMap[a.id] ?? {};
    const name = has(entry.label) ? entry.label.trim() : a.id;
    const relation = has(entry.relation) ? ` (${entry.relation.trim()})` : '';
    lines.push(a.change === 'new' ? `- דמות חדשה: ${name}${relation}${entry.clear === false ? ' ⚠ לא ברור' : ''}` : `- דמות שהתבהרה: ${name}${relation}`);
  }
  for (const s of delta.setting) lines.push(`- ${SETTING_LABEL[s.field]}: ${s.value}`);
  for (const r of delta.relations) lines.push(`- קשר שנאמר: ${r}`);
  for (const f of delta.forks) lines.push(`- ${f.change === 'open' ? 'נשאר פתוח בסיפור' : 'הוכרע בסיפור'}: ${f.question}`);
  const late = caughtUp > 0 ? 'הרשימה כוללת גם דברים מתשובות קודמות, שנרשמו רק עכשיו.\n' : '';
  if (lines.length) return `${head}\n${late}${lines.join('\n')}`;
  // Nothing of the person's own to list. When the record did change — only by
  // entries that have no line — the sentence says that much and no more.
  return `${head}\n${unlisted ? 'לא נוסף לרשומה דבר משל המרואיין.' : 'לא נוסף דבר לרשומה.'}`;
}
