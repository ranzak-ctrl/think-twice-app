// A whole interview on the REAL model, from the intake to the decision, with a
// simulated interviewee — the live checklist of docs/test-plan.md §ב, which until
// 16.12.2026 was only ever walked by hand ("להריץ ראיון אמיתי ולוודא").
//
// The interviewer, the registrar and every helper call are the app's own requests,
// through the deployment's proxy (tests/helpers/liveProxy.js). The interviewee is
// a second model call that plays one invented person from a character sheet: it
// reads the conversation as a document and writes his next answer, answering what
// was asked and no more. Nothing here is a real person's interview.
//
// What it checks, item by item (§ב):
//   1. the stages move: every stage is reached, none is left by the load guard;
//   2. saturation is counted (reported: a rich story may close every stage on
//      coverage and never need it);
//   3. every hand-over carries a real summary (no `summary_failed` that stuck);
//   4. cross-stage capture (reported: a later stage's slot above 0 before it opens);
//   5. slots reach 2 (reported per stage when it closed);
//   6. turn lint on every reply: one question, short preamble, no forbidden words;
//   7. the emotion delta: intensity recorded at stage 3 and again at stage 5;
//   8. re-entry: the interview file sealed and opened by the deployment's own
//      endpoint, brought up by upgradeSession, gives back the state and the
//      history unchanged — and the interview continues from it.
// And the acceptance bar's own: the interview ends in a decision that is not
// vague, and no turn was lost for good. LIVE_JUDGE=1 scores the whole transcript.
//
// Opt-in and paid: RUN_LIVE=1. LIVE_OUT=<dir> writes full-interview.json.
//   RUN_LIVE=1 LIVE_OUT=/path npx vitest run tests/sim/live-full-interview.test.js

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createEngine } from '../../src/core/engine.js';
import { complete as adapterComplete } from '../../src/adapters/model.js';
import { sealInterview, openInterviewFile } from '../../src/adapters/interviewFile.js';
import { buildInterviewFile, upgradeSession } from '../../src/ui/sessionExport.js';
import { thinkTwiceAdult as pack } from '../../src/packs/think-twice-adult/pack.js';
import { thinkTwiceAdultPrompts as prompts } from '../../src/packs/think-twice-adult/prompts.js';
import { thinkTwiceAdultMigrations as migrations } from '../../src/packs/think-twice-adult/migrations.js';
import { intensityStages, intensityKey } from '../../src/core/pack.js';
import { interviewCopy } from '../../src/ui/interview.js';
import { textFor } from '../../src/core/intake.js';
import { judgeTranscript } from '../helpers/engine.js';
import { openProxy } from '../helpers/liveProxy.js';
import { lintTurn } from '../helpers/liveLint.js';

const LIVE = process.env.RUN_LIVE === '1';
const MODEL = process.env.LIVE_MODEL || 'claude-haiku-5-5';
const PERSONA_MODEL = process.env.LIVE_PERSONA_MODEL || MODEL;
// To weigh a split (16.12.2026): the registrar on its own model, the rest on MODEL.
const REGISTRAR_MODEL = process.env.LIVE_REGISTRAR_MODEL || MODEL;
const OUT = process.env.LIVE_OUT || null;
const JUDGE = process.env.LIVE_JUDGE === '1';
const MAX_TURNS = Number(process.env.LIVE_MAX_TURNS || 90);

// ── The person: invented, every word ──
const NAME = 'אבי';
const INTAKE = [
  { value: NAME },
  { value: 'male' },
  { value: '38' },
  { value: 'זרקתי משלוח בשר מול כל המטבח' },
  { value: 'ביום שלישי בבוקר' },
  { value: 'followup' },
];

