// The registrar — the model call that assembles the event, and nothing else.
//
// Ran's three roles, 18.9.2026:
//   הרשם     — ממוקד בבנייה של סיפור שלם ומדויק
//   המראיין  — ממוקד בבחירת השאלה האפקטיבית ביותר לקידום בניית הסיפור
//   ה-Router — ממוקד בניתוב הראיון בין המראיינים + זיהוי הפערים מול slots
//
// And the purpose behind all three: THE INTERVIEW EXISTS TO BUILD THE EVENT, not
// to leave it scattered across the accumulated insights of seven interviewers.
//
// ── WHAT THIS IS NOT ──
// It gives no scores. `coverage` stays the interviewer's, exactly as before — Ran:
// "מה רמת הכיסוי, הכל כרגיל". It has no `message` field, which is not a rule to
// remember but a structural fact: there is no channel through which it could
// address the person even if a prompt told it to. And it never decides a
// transition: the Router reads `coverage` and `meta`, neither of which this writes.
//
// The one exception is the one that already existed and that CLAUDE.md blesses:
// the code derives the cast's slot from the cast's clarity (deriveActorsScore) and
// the Router refuses to advance the gated stage on a muddled cast — `actors` and
// stage 1 in Think Twice, wherever a pack puts its castClarity component. The
// registrar now holds the cast, so it feeds that gate — the model still does not
// score it, the code does.
//
// ── RAW MATERIAL: THE TRANSCRIPT, NOT THE INTERVIEWER'S EXTRACTION ──
// Settled 18.9.2026. Extract-then-assemble is a lossy relay — a graph built from a
// summary of a summary — and it leaves the interviewer carrying exactly the load
// that drove evaluator.md to v6 and v7. The material is still what the INTERVIEW
// produced: without the question the interviewer chose, the sentence would not
// have been said. The registrar reads it at the source instead of through a relay.
//
// It reads a TURN PAIR, not an answer alone: "מה היא אמרה כשענתה לך?" → "שזה כבר
// סוכם" needs the question to resolve what "זה" refers to.
//
// And it reads it AS A DOCUMENT (8.12.2026): one message holding the transcript,
// not the conversation's own turns. Handed the turns, it sat in the interviewer's
// seat and answered the person — promptBuilder.js, buildRegistrarMessages, has
// the evidence and the shape.
//
// ── THE LOOP IS SERIAL ──
//   registrar folds the answer → interviewer reads the updated story → asks
// Parallel would hand the interviewer the story as of the PREVIOUS turn. Ran's
// cycle is explicit that it gets the updated one, and he is right: the next
// question should be asked about the picture that includes what was just said.
// The cost is that the person's wait adds instead of being absorbed by max(), and
// that cost is clinical as well as technical — design/brief.md:33 has them
// arriving overwhelmed. Mitigated by the registrar writing nothing for the person:
// its output is a short JSON delta, so its call is the cheap one.
//
// ── PORTABILITY (CLAUDE.md principle 4) ──
// `completeImpl` is injected rather than imported, following judge.js, which
// CLAUDE.md names as the pattern to copy. So this module has no platform
// dependency and runs under plain Node.

import {
  mergeBeats,
  mergeStances,
  mergeEmotions,
  mergeSetting,
  createEventRecord,
} from './eventRecord.js';
import {
  mergeActorMap,
  mergeEdges,
  mergeGroups,
  mergeOpenForks,
  mergeClarifications,
  deriveActorsScore,
  recordGapObservation,
} from './state.js';
import { DEFAULT_PACK, castOf } from './pack.js';
import { privateWords } from './intake.js';

// The keys of a registrar report, and the stores they land in.
const REPORT_LISTS = {
  beats: 'beats',
  stances: 'stances',
  emotions: 'emotions',
  actors: 'actors',
  edges: 'edges',
  groups: 'groups',
  open_forks: 'openForks',
  gap_observations: 'gapObservations',
  // What the registrar could not settle from the transcript, for the interviewer
  // to ask in its name (Ran, 8.12.2026; state.js mergeClarifications).
  clarifications: 'clarifications',
};

