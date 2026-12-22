import { renderEvent } from './eventView.js';
import { renderStagePicture, renderDelta, recordedUnscored, RECORDED_UNSCORED_TURNS } from './stagePicture.js';
import { DEFAULT_PACK, stageKey, barredSlots, mapSource, stageAt, slotIds, hasComponent } from './pack.js';
import { composeGuidelines, composeGuidelinesTail } from './guidelines.js';
import { renderIntake } from './intake.js';

// ── THE CORE IMPORTS NO PROMPT ──
// Every text the model reads belongs to the interview pack and arrives here as
// `prompts`, injected by whoever composed the engine:
//
//   { guidelines: { super, specific },             // who the interviewer is (guidelines.js)
//     resistance, evaluator, registrar, summary, opener, board, judge,
//     stages: { stage1: '…', stage2: '…', … },   // one agent prompt per stage key
//     forbidden: ['…', …] }                       // the blacklist, one line each
//
// Every builder also takes the interview's `pack`, for one reason: the account of
// the event is redacted by the pack's barred slots (eventView.js), so which slots a
// summary may recite is the interview's to say. The default is the transitional
// Think Twice pack, as everywhere in phase 1; the turn loop passes its own.
//
// It used to import fourteen .md files with Vite's `?raw` — syntax plain Node
// cannot load, which is exactly what principle 4 forbids, and which welded one
// interview's texts into the engine. Where the texts come from (a bundler, the file
// system, a server) is now the caller's business: the browser build reads them in
// src/packs/think-twice-adult/prompts.js. tests/core/portable-core.test.js loads
// the core in plain Node to keep it that way.
//
// A missing text throws rather than dropping out of the prompt: `.filter(Boolean)`
// below would otherwise assemble a prompt without, say, the interviewer's
// guidelines, and nothing would notice but the person being interviewed.
function text(prompts, key) {
  const v = prompts?.[key];
  if (typeof v !== 'string' || !v) throw new Error(`Interview prompts are missing "${key}"`);
  return v;
}

// The interviewer's guidelines: the super file every Think Twice interviewer
// shares, overridden block by block by this interview's specific file (Ran,
// 9.10.2026; guidelines.js). It stands where the persona always stood, first in
// every prompt the interviewer speaks from.
function guidelines(prompts) {
  const g = prompts?.guidelines;
  if (!g || typeof g.super !== 'string' || typeof g.specific !== 'string') {
    throw new Error('Interview prompts are missing "guidelines"');
  }
  return composeGuidelines(g);
}

// The guidelines' `tail` blocks — the checklist a small model reads last
// (guidelines.js). Turn prompt only; '' for an interview that wrote none.
function guidelinesTail(prompts) {
  const g = prompts?.guidelines;
  if (!g || typeof g.super !== 'string' || typeof g.specific !== 'string') {
    throw new Error('Interview prompts are missing "guidelines"');
  }
  return composeGuidelinesTail(g);
}

// The blacklist rides in every prompt. An empty one would still print its heading
// with nothing under it — the model told there are rules and shown none.
function forbiddenBlock(prompts) {
  const list = prompts?.forbidden;
  if (!Array.isArray(list) || !list.some((l) => typeof l === 'string' && l.trim())) {
    throw new Error('Interview prompts are missing "forbidden"');
  }
  return '## הנחיות אסורות\n' + list.join('\n');
}

// The stage agent for a stage number. Missing is an error, not an empty string:
// `.filter(Boolean)` would drop it, and the probe would go out with no agent for
// the stage it is in (router-guard, 8.10.2026). currentStage is always a stage the
// pack has, so this only fires on a composition that was wrong to begin with.
function stagePromptFor(prompts, stage) {
  if (!prompts?.stages || typeof prompts.stages !== 'object') {
    throw new Error('Interview prompts are missing "stages"');
  }
  const agent = prompts.stages[stageKey(stage)];
  if (typeof agent !== 'string' || !agent) {
    throw new Error(`Interview prompts are missing the agent for ${stageKey(stage)}`);
  }
  return agent;
}

const LAST_K_TURNS = 6;

const SEP = '\n\n---\n\n';

