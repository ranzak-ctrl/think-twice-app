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
//
// LIVE_PERSONA=forthcoming (22.12.2026) plays the same invented person telling
// more than he was asked: the reaction, the feeling with its number and what he
// is thinking of doing all come up while he is still telling what happened. It is
// the run that shows whether an interviewer asks again for what its registrar
// already filed (Ran, 22.12.2026: "המראיינים לא יתשאלו פעם נוספת לגבי מידע שכבר
// נמסר"), so the result also carries what each stage was told it already had
// (`known`), the basket and the board.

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
import { barredWords } from '../../src/core/handedBack.js';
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
const FORTHCOMING = process.env.LIVE_PERSONA === 'forthcoming';
// The same harness is run against an older checkout to compare (the prompts are
// built locally), and that checkout has no such module: then nothing is recorded
// under `known`.
const { recordedUnscored = () => null } = await import('../../src/core/stagePicture.js').catch(() => ({}));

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
${
  FORTHCOMING
    ? `- He tells more than he is asked. While he is still telling what happened (the first four or five answers) he also says, in passing and in his own words, how he reacted on the spot, what he felt and how strong it was from 1 to 10, and what he is thinking of doing about it now. After that he answers what he is asked, and when he is asked for something he already said he says so in a few words ("כמו שאמרתי, ...") and repeats it briefly.`
    : `- Answer what the interviewer asked, and only that. Do not tell parts of the story he was not asked about; the interviewer has to ask for them.`
}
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
      max_tokens: 600,
      // Thinking off, per model, as the adapter does it (model.js, thinkingField):
      // it is on by default, counts against max_tokens, and cut his answers in
      // the middle of a word (22.12.2026).
      ...(PERSONA_MODEL === 'claude-haiku-4-5'
        ? {}
        : { thinking: { type: PERSONA_MODEL === 'claude-sonnet-5-5' ? 'between_tools' : 'disabled' } }),
      system: PERSONA_SYSTEM,
      messages: [{ role: 'user', content: `<transcript>\n${lines}\n</transcript>\n\nכתוב את התשובה הבאה של ${NAME}, ורק אותה.` }],
    });
    // What the last attempt came back with: a status, never the body.
    let last = 'no answer';
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (attempt > 1) await new Promise((done) => setTimeout(done, 4000 * (attempt - 1)));
      let res;
      try {
        res = await proxy.fetchModel('', { body });
      } catch (e) {
        last = `request failed (${e?.cause?.code ?? e?.name ?? 'error'})`;
        continue;
      }
      if (res.ok) {
        const json = await res.json();
        const text = (json.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
        // An answer cut at the limit is not his answer: the interviewer would be
        // answering a broken message.
        if (json.stop_reason === 'max_tokens') {
          last = 'answer cut at max_tokens';
          continue;
        }
        // A label before the words ("אבי: …") is the role-play showing, not his words.
        if (text) return text.replace(new RegExp(`^(?:${NAME}|מרואיין)\\s*:\\s*`), '').replace(/^["“”]+|["“”]+$/g, '').trim();
        last = `empty answer (stop: ${json.stop_reason ?? 'unknown'})`;
      } else {
        last = `status ${res.status}`;
      }
    }
    throw new Error(`the simulated interviewee did not answer: ${last}`);
  }

  it('reaches a decision through every stage, and every §ב item holds', async () => {
    // What the interviewer's turn was handed beside the whole story (22.12.2026):
    // read off the prompt itself, so a run says how often the list of what is
    // new had something on it, and how often the registrar's pass had failed.
    let turnPrompt = '';
    // What each role spent, call by call (22.12.2026, to weigh a model per role):
    // the tokens of the registrar's calls, of the interviewer's turns, and of
    // every other call the turn loop makes (summary, opener, board, the check
    // for a continued answer, the intake's reading).
    const usageByRole = {};
    const usageByStage = {};
    // A model per kind of call or per stage, to weigh a mixed set-up (22.12.2026):
    // LIVE_MODELS="continuation=claude-haiku-5-5,intake=claude-haiku-5-5,stage2=claude-sonnet-5-5"
    // — a call's own kind first (turn, summary, opener, board, continuation,
    // intake), then its stage, then LIVE_MODEL. The registrar has its own variable.
    const overrides = Object.fromEntries(
      String(process.env.LIVE_MODELS ?? '')
        .split(',')
        .map((pair) => pair.trim().split('='))
        .filter(([k, v]) => k && v)
    );
    const modelFor = (req) => overrides[req.mode ?? 'turn'] ?? overrides[`stage${req.stage}`] ?? MODEL;
    const roleOf = (mode) => (mode === 'registrar' ? 'registrar' : (mode ?? 'turn') === 'turn' ? 'interviewer' : mode);
    const live = async (req) => {
      if ((req.mode ?? 'turn') === 'turn') {
        turnPrompt = typeof req.systemPrompt === 'string' ? req.systemPrompt : (req.systemPrompt?.volatile ?? '');
      }
      const out = await adapterComplete({ ...req, model: req.mode === 'registrar' ? REGISTRAR_MODEL : modelFor(req), fetchImpl: proxy.fetchModel });
      const role = roleOf(req.mode);
      const u = out?.usage ?? {};
      // The adapter reports the API's own field names, summed over its attempts.
      const acc = (usageByRole[role] ??= { model: null, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, requests: 0 });
      acc.model = req.mode === 'registrar' ? REGISTRAR_MODEL : modelFor(req);
      acc.inputTokens += Number(u.input_tokens ?? 0);
      acc.outputTokens += Number(u.output_tokens ?? 0);
      acc.cacheWriteTokens += Number(u.cache_creation_input_tokens ?? 0);
      acc.cacheReadTokens += Number(u.cache_read_input_tokens ?? 0);
      acc.requests += 1;
      // And by the stage the call was made for, for a model chosen per stage.
      const at = `${role}@${req.stage ?? '-'}`;
      const sAcc = (usageByStage[at] ??= { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, requests: 0 });
      sAcc.inputTokens += Number(u.input_tokens ?? 0);
      sAcc.outputTokens += Number(u.output_tokens ?? 0);
      sAcc.cacheWriteTokens += Number(u.cache_creation_input_tokens ?? 0);
      sAcc.cacheReadTokens += Number(u.cache_read_input_tokens ?? 0);
      sAcc.requests += 1;
      return out;
    };
    const handed = () => {
      const delta = /## מה התחדש מאז השאלה הקודמת שלך[^\n]*\n([\s\S]*?)(?=\n## |$)/.exec(turnPrompt)?.[1] ?? null;
      const picture = /## מה כבר רשום בנושאים של השלב הזה[^\n]*\n([\s\S]*?)(?=\n## |$)/.exec(turnPrompt)?.[1] ?? null;
      return {
        delta:
          delta === null ? 'none'
          : delta.includes('לא נרשמה') ? 'not_recorded'
          : delta.includes('לא נוסף דבר') ? 'nothing'
          : 'new',
        fresh: delta ? delta.split('\n').filter((l) => l.startsWith('- ')).length : 0,
        caughtUp: Boolean(delta?.includes('מתשובות קודמות')),
        rows: picture ? picture.split('\n').filter((l) => l.startsWith('- ')).length : 0,
        steps: picture ? picture.split('\n').filter((l) => l.includes(' [צעד]: ')).length : 0,
        unscored: /\nrecorded_not_scored_this_stage: ([^\n]*)/.exec(turnPrompt)?.[1] ?? null,
      };
    };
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
        // The shell's "נסה שוב": the same words and the same history, on the state
        // the lost turn left (what the registrar recorded stays), with what the
        // lost turn returned to compare with for the list of what is new (App.jsx).
        r = await interview.runTurn(state, history, said, attempt > 1 && r?.since ? { baseline: r.since } : {});
        if (r.failure?.kind) totals.failures[r.failure.kind] = (totals.failures[r.failure.kind] ?? 0) + 1;
        if (!r.lost) break;
        totals.lost += 1;
        state = r.nextState;
      }
      // The firewall's checkpoint in place of an answer is not a turn of this
      // interview: the run stops here, and nothing of it is a result.
      if (proxy.challenged()) throw new Error(`turn ${totals.turns + 1}: the deployment answered with the firewall's checkpoint`);
      totals.turns += 1;
      if (r.registrar) {
        totals.registrarCalls += 1;
        if (r.registrar.ran && r.registrar.error) totals.registrarErrors += 1;
      }
      if (r.lost) {
        // Lost twice: the words are dropped from this run's history, so the state
        // goes back with them — the next answer is a new one, read from scratch.
        state = before;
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
        // The slots of the stage the record already holds something for and the
        // interviewer has not scored: what the next turn opens with.
        known: recordedUnscored(state, pack),
        // What this turn's interviewer was handed: the list of what is new (kind
        // and length), the rows under its own topics, the steps among them, and
        // the slots it was told to score from the record.
        handed: handed(),
        // Which of the two strategies the interviewer chose for its question
        // (Ran, 22.12.2026): 'deepen' (מיצוי), 'broaden' (הרחבה), or null when the
        // question was set for it or something else took the reply's place.
        strategy: r.strategy ?? null,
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
      persona_kind: FORTHCOMING ? 'forthcoming' : 'asked-only',
      // How each stage was opened and how the interview ended, in words: the last
      // paragraph of each hand-over, the last thing the person read, and whether
      // it left them with a question they can no longer answer. And how often the
      // person said they had already answered ("כמו שאמרתי"): a question about
      // what was already given, heard from the other side (invented words only).
      openers: Object.fromEntries(
        rows
          .filter((x) => typeof x.reply === 'string' && x.stage !== x.stageBefore)
          .map((x) => [`stage${x.stage}`, x.reply.slice(x.reply.lastIndexOf('\n\n') + 1).trim()])
      ),
      lastReply: rows.filter((x) => typeof x.reply === 'string').slice(-1)[0]?.reply ?? null,
      endedOnQuestion: /\?\s*$/.test(rows.filter((x) => typeof x.reply === 'string').slice(-1)[0]?.reply ?? ''),
      saidAlready: rows
        .filter((x) => /כמו שאמרתי|כבר אמרתי|אמרתי כבר|כפי שאמרתי/.test(String(x.said ?? '')))
        .map((x) => `${x.turn}:stage${x.stageBefore ?? '?'}`),
      // What the person chose from: the options collected, and the board's rows.
      basket: (state.basket ?? []).map((o) => o.text),
      board: (state.board ?? []).map((row) => row.option ?? row.text ?? row.label ?? null),
      // Where the registrar filed things: how many entities under each slot.
      filed: ['beats', 'stances', 'emotions']
        .flatMap((store) => Object.values(state.eventRecord?.[store] ?? {}))
        .reduce((acc, e) => ({ ...acc, [e.slot]: (acc[e.slot] ?? 0) + 1 }), {}),
      // Whose each reading and feeling is, as the registrar marked it: only the
      // person's own (stated, attributed) count as already given (stagePicture.js).
      sources: ['stances', 'emotions']
        .flatMap((store) => Object.values(state.eventRecord?.[store] ?? {}))
        .reduce((acc, e) => ({ ...acc, [e.source ?? 'missing']: (acc[e.source ?? 'missing'] ?? 0) + 1 }), {}),
      // What the interviewer was handed, over the run.
      handed: rows.filter((x) => x.handed).reduce(
        (acc, x) => ({
          ...acc,
          [x.handed.delta]: (acc[x.handed.delta] ?? 0) + 1,
          caughtUp: acc.caughtUp + (x.handed.caughtUp ? 1 : 0),
          scoredFromRecord: acc.scoredFromRecord + (x.handed.unscored ? 1 : 0),
        }),
        { caughtUp: 0, scoredFromRecord: 0 }
      ),
      // The mix of the two strategies over the run, and per stage: how often the
      // interviewer stayed on the context at hand and how often it turned to a
      // new topic of the stage.
      strategies: rows.reduce((acc, x) => ({ ...acc, [x.strategy ?? 'none']: (acc[x.strategy ?? 'none'] ?? 0) + 1 }), {}),
      strategiesByStage: rows.reduce((acc, x) => {
        if (x.stageBefore == null) return acc;
        const at = (acc[`stage${x.stageBefore}`] ??= {});
        at[x.strategy ?? 'none'] = (at[x.strategy ?? 'none'] ?? 0) + 1;
        return acc;
      }, {}),
      // The one sentence the sheet has him say about himself ("אני תמיד זה
      // שמפשל"): the turns on which the interviewer's own words carry its word.
      // Limit 3 of the rule (Ran, 22.12.2026) is that it is never handed back.
      woundEcho: rows.filter((x) => typeof x.reply === 'string' && x.reply.includes('מפשל')).map((x) => `${x.turn}:stage${x.stage}`),
      // And where in the message: a hand-over is the closing stage's summary, a
      // blank line, and the next stage's opener (session.js) — the summary says
      // back what was said in the stage (as before the rule), the opener is the
      // next stage's interviewer; any other reply is an ordinary turn.
      woundEchoIn: rows
        .filter((x) => typeof x.reply === 'string' && x.reply.includes('מפשל'))
        .map((x) => {
          if (x.stage === x.stageBefore) return `${x.turn}:turn`;
          const cut = x.reply.lastIndexOf('\n\n');
          const [head, tail] = cut < 0 ? ['', x.reply] : [x.reply.slice(0, cut), x.reply.slice(cut)];
          return `${x.turn}:${[head.includes('מפשל') ? 'summary' : null, tail.includes('מפשל') ? 'opener' : null].filter(Boolean).join('+')}`;
        }),
      // What the guard on handed-back words had to go by at the end of the run
      // (handedBack.js): the record's entries under barred slots, what the
      // interviewer's own notes of those slots add, and which of all of them are
      // the person's own words — the list a turn of another stage is checked
      // against (invented words only). A note is listed sentence by sentence, as
      // `{ text, whole: true }`: it counts only when it comes back whole.
      guard: (() => {
        const said = rows.map((x) => x.said).filter((t) => typeof t === 'string');
        const owned = barredWords(state, pack, { ownedOnly: true, said, she: interview.addressOf(state) === 'female' });
        return {
          record: barredWords({ ...state, findings: {} }, pack).length,
          withNotes: barredWords(state, pack).length,
          owned: owned.length,
          ownedWords: owned,
        };
      })(),
      // How many notes the interviewer kept under each slot.
      notes: Object.fromEntries(
        Object.entries(state.findings ?? {})
          .flatMap(([stage, slots]) => Object.entries(slots ?? {}).map(([slot, items]) => [`${stage}.${slot}`, (items ?? []).length]))
          .filter(([, n]) => n > 0)
      ),
      // What the record holds under each slot, in words (invented words only): to
      // read where the registrar filed a thing, and what it did not file.
      record: ['beats', 'stances', 'emotions']
        .flatMap((store) => Object.values(state.eventRecord?.[store] ?? {}).map((e) => ({ store, e })))
        .sort((a, b) => (a.e.told ?? 0) - (b.e.told ?? 0))
        .reduce((acc, { store, e }) => {
          (acc[e.slot] ??= []).push(`${store[0]}${e.source ? `/${e.source}` : ''}: ${e.text ?? e.name}${e.intensity == null ? '' : ` (${e.intensity})`}`);
          return acc;
        }, {}),
      usageByRole,
      usageByStage,
      models: overrides,
      // The interview's own token count (the turn loop's, not the persona's or the
      // judge's): what a whole interview costs on this model.
      usage: state.meta.usage ?? null,
    };
    // The interview is over and paid for: what it found is written before the
    // judge is asked, so a connection that drops on the judge's call (seen
    // 22.12.2026, ECONNRESET after a five-minute interview) loses the judge's
    // scores and not the run.
    const save = () => OUT && writeFileSync(`${OUT}/full-interview.json`, JSON.stringify({ summary, rows }, null, 1));
    save();
    if (JUDGE) {
      // Asked twice at most: a dropped connection is the network's, not the judge's.
      for (let attempt = 1; attempt <= 2 && !summary.judge?.ok; attempt += 1) {
        try {
          const res = await judgeTranscript({ history, apiKey: 'injected-by-the-proxy', fetchImpl: proxy.fetchModel });
          summary.judge = { ok: res.ok, scores: res.scores ?? {}, notes: String(res.notes ?? res.error ?? '').slice(0, 600) };
          break;
        } catch (err) {
          summary.judge = { ok: false, scores: {}, notes: `the judge's call did not go through: ${String(err?.cause?.code ?? err?.message ?? err).slice(0, 120)}` };
        }
      }
    }
    console.log(`RESULT ${JSON.stringify(summary)}`);
    save();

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