// A key the report does not have, that plainly means one it does. Seen live
// (8.12.2026): a stance reported under `stance_updates`, whole and well-formed,
// and dropped without a word because nothing reads that key. The items are the
// same shape and every store validates what it is handed, so they are folded
// into the list they belong to — and the key is still named in the turn's notice,
// so that how often the model does this stays visible. The names this pattern
// can match are a closed list of this file's own words, which is why they may be
// named at all (see `unknown` below).
const FOLDED = /^(beat|stance|emotion|actor|edge|group|open_fork|gap_observation|clarification)_(?:updates?|corrections?|changes?)$/;
const FOLD_TARGET = {
  beat: 'beats',
  stance: 'stances',
  emotion: 'emotions',
  actor: 'actors',
  edge: 'edges',
  group: 'groups',
  open_fork: 'open_forks',
  gap_observation: 'gap_observations',
  clarification: 'clarifications',
};

// Parse the registrar's reply. Deliberately NOT responseParser.parseResponse: that
// one requires a `message` field and fails without one. The registrar has no
// message by design, so its envelope is different and so is its parser.
//
// `unknown` is what the report carried beyond its own keys: `folded`, the names
// of the keys that were folded in (FOLDED — a closed vocabulary), and `other`,
// HOW MANY keys nothing reads. Those are counted and never named: a key is
// written by the model, which was reading the person's words, and a key such as
// `boss_humiliated_me` is the person's story in an identifier (router-guard,
// 8.12.2026). So nothing here is model output.
//
// An object with none of the report's keys is not a report — `{"message": "…"}`
// is the registrar answering the person in JSON — and is refused as
// `not_a_report`, so it takes the second try like any reply that is not one.
// `{}` is a report: nothing new to record.
export function parseRegistrarResponse(raw) {
  const text = String(raw ?? '')
    .trim()
    .replace(/^```(?:json)?\n?/, '')
    .replace(/\n?```$/, '')
    .trim();
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { ok: false, error: 'no_json' };

  let obj;
  try {
    obj = JSON.parse(match[0]);
  } catch {
    return { ok: false, error: 'invalid_json' };
  }
  // `[]`, `"…"` and `null` cannot reach here — the match starts at a brace — but a
  // report is an object, and saying so costs one line.
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, error: 'no_json' };

  const arr = (v) => (Array.isArray(v) ? v : []);
  const lists = Object.fromEntries(Object.keys(REPORT_LISTS).map((k) => [k, arr(obj[k])]));
  const folded = [];
  let known = 0;
  let other = 0;
  for (const key of Object.keys(obj)) {
    if (key === 'setting' || key in REPORT_LISTS) {
      known += 1;
      continue;
    }
    const m = key.match(FOLDED);
    if (!m) {
      other += 1;
      continue;
    }
    lists[FOLD_TARGET[m[1]]] = [...lists[FOLD_TARGET[m[1]]], ...arr(obj[key])];
    if (!folded.includes(key)) folded.push(key);
  }
  if (other && !known && !folded.length) return { ok: false, error: 'not_a_report' };

  return {
    ok: true,
    deltas: {
      setting: obj.setting && typeof obj.setting === 'object' ? obj.setting : null,
      ...Object.fromEntries(Object.entries(REPORT_LISTS).map(([k, store]) => [store, lists[k]])),
    },
    unknown: { folded, other },
  };
}