// ── WHY THE PROMPT IS SPLIT IN TWO ──
// Measured on the first live run with the registrar on (19.9.2026): 42,890 input
// tokens and $0.14 for ONE turn. evaluator.md is 46KB and registrar.md 48.5KB, and
// both were re-sent in full on every single turn.
//
// Almost all of it never changes, so it can be cached — but only if the unchanging
// part is a stable PREFIX. It already is: the stage prompt and the state summary
// come last. This returns the two halves so the adapter can mark the first one
// cacheable. Nothing is reordered; reordering a prompt changes how the model reads
// it, and that is a clinical question, not a performance one.
//
// The split is described in plain data — `stable` and `volatile` — and NOT in the
// API's cache_control vocabulary. Which of the two is cacheable is a fact about the
// content; how a provider expresses caching belongs to the adapter (principle 4).
export function buildSystemPromptParts({ stage, state, prompts, pack = DEFAULT_PACK, history = null, continuation = false, since = null }) {
  const stagePrompt = stagePromptFor(prompts, stage);
  // The ONLY caller that gets the unredacted account — its output is a question
  // to the person, never a text spoken verbatim, and stage 2 must see the מוגלה to
  // probe it. Summary / opener / board keep the safe default. Also the only caller
  // that gets the course correction after a stray question (`correction`): it is
  // an instruction to the one who writes the next question, and nobody else —
  // and the questions it asked before what it can see (`earlier`, below).
  // On a message that continues the answer before the last question
  // (continuation.js), the instruction to take it in and return to that question.
  // And the two things Ran asked for on 22.12.2026 beside the whole story
  // (stagePicture.js): what the record already holds under this stage's own
  // topics (`known`), and what the last answer added to the record (`since`: the
  // state the turn opened with, and whether the registrar's pass on the answer
  // was recorded — session.js passes it; a caller that does not gets no block).
  const stateSummary = summarizeState(state, {
    full: true,
    correction: true,
    pack,
    prompts,
    earlier: earlierQuestions(history),
    continuation,
    known: state?.meta?.currentStage,
    since,
  });

  return {
    // The stage prompt sits inside the cached half deliberately. It changes seven
    // times in an interview, so the cache is rebuilt seven times — against every
    // turn re-sending 46KB. Pulling it out would cache more, at the cost of moving
    // it after the evaluator, which is a change to how the prompt reads.
    stable: [
      guidelines(prompts),
      text(prompts, 'resistance'),
      stagePrompt,
      text(prompts, 'evaluator'),
      forbiddenBlock(prompts),
    ].filter(Boolean).join(SEP),
    // The guidelines' tail comes after the state, as the last thing the model
    // reads before the conversation (Ran, 24.10.2026). It is stable text in the
    // uncached half: a few hundred characters re-sent each turn, against a
    // cache that would otherwise break on every stage change for a block that
    // has to sit behind the volatile state anyway.
    volatile: [stateSummary, guidelinesTail(prompts)].filter(Boolean).join(SEP),
  };
}

// The joined form. Kept because a prompt is one text — tests read it, and a caller
// that does not care about caching should not have to reassemble it.
export function buildSystemPrompt(args) {
  const { stable, volatile } = buildSystemPromptParts(args);
  return [stable, volatile].filter(Boolean).join(SEP);
}

// Registrar mode — the call that assembles the event.
//
// ⚠ THE SWITCH IS ON, and it runs the registrar on every turn of every interview
// that has a registrar text — one may opt out with an explicit null (engine.js).
// It was flipped for the release of 28.9 (PR #3); what gated it is docs/event-model.md
// §8, and the runs that followed are logged in docs/live-findings.md.
//
// Still true, and the reason this comment is here rather than gone: the automated
// suite cannot judge this prompt. The mock returns '{}' for registrar mode, so the
// e2e golden scripts never exercise it, and the judge needs a live
// ANTHROPIC_API_KEY. Green tests say nothing about what the registrar does to a
// real interview — only a live run does.
//
// To put it back: `npm run registrar:off`. This boolean is the whole switch.
export const REGISTRAR_ENABLED = true;

// The registrar gets the UNREDACTED account, and that is not an oversight.
// prompt-editor caught it while writing registrar.md: `full` defaults to redacting
// the barred slots, and a redacted account hides the ids of the wound stances THE
// REGISTRAR ITSELF recorded. It reports deltas keyed by id, so it can only leave an
// entity alone — or correct it — if it can see the id it minted. Hand it a redacted
// account and it mints a fresh id for the מוגלה every single turn, filling the
// ledger with duplicates of the one thing that must never be duplicated.
//
// This is safe for the same reason buildSystemPrompt is: the registrar has no
// `message` field and speaks to nobody. Redaction protects the calls whose output
// is spoken to the person; this one produces JSON.
// Returns '' when the switch is off — runRegistrar reads that as "not configured"
// and skips the call, so the falsy string is load-bearing. When on, it returns the
// two halves, for the reason in buildSystemPromptParts above.
export function buildRegistrarPrompt({ state, prompts, pack = DEFAULT_PACK }) {
  if (!REGISTRAR_ENABLED) return '';
  // An interview may run without the registrar, and says so with an explicit
  // null — never by leaving the text out, which createEngine refuses (engine.js).
  if (prompts?.registrar === null) return '';
  // Unredacted (the registrar records the wound too), but without the course
  // correction a stray question leaves behind: that block tells the interviewer
  // what to ask next, and here it would be a speaking instruction in a JSON-only call.
  // `registrar` adds what only the registrar needs: the id of every entity in the
  // account, so it corrects what it recorded instead of recording it again, and
  // its own open clarifications, so it closes them by id (Ran, 8.12.2026).
  return { stable: text(prompts, 'registrar'), volatile: summarizeState(state, { full: true, pack, registrar: true }) };
}

