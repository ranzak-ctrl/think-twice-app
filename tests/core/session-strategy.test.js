// The two strategies of the next question — Ran, 22.12.2026: "בהוראות שנשלחות ל LLM
// בכל turn צריך להגיד למראיין לבחור באחת משתי אסטרטגיות": מיצוי (more on the
// context at hand, from what the last answer added) and הרחבה (a new topic of the
// stage, from the whole story). The words of the choice are the guidelines'
// (prompt-editor's files). What the code owns, and what this file pins:
//   - the interviewer reports its choice in `evaluation.strategy`, a closed list;
//   - a turn hands it back for guide mode, only for a question that was the
//     interviewer's own to choose;
//   - nothing of it is written to the state, and no rule of the Router reads it:
//     the same interview with either choice, or none, ends in the same state.

import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/core/engine.js';
import { parseResponse, STRATEGIES } from '../../src/core/responseParser.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

const NOTE = '[the note]';
const texts = {
  ...fourPrompts,
  continuation: '[the check]',
  continuationNote: NOTE,
  stages: Object.fromEntries(four.stages.map((st) => [st.key, `[${st.key}]`])),
};

const report = (evaluation, message = 'ומה עוד?') => parseResponse(JSON.stringify({ evaluation, message }));

// A scripted engine: `turns` is one interviewer reply per turn (the last repeats),
// `registrar` one report per registrar call, `continued` what the check answers.
function scripted({ turns = [], registrar = [{}], continued = false } = {}) {
  let t = 0;
  let r = 0;
  const complete = async (req) => {
    if (req.mode === 'registrar') {
      return { ok: true, raw: JSON.stringify(registrar[Math.min(r++, registrar.length - 1)]), message: null, evaluation: null, usage: null };
    }
    if (req.mode === 'continuation') return { ok: true, raw: JSON.stringify({ continuation: continued }), usage: null };
    if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
    if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת?', evaluation: null, usage: null };
    if (req.mode === 'board') return { ok: true, message: 'הנה האפשרויות.', evaluation: { board: [] }, usage: null };
    const step = turns[Math.min(t++, turns.length - 1)] ?? { message: 'ומה עוד?', evaluation: {} };
    if (step.fail) return { ok: false, message: 'שגיאה', evaluation: null, usage: null, failure: { kind: 'http', status: 500 } };
    if (step.salvaged) return { ok: true, salvaged: true, message: step.message, evaluation: null, usage: null };
    return { ...parseResponse(JSON.stringify({ message: step.message, evaluation: { new_info: true, ...step.evaluation } })), usage: null };
  };
  return createEngine({ pack: four, prompts: texts, complete });
}

async function talk(e, run, said) {
  const out = await e.runTurn(run.state, run.history, said);
  return { ...out, state: out.nextState, history: [...run.history, { role: 'user', content: said }, { role: 'assistant', content: out.reply }] };
}
const fresh = (e) => ({ state: e.createState(), history: [] });

describe('the interviewer reports which of the two strategies it chose', () => {
  it('the list is closed: מיצוי is "deepen", הרחבה is "broaden"', () => {
    expect(STRATEGIES).toEqual(['deepen', 'broaden']);
  });

  it('reads either value, whatever its case or the spaces around it', () => {
    expect(report({ strategy: 'deepen' }).evaluation.strategy).toBe('deepen');
    expect(report({ strategy: 'broaden' }).evaluation.strategy).toBe('broaden');
    expect(report({ strategy: ' Deepen ' }).evaluation.strategy).toBe('deepen');
    expect(report({ strategy: 'BROADEN' }).evaluation.strategy).toBe('broaden');
  });

  it('reads anything else as no choice — never a guess', () => {
    for (const raw of [undefined, null, '', 'both', 'מיצוי', 'deepen, broaden', 1, true, ['deepen'], { is: 'deepen' }]) {
      expect(report({ strategy: raw }).evaluation.strategy).toBeNull();
    }
    expect(report({}).evaluation.strategy).toBeNull();
  });
});