// Fold one registrar report into the StateDocument. Every store it writes already
// owns its own validation — this routes, it does not re-validate. The pack says
// which slot references are real, which slots are barred from display, and where
// the cast is gated; runRegistrar passes the interview's own.
export function applyRegistrar(state, deltas, turn = 0, pack = DEFAULT_PACK) {
  if (!deltas) return state;
  let record = state.eventRecord ?? createEventRecord();
  if (deltas.setting) record = mergeSetting(record, deltas.setting);
  if (deltas.beats?.length) record = mergeBeats(record, deltas.beats, pack);
  if (deltas.stances?.length) record = mergeStances(record, deltas.stances, pack);
  if (deltas.emotions?.length) record = mergeEmotions(record, deltas.emotions, pack);

  let next = { ...state, eventRecord: record };

  // The cast, AT ANY STAGE. session.js gated this on `stage === 1`, which froze the
  // cast at the end of stage 1 — and stage5-transform.md then "picks a character
  // from the map" and learns the most significant thing the interview learns about
  // anyone, with nowhere to write it back. The registrar holds the cast for the
  // whole interview, so the freeze goes.
  //
  // The derivation stays code-side and unchanged: the cast's slot — the one the
  // pack's castClarity component names, `stage1.actors` in Think Twice — comes from
  // the cast's clarity, never from a number a model reported. Deriving it outside
  // that stage is harmless — the Router reads a stage's coverage only while standing
  // in it — and is correct if a Re-open ever brings the interview back there. An
  // interview with no cast gate keeps the cast for the map and the account, and
  // derives nothing.
  if (deltas.actors?.length) {
    next = mergeActorMap(next, deltas.actors, { selfWords: privateWords(next, pack) });
    const cast = castOf(pack);
    if (cast) {
      next = {
        ...next,
        coverage: {
          ...next.coverage,
          [cast.key]: { ...next.coverage[cast.key], [cast.slot]: deriveActorsScore(next.actorMap) },
        },
      };
    }
  }

  if (deltas.edges?.length) next = mergeEdges(next, deltas.edges, pack);
  if (deltas.groups?.length) next = mergeGroups(next, deltas.groups, pack);
  if (deltas.openForks?.length) next = mergeOpenForks(next, deltas.openForks);

  // What it could not settle. Stored here; WHICH one the interviewer is made to ask,
  // and when, is session.js's (the code decides, the registrar reports).
  if (deltas.clarifications?.length) next = mergeClarifications(next, deltas.clarifications);

  // Contradiction against past versions of the story. Ran raised this as a Router
  // job; it is the registrar's, because the registrar is the only component that
  // holds version N against version N-1 — the interviewing model that reports these
  // today has no stable picture to compare against. It lands in `gaps`, which is
  // hidden intelligence and never surfaced (gap-management §1), and which the
  // Router does not read. Whether it ever should is questions-for-natali §14.
  for (const obs of deltas.gapObservations ?? []) {
    next = recordGapObservation(next, obs, turn);
  }
  return next;
}

// Run one registrar pass. Returns { state, usage, calls, attempts, error, failure,
// notice, failedReplies } — never throws, and on any failure returns the state
// untouched. `notice` is not a failure and is never reported as one: the pass
// succeeded, and its report carried keys the record does not have —
// { folded: [names from the closed list], other: a count }. It is for the guide
// panel and the readable export. `failure` is technical metadata for the error report, in the
// adapter's shape and with no interview content: the adapter's own when the call
// failed, or one built here when the reply did not parse. Without it a failing
// registrar was invisible — the interview carried on without the story, exactly
// as it does when there was nothing to record (Ran, 16.10.2026: "הרשם … לא נראה
// שהוא עובד").
//
// A registrar failure MUST NOT cost the person their turn. The interview can run
// without an assembled story, so a bad parse or a network error degrades to the
// interview without one instead of stopping it. The error is returned for the
// guide trail. (A missing registrar TEXT is not a runtime failure any more: the
// engine refuses to be composed without it while the switch is on — engine.js.)
//
// ── ONE MORE TRY WHEN THE REPLY IS NOT A REPORT ──
// A reply that does not parse is asked for once more, with the same request and
// nothing added to it: the model answers afresh, and a second reading of the same
// document usually comes back as the JSON the first should have been. One retry,
// not a loop — the person is waiting behind this call — and not for a call that
// FAILED (the network, the proxy, a reply cut at its ceiling): the adapter already
// said why, and asking again would say it again.
//
// ── WHAT IT ANSWERED, KEPT FOR THE ONE WHO DEBUGS IT ──
// `failedReplies` is the text of each reply that could not be used: one that did
// not parse, and one the adapter kept from a call that failed with a reply in
// hand (cut at its ceiling). It is interview
// content — the model was reading the person's words — so it is NOT in `failure`
// and never reaches the error report or a log (principle 6). It travels beside
// them, in memory, to the readable export a tester takes in guide mode: on
// 23.11.2026 the registrar failed 23 times and there was no way to learn what it
// had said instead.
export const REGISTRAR_ATTEMPTS = 2;

