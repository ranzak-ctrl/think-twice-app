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
//
// Where it lives: `state.intake` = { step, answers, done } — interview content,
// like the transcript: in the tab's memory and the person's encrypted file only,
// never in the browser's storage, a log or the error report (CLAUDE.md, principle
// 6). An interview from before the intake, or one whose pack has none, has
// `intake: null` and goes straight to the chat.

import { preCheck } from '../safety/index.js';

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
// export takes the state through this. What the person said in the chat is not
// touched; only the intake's own answer is withheld.
export const WITHHELD = '—';
export function withoutPrivateAnswers(state, pack) {
  const intake = intakeOf(pack);
  const answers = state?.intake?.answers;
  if (!intake || !answers) return state;
  const hidden = intake.questions.filter((q) => q.private && answers[q.id]).map((q) => q.id);
  if (!hidden.length) return state;
  // What the models wrote goes out without the name too (below). The state holds
  // no words of the person's own: the chat is not in it. A cast entry a model named
  // by the name is the person, and goes out as the person ("אני"), so the drawing
  // built from this file draws the person where the screen did.
  const words = privateWords(state, pack);
  const { intake: _intake, ...rest } = state;
  if (rest.actorMap && typeof rest.actorMap === 'object') {
    rest.actorMap = Object.fromEntries(
      Object.entries(rest.actorMap).map(([id, a]) => [id, a && isPrivateName(a.label, words) ? { ...a, label: 'אני' } : a]),
    );
  }
  const kept = { ...answers };
  for (const id of hidden) kept[id] = { value: null, text: WITHHELD, withheld: true };
  return { ...withoutPrivateWords(rest, words), intake: { ...state.intake, answers: kept } };
}

// ── …AND OUT OF WHAT THE MODELS WROTE (16.12.2026) ──
// Every model is told the name is background and is never written. On the QA link
// one wrote it anyway, as the person's own entry in the cast: the drawing said
// "נועה" where it says "את", and the testers' export carried the name. The code
// decides: a cast entry named by the name is the person (mergeActorMap in
// state.js, and the drawing in storyMap.js), and the testers' export withholds the
// name wherever a model wrote it as a word. The person's own words in the chat are
// not touched.
//
// The words: the private answer as typed, and, for an answer of two or three words
// ("נועה כהן", "קוראים לי נועה"), each of them but the words that only introduce a
// name. Lower-cased, so a name in Latin letters matches however it is written.
const NAME_FILLER = new Set(['אני', 'שמי', 'קוראים', 'לי', 'השם', 'שלי', 'זה', 'זו', 'שם', 'my', 'name', 'is', 'i', 'am', "i'm", 'im', 'me']);
const NAME_EDGE = /^[^A-Za-z0-9א-ת]+|[^A-Za-z0-9א-ת]+$/g;
const nameWord = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().replace(NAME_EDGE, '').toLowerCase();
export function privateWords(state, pack) {
  const intake = intakeOf(pack);
  const answers = state?.intake?.answers;
  if (!intake || !answers) return [];
  const out = new Set();
  for (const q of intake.questions) {
    const a = answers[q.id];
    if (!q.private || !a || a.withheld || typeof a.text !== 'string') continue;
    const whole = nameWord(a.text);
    if (whole.length >= 2) out.add(whole);
    const parts = whole.split(' ');
    if (parts.length < 2 || parts.length > 3) continue;
    for (const part of parts.map(nameWord)) {
      if (part.length >= 2 && !NAME_FILLER.has(part)) out.add(part);
    }
  }
  return [...out];
}

// Whether a name a model wrote (a cast label, an actor id) is the person's own.
export const isPrivateName = (name, words) => words.length > 0 && words.includes(nameWord(name));

// Every string in a value, keys included, with each private word withheld where it
// stands as a word: alone, or behind Hebrew prefix letters ("ולנועה" → "ול—"). A
// maqaf or a geresh ends a word; a letter or a vowel sign does not.
const WORD_CHARS = 'A-Za-z0-9\\u05D0-\\u05EA\\u0591-\\u05BD';
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function withoutPrivateWords(value, words) {
  if (!words?.length) return value;
  const alternatives = [...words].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|');
  const re = new RegExp(`(^|[^${WORD_CHARS}])([ובלמהשכ]{0,3})(${alternatives})(?=$|[^${WORD_CHARS}])`, 'gi');
  const scrub = (s) => s.replace(re, (_, before, prefix) => `${before}${prefix}${WITHHELD}`);
  const walk = (v) => {
    if (typeof v === 'string') return scrub(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [scrub(k), walk(x)]));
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
      failure = { kind: 'network', mode: 'intake', stage: 1, detail: String(err?.message ?? err) };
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
