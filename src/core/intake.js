// ── THE INTAKE: A FEW LINES OF BACKGROUND BEFORE THE STORY (Ran, 16.12.2026) ──
//
// "שאלות בפתיחת הראיון — צריך סוכן נוסף שקוראים לו intake — הוא עורך בירור ראשוני
// על פרטי מטא של כל האירוע … הוא לא נכנס לפרטים רק מעביר לרשם כמה נקודות שמהוות
// בסיס להמשך. במידה והמשתמש מתחיל להכנס לפרטים אפשר להסביר שכרגע רוצים את התמונה
// הגדולה ובהמשך נרד לכל הפרטים." The questions, in his order, come one at a time,
// each alone on the screen with its answer under it; there is no chat.
//
// What this module owns, and what it does not:
//   · The questions are the pack's (`pack.intake`): data, in fixed wording, so a
//     shell asks them and the engine checks what comes back. The model never
//     writes a question here.
//   · Every typed answer goes through the safety pre-check first, exactly like a
//     message in the chat (src/safety — never bypassed, never weakened).
//   · A question marked `probe` (the event, when it happened) has its answer read
//     by the intake agent (`prompts.intake`): did the person start telling the
//     story, and what is the one-line point of it? The model reports; the code
//     decides to show the pack's fixed redirect line before the next question.
//     A failed call never stops the intake: the answer is kept as typed.
//   · Nothing here moves the Router. The intake is over before stage 1 starts,
//     its answers are not turns, and no question here counts toward a stage's
//     load guard. What the interviewer and the registrar read of it is a block of
//     background in their prompts (renderIntake), never transcript turns.
//     One answer is read outside the prompts: the form of address tells the
//     check on words that are not handed back whether "את" in a REPLY is the
//     person (session.js, addressedAsShe). The registrar's question is read the
//     same for everyone, so whose turn it is never follows from an answer here
//     (tests/transitions/registrar-neutrality.test.js).
//
// Where it lives: `state.intake` = { step, answers, done } — interview content,
// like the transcript: in the tab's memory and the person's encrypted file only,
// never in the browser's storage, a log or the error report (CLAUDE.md, principle
// 6). An interview from before the intake, or one whose pack has none, has
// `intake: null` and goes straight to the chat.

import { preCheck } from '../safety/index.js';
import { isSelf } from './eventRecord.js';
import { buildCast, SELF_ADDRESS } from './story.js';

export const INTAKE_KINDS = ['text', 'choice'];
export const ADDRESS_FORMS = ['male', 'female', 'neutral'];
// A typed answer is a few words; a story pasted into the event question is kept
// whole for the registrar, up to this.
export const INTAKE_TEXT_MAX = 2000;
const POINT_MAX = 200;

export const intakeOf = (pack) => (pack && pack.intake && Array.isArray(pack.intake.questions) ? pack.intake : null);

export function createIntake(pack) {
  return intakeOf(pack) ? { step: 0, answers: {}, done: false } : null;
}

// A text in the pack is one string, or one per form of address.
export function textFor(value, address = 'neutral') {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return value[address] ?? value.neutral ?? '';
  return '';
}

// How the person is addressed, from the answer to the question that sets it
// (`address: true` on the question, `address` on each option). Until then, and
// for "אחר" or "לא מעוניין/ת לענות", the neutral form.
export function addressOf(state, pack) {
  const intake = intakeOf(pack);
  const q = intake?.questions.find((x) => x.address);
  const answer = q ? state?.intake?.answers?.[q.id] : null;
  const option = answer && q.options?.find((o) => o.id === answer.value);
  return ADDRESS_FORMS.includes(option?.address) ? option.address : 'neutral';
}

// The question to ask now, in the person's form of address — or null when the
// intake is over or the interview has none.
export function pendingIntake(state, pack) {
  const intake = intakeOf(pack);
  const s = state?.intake;
  // After a safety stop nothing more is asked: the stop message and the help line
  // are what the person sees next, never the next background question
  // (router-guard, 16.12.2026 — principle 7).
  if (!intake || !s || s.done || state?.meta?.safetyFlag) return null;
  const q = intake.questions[s.step];
  if (!q) return null;
  const address = addressOf(state, pack);
  return {
    id: q.id,
    kind: q.kind,
    ask: textFor(q.ask, address),
    options: Array.isArray(q.options)
      ? q.options.map((o) => ({ id: o.id, text: textFor(o.text, address), other: o.other === true }))
      : null,
    numeric: q.numeric === true,
    // A private answer (the name) is withheld from every file but the person's own,
    // including the transcript a safety stop puts it in (App.jsx).
    private: q.private === true,
    index: s.step,
    count: intake.questions.length,
  };
}