const SHEET = `אתה אבי, בן 38, אחראי משמרת במטבח של מסעדה בחיפה. יש לך הפרעת קשב (אובחנת בגיל 30), אבל אתה לא משתמש במילים מקצועיות.

מה קרה (יום שלישי, בשבע בבוקר, לפני המשמרת):
- יום קודם, ביום שני, דיברת בטלפון עם שמעון, הספק הקבוע. הוא הבטיח שהמשלוח יהיה מהחווה הרגילה, באותה איכות כמו תמיד. לא ביקשת את זה בכתב, וגם שכחת לבדוק את אישור ההזמנה כשהגיע במייל.
- בבוקר הגיעו שלושה ארגזים. רוני, הסו-שף, פתח אותם ואמר שהריח לא בסדר.
- התקשרת לשמעון. אמרת לו "זה לא מה שסיכמנו". הוא ענה "זה בדיוק מה שסיכמנו, אתה מגזים", והרים את הקול.
- צעקת עליו בטלפון, ניתקת, ואז זרקת שני ארגזים לפח מול כל המטבח. הארגז השלישי נשאר, ורוני בישל ממנו.
- אורית, המנהלת, נכנסה אחרי שזרקת ושאלה מה קורה. לא ענית לה ויצאת לעשן.
- איפה זה עומד היום: שמעון לא עונה לטלפונים. אורית ביקשה לדבר איתך ביום ראשון. הארגזים שזרקת עלו בערך 1,800 שקל.

מה חשבת ולמה (רק כשנשאל):
- חשבת ששמעון מנצל אותך כי הוא יודע שאתה לא בודק דברים עד הסוף.
- מה זה אמר עליך: שוב אתה זה שמתפוצץ ועושה בלגן, ושאי אפשר לסמוך עליך. ("אני תמיד זה שמפשל" — את זה אתה אומר רק אם שואלים אותך ישירות מה זה אומר עליך.)
- אם המראיין מציע שזה קשור לאופן שבו הראש שלך עובד — אימפולסיביות, לשכוח לבדוק — אתה מקבל את זה בהקלה: "כן, זה באמת ככה אצלי. זה קצת מרגיע לשמוע."

מה הרגשת:
- כעס, ואחר כך בושה מול הצוות. אם שואלים כמה חזק, מ-1 עד 10, ברגע ההוא: 8.
- זה הזכיר לך את אבא שלך, שהיה צועק עליך כשהיית שוכח דברים.

איך הגבת ואיך היית רוצה להגיב:
- הגבת מיד: צעקה, ניתוק, זריקה.
- היית רוצה לעצור, לצלם את הבשר, ולהתקשר לשמעון רק אחרי שנרגעת.

זווית אחרת (רק כשנשאל):
- אולי שמעון קיבל סחורה גרועה מהחווה ובעצמו היה תחת לחץ. אולי זו טעות שלו ולא זלזול בך.
- אם שואלים כמה חזק הכעס עכשיו, מ-1 עד 10: 5.

מה אפשר לעשות (רק כשנשאל):
- להתקשר לשמעון ברוגע ולבקש החלפה של שני הארגזים או זיכוי.
- לסכם איתו בכתב את דרישות האיכות.
- לבדוק כל משלוח בקבלה עם רשימה קצרה.
- לדבר עם אורית על ספק נוסף.
- לא לעשות כלום ולהמשיך כרגיל — גם זו אפשרות, אבל היא לא מוצאת חן בעיניך.

המטרה שלך: שהמטבח יקבל בשר באיכות שסוכמה, בלי שתתפוצץ מול כולם.
כשמציגים לך אפשרויות ומבקשים לבחור: אתה בוחר להתקשר לשמעון ביום ראשון בעשר בבוקר, אחרי הפגישה עם אורית, ולבקש החלפה של שני הארגזים ואת דרישות האיכות בכתב.
אם שואלים מה תעשה אם הוא יסרב: תגיד לאורית באותו יום שאתה רוצה לבדוק ספק אחר עד סוף החודש.
אם שואלים אם אתה בטוח, או מה עלול לעצור אותך: אתה בטוח. מה שעלול לעצור אותך זה שתשכח — אז תשים תזכורת בטלפון כבר היום.`;

const PERSONA_SYSTEM = `You play one person in a Hebrew interview. The interview is real software under test; you are the simulated interviewee. Everything you need about him is in the character sheet below.

Rules:
- Write only his next answer, in Hebrew, in the first person, as he would type it in a chat: one to three short sentences, plain spoken Hebrew.
- Answer what the interviewer asked, and only that. Do not tell parts of the story he was not asked about; the interviewer has to ask for them.
- When the interviewer reflects something back, say whether it is right, in his words.
- When asked for a number from 1 to 10, give the number from the sheet.
- When something is not on the sheet, answer briefly and consistently with it. Never contradict the sheet.
- Never ask the interviewer for advice, never say you are a model, never write quotation marks around the whole answer, no lists, no markdown.
- Do not write his name or any label before the answer: only the words he types.

Character sheet:
${SHEET}`;

const OPENING_FOR = (address) => textFor(interviewCopy.opening, address);

