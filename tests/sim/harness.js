// Headless simulations of an interview: a scripted person against the engine, the
// way the shell runs it, with a trace of every turn (CLAUDE.md: "סימולציות
// מראיין-מול-פרסונה (headless)"; Ran, 8.12.2026: "תסמלץ בדיקות שיש בהן את כל מצבי
// הקצה … צריך לוודא שהרשם מתערב ומשלים, ושאחר כך הראיון חוזר למסלול").
//
// Two ways to supply the model side:
//   · `scriptedComplete({ interviewer, registrar, … })` — deterministic replies for
//     the mock runs in tests/sim/*.test.js;
//   · any `complete` (the real adapter, for the opt-in live personas).
// The harness keeps the history the shell keeps — the person's words, the
// interviewer's reply, or a NOTICE after a lost turn (src/ui/lostTurn.js) — and
// can send the same words again, as the shell's "נסה שוב" does.

import { createEngine } from '../../src/core/engine.js';
import { parseResponse } from '../../src/core/responseParser.js';
import { keptAfter } from '../../src/ui/lostTurn.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

export const fourTexts = { ...fourPrompts, stages: Object.fromEntries(four.stages.map((st) => [st.key, `[${st.key}]`])) };

// What the adapter hands back for each kind of outage (model.js). The texts are the
// adapter's; the loop passes them on as the notice.
export const OUTAGE = {
  network: { ok: false, error: 'x', message: 'בעיית תקשורת. בדוק חיבור לאינטרנט.', evaluation: null, usage: null, failure: { kind: 'network', status: null } },
  http: { ok: false, error: 'x', message: 'שגיאה בחיבור למודל. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'http', status: 529 } },
  refusal: { ok: false, error: 'refusal', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'refusal', status: 200 } },
  truncated: { ok: false, error: 'turn_truncated', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'truncated', status: 200 } },
  parse: { ok: false, error: 'no_json', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'parse_failed', status: 200 } },
  unauthorized: { ok: false, error: 'unauthorized', unauthorized: true, message: 'צריך סיסמת גישה כדי להמשיך.', evaluation: null, usage: null, failure: { kind: 'unauthorized', status: 401 } },
};

const pick = (list, i) => list[Math.min(i, list.length - 1)];