const clean = (v, max = INTAKE_TEXT_MAX) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// An answer as the shell hands it: { value } — the text typed, or the chosen
// option's id — and, for an option that asks for words ("אחר"), { other }.
// Returns the stored answer, or null when it is not an answer to this question.
export function readAnswer(question, { value, other } = {}) {
  if (!question) return null;
  if (question.kind === 'text') {
    const text = clean(value);
    return text ? { value: text, text } : null;
  }
  const option = (question.options ?? []).find((o) => o.id === value);
  if (!option) return null;
  const words = option.other ? clean(other, 120) : '';
  return { value: option.id, text: words || textFor(option.text, 'neutral'), ...(words ? { other: words } : {}) };
}

export function recordIntakeAnswer(state, pack, question, answer, judged = {}) {
  const intake = intakeOf(pack);
  const s = state.intake;
  const point = clean(judged.point, POINT_MAX);
  const stored = { ...answer, ...(judged.details ? { details: true } : {}), ...(point ? { point } : {}) };
  const step = s.step + 1;
  return {
    ...state,
    intake: { ...s, step, answers: { ...s.answers, [question.id]: stored }, done: step >= intake.questions.length },
  };
}

// ── THE BACKGROUND IN THE DRAWING (Ran, 16.12.2026: "פרטי ה intake כבר מופיעים
// באיור") ──
// Which answers the drawing shows is the pack's: `map` on a question — 'title'
// (the event, as the drawing's heading), 'fact' (a short fact under it, with its
// `mapLabel`), 'self' (beside the person). Null until something is answered, and
// for an interview with no intake.
//
// The person's own words are drawn. Only where an answer went into the story and
// the intake agent shortened it to a line is that line drawn instead — the
// model's wording, so it is marked `provisional` and drawn the way the drawing
// draws what is not confirmed (router-guard, 16.12.2026).
const MAP_TITLE_MAX = 90;
const cut = (t, max) => (t.length > max ? `${t.slice(0, max).trim()}…` : t);
function shownAnswer(a) {
  const own = String(a.text ?? '').trim();
  const point = String(a.point ?? '').trim();
  if (a.details && point && point !== own) return { text: point, provisional: true };
  return { text: own, provisional: false };
}
export function intakeBackground(state, pack) {
  const intake = intakeOf(pack);
  const s = state?.intake;
  if (!intake || !s) return null;
  let title = null;
  let titleProvisional = false;
  const facts = [];
  const self = [];
  for (const q of intake.questions) {
    const a = s.answers?.[q.id];
    if (!a || !q.map || a.withheld) continue;
    const { text, provisional } = shownAnswer(a);
    if (!text) continue;
    if (q.map === 'title') {
      title = cut(text, MAP_TITLE_MAX);
      titleProvisional = provisional;
    } else if (q.map === 'fact') facts.push({ label: q.mapLabel ?? q.label, text: cut(text, MAP_TITLE_MAX), provisional });
    else if (q.map === 'self') self.push(cut(text, 40));
  }
  return title || facts.length || self.length ? { title, titleProvisional, facts, self } : null;
}

// How the person is named in the drawing: the form of address they chose. Until
// they have chosen — a state with no intake (an older file, an interview without
// one), or one whose gender question is not answered yet — the drawing keeps its
// long-standing "אתה", as the interviewer keeps the masculine without a
// background block.
export const SELF_BY_ADDRESS = { male: 'אתה', female: 'את', neutral: 'את/ה' };
export function addressChosen(state, pack) {
  const q = intakeOf(pack)?.questions.find((x) => x.address);
  return Boolean(q && state?.intake?.answers?.[q.id]);
}
export function selfLabelFor(state, pack, fallback = 'אתה') {
  return addressChosen(state, pack) ? SELF_BY_ADDRESS[addressOf(state, pack)] : fallback;
}

