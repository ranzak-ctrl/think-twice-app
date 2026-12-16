// A lost turn is not a turn (session.js, 8.12.2026). Ran, 24.10.2026: "שגיאה
// והפסקת הראיון זו חוויית משתמש שאינה באה בחשבון … ראיון תמיד אפשר לתקן ולהחזיר
// למסלול." When the interviewer's call comes back with nothing usable, nothing the
// Router reads moves, what the registrar wrote stays, the person gets a notice and
// a way to send the same words again, and the interview continues from exactly
// where it was. Run through the four-stage pack with a scripted model, the way the
// shell runs an interview.

import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/core/engine.js';
import { REGISTRAR_ASK_MAX_STREAK } from '../../src/core/session.js';
import { parseResponse } from '../../src/core/responseParser.js';
import { buildSystemPrompt } from '../../src/core/promptBuilder.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

const texts = { ...fourPrompts, stages: Object.fromEntries(four.stages.map((st) => [st.key, `[${st.key}]`])) };

const ORDER = { id: 'shout_when', question: 'מתי היא צעקה — לפני או אחרי?', about: 'order' };

// What the adapter hands back for each kind of outage (model.js). The texts are the
// adapter's own; the loop passes them on as the notice.
const OUTAGE = {
  network: { ok: false, error: 'x', message: 'בעיית תקשורת. בדוק חיבור לאינטרנט.', evaluation: null, usage: null, failure: { kind: 'network', status: null } },
  http: { ok: false, error: 'x', message: 'שגיאה בחיבור למודל. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'http', status: 529 } },
  refusal: { ok: false, error: 'refusal', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'refusal', status: 200 } },
  truncated: { ok: false, error: 'turn_truncated', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'truncated', status: 200 } },
  parse: { ok: false, error: 'no_json', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'parse_failed', status: 200 } },
};

// A scripted engine: `registrar` one report per registrar call (the last repeats),
// `turns` one interviewer reply per turn — a reply, an outage (`{ fail: kind }`) or
// a salvaged plain question (`{ salvaged: text }`). Every request is kept.
function scripted({ registrar = [{}], turns = [] } = {}, pack = four, prompts = texts) {
  const seen = [];
  let r = 0;
  let t = 0;
  const complete = async (req) => {
    seen.push(req);
    if (req.mode === 'registrar') {
      const report = registrar[Math.min(r++, registrar.length - 1)];
      if (report.fail) return OUTAGE[report.fail];
      return { ok: true, raw: JSON.stringify(report), message: null, evaluation: null, usage: null };
    }
    if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
    if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת?', evaluation: null, usage: null };
    if (req.mode === 'board') return { ok: true, message: 'הנה האפשרויות.', evaluation: { board: [] }, usage: null };
    const step = turns[Math.min(t++, turns.length - 1)] ?? { message: 'ומה עוד?', evaluation: {} };
    if (step.fail) return OUTAGE[step.fail];
    if (step.salvaged) return { ok: true, salvaged: true, message: step.salvaged, evaluation: null, usage: null, failure: { kind: 'parse_failed', status: 200, detail: 'no_json; salvaged' } };
    return { ...parseResponse(JSON.stringify({ message: step.message, evaluation: { new_info: true, ...step.evaluation } })), usage: null };
  };
  const e = createEngine({ pack, prompts, complete });
  const interviewer = () => seen.filter((q) => (q.mode ?? 'turn') === 'turn');
  const systemText = (req) => (typeof req.systemPrompt === 'string' ? req.systemPrompt : `${req.systemPrompt.stable}\n${req.systemPrompt.volatile}`);
  return { e, seen, interviewer, systemText };
}

