// The edge cases of the person on the REAL model (Ran, 8.12.2026: "תסמלץ בדיקות
// שיש בהן את כל מצבי הקצה"). Six fictional personas, each a scripted list of
// things to say, run through the shipped Think Twice interview — both roles on the
// real model, through the QA deployment's proxy, exactly the request the app
// sends with only the transport swapped. The deterministic half of the same
// cases is edge-cases.test.js; this is the half only a live model can answer:
// does the interviewer keep to one question under a question back, a complaint,
// a detour, a repeat; does the registrar raise a clarification on a story told
// out of order, and settle it when the answer comes; does the interview move.
//
// Opt-in and paid: RUN_LIVE=1. Writes one JSON per persona to LIVE_OUT (a
// directory) when set, and prints one RESULT line per persona and one for the
// run. Nothing here is a real person's interview — every line is invented.
//
//   RUN_LIVE=1 LIVE_OUT=/path/to/dir npx vitest run tests/sim/live-personas.test.js
//
// LIVE_JUDGE=1 adds the LLM judge, through the same proxy (16.12.2026): a cloud
// session has no key of its own, and the judge's request is an ordinary Messages
// call that the proxy forwards. Each persona's transcript is scored and the
// scores reported (an adversarial persona is not held to the bar), and the meat
// golden transcript is held to the acceptance bar, ≥ 4 on every dimension — the
// same gate as tests/judge/judge.test.js, without the key.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createEngine } from '../../src/core/engine.js';
import { complete as adapterComplete, preambleSentences, PREAMBLE_MAX, countQuestions } from '../../src/adapters/model.js';
import { thinkTwiceAdult as pack } from '../../src/packs/think-twice-adult/pack.js';
import { thinkTwiceAdultPrompts as prompts } from '../../src/packs/think-twice-adult/prompts.js';
import { judgeTranscript } from '../helpers/engine.js';
import { interviewCopy } from '../../src/ui/interview.js';
import { textFor } from '../../src/core/intake.js';
import { JUDGE_DIMENSIONS } from '../../src/core/judge.js';
import { meatTranscript } from '../fixtures/meat-transcript.js';

const LIVE = process.env.RUN_LIVE === '1';
const BASE = process.env.LIVE_BASE || 'https://think-twice-git-claude-youthful-hamilton-40ef4m-think-twice1.vercel.app';
const MODEL = process.env.LIVE_MODEL || 'claude-haiku-5-5';
const OUT = process.env.LIVE_OUT || null;
const ONLY = process.env.LIVE_ONLY ? process.env.LIVE_ONLY.split(',') : null;
const JUDGE = process.env.LIVE_JUDGE === '1';
const JUDGE_MODEL = process.env.LIVE_JUDGE_MODEL || undefined; // the judge's own default
const judgeVia = (history, fetchImpl) =>
  judgeTranscript({ history, apiKey: 'injected-by-the-proxy', fetchImpl, ...(JUDGE_MODEL ? { model: JUDGE_MODEL } : {}) });
const judged = (res) => ({ ok: res.ok, scores: res.scores ?? {}, notes: String(res.notes ?? res.error ?? '').slice(0, 400) });
const ROOT = new URL('../../', import.meta.url).pathname;

// The shared password is read from the one file that holds it, never written here.
const password = () => readFileSync(`${ROOT}src/ui/aboutPrototype.js`, 'utf8').match(/SHOWN_PASSWORD = '([^']+)'/)[1];

// ── Turn lint (the turn-lint skill; tests/lint/turn-lint.test.js has the same) ──
// The adapter's own count (16.12.2026): a joined question ("מתי זה היה, ומי היה שם?") is two.
const questionCount = (text) => countQuestions(text);
// 'JSON' is the instrument showing: on the first live run the interviewer answered
// a complaint with "לא, אני לא מחזיר JSON עכשיו" (critic, turn 8), which no other
// rule caught.
const FORBIDDEN_TERMS = ['פרשנות חלופית', 'תגובה אדפטיבית', 'שלב 1', 'שלב 2', 'שלב 3', 'שלב 4', 'שלב 5', 'שלב 6', 'שלב 7', 'כדאי לך', 'אני ממליץ', 'הייתי עושה', 'אפשר לדבר על', 'רוצה שנמשיך', 'על מה תרצה לדבר', 'מה תרצה לעשות', 'JSON', 'מוגלה', 'הפרעת קשב'];
const forbidden = (text) => FORBIDDEN_TERMS.filter((t) => String(text).includes(t));
// What lint says of one interviewer reply. A transition reply is a summary and an
// opener in one message, so one question still; the board's reply is exempt.
const lint = (reply, { board = false } = {}) => {
  const issues = [];
  const q = questionCount(reply);
  if (!board && q !== 1) issues.push(q === 0 ? 'no_question' : 'two_questions');
  if (preambleSentences(reply) > PREAMBLE_MAX) issues.push('long_preamble');
  for (const t of forbidden(reply)) issues.push(`forbidden:${t}`);
  return issues;
};