// ── THE NAME STAYS IN THE PERSON'S FILE (Ran, 16.12.2026) ──
// "השם הוא כמו כינוי ונמחק בסוף הראיון. נשמר רק בקובץ המוצפן ולא בשום מקום אחר."
// A question marked `private` in the pack (the name) is interview content like
// any other — in the tab's memory, in the person's encrypted file, on the screen
// — and is withheld from every other file the app writes: the testers' readable
// export takes the state through this.
//
// …AND OUT OF WHAT THE MODELS WROTE (16.12.2026). Every model is told the name is
// background and is never written. On the QA link one wrote it anyway, as the
// person's own entry in the cast: the drawing said "נועה" where it says "את", and
// the testers' export would have carried the name. The state keeps what the
// models wrote — it is the tab's memory and the person's own file, and the cast
// is what the Router's gate reads (router-guard, 16.12.2026: relabelling there
// let an unclear namesake vanish into the person). The two projections decide:
// the drawing draws such an entry as the person (storyMap.js), and this export
// sends it out as the person, without the name, wherever a model wrote it — the
// cast, the record, the intake agent's own line. The person's own words in the
// chat are not touched; their typed answers here are, only where private.
export const WITHHELD = '—';
export function withoutPrivateAnswers(state, pack) {
  const intake = intakeOf(pack);
  const answers = state?.intake?.answers;
  if (!intake || !answers) return state;
  const hidden = intake.questions.filter((q) => q.private && answers[q.id]).map((q) => q.id);
  if (!hidden.length) return state;
  const names = selfNames(state, pack);
  const words = exportWords(state, pack);
  const { intake: _intake, ...rest } = state;
  // The person's entries in the cast go out as the person, under "אני", so the
  // drawing built from this file draws the person where the screen did.
  if (rest.actorMap && typeof rest.actorMap === 'object') {
    rest.actorMap = Object.fromEntries(
      Object.entries(rest.actorMap).map(([id, a]) => [id, drawnAsPerson(id, a, names, words) ? { ...a, label: 'אני' } : a]),
    );
  }
  // The answers: the private ones withheld; the others as the person typed them,
  // but the intake agent's line (`point`) is a model's, and goes out without it.
  const kept = {};
  for (const [id, a] of Object.entries(answers)) {
    if (hidden.includes(id)) kept[id] = { value: null, text: WITHHELD, withheld: true };
    else kept[id] = a && typeof a.point === 'string' ? { ...a, point: withoutPrivateWords(a.point, words) } : a;
  }
  return { ...withoutPrivateWords(rest, words), intake: { ...state.intake, answers: kept } };
}

// ── WHAT THE NAME IS ──
// The words are compared lower-cased, without vowel points, in one Unicode form,
// with an apostrophe and a geresh as one and a hyphen and a maqaf as one, so
// "דָּנָה" is "דנה" and "ג׳ון" is "ג'ון". Letters, marks and digits of any script
// make a word (Cyrillic, Arabic, accented Latin).
//
// What an answer to "איך קוראים לך?" holds (router-guard, 16.12.2026, three
// reviews): words that only lead in ("אז", "אה", "היי"; "שלום" only when the
// answer marks it, "שלום, אני דנה" — "שלום לוי" is Shalom), an opening that only
// introduces the name, found among its first words ("קוראים לי", "תקראי לי",
// "שמי", "my name is"; "אני" only first), then the name: every word after the
// opening, "לי" and "טוב" too. More than three such words are a sentence, not a
// name, and an answer that declines ("לא משנה", "מעדיפה לא להגיד") holds none:
// then only the answer as a whole is withheld. A function word is never a name on
// its own, nor a number, and a part across a hyphen counts from three letters.
const POINTS = /[֑-ׇֽֿׁׂׅׄ]/g;
const OPENINGS = ['קוראים לי', 'תקראי לי', 'תקרא לי', 'תקראו לי', 'השם שלי', 'שמי', 'my name is', 'call me', "i'm", 'i am']
  .map((phrase) => phrase.split(' '))
  .sort((a, b) => b.length - a.length);