// One turn with the history the shell keeps: the person's words, then the reply as
// an interviewer line — or, after a lost turn, as a notice (lostTurn.js).
async function talk(e, run, said) {
  const r = await e.runTurn(run.state, run.history, said);
  const entry = r.lost ? { role: 'notice', content: r.reply } : { role: 'assistant', content: r.reply };
  return { ...r, state: r.nextState, history: [...run.history, { role: 'user', content: said }, entry] };
}
// "נסה שוב": the same words, with the history before them (retryTarget).
async function retry(e, run) {
  const spoken = run.history.filter((m) => m.role !== 'notice');
  const idx = spoken.length - 1;
  const r = await e.runTurn(run.state, spoken.slice(0, idx), spoken[idx].content);
  const entry = r.lost ? { role: 'notice', content: r.reply } : { role: 'assistant', content: r.reply };
  return { ...r, state: r.nextState, history: [...spoken, entry] };
}
const fresh = (e) => ({ state: e.createState(), history: [] });
const routerView = (s) => ({
  stage: s.meta.currentStage,
  questions: s.meta.questionCount,
  saturation: s.meta.saturationCount,
  coverage: s.coverage,
  signals: s.meta.signals,
  offStage: s.meta.offStage,
  aperture: s.meta.questionAperture,
});