describe.skipIf(!LIVE)('a whole interview on the real model, with a simulated interviewee (test-plan §ב)', () => {
  let proxy;

  beforeAll(async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
    proxy = await openProxy();
    if (OUT) mkdirSync(OUT, { recursive: true });
  }, 60000);
  afterAll(async () => {
    await proxy?.close();
  });

  // The person's next words: the conversation as a document, his answer back.
  async function personaSays(history) {
    const lines = history
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => `${m.role === 'user' ? NAME : 'מראיין'}: ${m.content}`)
      .join('\n\n');
    const body = JSON.stringify({
      model: PERSONA_MODEL,
      max_tokens: 300,
      system: PERSONA_SYSTEM,
      messages: [{ role: 'user', content: `<transcript>\n${lines}\n</transcript>\n\nכתוב את התשובה הבאה של ${NAME}, ורק אותה.` }],
    });
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await proxy.fetchModel('', { body });
      if (res.ok) {
        const json = await res.json();
        const text = (json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
        // A label before the words ("אבי: …") is the role-play showing, not his words.
        if (text) return text.replace(new RegExp(`^(?:${NAME}|מרואיין)\\s*:\\s*`), '').replace(/^["“”]+|["“”]+$/g, '').trim();
      }
    }
    throw new Error('the simulated interviewee did not answer');
  }

  it('reaches a decision through every stage, and every §ב item holds', async () => {
    const live = (req) =>
      adapterComplete({ ...req, model: req.mode === 'registrar' ? REGISTRAR_MODEL : MODEL, fetchImpl: proxy.fetchModel });
    const interview = createEngine({ pack, prompts, complete: live });
    let state = interview.createState();

    for (const a of INTAKE) {
      if (!interview.intakeQuestion(state)) break;
      state = (await interview.answerIntake(state, a)).nextState;
    }
    expect(state.intake?.done).toBe(true);

    let history = [{ role: 'assistant', content: OPENING_FOR(interview.addressOf(state)) }];
    const rows = [];
    const stages = [state.meta.currentStage];
    const crossStage = [];
    const closedWith = {};
    const totals = { turns: 0, lost: 0, lostForGood: 0, registrarCalls: 0, registrarErrors: 0, lintIssues: 0, saturationSeen: 0, summaryFailed: 0, failures: {} };
    // The decision log keeps only its last entries (DECISION_LOG_MAX), so each
    // hand-over's reason is read on the turn it happened.
    const transitions = [];
    let reentry = null;

    while (totals.turns < MAX_TURNS && !state.meta.sessionComplete) {
      const said = await personaSays(history);
      const before = state;
      let r;
      for (let attempt = 1; attempt <= 2; attempt++) {
        r = await interview.runTurn(state, history, said);
        if (r.failure?.kind) totals.failures[r.failure.kind] = (totals.failures[r.failure.kind] ?? 0) + 1;
        if (!r.lost) break;
        totals.lost += 1; // the shell's "נסה שוב": the same words, the same history
      }
      totals.turns += 1;
      if (r.registrar) {
        totals.registrarCalls += 1;
        if (r.registrar.ran && r.registrar.error) totals.registrarErrors += 1;
      }
      if (r.lost) {
        totals.lostForGood += 1;
        rows.push({ turn: totals.turns, said, lost: true, failure: r.failure?.kind ?? null });
        continue;
      }
      state = r.nextState;
      history = [...history, { role: 'user', content: said }, { role: 'assistant', content: r.reply }];

      const stageBefore = before.meta.currentStage;
      const stage = state.meta.currentStage;
      const moved = stage !== stageBefore;
      const board = r.decision === 'showBoard';
      const closing = Boolean(state.meta.sessionComplete);
      const issues = lintTurn(r.reply, { board, closing, transition: moved });
      totals.lintIssues += issues.length;
      if (state.meta.saturationCount > 0) totals.saturationSeen += 1;
      if (moved) {
        stages.push(stage);
        closedWith[`stage${stageBefore}`] = before.coverage[`stage${stageBefore}`];
        const entry = [...(state.meta.decisionLog ?? [])]
          .reverse()
          .find((e) => e.decision === 'requestConfirmation' && e.stage === stageBefore && e.reason !== 'summary_failed');
        transitions.push({ stage: stageBefore, reason: entry?.reason ?? null });
      } else if (r.decision === 'requestConfirmation') {
        // The Router handed over and the summary did not come: the stage stays and
        // the next turn decides again (§ב 3).
        totals.summaryFailed += 1;
      }
      // Cross-stage capture: a stage not yet open already holding something.
      for (let n = stage + 1; n <= pack.stages.length; n++) {
        const cov = state.coverage[`stage${n}`] ?? {};
        for (const [slot, v] of Object.entries(cov)) {
          if (v === 1 || v === 2) crossStage.push(`${totals.turns}:stage${n}.${slot}=${v}`);
        }
      }
      rows.push({
        turn: totals.turns,
        said,
        reply: r.reply,
        decision: r.decision,
        stageBefore,
        stage,
        lint: issues,
        failure: r.failure?.kind ?? null,
        saturation: state.meta.saturationCount,
        questions: state.meta.questionCount,
        coverage: state.coverage[`stage${stage}`] ?? null,
        registrar: r.registrar ? { error: r.registrar.error ?? null, added: r.registrar.added ?? null } : null,
        asked: before.meta.registrarAsk?.about ?? null,
      });

      // Re-entry, once, as soon as the baseline intensity is behind us: the file the
      // person would download, sealed and opened by the deployment, then upgraded the
      // way the app opens it. The interview carries on from what came back.
      if (!reentry && stage >= 4) {
        const payload = buildInterviewFile({
          pack,
          appVersion: 'live-test',
          bundle: null,
          savedAt: '2026-12-16T00:00:00.000Z',
          history,
          state,
          revisions: [],
        });
        const sealed = await sealInterview(JSON.parse(JSON.stringify(payload)), { fetchImpl: proxy.fetchFile });
        expect(sealed.ok, `seal → ${sealed.error ?? ''}`).toBe(true);
        const opened = await openInterviewFile(sealed.file, { fetchImpl: proxy.fetchFile });
        expect(opened.ok, `open → ${opened.error ?? ''}`).toBe(true);
        const up = upgradeSession(opened.payload, pack, migrations);
        expect(up.ok).toBe(true);
        expect(up.session.state).toEqual(state);
        expect(up.session.history).toEqual(history);
        reentry = { turn: totals.turns, stage, bytes: JSON.stringify(sealed.file).length };
        state = up.session.state;
        history = up.session.history;
      }
    }

    const kpi = state.meta.kpi ?? {};
    const intensities = Object.fromEntries(intensityStages(pack).map((n) => [n, kpi[intensityKey(n)] ?? null]));
    const summary = {
      model: MODEL,
      registrarModel: REGISTRAR_MODEL,
      persona: PERSONA_MODEL,
      ...totals,
      stages,
      complete: Boolean(state.meta.sessionComplete),
      decisionType: kpi.decisionType ?? null,
      questionsPerStage: kpi.questionsPerStage ?? {},
      transitions: transitions.map((t) => `${t.stage}:${t.reason}`),
      loadGuard: transitions.filter((t) => t.reason === 'load_guard').map((t) => t.stage),
      intensities,
      closedWith,
      crossStage: crossStage.slice(0, 40),
      reentry,
      selfOther: { self: kpi.selfRefs ?? 0, other: kpi.otherRefs ?? 0 },
      beats: Object.keys(state.eventRecord?.beats ?? {}).length,
      // What the drawing would carry, for reading a run (invented words only).
      beatLabels: Object.values(state.eventRecord?.beats ?? {}).map((b) => `${b.phase ?? '?'}:${b.label ?? b.id}`).slice(0, 80),
      stations: (interview.buildMap(state).stations ?? []).length,
      // The interview's own token count (the turn loop's, not the persona's or the
      // judge's): what a whole interview costs on this model.
      usage: state.meta.usage ?? null,
    };
    if (JUDGE) {
      const res = await judgeTranscript({ history, apiKey: 'injected-by-the-proxy', fetchImpl: proxy.fetchModel });
      summary.judge = { ok: res.ok, scores: res.scores ?? {}, notes: String(res.notes ?? res.error ?? '').slice(0, 600) };
    }
    console.log(`RESULT ${JSON.stringify(summary)}`);
    if (OUT) writeFileSync(`${OUT}/full-interview.json`, JSON.stringify({ summary, rows }, null, 1));

    // §ב 1 — every stage reached, in order, and none left by the load guard.
    expect(summary.complete, `ended in stage ${state.meta.currentStage} after ${totals.turns} turns`).toBe(true);
    expect(stages).toEqual(pack.stages.map((_, i) => i + 1));
    expect(summary.loadGuard).toEqual([]);
    // §ב 3 — a real summary at every hand-over: none failed for good.
    expect(summary.transitions.length).toBe(pack.stages.length - 1);
    // §ב 6 — lint on every reply.
    expect(rows.filter((x) => !x.lost && x.lint.length).map((x) => `${x.turn}:${x.lint.join(',')}`)).toEqual([]);
    // §ב 7 — the emotion delta: both measures recorded.
    for (const n of intensityStages(pack)) expect(intensities[n], `intensity at stage ${n}`).toEqual(expect.any(Number));
    // §ב 8 — re-entry happened and the interview went on from it.
    expect(reentry).not.toBeNull();
    // The decision is not vague; no turn was lost for good; the registrar kept up.
    expect(['sharp', 'structured_deferral']).toContain(summary.decisionType);
    expect(totals.lostForGood).toBe(0);
    expect(totals.registrarErrors).toBeLessThanOrEqual(Math.ceil(totals.registrarCalls / 4));
  }, 3600000);
});
