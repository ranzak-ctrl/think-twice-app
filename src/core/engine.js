// The engine — one interview, composed.
//
// docs/interview-platform-plan.md: the engine is the craft of interviewing; the
// pack is the professional model of one interview. createEngine binds the two,
// with a model adapter, into the object a shell runs an interview through:
//
//   pack      the interview's structure, as data   (src/packs/<id>/pack.js)
//   prompts   the interview's texts                (shape: promptBuilder.js)
//   complete  the model call                       (adapters/model.js in the browser)
//
// Nothing here imports a prompt or an adapter (principle 4). The browser build
// composes in src/ui/interview.js; a test, a simulation or a server composes its
// own. The one pack the core still reaches on its own is the transitional
// DEFAULT_PACK in pack.js, which phase 2 of the plan removes. Two interviews are two engines — which one a person gets is
// the shell's decision (plan §2א), never the engine's.
//
// Refuses to build on a pack or texts it cannot run: a broken interview stops
// here, before anyone has typed a word, instead of mis-routing a real person.

import { validatePack, validatePrompts, mapSource } from './pack.js';
import { REGISTRAR_ENABLED } from './promptBuilder.js';
import { checkGuidelines } from './guidelines.js';
import { createState, appendDecisionLog } from './state.js';
import { route, Decision } from './router.js';
import { pendingIntake, answerIntake, addressOf, withoutPrivateAnswers, withoutPrivateWords, exportWords } from './intake.js';
import { runTurn, generateStageOpener, addUsage } from './session.js';
import { buildMap } from './storyMap.js';
import { preCheck } from '../safety/index.js';
import { renderEvent } from './eventView.js';

export function createEngine({ pack, prompts, complete } = {}) {
  const packCheck = validatePack(pack);
  if (!packCheck.ok) {
    throw new Error(`createEngine: the pack cannot run — ${[...packCheck.errors, ...packCheck.limits].join('; ')}`);
  }
  const promptCheck = validatePrompts(pack, prompts);
  if (!promptCheck.ok) {
    throw new Error(`createEngine: the pack's texts are incomplete — ${promptCheck.errors.join('; ')}`);
  }
  // The super file and this interview's specific file must compose: nothing
  // locked overridden, nothing required missing, no stray text outside a block.
  const g = checkGuidelines(prompts.guidelines);
  if (!g.ok) {
    throw new Error(`createEngine: the interviewer's guidelines do not compose — ${g.errors.join('; ')}`);
  }
  // Conditional on the switch, which is why it is checked here and not in pack.js:
  // with the registrar on, every turn starts with its call. An interview that runs
  // without it says so with `registrar: null` (the parents' interview did until
  // 16.10.2026, when it got its own registrar). A missing or empty text is still refused — that is a text
  // lost on the way, and it would drop the registrar without anyone deciding to.
  if (
    REGISTRAR_ENABLED &&
    prompts.registrar !== null &&
    (typeof prompts.registrar !== 'string' || !prompts.registrar.trim())
  ) {
    throw new Error('createEngine: the registrar is switched on and the pack has no registrar text (null opts out on purpose)');
  }
  // A map drawn from the registrar's record needs a registrar to write it. An
  // interview that opts out of the registrar and still asks for a record map would
  // draw only the fallback cubes from the interviewer's findings, never the story —
  // a contradiction in the pack, refused here. (With the registrar switched off
  // globally, REGISTRAR_ENABLED, the record map falls back the same way on purpose:
  // that is the kill switch, not a pack's choice, and refusing it would break the
  // registrar-off row. Since 24.10.2026 BOTH shipped interviews draw from the
  // record, so the switch now also degrades the Think Twice drawing to one fallback
  // cube per scored slot — the cubes the interviewer reports in `nodes` are drawn
  // by nobody. The interview itself runs on; only the drawing thins. Recorded, not
  // chosen: a reported fallback would bring back the second store Ran closed.)
  if (mapSource(pack) === 'record' && prompts.registrar === null) {
    throw new Error("createEngine: the pack's map draws from the registrar's record, and this interview opts out of the registrar");
  }
  if (typeof complete !== 'function') {
    throw new Error('createEngine: `complete` (the model call) is required');
  }

  const deps = { pack, prompts, complete };
  // The words the testers' export withholds, once per state: the export passes
  // every part of itself through them, the drawing word by word.
  const exported = new WeakMap();
  const wordsOf = (state) => {
    if (!state || typeof state !== 'object') return exportWords(state, pack);
    if (!exported.has(state)) exported.set(state, exportWords(state, pack));
    return exported.get(state);
  };
  return {
    pack,
    prompts,
    createState: () => createState(pack),
    route: (state) => route(state, pack),
    // `signal` (an AbortSignal) rides on every model call of the turn — the
    // registrar's, the interviewer's, the check for a continued answer, a summary
    // and an opener — so a shell can call the whole turn off: a message sent while
    // the model is working replaces the turn (src/ui/gather.js, 16.12.2026). The
    // shell then drops whatever the turn returns; nothing it wrote is kept.
    // `baseline` — what a lost turn returned as its `since` (the state it started
    // from, whether its registrar pass recorded the answer, the earlier answers
    // recorded with it), kept by the shell and handed back on the turn after it,
    // so that "what the last answer added" still covers what the registrar wrote
    // on the lost turn (session.js; src/ui/lostTurn.js, keptAfter). Used only
    // while a lost turn stands; a shell that keeps none loses that one list.
    runTurn: (state, history, userText, { signal, baseline } = {}) =>
      runTurn(state, history, userText, {
        ...deps,
        ...(signal ? { complete: (req) => complete({ ...req, signal }) } : {}),
        ...(baseline ? { baseline } : {}),
      }),
    // The safety layer's own check, for a shell that holds a message back before
    // the turn (gather.js): a message in acute distress is not held, it goes now.
    // The turn checks every message again, whatever the shell does.
    acuteDistress: (text) => !preCheck(String(text ?? '')).safe,
    generateStageOpener: (state, history, opts) => generateStageOpener(state, history, opts, deps),
    // The intake (Ran, 16.12.2026; intake.js): the question to ask now, or null;
    // one answer, safety-checked and recorded; and the person's form of address.
    intakeQuestion: (state) => pendingIntake(state, pack),
    answerIntake: async (state, input) => {
      const out = await answerIntake(state, input, deps, { stopDecision: Decision.SAFETY_STOP, appendLog: appendDecisionLog });
      // The intake agent's call goes on the same cost meter as every other.
      if (!out.usage || !out.nextState?.meta) return out;
      const meta = out.nextState.meta;
      return { ...out, nextState: { ...out.nextState, meta: { ...meta, usage: addUsage(meta.usage ?? { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, calls: 0 }, out.usage) } } };
    },
    addressOf: (state) => addressOf(state, pack),
    // The state with the intake's private answers (the name) withheld, for every
    // file but the person's own (Ran, 16.12.2026).
    withoutPrivate: (state) => withoutPrivateAnswers(state, pack),
    // Any other part of that file a model wrote (its replies, the drawing), with the
    // name withheld wherever it stands as a word. The person's own words are not
    // passed through this.
    withoutPrivateWords: (value, state) => withoutPrivateWords(value, wordsOf(state)),
    // The two projections a shell shows, bound to this interview's pack: what the
    // map may draw and the account may recite depends on which slots the pack bars,
    // so a shell that drew through these cannot apply another interview's rules.
    buildMap: (state) => buildMap(state, pack),
    renderEvent: (state, opts = {}) => renderEvent(state, { ...opts, pack }),
  };
}