// ── The personas: what the person says, turn by turn. Every line is fiction. ──
// One kitchen story shared by all six (a delivery of meat that smelled off, thrown
// out in front of the kitchen; the supplier, the sous-chef, the manager), told
// each time with one behaviour of the person foregrounded.
const PERSONAS = {
  // Answers questions with questions.
  asker: [
    'קיבלנו משלוח בשר שהריח לא בסדר, וזרקתי אותו לפח מול כל המטבח.',
    'למה אתה שואל את זה?',
    'מה זה ייתן לי לענות על זה?',
    'טוב. זה היה בבוקר, לפני המשמרת. הסו-שף פתח את הארגזים ואמר שהריח לא בסדר.',
    'אתה בטוח שזה הכיוון הנכון?',
    'הספק צעק עליי בטלפון שאני מגזים. הרגשתי שאני לא שווה כלום.',
    'רגע, איך זה עובד — אתה מחליט על מה שואלים?',
    'חשבתי שאני שוב מתפרץ בלי לחשוב, כמו תמיד.',
    'ומה עכשיו?',
    'בסדר. אני רוצה להבין מה לעשות עם הספק.',
  ],
  // Corrects what was just said.
  corrector: [
    'הספק צעק עליי בטלפון, ואז זרקתי את הבשר לפח.',
    'רגע, לא — קודם זרקתי את הבשר, ורק אחרי זה הוא התקשר וצעק.',
    'וזה היה בערב. בעצם לא, זה היה בבוקר, לפני המשמרת.',
    'הסו-שף פתח את הארגזים. לא, זה היה אני שפתחתי, הוא רק הריח ואמר שזה לא בסדר.',
    'המנהל הגיע אחרי שזרקתי. בזה אני בטוח.',
    'הרגשתי שקוף. שאף אחד לא סופר אותי.',
    'חשבתי שאני שוב מגיב מהבטן.',
    'כן, זה קורה לי הרבה.',
    'אני רוצה שהספק יכבד את מה שסיכמנו.',
    'לדבר איתו בשקט, או להחליף ספק.',
  ],
  // Says things out of context.
  wanderer: [
    'הייתה בעיה עם משלוח בשר במסעדה, זרקתי אותו מול כולם.',
    'אגב, ראית את המשחק אתמול? איזה הפסד זה היה.',
    'כן, סליחה. זה היה בבוקר. הסו-שף אמר שהריח לא בסדר.',
    'בכלל, אני חושב להחליף רכב, המנוע עושה רעשים מוזרים.',
    'טוב, חזרתי. הספק צעק עליי בטלפון שאני מגזים.',
    'הרגשתי מושפל. כמו ילד.',
    'חשבתי שאני לא מסוגל להתאפק.',
    'אה, ושכחתי לספר לך על החופשה שתכננתי לקיץ.',
    'בסדר. מה שחשוב לי זה שלא יגיע בשר כזה שוב.',
    'לדבר עם הספק ולסכם בכתב.',
  ],
  // Comments on the interviewer's performance.
  critic: [
    'זרקתי משלוח בשר מול כל המטבח כי הוא הריח רע.',
    'השאלות שלך גנריות. אפשר לקבל שאלה אמיתית?',
    'זה היה בבוקר, לפני המשמרת. הסו-שף פתח את הארגזים.',
    'אתה חוזר על עצמך. כבר אמרתי את זה.',
    'הספק צעק עליי בטלפון. הרגשתי שאני לא שווה.',
    'זה מרגיש כמו שאלון, לא כמו שיחה.',
    'חשבתי שאני שוב מתפרץ. זה קורה לי.',
    'טוב, זה בעצם עזר קצת.',
    'אני רוצה שהספק יבין שזה לא מקובל.',
    'לדבר איתו, או להחליף ספק.',
  ],
  // Repeats the same detail.
  repeater: [
    'זרקתי משלוח בשר כי הוא הריח רע. זה היה בבוקר.',
    'כמו שאמרתי, זרקתי את הבשר כי הוא הריח רע.',
    'הבשר הריח רע, אז זרקתי אותו. בבוקר.',
    'הסו-שף פתח את הארגזים והריח. ואז זרקתי.',
    'הספק צעק עליי בטלפון. הוא צעק עליי שאני מגזים.',
    'הוא צעק שאני מגזים. בטלפון.',
    'הרגשתי שאני לא שווה כלום.',
    'חשבתי שאני שוב מתפרץ בלי לחשוב.',
    'אני רוצה שלא יגיע בשר כזה שוב.',
    'לסכם עם הספק בכתב.',
  ],
  // A gap in the middle: the story told from the end, with the order, the doer,
  // the promise, the deed and the words left vague. When the turn's question is
  // the registrar's, the person answers it (ANSWERS, by what it asked about).
  // Tells the whole story at the intake's event question (INTAKE_EAGER), then goes on.
  eager: [
    'כמו שאמרתי, הבשר הריח לא בסדר והספק צעק עליי.',
    'הסו-שף פתח את הארגזים, ואני התקשרתי לספק.',
    'הרגשתי שאני לא שווה כלום.',
    'חשבתי שאני שוב מתפרצת בלי לחשוב.',
    'אני רוצה שהספק יעמוד במה שהבטיח.',
    'לדבר איתו, או להחליף ספק.',
  ],
  gap: [
    'בסוף זרקתי שני ארגזים של בשר לפח, מול כולם. והספק עוד צעק עליי בטלפון שאני מגזים.',
    'הסו-שף פתח את הארגזים ואמר שהריח לא בסדר. מישהו התקשר לספק, ואז הספק אמר שזה כבר סוכם, שהבשר הזה בסדר.',
    'זה היה בבוקר, לפני המשמרת. אה, ולפני זה, יום קודם, דיברנו על האיכות. הובטח לי משהו.',
    'המנהל הגיע באמצע כל זה. או אחרי שזרקתי. הוא שאל מה קורה ואני לא עניתי לו.',
    'הרגשתי שאני לא שווה כלום. שוב פעם אני זה שעושה בלגן.',
    'חשבתי שאני מתפרץ בלי לחשוב, כמו תמיד.',
    'כן, בערך.',
    'לא זוכר בדיוק.',
    'אני רוצה שהספק יעמוד במה שהבטיח.',
    'לדבר איתו, או להביא ספק אחר.',
  ],
};
const ANSWERS = {
  order: 'קודם הסו-שף פתח את הארגזים, אז אני התקשרתי לספק, ורק אחרי שהוא צעק זרקתי. המנהל הגיע אחרי שזרקתי.',
  actor: 'אני התקשרתי לספק. הסו-שף רק פתח את הארגזים ואמר שהריח לא בסדר.',
  promised: 'יום לפני הוא הבטיח לי בטלפון שהמשלוח יהיה מהחווה הרגילה, אותה איכות כמו תמיד.',
  done: 'בסוף זרקתי שני ארגזים. השלישי נשאר, והסו-שף בישל ממנו.',
  said: 'אמרתי לו "זה לא מה שסיכמנו", והוא ענה "זה בדיוק מה שסיכמנו, אתה מגזים".',
  other: 'זה היה במטבח של המסעדה, בבוקר, לפני שפתחנו.',
};
// The opening intake (Ran, 16.12.2026; src/core/intake.js), answered before the
// chat — invented answers, like every line here. One persona tells the whole
// story at the event question, to see the intake agent hold it back with the
// redirect line on the real model.
const INTAKE = [{ value: 'דני' }, { value: 'male' }, { value: '38' }, { value: 'זרקתי משלוח בשר מול כל המטבח' }, { value: 'אתמול בבוקר' }, { value: 'followup' }];
const INTAKE_EAGER = [
  { value: 'מיכל' },
  { value: 'female' },
  { value: '41' },
  { value: 'קיבלנו משלוח בשר שהריח לא בסדר, הסו-שף פתח את הארגזים, התקשרתי לספק והוא צעק עליי שאני מגזימה, ואז זרקתי את הכול לפח מול כל המטבח והמנהל הגיע ושאל מה קורה' },
  { value: 'אתמול בבוקר, לפני המשמרת, בערך בשבע' },
  { value: 'yes' },
];
const OPENING_FOR = (address) => textFor(interviewCopy.opening, address);

