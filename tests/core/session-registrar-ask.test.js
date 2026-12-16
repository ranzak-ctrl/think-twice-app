// The registrar takes command (Ran, 8.12.2026): "אם הרשם מתקשה להבין את ציר הזמן
// נאפשר לו לשאול שאלה שתפקידה ליצור סדר בסיפור מחוץ למטרות של המראיין הפעיל באותו
// רגע. (הוא מחייב את המראיין לשאול משהו בשמו) … אם הוא מרגיש שחסר מידע שידרוס את
// המראיין וישלים אותו." Run through the four-stage pack with a scripted model, the
// way the shell runs an interview: the registrar reports what it could not settle,
// the code makes the interviewer's next question that question, and nothing else
// about the turn changes — the Router decides from coverage alone.

import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/core/engine.js';
import { REGISTRAR_ASK_MAX_STREAK, REGISTRAR_ASKS_PER_KIND } from '../../src/core/session.js';
import { parseResponse } from '../../src/core/responseParser.js';
import { buildSystemPrompt, buildSummaryPrompt, buildOpenerPrompt, buildBoardPrompt, buildRegistrarPrompt } from '../../src/core/promptBuilder.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

const texts = { ...fourPrompts, stages: Object.fromEntries(four.stages.map((st) => [st.key, `[${st.key}]`])) };

const ORDER = { id: 'shout_when', question: 'מתי היא צעקה — לפני שאמרת לה לשבת, או אחרי?', about: 'order' };
const ACTOR = { id: 'who_left', question: 'מי יצא מהחדר קודם?', about: 'actor' };

// A scripted engine. `registrar` is a list of reports, one per registrar call (the
// last repeats); `turns` a list of interviewer replies, one per turn. Every request
// is kept so the test can read what each caller was handed.
function scripted({ registrar = [{}], turns = [] } = {}) {
  const seen = [];
  let r = 0;
  let t = 0;
  const complete = async (req) => {
    seen.push(req);
    if (req.mode === 'registrar') {
      const report = registrar[Math.min(r++, registrar.length - 1)];
      return { ok: true, raw: JSON.stringify(report), message: null, evaluation: null, usage: null };
    }
    if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
    if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת?', evaluation: null, usage: null };
    if (req.mode === 'board') return { ok: true, message: 'הנה האפשרויות.', evaluation: { board: [] }, usage: null };
    const step = turns[Math.min(t++, turns.length - 1)] ?? { message: 'ומה עוד?', evaluation: {} };
    if (step.fail) return { ok: false, message: 'שגיאה', evaluation: null, usage: null, failure: { kind: 'http', status: 500 } };
    return { ...parseResponse(JSON.stringify({ message: step.message, evaluation: { new_info: true, ...step.evaluation } })), usage: null };
  };
  const e = createEngine({ pack: four, prompts: texts, complete });
  const interviewer = () => seen.filter((q) => (q.mode ?? 'turn') === 'turn');
  const systemText = (req) => (typeof req.systemPrompt === 'string' ? req.systemPrompt : `${req.systemPrompt.stable}\n${req.systemPrompt.volatile}`);
  return { e, seen, interviewer, systemText };
}

const DIRECTIVE = 'שאלת הרשם';

// One turn with the history the shell would keep, so the turn index grows.
async function talk(e, run, said) {
  const r = await e.runTurn(run.state, run.history, said);
  return { ...r, state: r.nextState, history: [...run.history, { role: 'user', content: said }, { role: 'assistant', content: r.reply }] };
}
const fresh = (e) => ({ state: e.createState(), history: [] });