// A deterministic model. Each script is a list, one entry per call of that kind
// (the last repeats), or a function of the call index. Interviewer entries:
//   { message, evaluation }      a reply (new_info defaults to true)
//   { fail: 'network' | … }      an outage (OUTAGE)
//   { salvaged: 'ומה קרה אז?' }  a plain question the adapter rescued
// Registrar entries are reports (the JSON the registrar returns), or { fail: kind }
// for a failed registrar call, or { prose: '…' } for a reply that is not a report.
// Summary / opener / board entries: { message } or { fail: true }.
export function scriptedComplete({ interviewer = [], registrar = [{}], summary = [], opener = [], board = [] } = {}) {
  const seen = [];
  const n = { turn: 0, registrar: 0, summary: 0, opener: 0, board: 0 };
  const entry = (script, i) => (typeof script === 'function' ? script(i) : pick(script, i));
  const complete = async (req) => {
    seen.push(req);
    const mode = req.mode ?? 'turn';
    if (mode === 'registrar') {
      const step = entry(registrar, n.registrar++) ?? {};
      if (step.fail) return OUTAGE[step.fail] ?? OUTAGE.http;
      if (step.prose) return { ok: true, raw: step.prose, message: null, evaluation: null, usage: null };
      return { ok: true, raw: JSON.stringify(step), message: null, evaluation: null, usage: null };
    }
    if (mode === 'summary') {
      const step = entry(summary, n.summary++) ?? { message: 'אז הבנתי ש…' };
      if (step.fail) return { ok: false, error: 'x', message: 'שגיאה בחיבור למודל. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'http', status: 529, mode: 'summary' } };
      return { ok: true, message: step.message ?? 'אז הבנתי ש…', evaluation: null, usage: null };
    }
    if (mode === 'opener') {
      const step = entry(opener, n.opener++) ?? { message: 'ומה חשבת?' };
      if (step.fail) return { ok: false, error: 'x', message: null, evaluation: null, usage: null, failure: { kind: 'http', status: 529, mode: 'opener' } };
      return { ok: true, message: step.message ?? 'ומה חשבת?', evaluation: null, usage: null };
    }
    if (mode === 'board') {
      const step = entry(board, n.board++) ?? { message: 'הנה האפשרויות. במה אתה בוחר?' };
      if (step.fail) return { ok: false, error: 'x', message: null, evaluation: null, usage: null, failure: { kind: 'http', status: 529, mode: 'board' } };
      return { ok: true, message: step.message, evaluation: { board: step.rows ?? [] }, usage: null };
    }
    const step = entry(interviewer, n.turn++) ?? { message: 'ומה עוד?', evaluation: {} };
    if (step.fail) return OUTAGE[step.fail] ?? OUTAGE.http;
    if (step.salvaged) {
      return { ok: true, salvaged: true, message: step.salvaged, evaluation: null, usage: null, failure: { kind: 'parse_failed', status: 200, detail: 'no_json; salvaged' } };
    }
    return { ...parseResponse(JSON.stringify({ message: step.message, evaluation: { new_info: true, ...(step.evaluation ?? {}) } })), usage: null };
  };
  return { complete, seen };
}

export const systemText = (req) =>
  typeof req.systemPrompt === 'string' ? req.systemPrompt : `${req.systemPrompt?.stable ?? ''}\n${req.systemPrompt?.volatile ?? ''}`;

// Run a person's script through an engine. `person` is a list of utterances; the
// string 'נסה שוב' sends the previous words again (the shell's retry). Returns the
// trace, the final state and history, and every request the model side saw.
export async function simulate({ pack = four, prompts = fourTexts, complete, person, maxTurns = 60, state: initial = null }) {
  const seen = [];
  const wrapped = async (req) => {
    seen.push(req);
    return complete(req);
  };
  const e = createEngine({ pack, prompts, complete: wrapped });
  let state = initial ?? e.createState();
  let history = [];
  const trace = [];
  let sent = 0;
  let lostFrom = null;

  for (const words of person) {
    if (state.meta.sessionComplete || trace.length >= maxTurns) break;
    const firstCall = seen.length;
    let base;
    let text;
    if (words === 'נסה שוב') {
      const spoken = history.filter((m) => m.role !== 'notice');
      const idx = spoken.length - 1;
      if (idx < 0 || spoken[idx].role !== 'user') throw new Error('nothing to send again');
      base = spoken.slice(0, idx);
      text = spoken[idx].content;
      history = spoken;
    } else {
      base = history;
      text = words;
      history = [...history, { role: 'user', content: text }];
      sent += 1;
    }
    const before = state;
    // As the shell does (App.jsx), by the shell's own rule (lostTurn.js): what a
    // lost turn returned to compare with goes back to the engine on the turn
    // after it, and any turn that goes through drops it.
    const r = await e.runTurn(state, base, text, { baseline: lostFrom });
    lostFrom = keptAfter(lostFrom, { lost: r.lost, unauthorized: r.unauthorized, since: r.since });
    state = r.nextState;
    const calls = seen.slice(firstCall);
    const turnReq = calls.find((q) => (q.mode ?? 'turn') === 'turn');
    const sys = turnReq ? systemText(turnReq) : '';
    if (r.unauthorized) {
      history = history.slice(0, -1);
    } else {
      history = [...history, r.lost ? { role: 'notice', content: r.reply } : { role: 'assistant', content: r.reply }];
    }
    trace.push({
      turn: trace.length + 1,
      said: text,
      retry: words === 'נסה שוב',
      stageBefore: before.meta.currentStage,
      stage: state.meta.currentStage,
      decision: r.decision,
      reply: r.reply,
      lost: Boolean(r.lost),
      unauthorized: Boolean(r.unauthorized),
      failure: r.failure?.kind ?? null,
      questions: state.meta.questionCount,
      saturation: state.meta.saturationCount,
      offStage: state.meta.offStage,
      asked: state.meta.registrarAsk ? state.meta.registrarAsk.id : null,
      streak: state.meta.registrarAskStreak ?? 0,
      open: Object.values(state.clarifications ?? {}).filter((c) => !c.settled).map((c) => c.id),
      signals: state.meta.signals,
      aperture: state.meta.questionAperture,
      resistance: state.meta.resistanceFlag ?? null,
      threads: (state.meta.savedThreads ?? []).map((t) => t.topic),
      registrar: r.registrar
        ? { ran: r.registrar.ran, error: r.registrar.error, added: r.registrar.added, behind: r.registrar.behind, caughtUp: r.registrar.caughtUp, attempts: r.registrar.attempts, held: r.registrar.held }
        : null,
      log: state.meta.decisionLog ?? [],
      directive: sys.includes('שאלת הרשם'),
      correction: sys.includes('תיקון מסלול'),
      // Which of the two strategies the interviewer chose (Ran, 22.12.2026).
      strategy: r.strategy ?? null,
      modelRead: turnReq ? turnReq.messages : null,
      complete: Boolean(state.meta.sessionComplete),
    });
  }
  return { trace, state, history, seen, engine: e, sent };
}

// The Router's view of a state — what a lost turn must leave untouched.
export const routerView = (s) => ({
  stage: s.meta.currentStage,
  questions: s.meta.questionCount,
  saturation: s.meta.saturationCount,
  coverage: s.coverage,
  signals: s.meta.signals,
  offStage: s.meta.offStage,
  aperture: s.meta.questionAperture,
  complete: Boolean(s.meta.sessionComplete),
});

// The record as the drawing reads it: the beats in the order the map places them.
export const beatsInOrder = (engine, state) =>
  engine.buildMap(state).stations?.map((n) => n.id) ?? [];