const FIRST_ONLY = [['אני'], ['im']];
const LEAD_INS = new Set(['אז', 'טוב', 'אה', 'אממ', 'אמממ', 'אוקיי', 'אוקי', 'היי', 'הי', 'כן', 'נו', 'hi', 'hello', 'hey', 'so', 'ok', 'okay', 'well', 'um', 'uh']);
const NOT_A_NAME = new Set([
  'את', 'של', 'על', 'עם', 'זה', 'זו', 'הוא', 'היא', 'אני', 'לא', 'כן', 'גם', 'אבל', 'או', 'אם', 'כי', 'מה', 'מי',
  'איך', 'למה', 'כל', 'יש', 'אין', 'אז', 'עוד', 'רק', 'the', 'and', 'or', 'of', 'a', 'an', 'is', 'my', 'name',
]);
const NEGATIONS = new Set(['לא', 'אין', 'בלי', 'no', "don't", 'dont', 'not', 'rather']);
const NAME_EDGE = /^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu;
const canon = (s) => String(s ?? '').normalize('NFC').replace(POINTS, '').replace(/[׳’`]/g, "'").replace(/־/g, '-');
const nameWord = (s) => canon(s).replace(/\s+/g, ' ').trim().replace(NAME_EDGE, '').toLowerCase();
const isNamePart = (w) => [...w].length >= 2 && !NOT_A_NAME.has(w) && !/^\p{N}+$/u.test(w);
const namey = (w) => Boolean(w) && (w.includes(' ') || isNamePart(w));
function nameOf(text) {
  const whole = nameWord(text);
  const tokens = canon(text).trim().split(/\s+/).map((raw) => ({ raw, w: nameWord(raw) })).filter((t) => t.w);
  const words = tokens.map((t) => t.w);
  const none = { whole, rest: '', parts: [] };
  if (!words.length || words.some((w) => NEGATIONS.has(w))) return none;
  const opensAt = (i, list) => list.find((o) => o.every((w, k) => words[i + k] === w));
  let i = 0;
  const greets = (k) => words[k] === 'שלום' && (/[,.!:;،]$/.test(tokens[k].raw) || Boolean(opensAt(k + 1, [...OPENINGS, ...FIRST_ONLY])));
  while (i < words.length - 1 && (LEAD_INS.has(words[i]) || greets(i))) i++;
  let from = i;
  const first = opensAt(i, [...OPENINGS, ...FIRST_ONLY]);
  if (first) from = i + first.length;
  else {
    for (let k = i + 1; k <= i + 2 && k < words.length; k++) {
      const later = opensAt(k, OPENINGS);
      if (later) {
        from = k + later.length;
        break;
      }
    }
  }
  const name = words.slice(from);
  if (!name.length || name.length > 3) return none;
  const parts = name.flatMap((w) => [w, ...(/-/.test(w) ? w.split(/-+/).map(nameWord).filter((p) => [...p].length >= 3) : [])]);
  return { whole, rest: name.join(' '), parts: [...new Set(parts.filter(isNamePart))] };
}
function privateAnswerTexts(state, pack) {
  const intake = intakeOf(pack);
  const answers = state?.intake?.answers;
  if (!intake || !answers) return [];
  return intake.questions
    .filter((q) => q.private)
    .map((q) => answers[q.id])
    .filter((a) => a && !a.withheld && typeof a.text === 'string')
    .map((a) => a.text);
}

// What the export withholds: the answer as typed, the name it holds, and each
// word of that name. Wide on purpose: a word left in is the name leaving the
// person's file.
export function privateWords(state, pack) {
  const out = new Set();
  for (const text of privateAnswerTexts(state, pack)) {
    const { whole, rest, parts } = nameOf(text);
    for (const w of [whole, rest, ...parts]) if (namey(w)) out.add(w);
  }
  return [...out];
}

// Who is the person in the cast: the answer, the name it holds, and the name's
// first word. Narrow on purpose (router-guard, 16.12.2026): with every word,
// "יוסי לוי" made a commander labelled "לוי" the person.
export function selfNames(state, pack) {
  const out = new Set();
  for (const text of privateAnswerTexts(state, pack)) {
    const { whole, rest, parts } = nameOf(text);
    for (const w of [whole, rest, parts[0]]) if (namey(w)) out.add(w);
  }
  return [...out];
}

// A label without a trailing note in brackets.
const bare = (label) => String(label ?? '').replace(/\s*\([^)]*\)\s*$/, '');

// Everything the testers' export withholds for this state: the private words, and
// the ids under which the cast keeps the person or anyone under the person's name
// — a registrar that keys the person "noa" or "dana1" has written the name in
// Latin letters, in the key and in every beat that names it. Wide like the words:
// an entry marked unclear, or noted in brackets, gives its id up too. Not an id
// that holds nothing but a number and a letter ("p1"), or a generic word for the
// person ("עצמי", "narrator"). Nothing when nothing is private.
const GENERIC_IDS = new Set(['narrator', 'person', 'speaker', 'interviewee', 'protagonist', 'client', 'patient', 'user', 'me', 'self']);
export function exportWords(state, pack) {
  const words = privateWords(state, pack);
  if (!words.length) return [];
  const names = selfNames(state, pack);
  const ids = Object.entries(state?.actorMap ?? {})
    .filter(([id, a]) => !isSelf(id) && (isPersonEntry(id, a, names) || names.includes(nameWord(bare(a?.label))) || names.includes(nameWord(id))))
    .map(([id]) => nameWord(id))
    .filter((w) => {
      const letters = w.replace(/[\p{N}_-]/gu, '');
      return [...letters].length >= 2 && !GENERIC_IDS.has(w) && !readsAsPerson(w);
    });
  return [...new Set([...words, ...ids])];
}

// A label the cast reads as the person ("אני", "המשתמש" — story.js).
const readsAsPerson = (label) => Boolean(label) && buildCast({ x: { label } })[0]?.label === SELF_ADDRESS;

// Whether a name a model wrote (a cast label, an actor id) is the person's own. A
// trailing note in brackets is not part of the name only when it says the person
// ("דנה (המספרת)"); "דנה (הגיסה)" is another Dana.
const PERSON_NOTES = new Set(['המספר', 'המספרת', 'המרואיין', 'המרואיינת', 'עצמה', 'עצמו', 'אני', 'את', 'אתה', 'המשתמש', 'המשתמשת', 'narrator']);
export const isPrivateName = (name, names) => {
  if (!names.length) return false;
  const raw = String(name ?? '');
  const note = raw.match(/\(([^)]*)\)\s*$/);
  return names.includes(nameWord(note && PERSON_NOTES.has(nameWord(note[1])) ? raw.slice(0, note.index) : raw));
};

// Whether a text says one of these words as a word.
export const mentions = (text, words) => typeof text === 'string' && words.length > 0 && withoutPrivateWords(text, words) !== text.normalize('NFC');

// Whether a cast entry is the person: the person's id, a label that reads as the
// person, or — for an entry the model did not mark unclear — the person's name as
// its label or id. An unclear entry under the name is a question the interview
// has not settled; it is not taken for the person (router-guard, 16.12.2026).
export function isPersonEntry(id, entry, names) {
  if (isSelf(id)) return true;
  const label = typeof entry?.label === 'string' ? entry.label.trim() : '';
  if (readsAsPerson(label)) return true;
  if (entry?.clear === false) return false;
  return isPrivateName(label, names) || isPrivateName(id, names);
}

// Whether the drawing names a cast entry as the person, in the form of address:
// a label that reads as the person, or the person's name on an entry not marked
// unclear. The person's own id keeps a label of its own — the parents' registrar
// labels the parent "את/ה" until it knows more — unless that label carries the
// name ("נועה (את)", "אני, נועה"): the person's id is never a namesake.
export function drawnAsPerson(id, entry, names, words = names) {
  const label = typeof entry?.label === 'string' ? entry.label.trim() : '';
  if (readsAsPerson(label)) return true;
  if (isSelf(id)) return mentions(label, words);
  if (entry?.clear === false) return false;
  return isPrivateName(label, names) || isPrivateName(id, names);
}

// Every string in a value, keys included, with each private word withheld where it
// stands as a word. A word of three characters or more is also caught behind
// Hebrew prefix letters ("ולנועה" → "ול—") — which costs some ordinary words when
// a name is also a word's ending ("אלה" takes "שאלה"; the testers' export pays it,
// the name does not leave). A shorter one is not, or "בר" would take "כבר". Vowel
// points, an apostrophe or a geresh, and a hyphen or a maqaf do not hide a name.
// A value that is a word of the code's own vocabulary under a key that holds one
// (a kind, a source, a slot) is left alone: "said" is a kind of question,
// whoever is called Said. Keys that become one after the scrub keep apart;
// nothing is overwritten.
const WORD_CHARS = '\\p{L}\\p{M}\\p{N}';
const POINT_CLASS = '[\\u0591-\\u05BD\\u05BF\\u05C1\\u05C2\\u05C4\\u05C5\\u05C7]*';
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pattern = (w) =>
  [...w]
    .map((ch) => {
      if (/['׳’`]/.test(ch)) return "['׳’`]";
      if (/[-־]/.test(ch)) return '[-־]';
      if (/[א-ת]/.test(ch)) return `${ch}${POINT_CLASS}`;
      return escapeRegExp(ch);
    })
    .join('');
