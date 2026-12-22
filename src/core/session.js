// Session orchestration — one interview turn, as portable core (no UI).
// This is the heart of the loop: safety -> prompt -> model -> parse -> state
// update -> Router -> follow-up synthesis (summary / board). The UI is a thin
// wrapper around runTurn(); the same function runs headless in sims and, later,
// on a server. THE ROUTER DECIDES TRANSITIONS — runTurn only applies them.

import { route, Decision, resolveResistance, advanceStage } from './router.js';
import { runRegistrar } from './registrar.js';
import {
  buildSystemPromptParts,
  buildRegistrarPrompt,
  buildSummaryPrompt,
  buildSummaryMessages,
  buildOpenerPrompt,
  buildOpenerMessages,
  buildBoardPrompt,
  buildRegistrarMessages,
  formatHistory,
} from './promptBuilder.js';
import { signpostForStage } from '../content/signposting.js';
import { countSelfOther } from './kpi.js';
// Everything this loop knows about the interview's shape — which "stageN.slot"
// references are real, where the cast is gated, which stage decides, where
// intensity is measured — it asks the pack. Until 10.10.2026 it was written for
// Think Twice's seven stages (plan, phase 1 slice 3).
import { stageAt, stageWith, hasComponent, slotIds, parseSlotRef, castOf, intensityKey, mapSource, CODE_OWNED_SLOTS } from './pack.js';
import {
  appendDecisionLog,
  recordGapObservation,
  addFindings,
  setMapLabel,
  mergeActorMap,
  mergeOpenForks,
  mergeEdges,
  mergeGroups,
  mergeNodes,
  deriveActorsScore,
  nextClarification,
} from './state.js';
import { preCheck } from '../safety/index.js';
import { checkContinuation } from './continuation.js';
import { barredWords, carriesWordsOf } from './handedBack.js';
import { addressOf } from './intake.js';

const PARSE_FALLBACK = 'שגיאה בעיבוד התשובה. נסה שוב.';

// ── THE REGISTRAR TAKES COMMAND (Ran, 8.12.2026) ──
// "אם הרשם מתקשה להבין את ציר הזמן נאפשר לו לשאול שאלה שתפקידה ליצור סדר בסיפור
// מחוץ למטרות של המראיין הפעיל באותו רגע. (הוא מחייב את המראיין לשאול משהו בשמו)
// … אם הוא מרגיש שחסר מידע שידרוס את המראיין וישלים אותו. בלי הסיפור אין ראיון."
//
// How that is held without touching the Router: the registrar reports what it
// could not settle (`clarifications`, state.js); after its pass, the oldest one
// still open and not yet asked becomes an instruction in the INTERVIEWER's prompt
// for this turn (promptBuilder.js, renderRegistrarAsk), and the interviewer asks it
// in its own words. It is an ordinary turn in every other respect — the evaluator
// scores, the Router decides from coverage alone, nothing moves a stage — with
// three guards the code owns:
//   · each clarification is asked ONCE (`askedTurn`); the registrar closes it by
//     id when the answer arrives, and one it never closes is not asked again;
//   · at most this many turns in a row are the registrar's, then one is the
//     interviewer's own, so an interview is never only the registrar clearing up
//     the story — the person came to be interviewed. Two until 16.12.2026; Ran
//     raised it to four that day, so the registrar finishes the hole it is on
//     ("הרשם משלים את כל המידע … זה יכול לקחת גם יותר משאלה אחת", 8.12.2026);
//   · at most this many of one kind (`about`) are asked in one stage
//     (REGISTRAR_ASKS_PER_KIND): on the live run of 8.12.2026 it asked "in what
//     order" seven times in stage 1, closing a question and raising its twin;
//   · not in the stage that decides, nor in a closing stage after it: the story is
//     told by then, and 6→7 is one-way (the Transition Protocol) — a story question
//     there would re-open what the Router closed, from the side. A clarification
//     raised there waits; the readable export shows it open.
// A commanded turn does not count toward the stage's saturation when it brought
// the stage nothing new: it was not the stage's turn to begin with. It does count
// as a question asked (the overload backstop is about the person's fatigue).
export const REGISTRAR_ASK_MAX_STREAK = 4;
export const REGISTRAR_ASKS_PER_KIND = 3;

// Whether the registrar may command the interviewer in this stage (see above).
function registrarMayAsk(pack, stage) {
  const st = stageAt(pack, stage);
  return Boolean(st) && !hasComponent(st, 'decision') && !hasComponent(st, 'closing');
}

const EMPTY_USAGE = {
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  calls: 0,
};

// Coverage level as a number for progress comparison ('U' is a terminal value).
function slotLevel(v) {
  if (v === 'U') return 2;
  return typeof v === 'number' ? v : 0;
}