describe('a turn hands the choice back for guide mode', () => {
  it('names the strategy of a question that was the interviewer’s own to choose', async () => {
    const e = scripted({
      turns: [
        { message: 'ומתי זה קרה?', evaluation: { slots: { event: 1 }, asks: 'stage1.when', strategy: 'broaden' } },
        { message: 'מה בדיוק היא אמרה?', evaluation: { slots: { event: 1 }, asks: 'stage1.event', strategy: 'deepen' } },
      ],
    });
    const t1 = await talk(e, fresh(e), 'קרה משהו בעבודה');
    expect(t1.strategy).toBe('broaden');
    const t2 = await talk(e, t1, 'אתמול בבוקר, היא צעקה עליי');
    expect(t2.strategy).toBe('deepen');
  });

  it('is null when the model named none', async () => {
    const e = scripted({ turns: [{ message: 'ומתי זה קרה?', evaluation: { slots: { event: 1 }, asks: 'stage1.when' } }] });
    expect((await talk(e, fresh(e), 'קרה משהו')).strategy).toBeNull();
  });

  it('is null on a question the registrar ordered, whatever the model says', async () => {
    const e = scripted({
      registrar: [{ clarifications: [{ id: 'shout_when', question: 'מתי היא צעקה — לפני או אחרי?', about: 'order' }] }],
      turns: [{ message: 'מתי היא צעקה, לפני או אחרי?', evaluation: { slots: { event: 1 }, asks: 'stage1.when', strategy: 'deepen' } }],
    });
    const t1 = await talk(e, fresh(e), 'היא צעקה ואמרתי לה לשבת');
    expect(t1.state.meta.registrarAsk?.id).toBe('shout_when');   // the turn was the registrar's
    expect(t1.strategy).toBeNull();
  });

  it('is null on a return to the question before a continued answer', async () => {
    const e = scripted({
      continued: true,
      turns: [{ message: 'ומה הרגשת אז?', evaluation: { slots: { event: 1 }, asks: 'stage1.event', strategy: 'deepen' } }],
    });
    const history = [
      { role: 'user', content: 'היא צעקה עליי מול כולם' },
      { role: 'assistant', content: 'ומה עשית אז?' },
    ];
    const out = await e.runTurn(e.createState(), history, 'וגם טרקה את הדלת');
    expect(out.continuation).toBe(true);
    expect(out.strategy).toBeNull();
  });

  it('is null when something else took the reply’s place: a stage that closed', async () => {
    const e = scripted({
      turns: [{ message: 'ומה עוד?', evaluation: { slots: { event: 2, when: 2 }, asks: 'stage1.when', strategy: 'deepen' } }],
    });
    const t1 = await talk(e, fresh(e), 'אתמול בבוקר היא צעקה עליי מול כולם');
    expect(t1.state.meta.currentStage).toBe(2);                  // the Router moved on
    expect(t1.reply).toContain('ומה חשבת?');                     // the person saw the opener's question
    expect(t1.strategy).toBeNull();
  });

  it('is absent on a turn that was lost, and null on one that was salvaged', async () => {
    const lost = scripted({ turns: [{ fail: true }] });
    const out = await lost.runTurn(lost.createState(), [], 'קרה משהו');
    expect(out.lost).toBe(true);
    expect(out.strategy ?? null).toBeNull();

    const saved = scripted({ turns: [{ salvaged: true, message: 'ומתי זה קרה?' }] });
    expect((await saved.runTurn(saved.createState(), [], 'קרה משהו')).strategy).toBeNull();
  });
});

describe('the Router reads nothing of it', () => {
  // The same answers, the same scores — the interviewer choosing מיצוי every turn,
  // הרחבה every turn, or reporting nothing. Every state along the way is the same.
  const script = (strategy) => [
    { message: 'ומתי זה קרה?', evaluation: { slots: { event: 1 }, asks: 'stage1.when', ...(strategy ? { strategy } : {}) } },
    { message: 'ומה עוד קרה שם?', evaluation: { slots: { when: 1 }, asks: 'stage1.event', ...(strategy ? { strategy } : {}) } },
    { message: 'ומה עוד?', evaluation: { slots: { event: 2, when: 2 }, asks: 'stage1.event', ...(strategy ? { strategy } : {}) } },
    { message: 'מי היה שם?', evaluation: { slots: { reading: 1 }, asks: 'stage2.people', ...(strategy ? { strategy } : {}) } },
  ];
  const said = ['קרה משהו בעבודה', 'אתמול בבוקר', 'היא צעקה עליי מול כולם', 'חשבתי שזה לא הוגן'];

  async function run(strategy) {
    const e = scripted({ turns: script(strategy) });
    let at = fresh(e);
    const states = [];
    const decisions = [];
    for (const words of said) {
      at = await talk(e, at, words);
      states.push(at.state);
      decisions.push(at.decision);
    }
    return { states, decisions };
  }

  it('leaves every state and every decision the same, whichever strategy is reported', async () => {
    const none = await run(null);
    const deepen = await run('deepen');
    const broaden = await run('broaden');
    expect(deepen.decisions).toEqual(none.decisions);
    expect(broaden.decisions).toEqual(none.decisions);
    expect(deepen.states).toEqual(none.states);
    expect(broaden.states).toEqual(none.states);
    expect(none.states.at(-1).meta.currentStage).toBe(2);        // and the interview did move
  });

  it('writes nothing of it to the state', async () => {
    const { states } = await run('deepen');
    for (const s of states) {
      const text = JSON.stringify(s);
      expect(text).not.toContain('strategy');
      expect(text).not.toContain('deepen');
    }
  });
});