const VOCABULARY_KEYS = new Set(['about', 'kind', 'type', 'scale', 'source', 'pace', 'mode', 'decision', 'reason', 'slot', 'stage', 'status', 'address']);
const CODE_WORD = /^[a-z][a-z0-9_.]*$/;
const compiled = new Map();
function scrubberFor(list) {
  const key = list.join('\u0000');
  if (compiled.has(key)) return compiled.get(key);
  const byLength = [...list].sort((a, b) => [...b].length - [...a].length);
  const long = byLength.filter((w) => [...w].length >= 3).map(pattern);
  const short = byLength.filter((w) => [...w].length < 3).map(pattern);
  const edge = `(^|[^${WORD_CHARS}])`;
  const after = `(?=$|[^${WORD_CHARS}])`;
  const res = [
    long.length ? new RegExp(`${edge}((?:[ובלמהשכ]${POINT_CLASS}){0,3})(${long.join('|')})${after}`, 'giu') : null,
    short.length ? new RegExp(`${edge}()(${short.join('|')})${after}`, 'giu') : null,
  ].filter(Boolean);
  const scrub = (s) => res.reduce((t, re) => t.replace(re, (_, before, prefix) => `${before}${prefix}${WITHHELD}`), s.normalize('NFC'));
  if (compiled.size > 32) compiled.clear();
  compiled.set(key, scrub);
  return scrub;
}
export function withoutPrivateWords(value, words) {
  const list = [...new Set((words ?? []).filter((w) => typeof w === 'string').map(nameWord))].filter((w) => [...w].length >= 2).sort();
  if (!list.length) return value;
  const scrub = scrubberFor(list);
  const walk = (v) => {
    if (typeof v === 'string') return scrub(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const originals = new Set(Object.keys(v));
      const taken = new Set();
      const entries = [];
      for (const [k, x] of Object.entries(v)) {
        let key = scrub(k);
        if (key !== k) {
          for (let n = 2; taken.has(key) || originals.has(key); n++) key = `${scrub(k)}${n}`;
        }
        taken.add(key);
        const vocabulary = VOCABULARY_KEYS.has(k) && typeof x === 'string' && CODE_WORD.test(x);
        entries.push([key, vocabulary ? x : walk(x)]);
      }
      return Object.fromEntries(entries);
    }
    return v;
  };
  return walk(value);
}