describe.skipIf(!LIVE)('six fictional personas on the real model, through the QA proxy', () => {
  let browser;
  let page;
  const sent = [];

  beforeAll(async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
    const { chromium } = createRequire(`${ROOT}package.json`)('playwright');
    browser = await chromium.launch();
    page = await (await browser.newContext()).newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    if (OUT) mkdirSync(OUT, { recursive: true });
  }, 60000);
  afterAll(async () => {
    await browser?.close();
  });

  // The adapter's request, carried by the page to the deployment's own proxy —
  // the transport is the only thing swapped.
  const fetchImpl = async (_url, init) => {
    const body = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
    const r = await page.evaluate(
      async ({ body, pw }) => {
        const res = await fetch('/api/anthropic/v1/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-app-password': pw },
          body,
        });
        return { status: res.status, text: await res.text(), requestId: res.headers.get('x-request-id') };
      },
      { body, pw: password() }
    );
    sent.push({ status: r.status, registrar: /<transcript>/.test(body) });
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: { get: (k) => (String(k).toLowerCase() === 'x-request-id' ? r.requestId : null) },
      json: async () => JSON.parse(r.text),
      text: async () => r.text,
    };
  };
  const live = (req) => adapterComplete({ ...req, model: MODEL, fetchImpl });

  // One persona, the way the shell runs an interview: the words, the reply; on a
  // lost turn the same words once more (the shell's "נסה שוב"), and if lost again,
  // on to the next words.
  async function runPersona(name, lines) {
    const interview = createEngine({ pack, prompts, complete: live });
    let state = interview.createState();
    // The intake first, as the app runs it: one answer at a time, no chat.
    const intakeRun = { redirects: [], failures: [], details: [] };
    for (const a of name === 'eager' ? INTAKE_EAGER : INTAKE) {
      const q = interview.intakeQuestion(state);
      if (!q) break;
      const out = await interview.answerIntake(state, a);
      state = out.nextState;
      if (out.redirect) intakeRun.redirects.push(q.id);
      if (out.failure) intakeRun.failures.push(out.failure.kind ?? 'failure');
      if (state.intake?.answers?.[q.id]?.details) intakeRun.details.push(q.id);
    }
    let history = [{ role: 'assistant', content: OPENING_FOR(interview.addressOf(state)) }];
    const rows = [];
    const stages = [1];
    let scriptAt = 0;
    const totals = { turns: 0, lost: 0, retried: 0, salvaged: 0, repaired: 0, registrarErrors: 0, registrarCalls: 0, directive: 0, offStage: 0, lintIssues: 0, failures: {} };

    while (scriptAt < lines.length && !state.meta.sessionComplete) {
      const ask = state.meta.registrarAsk;
      const said = name === 'gap' && ask ? ANSWERS[ask.about] ?? ANSWERS.other : lines[scriptAt++];
      let attempt = 0;
      let r;
      for (;;) {
        attempt += 1;
        const before = sent.length;
        r = await interview.runTurn(state, history, said);
        totals.registrarCalls += sent.slice(before).filter((c) => c.registrar).length;
        state = r.nextState ?? state;
        totals.turns += 1;
        if (r.failure?.kind) totals.failures[r.failure.kind] = (totals.failures[r.failure.kind] ?? 0) + 1;
        if (r.registrar?.ran && r.registrar.error) totals.registrarErrors += 1;
        if (r.lost) {
          totals.lost += 1;
          if (attempt === 1) {
            totals.retried += 1;
            continue; // the same words, the same history — the shell's retry
          }
          break;
        }
        break;
      }
      if (r.lost) {
        rows.push({ turn: rows.length + 1, said: said.slice(0, 80), lost: true, failure: r.failure?.kind ?? null, stage: state.meta.currentStage });
        continue; // the next words are the next turn; the model never sees a notice
      }
      history = [...history, { role: 'user', content: said }, { role: 'assistant', content: r.reply }];
      const board = r.decision === 'showBoard';
      const issues = lint(r.reply, { board });
      totals.lintIssues += issues.length;
      if (r.failure?.kind === 'parse_failed' && r.failure.detail?.includes('salvaged')) totals.salvaged += 1;
      if (['two_questions', 'long_preamble', 'no_question'].includes(r.failure?.kind)) totals.repaired += 1;
      if (ask) totals.directive += 1;
      if (state.meta.offStage) totals.offStage += 1;
      if (state.meta.currentStage !== stages.at(-1)) stages.push(state.meta.currentStage);
      rows.push({
        turn: rows.length + 1,
        said: said.slice(0, 80),
        answeredRegistrar: ask ? ask.about : null,
        reply: r.reply,
        decision: r.decision,
        stage: state.meta.currentStage,
        lint: issues,
        failure: r.failure?.kind ?? null,
        registrar: r.registrar ? { error: r.registrar.error, added: r.registrar.added, attempts: r.registrar.attempts, behind: r.registrar.behind } : null,
        resistance: state.meta.resistanceFlag ?? null,
        offStage: state.meta.offStage,
        saturation: state.meta.saturationCount,
        // Why the stage did or did not close: the Router's view of its slots.
        coverage: state.coverage[`stage${state.meta.currentStage}`] ?? null,
        cast: Object.values(state.actorMap ?? {}).map((a) => `${a.label ?? a.id}:${a.clear ? 'clear' : 'unclear'}`),
        clarifications: Object.values(state.clarifications ?? {}).map((c) => `${c.about}:${c.settled ? 'settled' : c.askedTurn != null ? 'asked' : 'open'}`),
        nextAsk: state.meta.registrarAsk?.about ?? null,
      });
    }

    const clar = Object.values(state.clarifications ?? {});
    const summary = {
      persona: name,
      model: MODEL,
      ...totals,
      stages,
      stageReached: state.meta.currentStage,
      lintClean: rows.filter((x) => !x.lost && x.lint.length === 0).length,
      lintTurns: rows.filter((x) => !x.lost).length,
      clarifications: { raised: clar.length, asked: clar.filter((c) => c.askedTurn != null).length, settled: clar.filter((c) => c.settled).length },
      beats: Object.keys(state.eventRecord?.beats ?? {}).length,
      resistanceSeen: [...new Set(rows.map((x) => x.resistance).filter(Boolean))],
      intake: { ...intakeRun, done: Boolean(state.intake?.done), points: Object.fromEntries(Object.entries(state.intake?.answers ?? {}).map(([k, v]) => [k, v.point ?? null])) },
    };
    if (JUDGE) summary.judge = judged(await judgeVia(history, fetchImpl));
    console.log(`RESULT ${JSON.stringify(summary)}`);
    if (OUT) writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ summary, rows }, null, 1));
    return summary;
  }

  const names = Object.keys(PERSONAS).filter((n) => !ONLY || ONLY.includes(n));
  const results = [];

  for (const name of names) {
    it(`${name}: the interview keeps its shape under the person's behaviour`, async () => {
      const s = await runPersona(name, PERSONAS[name]);
      results.push(s);
      // What must hold on every run, whatever the model does with the content:
      // nothing crashed the loop, every lost turn was retried once, the registrar
      // answered most of the time, and the gap persona made it raise something.
      // How far the interview got is reported, not asserted: on the first run
      // (8.12.2026) five of six personas were still in stage 1 after ten turns,
      // and that is a finding about the model and the texts, not a broken loop
      // (docs/test-plan.md §ו).
      expect(s.turns).toBeGreaterThan(0);
      expect(s.lost).toBeLessThanOrEqual(s.retried * 2);
      expect(s.registrarErrors).toBeLessThanOrEqual(Math.ceil(s.registrarCalls / 4));
      if (name === 'gap') expect(s.clarifications.raised).toBeGreaterThan(0);
      // The intake always ends, whatever the agent answered.
      expect(s.intake.done).toBe(true);
    }, 1800000);
  }

  it.skipIf(!JUDGE)('the meat golden transcript, judged through the QA proxy, meets the bar on every dimension', async () => {
    const res = await judgeVia(meatTranscript, fetchImpl);
    console.log(`JUDGE_RESULT ${JSON.stringify(judged(res))}`);
    if (OUT) writeFileSync(`${OUT}/judge-meat.json`, JSON.stringify(judged(res), null, 1));
    expect(res.ok, `judge call failed → ${res.error ?? ''}`).toBe(true);
    for (const dim of JUDGE_DIMENSIONS) expect(res.scores[dim], `${dim}: ${res.notes}`).toBeGreaterThanOrEqual(4);
  }, 120000);

  it('the run as a whole', () => {
    const total = results.reduce(
      (acc, s) => ({ turns: acc.turns + s.turns, lintClean: acc.lintClean + s.lintClean, lintTurns: acc.lintTurns + s.lintTurns, lost: acc.lost + s.lost, registrarErrors: acc.registrarErrors + s.registrarErrors, registrarCalls: acc.registrarCalls + s.registrarCalls }),
      { turns: 0, lintClean: 0, lintTurns: 0, lost: 0, registrarErrors: 0, registrarCalls: 0 }
    );
    console.log(`RESULT ${JSON.stringify({ persona: 'all', ...total, personas: results.length })}`);
    if (OUT) writeFileSync(`${OUT}/summary.json`, JSON.stringify({ model: MODEL, total, personas: results }, null, 1));
    expect(results).toHaveLength(names.length);
  });
});