// Accumulate a model call's token usage (real API only; the mock returns none).
// `inputTokens` is the uncached remainder once prompt caching is on; the cache
// buckets are billed at different multipliers, so they are tallied separately
// rather than folded into the input total.
// `calls` is how many API calls the tally covers — one, except for the registrar,
// which may have asked twice (registrar.js).
//
// `byModel` — the same five numbers per model, for the calls whose usage names
// the model they were sent to (the browser's adapter does). One interview's calls
// may go to different models, each at its own price (Ran, 22.12.2026: the
// interviewer on one, the registrar on another), so a total alone cannot be
// priced. Display only: guide mode's cost meter reads it, the Router never does.
// Absent until a usage names a model — a file from an earlier version has none,
// and is priced as it always was.
export function addUsage(acc, u, calls = 1) {
  if (!u) return acc;
  const plus = (to) => ({
    inputTokens: (to?.inputTokens ?? 0) + (u.input_tokens ?? 0),
    outputTokens: (to?.outputTokens ?? 0) + (u.output_tokens ?? 0),
    cacheWriteTokens: (to?.cacheWriteTokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    cacheReadTokens: (to?.cacheReadTokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    calls: (to?.calls ?? 0) + Math.max(1, calls),
  });
  const model = typeof u.model === 'string' && u.model ? u.model : null;
  const byModel = model ? { ...(acc.byModel ?? {}), [model]: plus(acc.byModel?.[model]) } : acc.byModel;
  return {
    inputTokens: acc.inputTokens + (u.input_tokens ?? 0),
    outputTokens: acc.outputTokens + (u.output_tokens ?? 0),
    cacheWriteTokens:
      (acc.cacheWriteTokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    cacheReadTokens: (acc.cacheReadTokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    calls: acc.calls + Math.max(1, calls),
    ...(byModel ? { byModel } : {}),
  };
}

// The engine's three dependencies, injected rather than imported (principle 4):
// the interview's pack, its texts, and the model call. This module used to import
// the browser's model adapter, which reads Vite's import.meta.env, and that tied
// the turn loop to the bundler. createEngine (engine.js) validates them once and
// binds them; this only stops a direct caller that forgot one.
function requireDeps(deps, who) {
  const { pack, prompts, complete } = deps ?? {};
  if (!pack || !prompts || typeof complete !== 'function') {
    throw new Error(`${who} needs { pack, prompts, complete } — compose an engine with createEngine`);
  }
  return { pack, prompts, complete };
}

// Process a single user message against (state, history).
// Returns { nextState, reply, decision, failure, registrar, registrarFailure,
// failedReplies, model }, plus `unauthorized` on a locked door and `lost` on a
// turn the interviewer's call did not survive (then `reply` is a notice for the
// person, not an interviewer line, and nothing the Router reads has moved); the
// safety stop and the locked door return no registrar fields. The caller owns the
// history array, and keeps a notice out of what the model reads by its role
// (`notice`, formatHistory).
// `failedReplies` is the one field here that holds interview content outside the
// state and the reply: the text of model replies that could not be used, for the
// readable export of guide mode and nothing else (registrar.js, model.js).
// `deps` is { pack, prompts, complete }; a shell gets it bound by createEngine.
// What a called-off turn returns: the state it began with, and nothing else.
const calledOff = (state) => ({ nextState: state, reply: null, aborted: true, decision: null });

// The person's last message asked something: it ends in a question mark, past a
// closing bracket, an exclamation mark, a smiley or an emoji (Ran, 16.12.2026: a
// question from the person is never left without an answer). Not past a closing
// quote: a message that ends on a quoted question ("היא אמרה 'מה אתה רוצה?'") is the
// story, as the adapter reads it too (QUESTION_MARK) — answering it would be taking
// a position on the story (router-guard, 16.12.2026). A question in the middle of a
// story does not count either. The emoji are code-point ranges, not a Unicode
// property: `\p{Extended_Pictographic}` is newer than the browsers the app supports.
const TRAILING = /[?؟][\s!)\]:;\-\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]*$/u;
export function asksBack(text) {
  return TRAILING.test(String(text ?? '').trim());
}

// A clarification as it was before a continued answer put it off (`deferredTurn`
// is present only once it was — mergeClarifications).
const withoutDeferral = ({ deferredTurn: _put, ...c }) => c;

// The person's messages this turn answers: those after the interviewer's last
// message — a batch the shell gathered, or the words before and after a lost turn
// (a notice is the shell's and is passed over) — and the one the turn was called
// with.
function personRun(history, userText) {
  const out = [];
  for (let i = (history ?? []).length - 1; i >= 0; i--) {
    const m = history[i];
    if (!m) continue;
    if (m.role === 'assistant') break;
    if (m.role === 'user' && typeof m.content === 'string') out.unshift(m.content);
  }
  out.push(String(userText ?? ''));
  return out;
}

export async function runTurn(state, history, userText, deps) {
  // Safety pre-check — an acute-distress mention stops the interview safely.
  // Every message of the person's that this turn answers is read, not only the
  // last: the shell gathers messages sent close together into one turn
  // (src/ui/gather.js, 16.12.2026), and a crisis phrase in the first of them must
  // stop the interview as surely as one in the last. Read one by one and as one
  // text, so a phrase split across two messages is caught too.
  const said = personRun(history, userText);
  const check = [said.join('\n'), ...said].map(preCheck).find((c) => !c.safe) ?? { safe: true };
  if (!check.safe) {
    return {
      nextState: {
        ...state,
        meta: {
          ...state.meta,
          safetyFlag: true,
          decisionLog: appendDecisionLog(state.meta.decisionLog, {
            decision: Decision.SAFETY_STOP,
            reason: 'acute_distress',
            stage: state.meta.currentStage,
          }),
        },
      },
      reply: check.stopMessage,
      decision: Decision.SAFETY_STOP,
    };
  }

  // After the safety check, never before it: the stop needs nothing injected, and
  // an acute-distress message must reach it even from a caller that composed the
  // engine wrong (router-guard, 8.10.2026).
  const { pack, prompts, complete } = requireDeps(deps, 'runTurn');

  const stage = state.meta.currentStage;
  const currentHistory = [...history, { role: 'user', content: userText }];
  const turn = currentHistory.filter((m) => m.role === 'user').length; // monotonic turn index
  const messages = formatHistory(currentHistory);
  let usage = state.meta.usage ?? EMPTY_USAGE;

  // ── THE REGISTRAR GOES FIRST, AND THAT ORDER IS THE POINT ──
  // Ran's cycle, 18.9.2026: "the registrar hands the story to the interviewer › the
  // interviewer decides the next question › the new information goes back to the
  // registrar › the registrar hands over the UPDATED story". So the fold happens
  // before the probe, and the interviewer's prompt is built from the state the
  // registrar just wrote. Running the two in parallel would hand the interviewer
  // the story as of the previous turn — cheaper by one call's latency, and wrong:
  // the next question should be asked about the picture that includes what the
  // person just said.
  //
  // Switched on (REGISTRAR_ENABLED in promptBuilder.js); buildRegistrarPrompt
  // returns '' when it is off, and this call is then a no-op. A registrar failure
  // never costs the person their turn — runRegistrar returns the state untouched
  // and the interview proceeds without the assembled story.
  //
  // It does not read the interviewer's `messages`. It reads the transcript as a
  // document, in one message — every turn the record does not hold yet, which is
  // this turn alone unless an earlier pass failed (buildRegistrarMessages).
  const reading = buildRegistrarMessages(currentHistory, state.meta.recordedThroughTurn);
  const registrarPrompt = buildRegistrarPrompt({ state, prompts, pack });
  // The same words sent again after a lost turn (the shell's "נסה שוב"): the
  // registrar read them the first time and its record holds them, so it is not
  // asked to read them twice — a second reading costs a call and invites the same
  // beat under a fresh id (router-guard, 8.12.2026). The marker is the lost
  // turn's index (meta.lostTurn), written by the lost branch below and cleared by
  // any turn that goes through; new words typed after a lost turn are the next
  // turn, and are read as usual. Only while the record holds this turn: a
  // registrar that failed on the lost turn reads it now.
  // ── A MESSAGE THAT CONTINUES THE ANSWER BEFORE THE LAST QUESTION ──
  // (continuation.js; Natali, 23.11.2026; Ran, 16.12.2026.) Started before the
  // registrar and read after it: the two do not depend on each other, and the
  // check is the smaller call, so it costs the turn no time.
  const continuing = checkContinuation({ history: currentHistory, prompts, complete, stage });
  const configured = Boolean(registrarPrompt) && reading.messages.length > 0;
  const held = configured && state.meta.lostTurn === turn && (state.meta.recordedThroughTurn ?? -1) >= turn;
  const registrar = held
    ? { state, error: null, usage: null, calls: 0, attempts: 0, failure: null, notice: null, failedReplies: [] }
    : await runRegistrar({
        state,
        stage,
        messages: reading.messages,
        systemPrompt: registrarPrompt,
        completeImpl: complete,
        turn,
        pack,
      });
  usage = addUsage(usage, registrar.usage, registrar.calls);
  const continuation = await continuing;
  if (continuation.ran) usage = addUsage(usage, continuation.usage);
  const registrarRan = registrar.error !== 'not_configured';
  // ── How many of the person's turns the record holds, after this pass ──
  // Bookkeeping for the registrar's next reading only — the Router never reads it.
  //   · a pass that succeeded has read everything up to this turn;
  //   · one that failed leaves the count where the reading stood, so the next
  //     pass is handed the turns it missed. "Where the reading stood" and not
  //     "as it was": a count that is missing, or ahead of a transcript a tester
  //     cut, was read as "all but this turn", and is written down as that, so the
  //     turns that fail from here on are counted (router-guard, 8.12.2026);
  //   · one whose reply was CUT AT ITS CEILING was handed more than fits in one
  //     report. Handing it the same turns plus one would be cut again, every
  //     turn, for good. So the older half of what it was handed is given up
  //     (with anything already too far back to hand over), and the next pass
  //     reads fewer. A lone turn that does not fit is given up too: the next turn
  //     is read alone, as every turn was before there was a catch-up.
  // The document's own count of turns is the unit throughout (reading.turn).
  const handed = reading.behind - reading.skipped;
  const recordedBefore = reading.turn - reading.behind;
  const cut = registrarRan && registrar.failure?.kind === 'truncated';
  const dropped = cut ? reading.skipped + Math.ceil(handed / 2) : 0;
  const recordedNow = registrar.error ? recordedBefore + dropped : reading.turn;
  let probeState = registrarRan
    ? { ...registrar.state, meta: { ...registrar.state.meta, recordedThroughTurn: recordedNow } }
    : registrar.state;

  // ── What the record gained since the interviewer's last question ──
  // (stagePicture.js, renderDelta; Ran, 22.12.2026.) The state to compare with,
  // whether the answer was recorded — a pass that failed is said, not shown as
  // "nothing new" — and how many earlier answers were recorded with this one.
  //
  // The state to compare with is the turn's opening state, except after a lost
  // turn. There the registrar's pass on the lost turn already wrote what the
  // answer added, the interviewer never read it, and the opening state of THIS
  // turn holds it: compared with itself, the same words sent again would show
  // nothing new, and new words would show their own additions alone. So the
  // shell keeps what the lost turn returned as its `since` — the state that turn
  // started from, whether its pass recorded the answer, and how many earlier
  // answers it recorded with it — and hands it back (`baseline`, engine.js;
  // src/ui/lostTurn.js, keptAfter). It is used only while a lost turn stands
  // (meta.lostTurn), so it cannot be applied to a turn it was not kept for.
  //   · The same words sent again (`held`: the registrar is not asked twice): the
  //     kept one as it is. What the lost pass knew is what this turn says — that
  //     the answer was not recorded when its reply was cut, that the list holds
  //     earlier answers when it was a catch-up (router-guard, 22.12.2026: worked
  //     out afresh here, the first read "nothing was added" and the second lost
  //     its line). With nothing kept — a file opened with a lost turn pending —
  //     there is nothing to compare and no list.
  //   · A pass that ran now (new words, or the lost turn's pass had failed):
  //     from the kept state, with this pass's own word on whether it recorded,
  //     and the earlier answers of both.
  // A kept state that itself carries a lost turn is not where a turn started (a
  // shell that kept the state of an opened file): it is not used.
  // No registrar, no list. Never read by the Router.
  const kept = state.meta.lostTurn != null && keptSince(deps.baseline) ? deps.baseline : null;
  const since = !registrarRan
    ? null
    : held
      ? kept
      : {
          state: kept?.state ?? state,
          recorded: !registrar.error,
          caughtUp:
            (registrar.error ? 0 : Math.max(0, (reading.runsHanded ?? handed) - 1)) + (kept?.recorded ? (kept.caughtUp ?? 0) : 0),
        };

  // ── The registrar's question for this turn, if it has one (see the header) ──
  // Picked from the state the registrar just wrote, so a hole it found in THIS
  // answer is asked about at once. `meta.registrarAsk` is this turn's instruction
  // and nothing else: set here every turn, to the question or to null.
  const streak = probeState.meta.registrarAskStreak ?? 0;
  // The stage's own load guard caps the streak too (router-guard, 16.12.2026): a
  // stage of the parents' interview ends on its guard after four or five
  // questions, and a streak of four would leave it without one question of the
  // interviewer's own — the load guard as the only way out, which it must never
  // be. So the streak ends two questions before the guard, and at least one turn
  // of every stage is the interviewer's. Think Twice's guards (15, 20) leave four.
  const guard = stageAt(pack, stage)?.loadGuard ?? pack.routing.loadGuard;
  const maxStreak = Math.max(1, Math.min(REGISTRAR_ASK_MAX_STREAK, guard - 2));
  // The registrar's question is chosen without the check for a continued answer,
  // so the check never moves what the Router reads (router-guard, 16.12.2026).
  // Nor is the wound ever asked about this way — until 22.12.2026 a rule of the
  // registrar's text alone, and on a live run of a fictional interview a registrar
  // on a smaller model handed the interviewer a question that carried the
  // person's sentence word for word, which the interviewer then asked, two stages
  // on. A question that carries a run of the words recorded under a slot barred
  // from display (handedBack.js) is passed over, in every stage: it is never
  // this turn's question. Whether a question is ASKED is all this decides; whose
  // turn it is follows from `wanted` as before.
  const hidden = barredWords(probeState, pack);
  // Read at its widest — "את" as the person, whoever is being addressed. Whether
  // a registrar's question is asked moves whose turn it is, and through it the
  // saturation count; an answer of the intake may not reach that (the Router
  // reads nothing of the intake — router-guard, 22.12.2026). The price is the
  // one a registrar's question always paid: for a man, a question with
  // "את ה<noun>" is passed over when the held sentence is "אני ה<noun>".
  const wanted = registrarRan && registrarMayAsk(pack, stage) && streak < maxStreak
    ? nextClarification(probeState, {
        stage,
        maxPerKind: REGISTRAR_ASKS_PER_KIND,
        except: hidden.length ? (c) => carriesWordsOf(c.question, hidden, { she: true }) : null,
      })
    : null;
  // A message that continues the previous answer sends the interviewer back to its
  // own question (continuation.js), so the registrar's waits for a later turn — not
  // in this prompt, not marked asked: two questions to return to would be two
  // questions. But the turn counts as the registrar's in everything the Router
  // reads and in the streak, exactly as if the question had been asked: whose turn
  // it is depends on `wanted` alone, which the check never touches. So whatever
  // the check says, the Router reads the same counters, the same streak and the
  // same stage (router-guard, 16.12.2026: an earlier version also counted a turn
  // that returned to the registrar's previous question as the registrar's, and
  // then the check alone decided whether that turn moved saturation — and whether
  // the stage advanced on it).
  // A question is put off once at most (router-guard, 16.12.2026): a person who
  // went on adding to an answer on every message would otherwise keep it off for
  // good — never asked, and every one of those turns the registrar's. The second
  // time, it is asked on a "yes" too, and the interviewer is not also told to
  // return to its own question (two questions to return to would be two).
  const deferred = Boolean(wanted) && continuation.continuation && wanted.deferredTurn == null;
  // Read by the deviation mark below, which the Router never reads: a turn that
  // returns to the registrar's question earns no correction for being off-stage.
  const returningToRegistrar = continuation.continuation && Boolean(state.meta.registrarAsk);
  const commanded = wanted && !deferred ? { id: wanted.id, question: wanted.question, about: wanted.about } : null;
  const registrarsTurn = Boolean(wanted);
  // The question a continued answer returns to: not beside a registrar's question,
  // which is then the turn's question. `true` when the check ran without one.
  const returnTo = continuation.continuation && !commanded ? (continuation.question || true) : null;
  const nextStreak = registrarsTurn ? streak + 1 : 0;
  probeState = {
    ...probeState,
    meta: { ...probeState.meta, registrarAsk: commanded, registrarAskStreak: nextStreak },
    ...(commanded
      ? { clarifications: { ...probeState.clarifications, [wanted.id]: { ...wanted, askedTurn: turn, askedStage: stage } } }
      : deferred
        ? { clarifications: { ...probeState.clarifications, [wanted.id]: { ...wanted, deferredTurn: turn } } }
        : {}),
  };
  // What could not be used, as the model wrote it — see the note on runTurn.
  const failedReplies = (registrar.failedReplies ?? []).map((r) => ({ mode: 'registrar', stage, turn, ...r }));
  // What the registrar did this turn, for guide mode: whether it ran, whether it
  // failed, and how many new things it put in the record. "Ran and recorded
  // nothing" and "failed" look the same in the account; this tells them apart.
  // Counts only, and names from a closed list — no content.
  const registrarRun = {
    ran: registrarRan,
    error: registrarRan ? registrar.error : null,
    added: Math.max(0, recordSize(probeState) - recordSize(state)),
    // How many of the person's turns this pass left out of the record: none
    // after a pass that succeeded, and after one that failed, every turn since
    // the last that did.
    behind: registrarRan && registrar.error ? reading.runsBehind ?? reading.behind : 0,
    // How many of those will NOT be handed over again (a reply cut at its ceiling).
    dropped,
    // Earlier turns this pass recorded along with its own, after a failure.
    caughtUp: registrarRan && !registrar.error ? Math.max(0, (reading.runsHanded ?? handed) - 1) : 0,
    // Turns too far back to hand over (REGISTRAR_CATCH_UP_TURNS). Said, not hidden.
    skipped: registrarRan ? reading.skipped : 0,
    // 2 when the first reply was not a report and it was asked for once more.
    attempts: registrarRan ? registrar.attempts : 0,
    // How many unusable replies of this pass are kept for the readable export.
    kept: failedReplies.length,
    // True when the record already held this turn (the same words sent again
    // after a lost turn) and the registrar was not called.
    held,
    // A report that was read, and carried keys the record does not have:
    // { folded: [names from registrar.js's closed list], other: a count }.
    keys: registrar.notice ? { folded: registrar.notice.folded, other: registrar.notice.other } : null,
  };

  const result = await complete({
    stage,
    // Built from the registrar's state, not the turn's opening state — this is
    // where the serial order actually pays.
    // The split form, so the adapter can cache the unchanging half. buildSystemPrompt
    // still returns the joined text for anything that wants one string.
    // The history too: the interviewer is shown the questions it asked before the
    // messages it reads (promptBuilder.js, earlierQuestions).
    // And, on a message that continues the answer before the last question, the
    // instruction to take it in and return to that question (continuation.js).
    systemPrompt: buildSystemPromptParts({
      stage,
      state: probeState,
      prompts,
      pack,
      history: currentHistory,
      // Not beside a registrar's question: that one is the turn's question then.
      // The question returned to rides with the note (renderContinuation).
      continuation: returnTo || false,
      // What the record gained since the interviewer's last question
      // (stagePicture.js; Ran, 22.12.2026) — `since`, worked out above. The
      // interviewer's reading only; the Router never sees it.
      since,
    }),
    messages,
    // Every turn ends in one question (turn-lint), and the adapter sends a reply
    // without one back once — except in the stage that decides, where the
    // interview may end on this very reply (SESSION_COMPLETE returns the
    // interviewer's own words). A closing stage is not exempt: it ends on its
    // summary call, never on a turn reply, so its turns need a question like any
    // other's (router-guard, 8.12.2026). The adapter does not know the pack; the
    // loop does.
    requireQuestion: !hasComponent(stageAt(pack, stage), 'decision'),
    // And the adapter sends a reply that asks it in the same words back once.
    ...(typeof returnTo === 'string' ? { notSameAs: returnTo } : {}),
    // And one that asks, word for word, a question it already asked in this
    // interview (16.12.2026). What the interviewer said is in the history; nothing
    // is kept for this, and the Router never reads it.
    askedBefore: currentHistory.filter((m) => m.role === 'assistant').map((m) => m.content),
    // The person asked something: the reply answers it before its own question,
    // and the adapter sends a bare one back once (Ran, 16.12.2026).
    ...(asksBack(userText) ? { answerFirst: true } : {}),
    // What the person said under a slot barred from display is not quoted back to
    // them outside that slot's own stage (Ran's third limit, 22.12.2026;
    // handedBack.js): the adapter sends a reply that carries it back once.
    ...notHandedBack(probeState, pack, stage, currentHistory),
  });
  usage = addUsage(usage, result.usage);
  for (const r of result.rawReplies ?? []) failedReplies.push({ mode: 'turn', stage, turn, ...r });

  // The proxy rejected the shared access password. Nothing about the interview
  // happened, so nothing in the StateDocument moves — no counters, no saturation,
  // no question count. The turn is handed back for the UI to ask for the password
  // and retry, and the person's own message is not consumed by a locked door.
  // ── A TURN THE SHELL CALLED OFF ──
  // A message sent while the model worked replaced this turn (src/ui/gather.js),
  // and every call of it carries the shell's signal. A call that was called off is
  // not a lost turn: nothing is marked, nothing is counted, and the state is the
  // one the turn began with. A signal that fires after the turn's last call finds
  // nothing to call off, and the turn comes back whole: a shell that passes a
  // signal still drops the result of a turn it replaced (App.jsx, `isCurrent`).
  if (result.aborted) return calledOff(state);

  if (result.unauthorized) {
    return {
      nextState: { ...state, meta: { ...state.meta, usage: usage ?? state.meta.usage } },
      reply: result.message,
      unauthorized: true,
      decision: null,
    };
  }

  // ── A LOST TURN IS NOT A TURN (8.12.2026) ──
  // The interviewer's call came back with nothing usable — the network, the
  // proxy, a refusal, a reply cut at its ceiling, or three replies that did not
  // parse and could not be read as a plain question (model.js). Nothing was asked,
  // and nothing was scored: the evaluator never read the person's words, so this
  // turn is no evidence about the stage. Until now it counted as a question asked
  // and as a turn without new information, which is how two outages in a row at a
  // nearly covered stage could move the interview on by themselves — a routing
  // decision made on noise. So nothing in the Router's view moves: not the
  // question count, not the saturation count, not the signals, not the
  // deviation still waiting to be corrected. What the registrar wrote before the
  // call stays — it read the person's words and recorded them — and so does its
  // bookkeeping, with the turn's index as the mark of a lost turn, so that the
  // same words sent again are not read twice (`held`, above); the question it
  // commanded goes back into its queue, and the streak stands where it stood
  // (whether or not this turn was commanded: a streak zeroed by an outage would
  // let the registrar command a third turn in a row — router-guard, 8.12.2026).
  // The shell shows the person a notice with a way to send the same words again,
  // not an interviewer line, and the model never sees the notice (formatHistory).
  // Ran, 24.10.2026: "ראיון תמיד אפשר לתקן ולהחזיר למסלול."
  if (!result.ok) {
    let lostState = {
      ...probeState,
      meta: { ...probeState.meta, usage, registrarAsk: null, registrarAskStreak: streak, lostTurn: turn },
    };
    if (commanded) {
      const prev = lostState.clarifications?.[commanded.id];
      if (prev) lostState = { ...lostState, clarifications: { ...lostState.clarifications, [commanded.id]: { ...prev, askedTurn: null, askedStage: null } } };
    }
    // A question put off on a lost turn was not put off: the same words, sent
    // again, find it as they found it.
    if (deferred) {
      const prev = lostState.clarifications?.[wanted.id];
      if (prev) lostState = { ...lostState, clarifications: { ...lostState.clarifications, [wanted.id]: withoutDeferral(prev) } };
    }
    return {
      nextState: lostState,
      reply: result.message ?? PARSE_FALLBACK,
      lost: true,
      decision: null,
      failure: result.failure ?? null,
      registrar: registrarRun,
      registrarFailure: registrar.failure ?? null,
      continuation: continuation.continuation,
      continuationFailure: continuation.failure ?? null,
      failedReplies,
      model: result.model ?? null,
      since,
    };
  }

  // Everything below builds on what the registrar wrote, not on the turn's opening
  // state. While inert the two are the same object's contents, so nothing moves.
  let nextState = { ...probeState };
  const ev = result.evaluation ?? {};

  // Slot updates. Bare slot names → the current stage (set as reported, except a 0
  // over a slot already touched: below). Cross-stage
  // keys ("stageN.slot", N a stage of this pack) let the model capture info that
  // belongs to a later stage as it surfaces — pre-seeded to level 1 only; the owning
  // stage still explores it to 2 (Ran, 21.6). A slot the stage does not have is
  // ignored, here or in another stage (test-plan §א item 4). It used to be written
  // into the current stage as a key of its own — a hallucinated "stage8.x", or with
  // fewer stages any reference past the last one — and, read as progress, it reset
  // the saturation count (router-guard F4, 10.10.2026).
  const currentKey = stageAt(pack, stage).key;
  const currentSlots = slotIds(stageAt(pack, stage));
  const castRef = castOf(pack);
  if (ev.slots && Object.keys(ev.slots).length) {
    let coverage = nextState.coverage;
    for (const [rawKey, value] of Object.entries(ev.slots)) {
      const ref = parseSlotRef(pack, rawKey);
      const stageKey = ref ? ref.key : currentKey;
      const slot = ref ? ref.slot : rawKey;
      if (CODE_OWNED_SLOTS.has(slot)) continue; // the code's to write, never the model's
      if (stageKey === currentKey) {
        if (!currentSlots.includes(slot)) continue; // unknown slot — ignore
        // The scale is 0 · 1 · 2 · U (evaluator.md); anything else — null, "2", 3 —
        // is not a score, and is ignored rather than written over one (router-
        // guard, 16.12.2026).
        if (!(value === 0 || value === 1 || value === 2 || value === 'U')) continue;
        // 0 is "not touched" (evaluator.md), and a slot once touched stays touched:
        // a 0 over a 1, a 2 or a U is a slot the model did not touch THIS turn, not
        // a step back. Written as reported, it wiped a stage's progress (16.12.2026,
        // a whole live interview: stage 2 went from 1·1·1·0 to 0·0·0·0 on one turn,
        // and stage 3 likewise), so the stage closed on its load guard. A slot that
        // goes down on new information still can: from 2 to 1. Not the cast's slot
        // while nobody is on the map: there the model's number stands as reported,
        // 0 included — the open exception of questions-for-natali §15 (below),
        // which this rule does not decide (router-guard, 16.12.2026).
        const castOpen = castRef && stageKey === castRef.key && slot === castRef.slot && !Object.keys(nextState.actorMap ?? {}).length;
        if (value === 0 && !castOpen && (coverage[stageKey]?.[slot] ?? 0) !== 0) continue;
        coverage = { ...coverage, [stageKey]: { ...coverage[stageKey], [slot]: value } };
      } else {
        const stageSlots = coverage[stageKey];
        if (!stageSlots || !(slot in stageSlots)) continue; // unknown slot — ignore
        // 'U' is a final value, and Math.max('U', 1) is NaN — which a saved file
        // carries as null, read as an untouched slot (router-guard, 16.12.2026).
        if (stageSlots[slot] === 'U') continue;
        if (typeof value !== 'number' || value < 1) continue; // ignore 0 / 'U' / junk
        coverage = {
          ...coverage,
          [stageKey]: { ...stageSlots, [slot]: Math.max(stageSlots[slot] ?? 0, 1) },
        };
      }
    }
    nextState = { ...nextState, coverage };
  }

  // ── The question that strayed (Ran, 24.10.2026) ──
  // "להציג את השאלה למשתמש; בפנייה הבאה למודל לשקף את החריגה ולהחזיר את הראיון
  // למסלול. בכל מקרה לא לחדול את הראיון." The model says which slot its question
  // aims at (`asks`); a slot of another stage is a deviation. Nothing about it
  // changes what the person sees this turn — the reply goes out as it is — and
  // nothing moves the stage: the Router decides transitions from coverage alone,
  // and a cross-stage score is capped at 1 above, so a model that "moves on" by
  // itself has moved nothing. The deviation is recorded for ONE turn, so the next
  // prompt can name the stage's boundaries to the model (promptBuilder.js, hidden
  // from the person), and the guide panel can show it to a tester. Not a failure:
  // the interview can always be brought back on track, and never stops for this.
  // A question the registrar ordered is outside the stage's goal BY DESIGN (Ran,
  // 8.12.2026), so it is not a deviation and earns no correction — nor is a turn
  // whose message continued the answer before the registrar's question
  // (continuation.js), on which the interviewer was told to return to that
  // question: whatever it asks there earns no correction for the next turn.
  {
    const asks = typeof ev.asks === 'string' ? parseSlotRef(pack, ev.asks) : null;
    const strayed = !commanded && !returningToRegistrar && asks && asks.key !== currentKey ? { asked: ev.asks, stage: currentKey } : null;
    nextState = { ...nextState, meta: { ...nextState.meta, offStage: strayed } };
  }

  // Per-slot findings (guide-mode display): fold the model's textual findings into
  // state, parallel to slots. Bare names → current stage; "stageN.slot" → that stage.
  // Guarded to known slots. The Router never reads them; besides the guide panel,
  // the notes of a barred slot are read by the guard on words that are not handed
  // back (handedBack.js).
  if (ev.slotFindings && Object.keys(ev.slotFindings).length) {
    for (const [rawKey, items] of Object.entries(ev.slotFindings)) {
      const ref = parseSlotRef(pack, rawKey);
      const stageKey = ref ? ref.key : currentKey;
      const slot = ref ? ref.slot : rawKey;
      if (!nextState.coverage[stageKey] || !(slot in nextState.coverage[stageKey])) continue;
      nextState = addFindings(nextState, stageKey, slot, items);
    }
  }

  // ── The map stores are the interviewer's only on a REPORTED map ──
  // Ran, 18.9.2026: the registrar is the sole writer of the graph; 24.10.2026: both
  // shipped interviews draw from its record, and the interviewer's evaluation stops
  // carrying the map layer (nodes · edges · groups · open_forks · map_labels) so that
  // Haiku reads the rules of the conversation instead of a drawing spec. What the
  // pack declares decides who writes these stores: 'reported' (the engine's
  // default, the four-stage test pack) keeps the interviewer's reports as before;
  // 'record' ignores them, so a model that still emits the fields changes nothing.
  // Findings, slots, the cast and the flags are the interviewer's on either.
  const mapIsReported = mapSource(pack) === 'reported';

  // Map labels: the short name for each slot's cube on the story map. Routed the
  // same way as findings — bare names to the current stage, "stageN.slot" to that
  // stage — and guarded to known slots. Display only; the Router never reads them.
  if (mapIsReported && ev.mapLabels && Object.keys(ev.mapLabels).length) {
    for (const [rawKey, label] of Object.entries(ev.mapLabels)) {
      const ref = parseSlotRef(pack, rawKey);
      const stageKey = ref ? ref.key : currentKey;
      const slot = ref ? ref.slot : rawKey;
      if (!nextState.coverage[stageKey] || !(slot in nextState.coverage[stageKey])) continue;
      nextState = setMapLabel(nextState, stageKey, slot, label, pack);
    }
  }

  // Actor map (מפת שחקנים): the model reports the full resolved cast; the code
  // replaces the stored map and DERIVES the cast's slot from its clarity (overriding
  // whatever the model put in that slot). A muddled cast can't reach 2, so the
  // Router won't advance the gated stage on it. The stage and the slot are the
  // pack's castClarity component — stage 1 and `actors` in Think Twice. The
  // interviewer's map is merged only on that stage; the derivation below runs on
  // every turn. The code decides.
  // The cast is the REGISTRAR's (applyRegistrar merges it at any stage, which is
  // what unfreezes it past the gated stage). This path stays for as long as the
  // interviewer still reports a cast too; once `actor_map` leaves evaluator.md,
  // this block goes with it.
  const cast = castOf(pack);
  if (cast && stage === cast.stage && ev.actorMap) nextState = mergeActorMap(nextState, ev.actorMap);

  // The derivation runs on EVERY turn once a cast exists, whoever reported it and
  // whatever the stage — not only on a turn that carried an actor_map. The model
  // scores the cast slot every turn (evaluator.md) and the slot loop above writes
  // that number, so a turn with no actor_map used to leave the model's number
  // standing over the cast, even over what the registrar derived this very turn
  // (router-guard F5a, 10.10.2026). CLAUDE.md: "לא מהמספר שהמודל מדווח".
  // An EMPTY cast is the one exception, and it is open: the model's number stands
  // until someone is on the map — questions-for-natali §15. As reported, 0 included:
  // the slot loop's "a 0 never takes back a touched slot" (16.12.2026) leaves this
  // slot out while the map is empty.
  if (cast && Object.keys(nextState.actorMap ?? {}).length) {
    nextState = {
      ...nextState,
      coverage: {
        ...nextState.coverage,
        [cast.key]: { ...nextState.coverage[cast.key], [cast.slot]: deriveActorsScore(nextState.actorMap) },
      },
    };
  }

  // Story nodes: the things the map draws. Merged at any stage and NOT routed to
  // the current stage the way findings are — each node names its own slot, because
  // material belonging to stage 3 routinely surfaces in stage 1 and the map draws
  // it where it belongs rather than where the interview happens to be standing.
  if (mapIsReported && ev.nodes) nextState = mergeNodes(nextState, ev.nodes, pack);

  // Story edges: the relations between the case's entities. Merged at any stage —
  // an edge routinely joins a beat in one stage to a beat in another, which is also
  // why gating on them is not the same problem as gating on the actor map
  // (questions-for-natali §10). Display only; the Router never reads them.
  if (mapIsReported && ev.edges) nextState = mergeEdges(nextState, ev.edges, pack);

  // Containers: groups of nodes drawn as a box around them. Display only, like
  // the edges — the Router never reads them.
  if (mapIsReported && ev.groups) nextState = mergeGroups(nextState, ev.groups, pack);

  // Open forks (פיצולים לא-מוכרעים): what the STORY left undecided. Merged in at any
  // stage — unlike the actor map this is not stage-1 only, because a story can leave
  // something open anywhere in it. Observability + display; the Router never reads
  // these, so a fork can never stall or advance a stage. Natali, 29.8.2026.
  if (mapIsReported && ev.openForks) nextState = mergeOpenForks(nextState, ev.openForks);

  // Counters + per-turn signals. Saturation tracks real coverage progress, not the
  // model's "new_info" self-report (which over-reports — Ran, live testing: saturation
  // stuck at 0). A turn that raised no current-stage slot counts toward saturation —
  // the stage's own slots, as the pack lists them, and nothing else. Two turns do
  // not count, because neither is evidence that the stage is exhausted:
  //   · a turn the registrar commanded (header) — it asked about the story, not the
  //     stage, so bringing the stage nothing new says nothing about the stage. The
  //     freeze is bounded by the streak cap (at most four of every five turns, and
  //     two before a stage's own load guard), and
  //     the question count still grows, so the load guard is untouched: the
  //     registrar can delay a saturation, never hasten one (router-guard,
  //     8.12.2026; the exception is written into the protocol);
  //   · a SALVAGED turn (model.js) — the model's reply was a plain question with no
  //     evaluation around it, so a question was asked (the load guard counts it)
  //     but nothing was scored. The rule under both: saturation counts only turns
  //     the evaluator scored. A failed call returned above and counts nothing.
  const beforeCov = state.coverage[currentKey] ?? {};
  const afterCov = nextState.coverage[currentKey] ?? {};
  const newInfo = currentSlots.some((k) => slotLevel(afterCov[k]) > slotLevel(beforeCov[k]));
  const scored = !result.salvaged;
  nextState = {
    ...nextState,
    meta: {
      ...nextState.meta,
      questionCount: nextState.meta.questionCount + 1,
      saturationCount: newInfo ? 0 : registrarsTurn || !scored ? nextState.meta.saturationCount : nextState.meta.saturationCount + 1,
      mergeAttempt: ev.mergeAttempt ?? null,
      signals: {
        overflow: !!ev.flagOverflow,
        avoidance: !!ev.flagAvoidance,
        flight: !!ev.flagFlight,
        cynicism: !!ev.flagCynicism,
        contradiction: !!ev.flagContradiction,
      },
    },
  };

  // Gap-management: fold each consistency observation into the gap records
  // (behind the scenes — the user never sees this). state.js owns the lifecycle.
  for (const obs of ev.gapObservations ?? []) {
    nextState = recordGapObservation(nextState, obs, turn);
  }

  // Self/other reference ratio KPI — accumulate over the user's words this turn:
  // every message of the run (a batch the shell gathered, or the words before and
  // after a lost turn, which counted nothing then).
  const refs = countSelfOther(said.join('\n'));
  nextState = {
    ...nextState,
    meta: {
      ...nextState.meta,
      kpi: {
        ...nextState.meta.kpi,
        selfRefs: (nextState.meta.kpi.selfRefs ?? 0) + refs.self,
        otherRefs: (nextState.meta.kpi.otherRefs ?? 0) + refs.other,
      },
    },
  };

  // Resistance protocol: Router sets aperture based on detected signals.
  const resistance = resolveResistance(nextState.meta.signals);
  const modelAperture = ev.questionAperture ?? 'open';
  nextState = {
    ...nextState,
    meta: {
      ...nextState.meta,
      resistanceFlag: resistance.resistanceFlag,
      questionAperture: resistance.questionAperture ?? modelAperture,
    },
  };

  // Save drifted topics when flight is detected (may contain useful info).
  if (ev.flagFlight && ev.driftedTopic) {
    const threads = nextState.meta.savedThreads ?? [];
    const already = threads.some((t) => t.topic === ev.driftedTopic);
    if (!already) {
      nextState = {
        ...nextState,
        meta: {
          ...nextState.meta,
          savedThreads: [...threads, { topic: ev.driftedTopic, stage }],
        },
      };
    }
  }

  // The collector (Think Twice: stage 6): accumulate generated alternatives into
  // the basket (deduped). Only from the stage that gathers options, and from the
  // stage that decides — where an option the person adds facing the goal or the
  // board, and a real merge, are said (the merge then re-opens the collector).
  // An option reported from any other stage is not on the table yet: it is the
  // anchor of the collector's question, and enters the board when it is said
  // there (CLAUDE.md, "מה המראיין יודע בתחילת כל תור"; questions-for-natali §28,
  // question 3 — Natali's and Ran's to change). Until 22.12.2026 this was a rule
  // of the texts alone, and a report from an earlier stage would also have
  // opened the basket gate (router.js) before the options stage began.
  const optionsAreGatheredHere = hasComponent(stageAt(pack, stage), 'collector') || hasComponent(stageAt(pack, stage), 'decision');
  if (optionsAreGatheredHere && ev.alternatives?.length) {
    const current = nextState.basket ?? [];
    const seen = new Set(current.map((b) => b.text));
    const added = ev.alternatives
      .filter((t) => typeof t === 'string' && t.trim() && !seen.has(t.trim()))
      .map((t) => ({ text: t.trim() }));
    if (added.length) nextState = { ...nextState, basket: [...current, ...added] };
  }

  // The decision (Think Twice: stage 7): sharpness classification (KPI; a vague
  // decision never closes).
  if (ev.decisionType) {
    nextState = {
      ...nextState,
      meta: { ...nextState.meta, kpi: { ...nextState.meta.kpi, decisionType: ev.decisionType } },
    };
  }

  // The decision: change measure (מדד שינוי) — did it diverge from the gut reaction?
  if (typeof ev.differsFromAutomatic === 'boolean') {
    nextState = {
      ...nextState,
      meta: {
        ...nextState.meta,
        kpi: { ...nextState.meta.kpi, differsFromAutomatic: ev.differsFromAutomatic },
      },
    };
  }

  // Emotion intensity (1-10) for the delta KPI, recorded only while standing in a
  // stage that carries the intensity component — Think Twice: stage 3 baseline
  // against stage 5.
  const measuring = nextState.meta.currentStage;
  if (typeof ev.emotionIntensity === 'number' && hasComponent(stageAt(pack, measuring), 'intensity')) {
    nextState = {
      ...nextState,
      meta: { ...nextState.meta, kpi: { ...nextState.meta.kpi, [intensityKey(measuring)]: ev.emotionIntensity } },
    };
  }

  // The decision: capture the chosen option and its package (gain/cost) into state.
  if (ev.decision) {
    nextState = { ...nextState, decision: { ...nextState.decision, ...ev.decision } };
  }

  // The code decides transitions, never the model.
  const decision = route(nextState, pack);
  let reply = result.message ?? PARSE_FALLBACK;
  // The stage that decides — where the board is shown. One per pack (validatePack);
  // it closes the session when it is the last stage (Think Twice: stage 7), and
  // hands over to the closing stage when one follows it (the parents' interview).
  const decisionStage = stageWith(pack, 'decision');
  const decisionKey = stageAt(pack, decisionStage).key;

  // The failure of a call made on top of the interviewer's — the summary or the
  // opener — reported alongside the turn's own (the error report lists one).
  let transitionFailure = null;

  if (decision.decision === Decision.REQUEST_CONFIRMATION) {
    // Ran, 24.10.2026: nobody confirms a summary. The stage closes on a brief
    // summary in the person's words, the interview moves on at once, and the next
    // stage opens with a frame and one question — all in this one message. A
    // correction from the person is an ordinary turn: contradicting information
    // lowers a slot and re-opens the stage (REOPEN), with an opener that says why.
    const summaryResult = await complete({
      stage: nextState.meta.currentStage,
      systemPrompt: buildSummaryPrompt({ state: nextState, prompts, pack }),
      // Anchor with the model's probe + an explicit "summarize now" turn so the reply
      // is a recap, not a continuation of the dialogue (the dissonance Ran hit).
      messages: buildSummaryMessages(messages, result.message, prompts),
      mode: 'summary',
      // A summary says back what was said in ITS OWN stage, so the words of a
      // barred slot of the stage it closes are its own to carry (Think Twice:
      // stage 2's summary — Natali's and Ran's, questions-for-natali §28). The
      // words of any other stage's barred slot are not: the summary of stage 3
      // reads the same conversation the stage-3 opener quoted from (router-guard,
      // 22.12.2026).
      ...notHandedBack(nextState, pack, nextState.meta.currentStage, currentHistory),
    });
    if (summaryResult.aborted) return calledOff(state);
    usage = addUsage(usage, summaryResult.usage);
    const summarized = Boolean(summaryResult.ok && summaryResult.message);
    // The trail reads cause, then effect: the Router's decision goes in here, before
    // advanceStage appends its own line. A failed summary is named as such — the
    // same decision would otherwise read alike whether or not anything moved.
    nextState = logDecision(nextState, decision.decision, summarized ? decision.reason : 'summary_failed', stage);
    if (summarized) {
      const summary = summaryResult.message;
      nextState = advanceStage(nextState, decision, pack);
      if (nextState.meta.sessionComplete) {
        // The closing stage: its summary is the last thing said before the end screen.
        reply = summary;
        // A summary used as it came, off its shape (it asked something) — on record.
        transitionFailure = summaryResult.failure ?? null;
      } else {
        // currentHistory ends on the person's own answer, so the opener's messages
        // need no appended turn; the summary it follows rides in its prompt.
        const opener = await completeStageOpener(nextState, currentHistory, { after: summary }, deps);
        if (opener.aborted) return calledOff(state);
        usage = addUsage(usage, opener.usage);
        // The opener's failure first; else the summary's, when it was used off its
        // shape (router-guard, 16.12.2026: dropped until then). Technical only.
        transitionFailure = opener.failure ?? summaryResult.failure ?? null;
        reply = `${summary}\n\n${opener.message}`;
      }
    } else {
      // Summary generation failed (e.g., rate limit): stay, with nothing lost — the
      // stage is still covered and the Router decides the transition again next
      // turn. The person gets the interviewer's own question, not a notice: an
      // interview never stops for a technical hiccup, and no turn is content-free
      // (Ran, 24.10.2026; test-plan §א item 3). The failure is still reported.
      transitionFailure = summaryResult.failure ?? null;
      reply = result.message || summaryResult.message || 'רגע — לא הצלחתי לסכם כרגע, ננסה שוב עוד מעט.';
    }
  }

  if (decision.decision === Decision.SHOW_BOARD) {
    const boardResult = await complete({
      stage: decisionStage,
      systemPrompt: buildBoardPrompt({ state: nextState, prompts, pack }),
      messages,
      mode: 'board',
    });
    if (boardResult.aborted) return calledOff(state);
    // The board is presented, and the decision starts here: whatever was scored
    // for the choice and for the package test BEFORE the board is cleared, so the
    // Router closes only on a choice made facing it (router.js; Transition
    // Protocol §7ג: the deciding question comes after the board). Without this a
    // score given while the goal was being worded stayed at 2 — a reported 0
    // never lowers a touched slot — and the turn after the board ended the
    // interview whatever the person answered (router-guard, 22.12.2026). Only
    // the two scores: the goal stands, and so does what the record holds.
    //
    // And with them everything else a choice made before the board had written:
    // its sharpness (a `vague` reported then would hold the stage against a
    // sharp choice made facing the board, which reports no type of its own), the
    // change measure, and the chosen option with its gain and cost — a second
    // choice would otherwise carry the first one's package (router-guard,
    // 22.12.2026).
    //
    // The rows are the model's when it sent any. When it sent none — the call
    // failed, or came back as words alone — and options WERE gathered, the code
    // lays them out itself, one row an option, in the person's words as they
    // were reported: the table is the code's to show (DecisionBoard.jsx), and
    // "the board was presented" must not be true of an empty one. The failure
    // goes on record like a summary's. With nothing gathered there is nothing to
    // lay out (the options stage ended on its load guard): the board is empty,
    // as it always was there, and the stage is not held for it.
    const sent = boardRows(boardResult.evaluation?.board);
    const gathered = (nextState.basket ?? []).map((o) => o?.text).filter((t) => typeof t === 'string' && t.trim());
    const rows = sent.length ? sent : gathered.map((option) => ({ option: option.trim(), pro: '', con: '' }));
    if (!sent.length && gathered.length) {
      transitionFailure = boardResult.failure ?? {
        kind: 'board_no_rows',
        status: null,
        requestId: null,
        stage: decisionStage,
        mode: 'board',
        attempt: 1,
        detail: 'the board came back with no rows; the code laid out the gathered options',
      };
    } else {
      transitionFailure = boardResult.failure ?? null;
    }
    nextState = {
      ...nextState,
      board: rows,
      decision: {},
      coverage: {
        ...nextState.coverage,
        [decisionKey]: { ...nextState.coverage[decisionKey], board_presented: 2, sharp_decision: 0, package_test: 0 },
      },
      meta: {
        ...nextState.meta,
        kpi: { ...nextState.meta.kpi, decisionType: null, differsFromAutomatic: null },
      },
    };
    usage = addUsage(usage, boardResult.usage);
    reply = (boardResult.ok && boardResult.message) || 'הנה האפשרויות שאספנו. במה אתה בוחר?';
  }

  if (decision.decision === Decision.REOPEN) {
    nextState = {
      ...nextState,
      meta: {
        ...nextState.meta,
        currentStage: decision.targetStage ?? nextState.meta.currentStage,
        questionCount: 0,
        saturationCount: 0,
        // A stray question on this very turn would otherwise be "corrected" against
        // the stage we just left (see advanceStage).
        offStage: null,
        mergeAttempt: null,
      },
      coverage: {
        ...nextState.coverage,
        [decisionKey]: { ...nextState.coverage[decisionKey], board_presented: 0 },
      },
    };
    // Anchored Re-open opener: the question must explain why we returned and tie to
    // what the user just raised (core-assumptions §2). currentHistory already ends on
    // the user's turn, so no confirmation nudge is appended.
    const opener = await completeStageOpener(nextState, currentHistory, {
      situation: reopenSituation(decision),
    }, deps);
    if (opener.aborted) return calledOff(state);
    usage = addUsage(usage, opener.usage);
    reply = opener.message;
    // Like the opener of a forward move: one that failed, or was withheld for
    // the words it carried, leaves the static opener on screen — and says so in
    // the failure report (router-guard, 22.12.2026: this path reported nothing).
    transitionFailure = opener.failure ?? transitionFailure;
  }

  if (decision.decision === Decision.SESSION_COMPLETE) {
    nextState = {
      ...nextState,
      meta: {
        ...nextState.meta,
        sessionComplete: true,
        kpi: {
          ...nextState.meta.kpi,
          // The stage the session ends in — the decision stage when it closes the
          // interview. Keyed by the current stage, so a turn after a closing
          // stage ended it never writes its count over the decision's.
          questionsPerStage: {
            ...nextState.meta.kpi.questionsPerStage,
            [stageAt(pack, nextState.meta.currentStage)?.key ?? decisionKey]: nextState.meta.questionCount,
          },
        },
      },
    };
  }

  // Record the decision for the guide-mode trail. A transition logged itself above,
  // ahead of advanceStage's own line, so the trail reads cause, then effect.
  if (decision.decision !== Decision.REQUEST_CONFIRMATION) {
    nextState = logDecision(nextState, decision.decision, decision.reason, stage);
  }

  // The registrar's question counts as asked only if the person was asked it: the
  // interviewer's own reply, as it came. A transition (summary + opener), a board,
  // a re-open or a failed call put something else in its place, and then the
  // clarification is open again for the next turn — and the next turn is not the
  // second of a streak. A question the check deferred (`deferred`, above) gets the
  // same: it counted as asked in the streak, so the streak goes back the same way,
  // and a transition leaves "yes" and "no" with the same streak (router-guard,
  // 16.12.2026).
  // The mark of the put-off goes the same way: the person saw neither question,
  // and the clarification is as "no" would have left it.
  if ((commanded || deferred) && !(result.ok && reply === result.message)) {
    const id = (commanded ?? wanted).id;
    const prev = nextState.clarifications?.[id];
    const reopened = prev && (commanded ? { ...prev, askedTurn: null, askedStage: null } : withoutDeferral(prev));
    nextState = {
      ...nextState,
      meta: { ...nextState.meta, registrarAsk: null, registrarAskStreak: streak },
      ...(prev ? { clarifications: { ...nextState.clarifications, [id]: reopened } } : {}),
    };
  }

  // A turn that went through clears the mark of a lost one (`held`, above).
  nextState = { ...nextState, meta: { ...nextState.meta, usage, lostTurn: null } };
  // `failure` is technical metadata for the error report (null on a good turn).
  // The adapter builds it and carries no interview content in it — see
  // describeUpstream in model.js and principle 6.
  return {
    nextState,
    reply,
    decision: decision.decision,
    failure: result.failure ?? transitionFailure ?? null,
    registrar: registrarRun,
    registrarFailure: registrar.failure ?? null,
    // Whether the person's message continued the answer before the last question
    // (continuation.js), for guide mode; and the check's failure, for the error
    // report. Never read by the Router.
    continuation: continuation.continuation,
    continuationFailure: continuation.failure ?? null,
    failedReplies,
    // The model id the API says answered this turn's question; null on the mock.
    model: result.model ?? null,
    // What "what the last answer added" was taken against this turn, for guide
    // mode to show the same list the interviewer read. In memory only.
    since,
    // Which of the two strategies the interviewer chose for the question the
    // person saw (Ran, 22.12.2026: every turn it chooses between מיצוי, more on
    // the context at hand, and הרחבה, a new topic of the stage). Null when the
    // question was set for it — the registrar's, or a return to the question
    // before a continued answer — when something else took the reply's place (a
    // transition, the board, a re-open, a failed call), and when the model named
    // none. For guide mode, in memory only: no rule of the Router reads it, and
    // it is not written to the state.
    strategy: !commanded && !returnTo && result.ok && reply === result.message ? (ev.strategy ?? null) : null,
  };
}

// How many entities the registrar's record holds — its ledger, its cast and its
// edges. Used only to say how many NEW ones a turn added: a correction to an
// existing one, the setting, groups and forks are not counted.
function recordSize(state) {
  const r = state?.eventRecord ?? {};
  const n = (o) => Object.keys(o ?? {}).length;
  return n(r.beats) + n(r.stances) + n(r.emotions) + n(state?.actorMap) + n(state?.edges);
}

// Low-level opener: produce the opening message + the raw usage of the call. The
// first question of the (re-)opened stage must DEPART FROM the user's own words
// (anchored in the story just told), not a generic prompt. `opts.situation` frames a
// Re-open. Falls back to the static signpost if generation is unavailable (mock / no
// key / API error). The code still owns the transition; this only phrases the question.
async function completeStageOpener(state, history, opts = {}, deps) {
  const { pack, prompts, complete } = requireDeps(deps, 'completeStageOpener');
  const stage = state.meta.currentStage;
  const result = await complete({
    stage,
    systemPrompt: buildOpenerPrompt({ stage, state, situation: opts.situation, after: opts.after, prompts, pack }),
    // Must end with a user turn (no assistant prefill); buildOpenerMessages appends
    // the user's confirmation only when the history ends on an assistant turn.
    messages: buildOpenerMessages(formatHistory(history)),
    mode: 'opener',
    // The opener reads the conversation, where the person's own sentence stands
    // two answers up: one that anchors its question in it is sent back once, and
    // one that still does is not shown — the static opener below takes its place.
    ...notHandedBack(state, pack, stage, history),
  });
  const message = result.ok && result.message ? result.message : signpostForStage(stage, pack);
  // A failed opener falls back to the static signpost, which looks like a normal
  // turn on screen. Without this the degradation is invisible — exactly the class
  // of silent failure the error report exists to catch. A call the shell called
  // off says so in `aborted`, the same mark every other call of the turn is read by.
  return { message, usage: result.usage, failure: result.failure ?? null, aborted: Boolean(result.aborted) };
}

// One line of the guide-mode trail (meta.decisionLog).
function logDecision(state, decision, reason, stage) {
  return {
    ...state,
    meta: {
      ...state.meta,
      decisionLog: appendDecisionLog(state.meta.decisionLog, { decision, reason: reason ?? '', stage }),
    },
  };
}

// Forward-transition opener as a call of its own — folds the call's usage into
// state and returns the opening message. Until 24.10.2026 the shell called this
// when the person confirmed a summary; the turn loop now opens the next stage
// itself (completeStageOpener, above), and this stays in the engine's API for
// harnesses and tests.
export async function generateStageOpener(state, history, opts = {}, deps) {
  const { message, usage, failure } = await completeStageOpener(state, history, opts ?? {}, deps);
  return {
    nextState: {
      ...state,
      meta: { ...state.meta, usage: addUsage(state.meta.usage ?? EMPTY_USAGE, usage) },
    },
    message,
    failure: failure ?? null,
  };
}

// Is "את" in a reply the person? For someone the intake addresses in the feminine,
// yes; for anyone else it is the word before an object. An interview that asks
// for no form of address cannot say which it is (the parents' interviewer turns
// to "את" once the parent's own words show a mother), so there it is read as the
// person always: the wide reading costs a wrong catch, the narrow one lets a
// quotation through (router-guard, 22.12.2026). It is used for replies only: no
// score, gate or counter is computed from it, and which question of the registrar
// is asked does not read it. A reply caught by it whose repair call fails ends the
// way any failed call does — a lost turn, or a summary that waits one turn.
function addressedAsShe(state, pack) {
  const asksForAddress = Boolean(pack?.intake?.questions?.some((q) => q?.address));
  return asksForAddress ? addressOf(state, pack) === 'female' : true;
}

// The words a turn or an opener of `stage` does not say back to the person: what
// they said themselves under a slot the pack bars from display, when that slot
// belongs to another stage. In the slot's own stage what is done with it is that
// stage's instructions; and what the interviewer itself offered there is not the
// person's sentence (handedBack.js). The interviewer's own notes of a barred slot
// count too, when they repeat what the person said in the conversation — so the
// guard still has the sentence when the registrar filed it somewhere else; each
// sentence of a note is the person's or not on its own, and counts only when it
// comes back as a whole sentence, never by a run of its words (handedBack.js,
// barredWords). A field
// of the request only when there is something to guard, so an interview that bars
// nothing sends what it always did.
function notHandedBack(state, pack, stage, history) {
  const said = (Array.isArray(history) ? history : []).filter((m) => m?.role === 'user' && typeof m.content === 'string').map((m) => m.content);
  const she = addressedAsShe(state, pack);
  const words = barredWords(state, pack, { exceptStage: stage, ownedOnly: true, said, she });
  return words.length ? { neverQuote: words, ...(she ? { neverQuoteShe: true } : {}) } : {};
}

// What a shell may hand back as `baseline`: the `since` a lost turn returned.
// Anything else — nothing, a bare state from a shell written before 22.12.2026, a
// state that is itself mid-way through a lost turn — is not used.
function keptSince(v) {
  return Boolean(
    v &&
      typeof v === 'object' &&
      v.state &&
      typeof v.state === 'object' &&
      v.state.meta &&
      v.state.meta.lostTurn == null &&
      typeof v.recorded === 'boolean'
  );
}

// The rows of a reported board that can be drawn: an object with an option in
// words. Anything else a model put in the array is dropped rather than drawn as
// an empty line of the table.
function boardRows(reported) {
  if (!Array.isArray(reported)) return [];
  return reported.filter((row) => row && typeof row === 'object' && typeof row.option === 'string' && row.option.trim());
}

// Frame a Re-open so the opener explains why we returned to an earlier stage and
// anchors in what the user just raised. A merge always re-opens the collector
// stage (router.js), so its number is the decision's target — 6 in Think Twice.
function reopenSituation(decision) {
  if (decision.reason === 'empty_basket') {
    return `חזרה לשלב האפשרויות (${decision.targetStage}): עוד לא נאספה אף אפשרות, ואין מתוך מה לבחור. עגן את הפתיח במה שהמשתמש אמר זה עתה, והזמן אותו להציע אפשרות ראשונה. אל תתייחס לזה כסגירה.`;
  }
  if (decision.reason === 'merge') {
    return `חזרה לשלב החלופות (${decision.targetStage}): המשתמש העלה פעולת "גם וגם" ממשית וברת-ביצוע. עגן את הפתיח בפעולה שהוא העלה — הוסף אותה לסל האפשרויות והזמן אותו להמשיך לבחון חלופות. אל תתייחס לזה כסגירה.`;
  }
  return `חזרה לשלב ${decision.targetStage} כדי להשלים מידע שהתברר כחסר או סותר. עגן את הפתיח במה שעלה זה עתה, והבהר מה נשלים כאן.`;
}