// What the intake agent answers: { details, point }. Anything else is read as
// "no details, no point" — the answer stands as typed.
export function parseIntakeJudgement(raw) {
  try {
    const m = String(raw ?? '').match(/\{[\s\S]*\}/);
    const obj = m ? JSON.parse(m[0]) : null;
    if (!obj || typeof obj !== 'object') return { details: false, point: '' };
    return { details: obj.details === true, point: clean(obj.point, POINT_MAX) };
  } catch {
    return { details: false, point: '' };
  }
}

// The background block, for the prompts that read it (promptBuilder.js). `full`
// — the interviewer's turn and the registrar — also gets what the person already
// told in full, when an answer went into the story; the others get the points.
export function renderIntake(state, pack, { full = false } = {}) {
  const intake = intakeOf(pack);
  const s = state?.intake;
  if (!intake || !s) return '';
  const rows = [];
  for (const q of intake.questions) {
    const a = s.answers?.[q.id];
    if (!a) continue;
    rows.push(`- ${q.label}: ${a.point || a.text}`);
    // Whenever the point is shorter than what was said, the interviewer and the
    // registrar get the words themselves too — not only when the agent said
    // `details` (router-guard, 16.12.2026: the model's flag must not decide what
    // of the person's words they see).
    if (full && a.point && a.point !== a.text) rows.push(`  (מה שכבר סופר כאן, במלואו: ${a.text})`);
  }
  if (!rows.length) return '';
  return [`## רקע מהפתיחה (hidden from user)`, `address: ${addressOf(state, pack)}`, ...rows].join('\n');
}