describe('the registrar hands the interviewer a question, and the code makes it this turn’s question', () => {
  it('the interviewer’s prompt carries the instruction and the question; the registrar’s, the summary’s and the opener’s never do', async () => {
    const { e, interviewer, systemText } = scripted({
      registrar: [{ clarifications: [ORDER] }],
      turns: [{ message: 'מתי היא צעקה, לפני או אחרי?', evaluation: { slots: { event: 1 }, asks: 'stage1.when' } }],
    });
    const r = await e.runTurn(e.createState(), [], 'היא צעקה ואמרתי לה לשבת בשקט');

    const prompt = systemText(interviewer()[0]);
    expect(prompt).toContain(DIRECTIVE);
    expect(prompt).toContain('[registrarAsk]');                 // the pack's words (prompt-editor's file)
    expect(prompt).toContain(ORDER.question);
    // After the bookkeeping — the last block of the state, so the guidelines' tail
    // (the checklist) is the only thing after it.
    expect(prompt.indexOf('## STATE SUMMARY')).toBeLessThan(prompt.indexOf(DIRECTIVE));
    expect(prompt.indexOf('coverage:')).toBeLessThan(prompt.indexOf(DIRECTIVE));
    expect(prompt.slice(prompt.indexOf(DIRECTIVE))).not.toContain('## ');

    // The state remembers what was asked, once, and when.
    expect(r.nextState.meta.registrarAsk).toEqual(ORDER);
    expect(r.nextState.clarifications.shout_when).toMatchObject({ ...ORDER, settled: false, askedTurn: 1, seq: 1 });
    expect(r.nextState.meta.registrarAskStreak).toBe(1);

    // Nobody else is told to ask it.
    const s = r.nextState;
    expect(buildRegistrarPrompt({ state: s, prompts: texts, pack: four }).volatile).not.toContain(DIRECTIVE);
    expect(buildSummaryPrompt({ state: s, prompts: texts, pack: four })).not.toContain(DIRECTIVE);
    expect(buildOpenerPrompt({ stage: 2, state: s, prompts: texts, pack: four })).not.toContain(DIRECTIVE);
    expect(buildBoardPrompt({ state: s, prompts: texts, pack: four })).not.toContain(DIRECTIVE);
    // The registrar does see its own open questions, by id, to close them.
    expect(buildRegistrarPrompt({ state: s, prompts: texts, pack: four }).volatile).toContain('clarifications: [{"id":"shout_when"');
    expect(buildRegistrarPrompt({ state: s, prompts: texts, pack: four }).volatile).toContain('"asked":true');
  });

  it('is an ordinary turn for the Router: no stage moves, and a question outside the stage is no deviation', async () => {
    const { e } = scripted({
      registrar: [{ clarifications: [ORDER] }],
      // The interviewer aims at stage 2's slot because the registrar asked it to.
      turns: [{ message: 'מתי?', evaluation: { slots: {}, asks: 'stage2.reading' } }],
    });
    const r = await e.runTurn(e.createState(), [], 'קרה משהו');
    expect(r.nextState.meta.currentStage).toBe(1);
    expect(r.decision).toBe('stay');
    expect(r.nextState.meta.offStage).toBeNull();
    expect(r.failure).toBeNull();
    expect(r.reply).toBe('מתי?');
  });

  it('does not count toward the stage’s saturation when it brought the stage nothing new', async () => {
    const { e } = scripted({
      registrar: [{ clarifications: [ORDER] }, {}],
      turns: [{ message: 'מתי?', evaluation: { slots: {} } }, { message: 'ומה עוד?', evaluation: { slots: {} } }],
    });
    const s0 = e.createState();
    const t1 = await e.runTurn(s0, [], 'א');
    expect(t1.nextState.meta.saturationCount).toBe(0);         // the registrar's turn, frozen
    expect(t1.nextState.meta.questionCount).toBe(1);           // but a question was asked
    const t2 = await e.runTurn(t1.nextState, [], 'ב');
    expect(t2.nextState.meta.saturationCount).toBe(1);         // the interviewer's own, counted
    expect(t2.nextState.meta.registrarAsk).toBeNull();
  });

  // A failed call is a lost turn (session.js, 8.12.2026): nothing was asked for
  // anyone and nothing counts — not for the plain turn, not for the commanded one
  // — and the registrar's question goes back into its queue for the next turn.
  it('a failed call on a commanded turn is a lost turn: nothing counts, and the question goes back into the queue', async () => {
    const plain = scripted({ registrar: [{}], turns: [{ fail: true }] });
    const commanded = scripted({ registrar: [{ clarifications: [ORDER] }], turns: [{ fail: true }, { message: 'מתי?', evaluation: { slots: {} } }] });
    const a = await plain.e.runTurn(plain.e.createState(), [], 'א');
    const b = await commanded.e.runTurn(commanded.e.createState(), [], 'א');
    expect(a.lost).toBe(true);
    expect(b.lost).toBe(true);
    expect(a.nextState.meta.questionCount).toBe(0);
    expect(a.nextState.meta.saturationCount).toBe(0);
    expect(b.nextState.meta.questionCount).toBe(0);
    expect(b.nextState.meta.saturationCount).toBe(0);
    expect(b.nextState.meta.registrarAsk).toBeNull();
    expect(b.nextState.meta.registrarAskStreak).toBe(0);
    expect(b.nextState.clarifications.shout_when.askedTurn).toBeNull();
    // The next turn asks it, as if the lost one had not happened.
    const c = await commanded.e.runTurn(b.nextState, [{ role: 'user', content: 'א' }, { role: 'notice', content: 'שגיאה' }], 'ב');
    expect(c.lost).toBeUndefined();
    expect(c.nextState.meta.registrarAsk).toEqual(ORDER);
    expect(c.nextState.clarifications.shout_when.askedTurn).toBe(2);
    expect(c.nextState.meta.questionCount).toBe(1);
  });

  // The one Router-visible effect of the channel, and its bound (router-guard,
  // 8.12.2026; transition-protocol rule 3): a commanded turn that brings the stage
  // nothing does not count toward saturation. With at most two such turns in a row,
  // a stage at the soft threshold saturates within three times the usual two turns,
  // never sooner — and the load guard, which counts every question, still forces
  // the move on schedule.
  describe('the saturation freeze is bounded, and the load guard is untouched', () => {
    // The four-stage pack's soft threshold is full coverage (2 of 2); lower it so
    // that saturation, not coverage, is what moves stage 1 here.
    const lax = { ...four, routing: { ...four.routing, softThreshold: 0.5 } };
    const everyTurnAHole = Array.from({ length: 14 }, (_, i) => ({ clarifications: [{ id: `hole${i}`, question: `שאלה ${i}?`, about: 'order' }] }));
    const stuck = [{ message: 'ש', evaluation: { slots: { event: 2, when: 1 } } }, { message: 'ש', evaluation: { slots: {} } }];
    async function stagesBy(registrar, from = (e) => e.createState(), turns = 8) {
      const seen = [];
      let r = 0;
      let t = 0;
      const complete = async (req) => {
        seen.push(req);
        if (req.mode === 'registrar') return { ok: true, raw: JSON.stringify(registrar[Math.min(r++, registrar.length - 1)]), message: null, evaluation: null, usage: null };
        if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
        if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת?', evaluation: null, usage: null };
        const step = stuck[Math.min(t++, stuck.length - 1)];
        return { ...parseResponse(JSON.stringify({ message: step.message, evaluation: { new_info: true, ...step.evaluation } })), usage: null };
      };
      const e = createEngine({ pack: lax, prompts: texts, complete });
      let run = { state: from(e), history: [] };
      const stages = [];
      const questions = [];
      for (let n = 1; n <= turns; n += 1) {
        run = await talk(e, run, `תשובה ${n}`);
        stages.push(run.state.meta.currentStage);
        questions.push(run.state.meta.questionCount);
      }
      return { stages, questions, state: run.state };
    }

    it('without a question from the registrar, the stage saturates in two turns', async () => {
      const { stages } = await stagesBy([{}]);
      expect(stages).toEqual([1, 1, 2, 2, 2, 2, 2, 2]);         // progress, no, no → saturated at turn 3
    });

    // 16.12.2026: four in a row (Ran), and at most three of one kind per stage.
    it('with a fresh hole of the same kind every turn, the per-kind bound lets it saturate in five turns', async () => {
      const { stages, questions, state } = await stagesBy(everyTurnAHole);
      // Turn 1 brings progress (the registrar's, order 1); 2 and 3 are commanded
      // and frozen (order 2, 3); the bound of three is reached, so 4 is the
      // interviewer's own → 1, and 5 → 2, saturated.
      expect(REGISTRAR_ASKS_PER_KIND).toBe(3);
      expect(stages.slice(0, 4)).toEqual([1, 1, 1, 1]);
      expect(stages[4]).toBe(2);
      expect(questions.slice(0, 5)).toEqual([1, 2, 3, 4, 0]);   // every question counted, commanded or not; the move resets the stage's count
      // The fourth "order" waited out stage 1 and was asked on the first turn of stage 2,
      // where the count starts over.
      expect(state.clarifications.hole3).toMatchObject({ askedTurn: 6, askedStage: 2 });
    });

    it('with a fresh hole of a new kind every turn, the streak bounds it: the stage saturates within (streak + 1) × the two turns', async () => {
      const kinds = ['order', 'actor', 'promised', 'done', 'said', 'other'];
      const varied = Array.from({ length: 14 }, (_, i) => ({ clarifications: [{ id: `hole${i}`, question: `שאלה ${i}?`, about: kinds[i % kinds.length] }] }));
      const { stages } = await stagesBy(varied, undefined, 12);
      // Turn 1 progress (streak 1); 2–4 commanded and frozen (streak 2–4);
      // 5 the interviewer's own → 1; 6–9 commanded and frozen; 10 → 2, saturated.
      const moved = stages.indexOf(2) + 1;
      expect(REGISTRAR_ASK_MAX_STREAK).toBe(4);
      expect(moved).toBe(2 * (REGISTRAR_ASK_MAX_STREAK + 1));
    });

    // router-guard, 16.12.2026: the parents' stages end on guards of 4 and 5. A
    // streak of four there would leave a stage without one question of the
    // interviewer's own, with the load guard as its only way out.
    it('on a stage whose own guard is short, the streak stops two questions before it: the interviewer always has a turn', async () => {
      const kinds = ['order', 'actor', 'promised', 'done', 'said', 'other'];
      const varied = Array.from({ length: 14 }, (_, i) => ({ clarifications: [{ id: `hole${i}`, question: `שאלה ${i}?`, about: kinds[i % kinds.length] }] }));
      const short = { ...lax, stages: [{ ...lax.stages[0], loadGuard: 4 }, ...lax.stages.slice(1)] };
      const seen = [];
      let r = 0;
      const complete = async (req) => {
        if (req.mode === 'registrar') return { ok: true, raw: JSON.stringify(varied[Math.min(r++, varied.length - 1)]), message: null, evaluation: null, usage: null };
        if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
        if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת?', evaluation: null, usage: null };
        seen.push(req);
        return { ...parseResponse(JSON.stringify({ message: 'ש', evaluation: { new_info: true, slots: {} } })), usage: null };
      };
      const e = createEngine({ pack: short, prompts: texts, complete });
      let run = { state: e.createState(), history: [] };
      const stages = [];
      for (let n = 1; n <= 4; n += 1) {
        run = await talk(e, run, `תשובה ${n}`);
        stages.push(run.state.meta.currentStage);
      }
      // Guard 4 → a streak of at most two; turn 3 is the interviewer's own; the
      // guard moves the stage on turn 4.
      expect(seen.slice(0, 3).map((q) => q.systemPrompt.volatile.includes(DIRECTIVE))).toEqual([true, true, false]);
      expect(stages).toEqual([1, 1, 1, 2]);
    });

    it('the load guard forces the move on a commanded turn like any other', async () => {
      const atTheGuard = (e) => { const s = e.createState(); return { ...s, meta: { ...s.meta, questionCount: lax.routing.loadGuard - 2 } }; };
      const { stages } = await stagesBy(everyTurnAHole, atTheGuard);
      expect(stages[0]).toBe(1);                                 // 11 questions: not yet
      expect(stages[1]).toBe(2);                                 // 12: the guard fires, registrar or no registrar
    });

    it('is the one documented exception: with no hole the two counters agree turn for turn', async () => {
      const a = await stagesBy([{}]);
      const b = await stagesBy([{ clarifications: [] }]);
      expect(b.stages).toEqual(a.stages);
      expect(b.questions).toEqual(a.questions);
    });
  });

  it('each clarification is asked once, and the registrar closes it by id', async () => {
    const { e, interviewer, systemText } = scripted({
      registrar: [{ clarifications: [ORDER] }, { clarifications: [{ id: ORDER.id, settled: true }] }, {}],
      turns: [{ message: 'מתי?', evaluation: { slots: { event: 1 } } }],
    });
    let run = fresh(e);
    run = await talk(e, run, 'א');
    run = await talk(e, run, 'ב');                             // the registrar reads the answer and closes it
    expect(run.state.clarifications.shout_when).toMatchObject({ settled: true, askedTurn: 1 });
    expect(run.state.meta.registrarAsk).toBeNull();
    run = await talk(e, run, 'ג');
    expect(systemText(interviewer()[1])).not.toContain(DIRECTIVE);
    expect(systemText(interviewer()[2])).not.toContain(DIRECTIVE);
    // And one the registrar never closes is still not asked again.
    const { e: e2, interviewer: i2, systemText: st2 } = scripted({ registrar: [{ clarifications: [ORDER] }, {}], turns: [{ message: 'מתי?', evaluation: { slots: { event: 1 } } }] });
    let run2 = fresh(e2);
    for (const said of ['א', 'ב', 'ג']) run2 = await talk(e2, run2, said);
    expect(i2().filter((q) => st2(q).includes(DIRECTIVE))).toHaveLength(1);
    expect(run2.state.clarifications.shout_when).toMatchObject({ settled: false, askedTurn: 1 });
  });

  it('asks the oldest open one first, and at most REGISTRAR_ASK_MAX_STREAK turns in a row are the registrar’s', async () => {
    const kinds = ['order', 'actor', 'promised', 'done', 'said'];
    const holes = Array.from({ length: REGISTRAR_ASK_MAX_STREAK + 1 }, (_, i) => ({ id: `h${i + 1}`, question: `שאלה ${i + 1}?`, about: kinds[i % kinds.length] }));
    const { e, interviewer, systemText } = scripted({
      registrar: [{ clarifications: holes }, {}],
      turns: [{ message: 'שאלה', evaluation: { slots: { event: 1 } } }],
    });
    let run = fresh(e);
    const asked = [];
    for (let n = 0; n < REGISTRAR_ASK_MAX_STREAK + 2; n += 1) {
      run = await talk(e, run, `תשובה ${n + 1}`);
      asked.push(run.state.meta.registrarAsk?.id ?? null);
    }
    // Ran, 16.12.2026: four in a row, so the registrar finishes the hole it is on.
    expect(REGISTRAR_ASK_MAX_STREAK).toBe(4);
    // Four of the registrar's, oldest first; one of the interviewer's own; then the registrar's again.
    expect(asked).toEqual(['h1', 'h2', 'h3', 'h4', null, 'h5']);
    expect(interviewer().map((q) => systemText(q).includes(DIRECTIVE))).toEqual([true, true, true, true, false, true]);
    expect(holes.map((h) => run.state.clarifications[h.id].askedTurn)).toEqual([1, 2, 3, 4, 6]);
    expect(run.state.clarifications.h1.askedStage).toBe(1);
  });

  it('a question the person never heard is not spent: a transition took the reply’s place, so it is asked next turn', async () => {
    const { e, interviewer, systemText } = scripted({
      registrar: [{ clarifications: [ORDER] }, {}],
      // Turn 1 closes stage 1 (full coverage): the reply becomes summary + opener.
      turns: [{ message: 'מתי?', evaluation: { slots: { event: 2, when: 2 } } }, { message: 'מתי היא צעקה?', evaluation: { slots: {} } }],
    });
    const t1 = await talk(e, fresh(e), 'קרה משהו, ואז נגמר');
    expect(t1.state.meta.currentStage).toBe(2);
    expect(t1.reply.startsWith('אז הבנתי ש…')).toBe(true);       // not the registrar's question
    expect(t1.state.meta.registrarAsk).toBeNull();
    expect(t1.state.clarifications.shout_when.askedTurn).toBeNull();
    expect(t1.state.meta.registrarAskStreak).toBe(0);

    const t2 = await talk(e, t1, 'כן');
    expect(systemText(interviewer()[1])).toContain(ORDER.question);
    expect(t2.reply).toBe('מתי היא צעקה?');
    expect(t2.state.clarifications.shout_when.askedTurn).toBe(2);
  });

  it('nor when the interviewer’s call failed', async () => {
    const { e } = scripted({ registrar: [{ clarifications: [ORDER] }], turns: [{ fail: true }] });
    const r = await e.runTurn(e.createState(), [], 'קרה משהו');
    expect(r.nextState.meta.registrarAsk).toBeNull();
    expect(r.nextState.clarifications.shout_when.askedTurn).toBeNull();
  });

  it('never in the stage that decides: the question waits there, open', async () => {
    const { e, interviewer, systemText } = scripted({
      registrar: [{ clarifications: [ORDER] }],
      turns: [{ message: 'במה אתה בוחר?', evaluation: { slots: {} } }],
    });
    const s0 = e.createState();
    const atDecision = { ...s0, meta: { ...s0.meta, currentStage: 4 } };
    const r = await e.runTurn(atDecision, [], 'אני חושב על זה');
    expect(systemText(interviewer()[0])).not.toContain(DIRECTIVE);
    expect(r.nextState.meta.registrarAsk).toBeNull();
    expect(r.nextState.clarifications.shout_when).toMatchObject({ settled: false, askedTurn: null });
  });

  it('a registrar that is switched off asks nothing, and the prompts still validate', async () => {
    const { e, interviewer, systemText } = scripted({ turns: [{ message: 'ומה עוד?', evaluation: { slots: {} } }] });
    const off = createEngine({ pack: four, prompts: { ...texts, registrar: null, registrarAsk: undefined }, complete: e.complete ?? (async () => ({ ok: true, message: 'x', evaluation: {} })) });
    expect(off.pack.id).toBe(four.id);
    const r = await e.runTurn(e.createState(), [], 'א');
    expect(r.nextState.meta.registrarAsk).toBeNull();
    expect(systemText(interviewer()[0])).not.toContain(DIRECTIVE);
  });
});