describe('a lost turn is not a turn', () => {
  for (const kind of Object.keys(OUTAGE)) {
    it(`${kind}: nothing the Router reads moves, the registrar’s work stays, and the person gets a notice`, async () => {
      const { e } = scripted({
        registrar: [{}, { beats: [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'קרה', label: 'קרה', phase: 'during', scale: 'episode' }] }],
        turns: [{ message: 'ומתי?', evaluation: { slots: { event: 1 }, asks: 'stage1.event' } }, { fail: kind }],
      });
      let run = fresh(e);
      run = await talk(e, run, 'קרה משהו');
      const before = run.state;
      run = await talk(e, run, 'אתמול בערב');

      expect(run.lost).toBe(true);
      expect(run.decision).toBeNull();
      expect(run.reply).toBe(OUTAGE[kind].message);
      expect(run.failure.kind).toBe(OUTAGE[kind].failure.kind);
      expect(routerView(run.state)).toEqual(routerView(before));
      // What the registrar recorded before the call stands, and its bookkeeping
      // says it has read this turn.
      expect(run.state.eventRecord.beats.b1).toBeTruthy();
      expect(run.state.meta.recordedThroughTurn).toBe(2);
      expect(run.registrar.ran).toBe(true);
    });
  }

  it('the words sent again land where the interview was: the run equals one in which the outage never happened', async () => {
    const say = ['קרה משהו', 'אתמול בערב, אחרי העבודה', 'חשבתי שזה לא הוגן'];
    const replies = [
      { message: 'ומתי?', evaluation: { slots: { event: 1 } } },
      { message: 'ומה חשבת?', evaluation: { slots: { when: 2 } } },
      { message: 'ומה הרגשת?', evaluation: { slots: { event: 2 }, 'stage2.reading': 1 } },
    ];
    // Control: three turns, nothing lost.
    const control = scripted({ turns: replies });
    let c = fresh(control.e);
    for (const s of say) c = await talk(control.e, c, s);

    // The same interview with the second call lost, then sent again.
    const outage = scripted({ turns: [replies[0], { fail: 'network' }, replies[1], replies[2]] });
    let o = fresh(outage.e);
    o = await talk(outage.e, o, say[0]);
    o = await talk(outage.e, o, say[1]);
    expect(o.lost).toBe(true);
    o = await retry(outage.e, o);
    expect(o.lost).toBeUndefined();
    o = await talk(outage.e, o, say[2]);

    expect(routerView(o.state)).toEqual(routerView(c.state));
    expect(o.reply).toBe(c.reply);
    expect(o.state.meta.recordedThroughTurn).toBe(c.state.meta.recordedThroughTurn);
    // The model read the same conversation on the retried turn as the control did
    // on its second — the notice is not in it.
    const outageTurns = outage.interviewer();
    const controlTurns = control.interviewer();
    expect(outageTurns[2].messages).toEqual(controlTurns[1].messages);
    expect(outageTurns[3].messages).toEqual(controlTurns[2].messages);
    expect(JSON.stringify(outageTurns.map((q) => q.messages))).not.toContain('בעיית תקשורת');
  });

  it('the words that follow a lost turn, without a retry, reach the model as one answer with the unanswered ones', async () => {
    const { e, interviewer } = scripted({
      turns: [{ message: 'ומתי?', evaluation: { slots: { event: 1 } } }, { fail: 'http' }, { message: 'ומה חשבת?', evaluation: { slots: { when: 2 } } }],
    });
    let run = fresh(e);
    run = await talk(e, run, 'קרה משהו');
    run = await talk(e, run, 'אתמול בערב');
    run = await talk(e, run, 'וזה היה אחרי העבודה');
    expect(run.lost).toBeUndefined();
    const last = interviewer()[2].messages;
    expect(last[last.length - 1]).toEqual({ role: 'user', content: 'אתמול בערב\n\nוזה היה אחרי העבודה' });
    // One question asked in all: the lost one is not a question.
    expect(run.state.meta.questionCount).toBe(2);
  });

  it('two outages in a row at a nearly covered stage move no stage; the next real turn decides', async () => {
    // The four-stage pack's soft threshold is full coverage; lower it so that
    // saturation, not coverage, is what would move stage 1.
    const lax = { ...four, routing: { ...four.routing, softThreshold: 0.5 } };
    const { e } = scripted({
      turns: [
        { message: 'ומתי?', evaluation: { slots: { event: 2, when: 1 } } },
        { message: 'עוד?', evaluation: { slots: {} } },        // saturation 1
        { fail: 'network' },
        { fail: 'http' },
        { message: 'עוד?', evaluation: { slots: {} } },        // saturation 2 → the stage closes
      ],
    }, lax);
    let run = fresh(e);
    run = await talk(e, run, 'א');
    run = await talk(e, run, 'ב');
    expect(run.state.meta.saturationCount).toBe(1);
    run = await talk(e, run, 'ג');
    run = await talk(e, run, 'ד');
    expect(run.state.meta.currentStage).toBe(1);
    expect(run.state.meta.saturationCount).toBe(1);
    expect(run.state.meta.questionCount).toBe(2);
    run = await talk(e, run, 'ה');
    expect(run.state.meta.currentStage).toBe(2);
    expect(run.reply.startsWith('אז הבנתי ש…')).toBe(true);
  });

  it('a deviation still waiting to be corrected survives the lost turn, and is corrected on the next real one', async () => {
    const { e, interviewer, systemText } = scripted({
      turns: [
        { message: 'מה חשבת?', evaluation: { slots: { event: 1 }, asks: 'stage2.reading' } },
        { fail: 'network' },
        { message: 'ומתי?', evaluation: { slots: { when: 1 }, asks: 'stage1.when' } },
      ],
    });
    let run = fresh(e);
    run = await talk(e, run, 'קרה משהו');
    expect(run.state.meta.offStage).toEqual({ asked: 'stage2.reading', stage: 'stage1' });
    run = await talk(e, run, 'חשבתי שזה לא הוגן');
    expect(run.lost).toBe(true);
    expect(run.state.meta.offStage).toEqual({ asked: 'stage2.reading', stage: 'stage1' });
    run = await retry(e, run);
    expect(systemText(interviewer()[2])).toContain('תיקון מסלול');
    expect(run.state.meta.offStage).toBeNull();
  });

  it('the question the registrar commanded goes back into its queue and is asked on the next real turn', async () => {
    const { e, interviewer, systemText } = scripted({
      registrar: [{ clarifications: [ORDER] }, {}],
      turns: [{ fail: 'refusal' }, { message: 'מתי היא צעקה?', evaluation: { slots: {} } }],
    });
    let run = fresh(e);
    run = await talk(e, run, 'היא צעקה ואמרתי לה לשבת');
    expect(run.lost).toBe(true);
    expect(run.state.meta.registrarAsk).toBeNull();
    expect(run.state.meta.registrarAskStreak).toBe(0);
    expect(run.state.clarifications.shout_when.askedTurn).toBeNull();
    run = await retry(e, run);
    expect(systemText(interviewer()[1])).toContain(ORDER.question);
    expect(run.state.clarifications.shout_when.askedTurn).toBe(1);
    expect(run.state.meta.registrarAskStreak).toBe(1);
  });

  it('a salvaged turn asks a question and counts it, but moves no saturation: nothing was scored', async () => {
    const { e } = scripted({
      turns: [
        { message: 'ומתי?', evaluation: { slots: { event: 2, when: 1 } } },
        { salvaged: 'ומה קרה אחרי שהוא יצא?' },
        { salvaged: 'ומי עוד היה שם?' },
        { message: 'עוד?', evaluation: { slots: {} } },
      ],
    });
    let run = fresh(e);
    run = await talk(e, run, 'א');
    run = await talk(e, run, 'ב');
    expect(run.lost).toBeUndefined();
    expect(run.reply).toBe('ומה קרה אחרי שהוא יצא?');
    expect(run.failure.kind).toBe('parse_failed');
    expect(run.state.meta.questionCount).toBe(2);
    expect(run.state.meta.saturationCount).toBe(0);
    expect(run.state.coverage.stage1).toEqual({ event: 2, when: 1 });
    run = await talk(e, run, 'ג');
    expect(run.state.meta.questionCount).toBe(3);
    expect(run.state.meta.saturationCount).toBe(0);
    // The next scored turn without progress counts, as always.
    run = await talk(e, run, 'ד');
    expect(run.state.meta.saturationCount).toBe(1);
  });

  it('asks the adapter for one question everywhere but the stage that decides', async () => {
    const { e, interviewer } = scripted({ turns: [{ message: 'ש?', evaluation: { slots: {} } }] });
    const s = e.createState();
    await e.runTurn(s, [], 'א');
    expect(interviewer()[0].requireQuestion).toBe(true);
    const deciding = { ...s, meta: { ...s.meta, currentStage: 4 } };
    await e.runTurn(deciding, [], 'א');
    expect(interviewer()[1].requireQuestion).toBe(false);
  });

  it('a closing stage is not exempt: it ends on its summary call, never on a turn reply (router-guard, 8.12.2026)', async () => {
    // The four-stage pack with a closing stage after the decision, as the parents'
    // interview has one.
    const withClosing = {
      ...four,
      stages: [...four.stages, { key: 'stage5', name: 'תרגול', label: 'לפעם הבאה', slots: [{ id: 'rehearsal' }], components: [{ type: 'closing' }] }],
    };
    const { e, interviewer } = scripted({ turns: [{ message: 'ש?', evaluation: { slots: {} } }] }, withClosing, {
      ...texts,
      stages: { ...texts.stages, stage5: '[stage5]' },
    });
    const s = e.createState();
    const closing = { ...s, meta: { ...s.meta, currentStage: 5 } };
    await e.runTurn(closing, [], 'א');
    expect(interviewer()[0].requireQuestion).toBe(true);
  });
});