// Token tallies of the calls one pass made, as one usage object in the API's own
// field names — what session.js adds to the session's total.
function sumUsage(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    out[k] = typeof v === 'number' && typeof out[k] === 'number' ? out[k] + v : (out[k] ?? v);
  }
  return out;
}

export async function runRegistrar({ state, messages, systemPrompt, completeImpl, turn = 0, stage, pack = DEFAULT_PACK }) {
  const idle = { usage: null, calls: 0, attempts: 0, failure: null, notice: null, failedReplies: [] };
  if (!systemPrompt || !messages?.length || typeof completeImpl !== 'function') {
    return { ...idle, state, error: 'not_configured' };
  }
  const failed = (kind, detail, requestId = null, attempt = 1) => ({ kind, status: null, requestId, stage, mode: 'registrar', attempt, detail });

  let usage = null;
  let calls = 0;
  let parseError = null;
  let requestId = null;
  const failedReplies = [];
  for (let attempt = 1; attempt <= REGISTRAR_ATTEMPTS; attempt++) {
    let result;
    try {
      result = await completeImpl({ stage, systemPrompt, messages, mode: 'registrar' });
    } catch (err) {
      return { ...idle, state, usage, calls, attempts: attempt, failedReplies, error: 'call_failed', failure: failed('exception', 'the registrar call threw', null, attempt) };
    }
    calls += 1;
    usage = sumUsage(usage, result?.usage ?? null);
    if (!result?.ok) {
      // A call can fail with a reply in hand — one cut at its ceiling. The adapter
      // keeps it (model.js, rawReplies); it belongs with the rest of what could
      // not be used.
      for (const r of result?.rawReplies ?? []) {
        failedReplies.push({ attempt, error: typeof r?.error === 'string' ? r.error : 'unusable', raw: String(r?.raw ?? '') });
      }
      return {
        ...idle,
        state,
        usage,
        calls,
        attempts: attempt,
        failedReplies,
        // A code only. On an HTTP error the adapter's `error` is the raw response
        // body; the failure's kind says the same thing without it (router-guard).
        error:
          typeof result?.error === 'string' && /^[a-z_]{1,40}$/.test(result.error)
            ? result.error
            : (result?.failure?.kind ?? 'call_failed'),
        failure: result?.failure ?? failed('call_failed', 'the registrar call failed', null, attempt),
      };
    }

    const raw = result.raw ?? result.message ?? '';
    const parsed = parseRegistrarResponse(raw);
    if (parsed.ok) {
      // The report was read, and it carried keys the record does not have. Not a
      // failure — what it did say is in the record — but worth a line: a key
      // nothing reads is material the model meant to record and did not.
      const { folded, other } = parsed.unknown;
      const notice = folded.length || other ? { folded, other, attempt } : null;
      return {
        state: applyRegistrar(state, parsed.deltas, turn, pack),
        usage,
        calls,
        attempts: attempt,
        error: null,
        failure: null,
        notice,
        failedReplies,
      };
    }
    parseError = parsed.error;
    requestId = result.requestId ?? null;
    failedReplies.push({ attempt, error: parsed.error, raw: String(raw) });
  }

  return {
    ...idle,
    state,
    usage,
    calls,
    attempts: REGISTRAR_ATTEMPTS,
    failedReplies,
    error: parseError,
    failure: failed('registrar_parse', `registrar reply: ${parseError} (after ${REGISTRAR_ATTEMPTS} attempts)`, requestId, REGISTRAR_ATTEMPTS),
  };
}