// One answer, end to end: safety first, then the intake agent for a probed
// question, then the record. `deps` is { pack, prompts, complete }, as for a turn.
// Returns { nextState, redirect, usage, failure } — or, on an acute-distress
// mention, the safety stop exactly as runTurn returns it ({ reply, decision }).
export async function answerIntake(state, input, deps, { stopDecision = 'safetyStop', appendLog = (log) => log } = {}) {
  const { pack, prompts, complete } = deps;
  const intake = intakeOf(pack);

  // Whatever the person typed is checked before anything else reads it — every
  // string handed in, whatever the question and whatever the state, so a shell
  // that sends typed words as `value` to a choice question, or after the intake
  // ended, still has them checked (router-guard, 16.12.2026; the safety check
  // runs first, 8.10.2026).
  const typed = [input?.value, input?.other].filter((v) => typeof v === 'string' && v.trim());
  for (const words of typed) {
    const check = preCheck(words);
    if (!check.safe) {
      return {
        nextState: {
          ...state,
          meta: {
            ...state.meta,
            safetyFlag: true,
            decisionLog: appendLog(state.meta.decisionLog, { decision: stopDecision, reason: 'acute_distress', stage: state.meta.currentStage }),
          },
        },
        reply: check.stopMessage,
        decision: stopDecision,
      };
    }
  }

  // After a stop the intake is over; and an answer to a question that is not the
  // one being asked (a shell that names it, `input.id`) is not taken.
  const question = pendingIntake(state, pack) ? intake.questions[state.intake.step] : null;
  if (!question) return { nextState: state, redirect: null, ignored: true };
  if (input?.id !== undefined && input.id !== question.id) return { nextState: state, redirect: null, ignored: true };

  const answer = readAnswer(question, input);
  if (!answer) return { nextState: state, redirect: null, invalid: true };

  let judged = {};
  let usage = null;
  let failure = null;
  if (question.probe && typeof prompts?.intake === 'string' && prompts.intake.trim() && typeof complete === 'function') {
    try {
      const res = await complete({
        stage: 1,
        mode: 'intake',
        systemPrompt: prompts.intake,
        messages: [{ role: 'user', content: intakeDocument(question, answer, state, pack) }],
      });
      usage = res?.usage ?? null;
      // A locked door, not a failed call: nothing is recorded, the answer is not
      // taken, and the shell asks for the password as it does for a turn.
      if (res?.unauthorized) return { nextState: state, redirect: null, unauthorized: true, usage };
      if (res?.ok) judged = parseIntakeJudgement(res.raw);
      else failure = res?.failure ?? { kind: 'intake_failed', mode: 'intake', stage: 1 };
    } catch (err) {
      // A fixed line, as the registrar's (registrar.js): an exception's message can
      // quote the reply it choked on, and the report carries no interview content.
      failure = { kind: 'network', mode: 'intake', stage: 1, detail: 'the intake call threw' };
    }
  }

  const nextState = recordIntakeAnswer(state, pack, question, answer, judged);
  return { nextState, redirect: judged.details ? textFor(intake.redirect, addressOf(nextState, pack)) || null : null, usage, failure };
}

// What the intake agent is handed: the question and the answer, as a document it
// is not a party to (like the registrar's transcript), with the earlier answers
// for context. The tags are structure; what to do is the text's to say.
function intakeDocument(question, answer, state, pack) {
  const earlier = renderIntake(state, pack);
  const inert = (t) => String(t).replace(/<\/?(question|answer|background)>/gi, '');
  return [
    earlier ? `<background>\n${inert(earlier)}\n</background>` : '',
    `<question>${inert(textFor(question.ask, addressOf(state, pack)))}</question>`,
    `<answer>${inert(answer.text)}</answer>`,
  ]
    .filter(Boolean)
    .join('\n');
}
