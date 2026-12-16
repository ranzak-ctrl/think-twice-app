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
  if (!intake || !s || s.done) return null;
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
const MAP_TITLE_MAX = 90;
export function intakeBackground(state, pack) {
  const intake = intakeOf(pack);
  const s = state?.intake;
  if (!intake || !s) return null;
  let title = null;
  const facts = [];
  const self = [];
  for (const q of intake.questions) {
    const a = s.answers?.[q.id];
    if (!a || !q.map) continue;
    const text = String(a.point || a.text || '').trim();
    if (!text) continue;
    if (q.map === 'title') title = text.length > MAP_TITLE_MAX ? `${text.slice(0, MAP_TITLE_MAX).trim()}…` : text;
    else if (q.map === 'fact') facts.push({ label: q.mapLabel ?? q.label, text });
    else if (q.map === 'self') self.push(text);
  }
  return title || facts.length || self.length ? { title, facts, self } : null;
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
    if (full && a.details && a.point && a.point !== a.text) rows.push(`  (מה שכבר סופר כאן, במלואו: ${a.text})`);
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
  const question = intake?.questions[state?.intake?.step ?? -1];
  if (!question || state.intake.done) return { nextState: state, redirect: null, ignored: true };

  // Whatever the person typed is checked before anything else reads it.
  const typed = question.kind === 'text' ? String(input?.value ?? '') : String(input?.other ?? '');
  if (typed) {
    const check = preCheck(typed);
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