describe('the bounds a lost turn must leave standing (router-guard, 8.12.2026)', () => {
  const KINDS = ['order', 'actor', 'promised', 'done', 'said', 'other'];
  const HOLES = Array.from({ length: REGISTRAR_ASK_MAX_STREAK + 1 }, (_, i) => ({ id: `c${i + 1}`, question: `שאלה ${i + 1}?`, about: KINDS[i % KINDS.length] }));
  const NEXT = HOLES[REGISTRAR_ASK_MAX_STREAK].id;

  it('an outage on the interviewer’s own turn, after a full streak of commanded ones, does not zero the streak: the retry is not one commanded turn too many', async () => {
    const { e, interviewer, systemText } = scripted({
      registrar: [{ clarifications: HOLES }, {}],
      turns: [
        ...Array.from({ length: REGISTRAR_ASK_MAX_STREAK }, (_, i) => ({ message: `שאלה ${i + 1}?`, evaluation: { slots: {} } })),
        { fail: 'http' },
        { message: 'ומה עוד?', evaluation: { slots: {} } },
      ],
    });
    let run = fresh(e);
    for (let i = 0; i < REGISTRAR_ASK_MAX_STREAK; i += 1) run = await talk(e, run, `תשובה ${i + 1}`); // commanded, up to the cap
    expect(run.state.meta.registrarAskStreak).toBe(REGISTRAR_ASK_MAX_STREAK);
    run = await talk(e, run, 'ג'); // the interviewer's own turn — lost
    expect(run.lost).toBe(true);
    expect(run.state.meta.registrarAsk).toBeNull();
    expect(run.state.meta.registrarAskStreak).toBe(REGISTRAR_ASK_MAX_STREAK);
    run = await retry(e, run);
    // Still the interviewer's own turn: no directive, the next hole waits for the turn after.
    expect(run.state.meta.registrarAsk).toBeNull();
    expect(run.state.meta.registrarAskStreak).toBe(0);
    expect(systemText(interviewer()[REGISTRAR_ASK_MAX_STREAK + 1])).not.toContain('שאלת הרשם');
    expect(run.state.clarifications[NEXT].askedTurn).toBeNull();
  });

  it('the same words sent again are not read twice by the registrar: its record already holds them', async () => {
    const BEAT = { id: 'b1', slot: 'stage1.event', actor: 'self', text: 'קרה', label: 'קרה', phase: 'during', scale: 'episode' };
    const { e, seen } = scripted({
      registrar: [{}, { beats: [BEAT] }, { beats: [{ ...BEAT, id: 'b1_again' }] }],
      turns: [{ message: 'ומתי?', evaluation: { slots: { event: 1 } } }, { fail: 'network' }, { message: 'ומה אז?', evaluation: { slots: { event: 2 } } }],
    });
    let run = fresh(e);
    run = await talk(e, run, 'קרה משהו');
    run = await talk(e, run, 'אתמול בערב');
    expect(run.lost).toBe(true);
    expect(run.state.meta.lostTurn).toBe(2);
    expect(run.state.meta.recordedThroughTurn).toBe(2);
    const registrarCalls = () => seen.filter((q) => q.mode === 'registrar').length;
    expect(registrarCalls()).toBe(2);

    run = await retry(e, run);
    expect(run.lost).toBeUndefined();
    expect(registrarCalls()).toBe(2); // no third reading
    expect(run.registrar.held).toBe(true);
    expect(run.registrar.ran).toBe(true);
    expect(run.registrar.error).toBeNull();
    expect(Object.keys(run.state.eventRecord.beats)).toEqual(['b1']); // and no duplicate
    expect(run.state.meta.recordedThroughTurn).toBe(2);
    expect(run.state.meta.lostTurn).toBeNull();
  });

  it('new words after a lost turn are the next turn, and are read as usual', async () => {
    const { e, seen } = scripted({
      registrar: [{}],
      turns: [{ message: 'ומתי?', evaluation: { slots: { event: 1 } } }, { fail: 'network' }, { message: 'ומה אז?', evaluation: { slots: {} } }],
    });
    let run = fresh(e);
    run = await talk(e, run, 'קרה משהו');
    run = await talk(e, run, 'אתמול בערב');
    run = await talk(e, run, 'בעצם, שלשום');
    expect(seen.filter((q) => q.mode === 'registrar')).toHaveLength(3);
    expect(run.registrar.held).toBe(false);
    expect(run.state.meta.recordedThroughTurn).toBe(3);
    expect(run.state.meta.lostTurn).toBeNull();
  });

  it('a registrar that failed on the lost turn reads the words again on the retry', async () => {
    const { e, seen } = scripted({
      registrar: [{}, { fail: 'http' }, { beats: [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'קרה', label: 'קרה', phase: 'during' }] }],
      turns: [{ message: 'ומתי?', evaluation: { slots: { event: 1 } } }, { fail: 'network' }, { message: 'ומה אז?', evaluation: { slots: {} } }],
    });
    let run = fresh(e);
    run = await talk(e, run, 'קרה משהו');
    run = await talk(e, run, 'אתמול בערב');
    expect(run.state.meta.recordedThroughTurn).toBe(1);
    run = await retry(e, run);
    expect(seen.filter((q) => q.mode === 'registrar')).toHaveLength(3);
    expect(run.registrar.held).toBe(false);
    expect(run.state.eventRecord.beats.b1).toBeTruthy();
    expect(run.state.meta.recordedThroughTurn).toBe(2);
  });
});