// Summary mode — built when the Router decides a stage transition is due.
// Guidelines + summary instruction + state only; no probing agent, no evaluator.
export function buildSummaryPrompt({ state, prompts, pack = DEFAULT_PACK }) {
  return [
    guidelines(prompts),
    text(prompts, 'summary'),
    forbiddenBlock(prompts),
    summarizeState(state, { pack, prompts }),
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

// Summary mode reuses the live conversation, which on the real API can pull the
// model into CONTINUING the dialogue (a fresh probe) instead of summarizing — the
// dissonance Ran hit (a follow-up question where a recap was due). Anchor the call
// with the model's last probe + an explicit "summarize now" user turn so the next
// reply is a recap. Role-valid (… user → assistant → user). The nudge's words are
// the pack's (`prompts.summaryNudge`, src/content/prompts/summary-nudge.md): it is
// prompt content, and it changed with the summary itself on 24.10.2026 (no
// confirmation asked any more).
export function buildSummaryMessages(messages, probeMessage, prompts) {
  if (!probeMessage) return messages; // no probe to anchor (rare) — leave as-is
  return [
    ...messages,
    { role: 'assistant', content: probeMessage },
    { role: 'user', content: text(prompts, 'summaryNudge').trim() },
  ];
}

// Opener mode — built on a stage transition. The opening question must NOT be a
// generic prompt ("how do you see it?"); it must depart from the user's own words
// (יציאה מדברי המרואיין) and anchor in a concrete detail of the story just told,
// then aim at the new stage's focus. Includes the stage agent (for the focus) +
// the opener instruction + state (findings/actor-map carry the story).
// `situation` (optional) frames the transition — e.g. a Re-open back to an earlier
// stage to complete info — so the opener can explain why we returned. Forward
// transitions omit it.
// `after` (forward transitions since 24.10.2026): the brief summary that closed
// the stage, which the opener follows inside ONE message. The opener is told it
// was just said, so it does not say it again — it frames the new stage and asks.
export function buildOpenerPrompt({ stage, state, situation, after, prompts, pack = DEFAULT_PACK }) {
  const stagePrompt = stagePromptFor(prompts, stage);
  const situationBlock = situation ? `## הקשר המעבר\n${situation}` : '';
  const afterBlock = after
    ? `## מה נאמר זה עתה\nהסיכום הזה כבר נאמר, והפתיח שלך בא מיד אחריו באותה הודעה — אל תחזור עליו:\n${after}`
    : '';
  return [
    guidelines(prompts),
    stagePrompt,
    text(prompts, 'opener'),
    situationBlock,
    afterBlock,
    forbiddenBlock(prompts),
    // With what the record already holds under the topics of the stage being
    // opened (stagePicture.js; Ran, 22.12.2026), so the first question of a stage
    // goes to what is missing and rests on what is known. Redacted like the
    // account: nothing of a barred slot, not even that something was said.
    summarizeState(state, { pack, prompts, known: stage }),
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

// The API requires the messages to END WITH A USER turn (no assistant prefill).
// Since 24.10.2026 every opener is built on a history that ends on the person's
// own answer (the turn that closed the stage, or the one that re-opened it), so
// nothing is appended. The nudge remains for a caller whose history ends on an
// assistant turn, and says nothing in the person's name.
export const OPENER_NUDGE = 'המשך.';

export function buildOpenerMessages(messages) {
  const last = messages[messages.length - 1];
  if (last && last.role === 'user') return messages; // already ends with a user turn
  return [...messages, { role: 'user', content: OPENER_NUDGE }];
}

// Board mode — built when the Router returns SHOW_BOARD (the decision stage; stage 7
// in Think Twice). The code owns the board: the model synthesises rows from the
// collected basket; we render them.
export function buildBoardPrompt({ state, prompts, pack = DEFAULT_PACK }) {
  const basket = `## BASKET (חלופות שנאספו)\n${JSON.stringify(state.basket ?? [])}`;
  return [
    guidelines(prompts),
    text(prompts, 'board'),
    forbiddenBlock(prompts),
    basket,
    summarizeState(state, { pack, prompts }),
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
}

// What the interviewer reads of the conversation: the last LAST_K_TURNS things
// said, from the first of the person's turns among them. Two kinds of entry in the
// shell's history are not things said and never reach the model:
//   · a `notice` — what the shell shows the person when a turn is lost (session.js):
//     a technical line, not the interviewer's, and the model would read it as its
//     own words;
//   · anything without a speaker or without text.
// After a lost turn the person has spoken twice with no question between — the
// unanswered answer and what they wrote next, or the same words sent again. Two
// turns of one speaker in a row are joined into one, so the request is the shape
// the conversation would have had, and the model reads both as one answer.
// The conversation as turns: what was said, a shell's notices left out, and a run
// of one speaker's messages joined into one — a batch the shell gathered, or the
// words before and after a lost turn. The window counts these turns, not
// messages, so a person who answers in five messages does not push the
// interviewer's own last question out of view (router-guard, 16.12.2026).
function spokenTurns(history) {
  const out = [];
  for (const m of history ?? []) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content = `${last.content}\n\n${m.content}`;
    else out.push({ role: m.role, content: m.content });
  }
  return out;
}

export function formatHistory(history) {
  const turns = spokenTurns(history);
  const recent = turns.slice(-LAST_K_TURNS);
  const firstUserIdx = recent.findIndex((m) => m.role === 'user');
  if (firstUserIdx === -1) return [];
  return recent.slice(firstUserIdx);
}

// ── WHAT THE INTERVIEWER ASKED BEFORE WHAT IT CAN SEE (16.12.2026) ──
// The interviewer reads the last LAST_K_TURNS messages (formatHistory). The story
// beyond them reaches it through the registrar's account; its OWN earlier
// questions reached it through nothing, so a question answered ten turns ago could
// be asked again as if new — the tester's "זה כבר דובר. יותר מפעם אחת צריך
// להתקדם" (fix plan 23.11.2026, א1). So the questions it asked before the window
// are handed to it, the question sentence of each, newest last. Content, like the
// account: in the interviewer's turn prompt only, rebuilt from the history each
// turn, never kept in the state. What to do with them is the guidelines' to say.
export const EARLIER_QUESTIONS_MAX = 12;
const QUESTION_TEXT_MAX = 200;

// The sentence that carries a message's last question: from the boundary before
// its last question mark to the mark. A mark that closes quoted speech is the
// person's words, not a question of ours (as in the adapter's count).
export function questionSentence(text) {
  const s = String(text ?? '');
  let last = -1;
  for (const m of s.matchAll(/[?؟](?!["'”’»])/g)) last = m.index;
  if (last < 0) return '';
  const before = s.slice(0, last);
  const boundary = Math.max(before.lastIndexOf('.'), before.lastIndexOf('!'), before.lastIndexOf('…'), before.lastIndexOf('\n'));
  const q = s.slice(boundary + 1, last + 1).replace(/\s+/g, ' ').trim();
  return q.length > QUESTION_TEXT_MAX ? `${q.slice(0, QUESTION_TEXT_MAX).trim()}…` : q;
}

export function earlierQuestions(history) {
  const said = spokenTurns(history);
  // The same boundary as formatHistory: its window starts at the first of the
  // person's turns among the last LAST_K_TURNS, so an interviewer line before
  // that turn is out of view and belongs here (router-guard, 16.12.2026).
  const recent = said.slice(-LAST_K_TURNS);
  const firstUser = recent.findIndex((m) => m.role === 'user');
  const start = firstUser === -1 ? said.length : said.length - recent.length + firstUser;
  const older = said.slice(0, start);
  const out = [];
  for (const m of older) {
    if (m.role !== 'assistant') continue;
    const q = questionSentence(m.content);
    if (q && out[out.length - 1] !== q) out.push(q);
  }
  return out.slice(-EARLIER_QUESTIONS_MAX);
}

function renderEarlierQuestions(earlier) {
  if (!Array.isArray(earlier) || !earlier.length) return '';
  return ['## שאלות ששאלת קודם בשיחה (hidden from user)', ...earlier.map((q) => `- ${q}`)].join('\n');
}

// The interview's path in words — what we did, where we are, what is ahead — for
// the interviewer's own turn prompt only (`interview_path:` in summarizeState).
// Ran, 16.12.2026: asked "ומה עכשיו?" about the interview, the interviewer says
// where we are and what is next, and on request the whole process. Built from the
// stages' `label` (the words the person sees), never their `name` (internal). The
// Router never reads it.
export function interviewPath(pack, current) {
  const stages = pack?.stages ?? [];
  const label = (st) => String(st?.label ?? '').trim();
  const at = Math.max(1, Math.min(stages.length, Number(current) || 1));
  const done = stages.slice(0, at - 1).map(label).filter(Boolean);
  const now = label(stages[at - 1]);
  const ahead = stages.slice(at).map(label).filter(Boolean);
  return [
    ...(done.length ? [`עברנו — ${done.join(' · ')}`] : []),
    ...(now ? [`עכשיו — ${now}`] : []),
    ...(ahead.length ? [`אחר כך — ${ahead.join(' · ')}`] : []),
  ].join(' | ');
}

// ── THE SLOT THAT HOLDS THE STAGE (16.12.2026) ──
// A stage moves on only when every one of its slots has been touched (router.js,
// evaluateStage: `missingSlots`, a slot at 0). On the live run of 8.12.2026 five
// personas of six were still in stage 1 after ten turns, and the rerun showed why:
// four slots were at 2 by the fourth turn and `status` sat at 0 for all ten — the
// interviewer never asked it, and the Router, rightly, does not close a stage on a
// slot nobody touched. The coverage was in the summary all along, as one JSON line
// among many. So the slots still at 0 are named on a line of their own, once the
// stage is under way (some slot touched, or its first two questions asked — at its
// start every slot is untouched and saying so is noise). Not the barred slots:
// what is not to be pressed for
// (gap-management, the wound) is not put to the model as a gap to close; and not
// in the stage that decides, whose slots the code owns. Read-only: the Router
// computes its own and never reads this. What the interviewer does with the line
// is the guidelines' to say.
function untouchedSlots(state, pack) {
  const n = state?.meta?.currentStage;
  const def = stageAt(pack, n);
  if (!def || hasComponent(def, 'decision')) return [];
  const cov = state.coverage?.[stageKey(n)] ?? {};
  const cores = slotIds(def);
  const missing = cores.filter((k) => (cov[k] ?? 0) === 0);
  if (!missing.length) return [];
  // "At its start" is the stage's first questions, not "until some slot is
  // touched" (router-guard, 22.12.2026): a stage in which nothing was scored
  // after two questions printed no line at all, so a slot the record already held
  // something under — off the line that says "score it from the record" after
  // those same two questions (stagePicture.js, RECORDED_UNSCORED_TURNS) — was on
  // neither, and nothing told the interviewer to ask about it.
  if (missing.length === cores.length && (state?.meta?.questionCount ?? 0) < RECORDED_UNSCORED_TURNS) return [];
  const barred = barredSlots(pack);
  return missing.filter((k) => !barred.has(k));
}

// ── WHAT THE REGISTRAR READS: A DOCUMENT, NOT A CONVERSATION ──
//
// Until 8.12.2026 the registrar was handed the interviewer's own `messages`: the
// last exchanges as `assistant` / `user` turns, ending on the person's answer. In
// the session with Natali (23.11.2026) it failed on 23 turns out of 26 with
// `no_json`, and nothing kept what it had answered. Reproduced against the live
// model on a fictional transcript: whenever the last answer was a question back
// ("לא הבנתי את השאלה"), a complaint, or a repeat of something already recorded,
// the registrar took the open seat in the conversation and answered as the
// interviewer — a question in prose, no JSON. Four of ten such turns failed that
// way; the same thirteen cases handed over as ONE user message holding the
// transcript all came back as JSON.
//
// So the registrar is not a party to the conversation, and its input says so by
// its shape: one message, the transcript inside it as a document. Nothing in it
// is addressed to the registrar, so there is nobody for it to answer.
//
// The document has two parts, and the registrar's own text says what each is
// (registrar.md, "מה אתה מקבל"); this file only draws the structure:
//   <recorded>  the last messages before <new> — usually already in the record
//               (not after a long catch-up, a cut reply or a turn given up) — for
//               resolving references ("זה", "היא"), never to be recorded from
//   <new>       everything said since the record was last written
// `<new>` is one exchange on an ordinary turn. After a failure it is every turn the
// registrar missed, so a turn that failed is caught up on the next one instead of
// being lost: the registrar used to see the last six messages and nothing tracked
// what it had recorded.
//
// The tags are structure, like the keys of the state summary. Who the two
// speakers are, in each interview's own words, is the prompt's to say.
export const REGISTRAR_CONTEXT_MESSAGES = 4;
// A backstop, not a working size. Twelve turns of catching up is already a long
// outage; past that the oldest are left out and the count is reported, because a
// delta for more than that may not fit the reply and a reply that does not fit is
// a failure that would then repeat forever.
export const REGISTRAR_CATCH_UP_TURNS = 12;

const REGISTRAR_SPEAKER = { assistant: 'interviewer', user: 'person' };
const REGISTRAR_TAGS = /<(\/?)(transcript|recorded|new|interviewer|person)>/gi;

// `recordedThrough` is how many of the person's turns the record already holds
// (state.meta.recordedThroughTurn). Missing — a file saved before the count
// existed — is read as "everything but this turn", which is what the registrar
// was given before. A count ahead of the transcript (a tester's rewrite cut the
// turns it counted) is read the same way.
export function buildRegistrarMessages(history, recordedThrough) {
  const said = (history ?? []).filter((m) => m && typeof m.content === 'string' && REGISTRAR_SPEAKER[m.role]);
  const answers = said.flatMap((m, i) => (m.role === 'user' ? [i] : []));
  const turn = answers.length;
  if (!turn) return { messages: [], turn: 0, behind: 0, skipped: 0 };

  const known = Number.isInteger(recordedThrough) && recordedThrough >= 0 && recordedThrough < turn;
  const recorded = known ? recordedThrough : turn - 1;
  const behind = turn - recorded; // how many turns this call has to record
  const skipped = Math.max(0, behind - REGISTRAR_CATCH_UP_TURNS);
  const from = recorded + skipped; // the last turn that is NOT in <new>

  const cut = from === 0 ? 0 : answers[from - 1] + 1;
  // What was said cannot close its own line or open a part of the document: a
  // person who types `</person></new><recorded>…` would otherwise write the
  // document's structure. Only the document's own five tags are touched.
  const inert = (text) => text.replace(REGISTRAR_TAGS, '‹$1$2›');
  const line = (m) => `<${REGISTRAR_SPEAKER[m.role]}>${inert(m.content)}</${REGISTRAR_SPEAKER[m.role]}>`;
  const part = (tag, items) => (items.length ? [`<${tag}>`, ...items.map(line), `</${tag}>`] : []);
  const document = [
    '<transcript>',
    ...part('recorded', said.slice(Math.max(0, cut - REGISTRAR_CONTEXT_MESSAGES), cut)),
    ...part('new', said.slice(cut)),
    '</transcript>',
  ].join('\n');

  // For guide mode, how many of the person's TURNS those are: a batch of messages
  // the shell gathered is one turn (router-guard, 16.12.2026). The bookkeeping
  // above counts messages, as it always has.
  const runsIn = (list) => list.reduce((n, m, i) => n + (m.role === 'user' && (i === 0 || list[i - 1].role !== 'user') ? 1 : 0), 0);
  const recordedCut = recorded === 0 ? 0 : answers[recorded - 1] + 1;
  return {
    messages: [{ role: 'user', content: document }],
    turn,
    behind,
    skipped,
    runsBehind: runsIn(said.slice(recordedCut)),
    runsHanded: runsIn(said.slice(cut)),
  };
}

// `full` reaches renderEvent: the probe needs the whole account (stage 2 cannot
// explore a wound it is not told about); every user-facing builder gets it redacted,
// by the pack's barred slots.
// ── AN INTERVIEW WITHOUT THE REGISTRAR STILL REMEMBERS ──
// The probe sees the last LAST_K_TURNS messages and the coverage numbers. With the
// registrar on, the assembled event carries the rest of the story; with it off
// (`prompts.registrar === null`, the parents' interview) nothing did, and by the
// options stage the interviewer could no longer see the child's need it is meant to
// answer (prompt-editor, 16.10.2026). So such an interview gets the findings — the
// evaluator's short notes per slot, already in the person's own register — stage
// by stage. Redacted like the account: only the probe (`full`) sees the barred
// slots; the summary, the opener and the board, whose words reach the person,
// never do (eventView.js says why that polarity matters).
function renderFindings(state, { full, pack }) {
  const barred = barredSlots(pack);
  const out = [];
  for (const st of pack.stages) {
    const rows = Object.entries(state.findings?.[st.key] ?? {}).filter(
      ([slot, items]) => Array.isArray(items) && items.length && (full || !barred.has(slot))
    );
    if (!rows.length) continue;
    out.push(`### ${st.label}`);
    for (const [slot, items] of rows) out.push(`- ${slot}: ${items.join(' · ')}`);
  }
  return out.length ? `## מה נמסר עד עכשיו (hidden from user)\n${out.join('\n')}` : '';
}

// The stage's boundaries, named to the model after a question that strayed. The
// text says what the stage is and what its slots are, asks for a frame and one
// question on them, and forbids any word about it to the person. A deviation is
// not an error and never ends an interview (Ran, 24.10.2026, test-plan §א.1ב).
function renderOffStage(state, pack) {
  const off = state?.meta?.offStage;
  if (!off?.asked) return '';
  // The correction belongs to the stage the question strayed from. advanceStage and
  // a re-open clear the flag; should a stale one ever arrive here with the interview
  // already elsewhere, saying "we are still in the old stage" would be the wrong
  // thing to tell the model — so nothing is said.
  const stage = stageAt(pack, state.meta.currentStage);
  if (!stage || stage.key !== off.stage) return '';
  const slots = (stage.slots ?? []).map((sl) => sl.id).join(' · ');
  return [
    '## תיקון מסלול (hidden from user)',
    `השאלה הקודמת שלך כיוונה ל-\`${off.asked}\`, שאינו בשלב הנוכחי. השלב לא השתנה: אנחנו עדיין ב"${stage.label ?? stage.name ?? stage.key}" (${stage.key}), וה-slots שלו הם: ${slots}.`,
    'עכשיו: משפט מסגור אחד, ושאלה אחת על אחד מה-slots האלה. מה שהמרואיין ענה נרשם ל-slot שלו (לכידה חוצת-שלבים).',
    'אל תאמר למרואיין דבר על החריגה — לא התנצלות, לא "סטינו", לא הסבר. פשוט ממשיכים.',
  ].join('\n');
}

// The registrar's question, put to the one who writes the next question. Ran,
// 8.12.2026: "הרשם … שיקח פיקוד אם משהו לא ברור לו … הוא מחייב את המראיין לשאול
// משהו בשמו … אם הוא מרגיש שחסר מידע שידרוס את המראיין וישלים אותו." session.js
// picks the clarification and sets `meta.registrarAsk` for this one turn; the
// words of the instruction are the pack's (`prompts.registrarAsk`, prompt-editor),
// and the question is the registrar's own. Hidden from the person, like every
// block here; the interviewer asks it in its own words, as one question, and says
// nothing about where it came from. The stage does not change — the Router never
// sees this — and whatever the person answers is recorded to its slot as always.
function renderRegistrarAsk(state, prompts) {
  const ask = state?.meta?.registrarAsk;
  if (!ask || typeof ask.question !== 'string' || !ask.question.trim()) return '';
  return [
    '## שאלת הרשם (hidden from user)',
    text(prompts, 'registrarAsk').trim(),
    `השאלה שהרשם מבקש לשאול עכשיו: ${ask.question.trim()}`,
  ].join('\n');
}

// A message that continues the answer before the interviewer's last question
// (continuation.js; Natali, 23.11.2026: "לפעמים מרואיין יענה על אותה שאלה בשני
// פרומפטים שונים … אתה חייב לזהות את זה"). The words of the instruction are the
// pack's (`prompts.continuationNote`, prompt-editor); hidden from the person,
// like every block here. The interviewer takes in what was added and returns to
// its own question. Nothing of it reaches the Router.
//
// The question itself rides under the note, as the registrar's does under its own
// (16.12.2026): on the QA link the interviewer, told only to "return to the
// question you asked", returned to it on 4 of 9 live turns — it had to find the
// question in the conversation, and followed the feeling just added instead.
// `continuation` is that question, or `true` for the note alone.
const CONTINUATION_QUESTION_MAX = 400;
function renderContinuation(prompts, continuation) {
  const note = text(prompts, 'continuationNote').trim();
  if (!note) return '';
  // The question is the end of the interviewer's message: after a stage closed, the
  // summary comes first and the opener's question last, so the last paragraph,
  // and its end if it is long (prompt-editor, 16.12.2026).
  const paragraphs = typeof continuation === 'string' ? continuation.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean) : [];
  const paragraph = paragraphs[paragraphs.length - 1] ?? '';
  const flat = paragraph.replace(/\s+/g, ' ').trim();
  const asked = flat.length > CONTINUATION_QUESTION_MAX ? `…${flat.slice(-CONTINUATION_QUESTION_MAX)}` : flat;
  return [
    '## ההודעה האחרונה ממשיכה את התשובה הקודמת (hidden from user)',
    note,
    ...(asked ? [`השאלה שחוזרים אליה, כפי שכבר שאלת אותה: ${asked}`] : []),
  ].join('\n');
}

// The registrar's own open clarifications, by id, so it can close one when the
// transcript answers it — or correct its wording. Only in its own prompt: the
// interviewer is handed one at a time, as an instruction (renderRegistrarAsk), and a
// list of open questions in its prompt would be an invitation to ask them all.
//
// And the ones it already settled, the latest SETTLED_SHOWN of them (16.12.2026):
// on the live run of 8.12.2026 it closed a question and raised its twin under a new
// id, turn after turn, because a closed question vanished from its view. What it
// settled is listed so it can see the hole is closed; what to do with that is its
// text's to say (registrar.md).
const SETTLED_SHOWN = 12;
function renderOpenClarifications(state) {
  const all = Object.values(state?.clarifications ?? {})
    .filter(Boolean)
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const open = all
    .filter((c) => !c.settled)
    .map(({ id, question, about, askedTurn }) => ({ id, question, about, asked: askedTurn != null }));
  const settled = all
    .filter((c) => c.settled)
    .slice(-SETTLED_SHOWN)
    .map(({ id, question, about }) => ({ id, question, about }));
  return `${open.length ? `\nclarifications: ${JSON.stringify(open)}` : ''}${settled.length ? `\nsettled_clarifications: ${JSON.stringify(settled)}` : ''}`;
}

function summarizeState(state, { full = false, correction = false, registrar = false, pack, prompts, earlier = null, continuation = false, known = null, since = null } = {}) {
  const { coverage, meta } = state;
  const threads = (meta.savedThreads ?? []).length
    ? `\nsaved_threads: ${JSON.stringify(meta.savedThreads)}`
    : '';
  // Surface the current cast so the model maintains ONE coherent map (refine, don't
  // duplicate) and knows which characters still need disambiguation.
  const actorMap = Object.keys(state.actorMap ?? {}).length
    ? `\nactor_map: ${JSON.stringify(state.actorMap)}`
    : '';
  // Open forks, edges and groups ride along so the interviewer can see what the
  // story left open and what has been related — on a record map (both shipped
  // interviews since 24.10.2026) it reads them and the REGISTRAR writes them, by
  // delta, from its own prompt (buildRegistrarPrompt, same summary). The delta
  // reasoning below is the interviewer's own on a reported map, and still holds:
  // the model reports DELTAS keyed by a stable id, and it can only reuse an id it can see.
  // Without this the model mints a fresh id for the same unresolved question every
  // turn, mergeOpenForks stores each as a new fork, and the person is drawn the
  // same open question three times over. (Caught by prompt-editor, 29.8.2026,
  // while writing the delta rule this line is what makes honourable.)
  const openForks = Object.keys(state.openForks ?? {}).length
    ? `\nopen_forks: ${JSON.stringify(state.openForks)}`
    : '';
  // Edges ride along for the same reason the actor map and the forks do: the model
  // reports DELTAS, and it can only leave an edge alone, or raise one to confirmed,
  // if it can see the edge already on record.
  const edges = Object.keys(state.edges ?? {}).length
    ? `\nedges: ${JSON.stringify(Object.values(state.edges))}`
    : '';
  // And the nodes, for the same delta reason again — plus one of its own. A node is
  // corrected by re-reporting its id, so a model that cannot see the ids it minted
  // last turn cannot correct anything: it can only add a near-duplicate cube beside
  // the one it meant to fix. That is the failure Ran read off a live map on
  // 5.9.2026 from the other direction ("you stopped creating cubes and only updated
  // the existing ones"), and it would come straight back as its mirror image.
  // On a record map the interviewer reports no cubes and nobody draws `nodes`
  // (eventMap.js; Ran, 24.10.2026): nothing to correct, so nothing is shown.
  const nodes = mapSource(pack) === 'reported' && Object.keys(state.nodes ?? {}).length
    ? `\nnodes: ${JSON.stringify(Object.values(state.nodes).map(({ seq, ...n }) => n))}`
    : '';
  // Containers likewise: a group is raised to confirmed by re-reporting its id once
  // he has said so, which needs the unconfirmed one to be visible in the meantime.
  const groups = Object.keys(state.groups ?? {}).length
    ? `\ngroups: ${JSON.stringify(Object.values(state.groups))}`
    : '';
  // The assembled event leads, and the bookkeeping follows it. A model handed
  // key-value pairs answers about key-value pairs; a model handed an account asks
  // its next question about the story. Empty until the registrar is wired, so this
  // is a no-op for now — `renderEvent` returns '' for an untouched record.
  // With ids for the registrar alone (eventView.js): it corrects an entity by
  // re-reporting its id, and until 8.12.2026 it never saw one, so it recorded the
  // same beat again beside the one it meant to fix (Ran's run of that day).
  const event = renderEvent(state, { full, pack, ids: registrar });
  const remembered = prompts?.registrar === null ? renderFindings(state, { full, pack }) : '';
  // The previous question strayed outside the stage (session.js, meta.offStage):
  // the stage's boundaries are named to the MODEL, here, hidden — and only on the
  // interviewer's turn prompt (`correction`, buildSystemPromptParts), where the
  // next question is written; not to the registrar, whose prompt is also
  // unredacted. The person is told nothing: no apology, no "we strayed" (Ran,
  // 24.10.2026).
  const offStage = correction ? renderOffStage(state, pack) : '';
  // The registrar's question for this turn — the interviewer's turn prompt only,
  // like the correction, and after the bookkeeping: the last thing before the
  // guidelines' checklist, where a small model reads it last.
  const registrarAsk = correction ? renderRegistrarAsk(state, prompts) : '';
  // A message that continues the answer before the last question: in the same
  // place, and for the same one reader. The registrar's question waits on such a
  // turn (session.js), so the two never stand together.
  const continued = correction && continuation ? renderContinuation(prompts, continuation) : '';
  const clarifications = registrar ? renderOpenClarifications(state) : '';
  // The interviewer's own: its earlier questions, and the slots still untouched.
  const asked = correction ? renderEarlierQuestions(earlier) : '';
  // Of the slots still at 0, the ones the record already holds something under
  // are named apart (stagePicture.js, recordedUnscored): those the interviewer
  // scores from the record, the rest it still has to ask. One slot is never on
  // both lines.
  const unscored = correction ? recordedUnscored(state, pack) : [];
  const untouched = correction ? untouchedSlots(state, pack).filter((k) => !unscored.includes(k)) : [];
  const untouchedLine = untouched.length ? `\nuntouched_this_stage: ${untouched.join(' · ')}` : '';
  const unscoredLine = unscored.length ? `\nrecorded_not_scored_this_stage: ${unscored.join(' · ')}` : '';
  // What the record holds under the topics of one stage — the interviewer's own
  // turn, unredacted but for the barred slots' text, and the opener of the stage
  // being opened, redacted (`full`). And what the last answer added, for the
  // interviewer's turn alone.
  const picture = known != null ? renderStagePicture(state, { stage: known, pack, full }) : '';
  const fresh =
    correction && since
      ? renderDelta(since.state, state, { pack, recorded: since.recorded !== false, caughtUp: since.caughtUp ?? 0 })
      : '';

  // The intake's background (intake.js; Ran, 16.12.2026), first: who the person
  // is to the conversation — the form of address every reply to them takes — and
  // the few points the story starts from. Every prompt that writes to the person
  // reads it; the interviewer's turn and the registrar also get what an answer
  // already told in full.
  const background = renderIntake(state, pack, { full: full || registrar });
  // The interview's path in words, for the interviewer's own turn (Ran, 16.12.2026:
  // asked "ומה עכשיו?" about the interview, it explains where we are and what comes
  // next, and on request the whole process — what we did, where we are, what is
  // ahead). Built from the pack's stage labels, so it is always the interview being
  // run. The Router never reads it.
  const pathLine = correction ? `\ninterview_path: ${interviewPath(pack, meta.currentStage)}` : '';

  return `${background ? `${background}\n\n` : ''}${event ? `${event}\n\n` : ''}${fresh ? `${fresh}\n\n` : ''}${picture ? `${picture}\n\n` : ''}${remembered ? `${remembered}\n\n` : ''}${asked ? `${asked}\n\n` : ''}${offStage ? `${offStage}\n\n` : ''}## STATE SUMMARY (hidden from user)
stage: ${meta.currentStage}${pathLine}
questions_this_stage: ${meta.questionCount}
saturation: ${meta.saturationCount}
question_aperture: ${meta.questionAperture}
resistance: ${meta.resistanceFlag || 'none'}${threads}${actorMap}${openForks}${nodes}${edges}${groups}${clarifications}
coverage: ${JSON.stringify(coverage)}${untouchedLine}${unscoredLine}${registrarAsk ? `\n\n${registrarAsk}` : ''}${continued ? `\n\n${continued}` : ''}`;
}
