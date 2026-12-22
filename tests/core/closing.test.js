// The closing stage — an interview that goes on after the decision.
//
// Until 16.10.2026 the decision was the only way an interview ended, so it had to
// be the last stage. The parents' interview (src/packs/think-twice-parents/pack.js)
// chooses a response and THEN practises it for next time — Natali's step 7 — so
// the engine gained a second closure: the `closing` component, on the last stage,
// which ends the interview when that stage is covered and its summary confirmed.
//
// What must hold: the decision, when a closing stage follows it, summarises and
// hands over instead of ending; the closing stage ends only on a confirmed
// summary, never on its own; a rejected summary buys the same grace as anywhere;
// and an interview may run without the registrar only by saying so (null).

import { describe, it, expect } from 'vitest';
import { validatePack } from '../../src/core/pack.js';
import { route, advanceStage, Decision } from '../../src/core/router.js';
import { createState } from '../../src/core/state.js';
import { createEngine } from '../../src/core/engine.js';
import { thinkTwiceParents } from '../../src/packs/think-twice-parents/pack.js';
import { prompts as fourPrompts } from '../helpers/four-stage.js';

const clone = (v) => JSON.parse(JSON.stringify(v));

// Facts, options, the decision, and practice after it.
const after = {
  id: 'after-test',
  name: 'ראיון עם תרגול',
  version: 1,
  routing: { softThreshold: 0.8, saturationLimit: 2, loadGuard: 12 },
  stages: [
    { key: 'stage1', label: 'מה קרה', slots: [{ id: 'what' }] },
    { key: 'stage2', label: 'מה אפשר', slots: [{ id: 'alternatives' }], components: [{ type: 'collector' }] },
    {
      key: 'stage3',
      label: 'מה בוחרים',
      requires: ['stage2'],
      slots: [{ id: 'goal' }, { id: 'board_presented' }, { id: 'sharp_decision' }, { id: 'package_test' }],
      components: [{ type: 'decision' }],
    },
    {
      key: 'stage4',
      label: 'מה מתרגלים',
      slots: [{ id: 'step' }, { id: 'when' }],
      loadGuard: 5,
      components: [{ type: 'closing' }],
    },
  ],
};

const at = (pack, stage, patch = {}, meta = {}) => {
  const s = createState(pack);
  return {
    ...s,
    coverage: { ...s.coverage, [`stage${stage}`]: { ...s.coverage[`stage${stage}`], ...patch } },
    meta: { ...s.meta, currentStage: stage, ...meta },
  };
};
const DECIDED = { goal: 2, board_presented: 2, sharp_decision: 2, package_test: 2 };

describe('validatePack: how an interview may end', () => {
  const fails = (pack, fragment) => {
    const r = validatePack(pack);
    expect(r.ok).toBe(false);
    expect(r.errors.join(' | ')).toContain(fragment);
  };

  it('accepts a closing stage after the decision — and the parents’ pack', () => {
    expect(validatePack(after)).toEqual({ ok: true, errors: [], limits: [] });
    expect(validatePack(thinkTwiceParents)).toEqual({ ok: true, errors: [], limits: [] });
  });

  it('refuses a closing stage that is not the last', () => {
    const p = clone(after);
    p.stages[0].components = [{ type: 'closing' }];
    p.stages[3].components = [];
    fails(p, '"closing" must sit on the last stage');
    p.stages[3].components = [{ type: 'closing' }];
    fails(p, 'only one stage may carry "closing"');
  });

  it('refuses two closures on one stage', () => {
    const p = clone(after);
    p.stages[2].components.push({ type: 'closing' });
    fails(p, 'closing cannot sit on the decision stage');
  });

  it('refuses an interview with no way to end', () => {
    const p = clone(after);
    p.stages[3].components = [];
    fails(p, 'last stage must carry "decision" or "closing"');
  });

  it('refuses a closing component with a field it does not read', () => {
    const p = clone(after);
    p.stages[3].components = [{ type: 'closing', when: 'always' }];
    fails(p, 'closing has an unknown field "when"');
  });
});

describe('the Router: a decision that hands over, and a stage that closes', () => {
  it('a decided decision with a stage after it decides the hand-over (summary, then the closing stage)', () => {
    expect(route(at(after, 3, DECIDED), after)).toMatchObject({
      decision: Decision.REQUEST_CONFIRMATION,
      nextStage: 4,
      reason: 'decided',
    });
  });

  it('a vague decision still never moves on', () => {
    const s = at(after, 3, DECIDED, { kpi: { decisionType: 'vague' } });
    expect(route(s, after).decision).toBe(Decision.STAY);
  });

  // Transition Protocol §7 (router-guard, 22.12.2026): the hand-over, like the
  // close, waits for the board. A choice scored before any board was shown is
  // shown the board — or, with no goal yet, asked for the goal.
  it('a decision scored before the board does not hand over to the stage after it', () => {
    const basket = [{ text: 'לשבת לידו' }];
    const early = { ...at(after, 3, { goal: 2, sharp_decision: 2, package_test: 2 }), basket };
    expect(route(early, after)).toEqual({ decision: Decision.SHOW_BOARD });
    const noGoal = { ...at(after, 3, { sharp_decision: 2, package_test: 2 }), basket };
    expect(route(noGoal, after)).toEqual({ decision: Decision.STAY });
  });

  it('the closing stage, covered, decides its summary — and does not close by itself', () => {
    const r = route(at(after, 4, { step: 2, when: 2 }), after);
    expect(r).toMatchObject({ decision: Decision.REQUEST_CONFIRMATION, nextStage: null, closes: true });
    expect(route(at(after, 4, { step: 2, when: 1 }), after).decision).toBe(Decision.STAY);
  });

  it('the closing stage’s load guard decides the summary too', () => {
    expect(route(at(after, 4, {}, { questionCount: 5 }), after)).toMatchObject({
      closes: true,
      reason: 'load_guard',
    });
  });

  it('the closing summary ends the interview where it stands (advanceStage, closes)', () => {
    const s = at(after, 4, { step: 2, when: 2 }, { questionCount: 3 });
    const done = advanceStage(s, { nextStage: null, closes: true }, after);
    expect(done.meta).toMatchObject({ sessionComplete: true, currentStage: 4 });
    expect(done.meta.kpi.questionsPerStage.stage4).toBe(3);
    expect(done.meta.decisionLog.at(-1)).toMatchObject({ decision: Decision.SESSION_COMPLETE, reason: 'summarized' });
    expect(route(done, after).decision).toBe(Decision.SESSION_COMPLETE);
  });
});

// A whole interview through createEngine, the way the shell runs one, with the
// registrar switched off on purpose.
describe('an interview with a closing stage runs to its end', () => {
  const calls = [];
  let probe = {};
  const complete = async (req) => {
    calls.push(req.mode ?? 'probe');
    switch (req.mode) {
      case 'summary':
        return { ok: true, message: 'בוא נוודא שהבנתי נכון — זה מדויק?' };
      case 'opener':
        return { ok: true, message: 'נמשיך. מה עוד?' };
      case 'board':
        return { ok: true, message: 'הנה מה שאספנו. במה את בוחרת?', evaluation: { board: [{ option: 'לשבת לידו' }] } };
      default:
        return { ok: true, message: 'ומה אז?', evaluation: { slots: {}, ...probe } };
    }
  };
  const textsWithout = { ...fourPrompts, registrar: null, stages: { stage1: '[s1]', stage2: '[s2]', stage3: '[s3]', stage4: '[s4]' } };

  it('refuses a missing registrar text, and accepts an explicit null', () => {
    const { registrar, ...missing } = textsWithout;
    expect(() => createEngine({ pack: after, prompts: missing, complete })).toThrow(/registrar/);
    expect(() => createEngine({ pack: after, prompts: textsWithout, complete })).not.toThrow();
  });

  it('decides, hands over, practises, and ends only on the confirmed closing summary', async () => {
    const interview = createEngine({ pack: after, prompts: textsWithout, complete });
    let state = interview.createState();
    let history = [];
    const turn = async (text, report) => {
      probe = report;
      const r = await interview.runTurn(state, history, text);
      state = r.nextState;
      history = [...history, { role: 'user', content: text }, { role: 'assistant', content: r.reply }];
      return r.decision;
    };
    // Since 24.10.2026 the turn that decides a transition also carries it out:
    // summary, advance, opener — nothing for anyone to confirm.
    expect(await turn('הוא נתן פליק לאח', { slots: { what: 2 } })).toBe(Decision.REQUEST_CONFIRMATION);
    expect(state.meta.currentStage).toBe(2);
    expect(await turn('אפשר לשבת לידו', { slots: { alternatives: 2 }, alternatives: ['לשבת לידו'] })).toBe(
      Decision.REQUEST_CONFIRMATION
    );
    expect(state.meta.currentStage).toBe(3);
    expect(await turn('שיעשה שיעורים בשקט', { slots: { goal: 2 } })).toBe(Decision.SHOW_BOARD);
    expect(
      await turn('אשב לידו. אני מרוויחה שקט ומשלמת בזמן', {
        slots: { sharp_decision: 2, package_test: 2 },
        decision_type: 'sharp',
      })
    ).toBe(Decision.REQUEST_CONFIRMATION);
    expect(state.meta.sessionComplete).toBe(false);
    expect(state.meta.currentStage).toBe(4);

    expect(await turn('מחר בארבע אכין אותו מראש', { slots: { step: 2, when: 2 } })).toBe(Decision.REQUEST_CONFIRMATION);
    expect(state.meta.sessionComplete).toBe(true);
    expect(state.meta.currentStage).toBe(4);

    // The registrar never ran: the interview said it has none.
    expect(calls).not.toContain('registrar');
  });
});

// router-guard's review of 16.10.2026, findings 6 and 10.
describe('the hand-over keeps the rules every hand-over keeps', () => {
  it('waits for a dependency of the stage after the decision', () => {
    const p = clone(after);
    p.stages[3].requires = ['stage1'];
    expect(route(at(p, 3, DECIDED), p)).toMatchObject({ decision: Decision.STAY, reason: 'dependency_not_met' });
  });

  it('refuses a load guard on the decision stage, which would never fire', () => {
    const p = clone(after);
    p.stages[2].loadGuard = 4;
    expect(validatePack(p).errors.join(' | ')).toContain('loadGuard has no effect on the decision stage');
  });

  it('never advances past the last stage, even when the closing flag is missing', () => {
    const s = at(after, 4, {}, {});
    const done = advanceStage(s, { nextStage: null }, after);
    expect(done.meta).toMatchObject({ sessionComplete: true, currentStage: 4 });
  });
});

// router-guard's second review, 16.10.2026.
describe('a closing stage always follows a decision', () => {
  it('refuses an interview that closes without ever deciding — the turn loop could not run it', () => {
    const p = {
      ...clone(after),
      stages: [
        { key: 'stage1', label: 'מה קרה', slots: [{ id: 'what' }] },
        { key: 'stage2', label: 'מה מתרגלים', slots: [{ id: 'step' }], components: [{ type: 'closing' }] },
      ],
    };
    expect(validatePack(p).errors.join(' | ')).toContain('"closing" needs a "decision" stage before it');
  });
});

describe('the decision never shows an empty board where the options were not required', () => {
  it('goes back to gathering when the basket is empty', () => {
    // As in the parents' pack: the decision does not require the options stage.
    const loose = clone(after);
    delete loose.stages[2].requires;
    expect(route(at(loose, 3, { goal: 2 }), loose)).toMatchObject({
      decision: Decision.REOPEN,
      targetStage: 2,
      reason: 'empty_basket',
    });
    expect(route({ ...at(loose, 3, { goal: 2 }), basket: [{ text: 'לשבת לידו' }] }, loose).decision).toBe(
      Decision.SHOW_BOARD
    );
    // Where the decision does require it, the board shows as it always did.
    expect(route(at(after, 3, { goal: 2 }), after).decision).toBe(Decision.SHOW_BOARD);
  });
});

// 22.12.2026. A whole live interview reached its decision with nothing in the
// basket and a board with no rows: "the board was presented" was true of an
// empty table, and the person was asked to choose among nothing. Three things
// were wrong together — the options stage could be left with nothing gathered
// (router.js, the basket gate), the board's rows were only ever the model's, and
// what a choice made BEFORE the board had written stayed on the state.
describe('the board the person is shown', () => {
  const texts = { ...fourPrompts, registrar: null, stages: { stage1: '[s1]', stage2: '[s2]', stage3: '[s3]', stage4: '[s4]' } };

  // One interview up to the board, with the board reply the test chooses.
  async function toBoard(board, { beforeBoard = {} } = {}) {
    let probe = {};
    const complete = async (req) => {
      switch (req.mode) {
        case 'summary':
          return { ok: true, message: 'אז הבנתי ש…' };
        case 'opener':
          return { ok: true, message: 'נמשיך. מה עוד?' };
        case 'board':
          return typeof board === 'function' ? board() : board;
        default:
          return { ok: true, message: 'ומה אז?', evaluation: { slots: {}, ...probe } };
      }
    };
    const interview = createEngine({ pack: after, prompts: texts, complete });
    let state = interview.createState();
    let history = [];
    const turn = async (text, report) => {
      probe = report;
      const r = await interview.runTurn(state, history, text);
      state = r.nextState;
      history = [...history, { role: 'user', content: text }, { role: 'assistant', content: r.reply }];
      return r;
    };
    await turn('הוא נתן פליק לאח', { slots: { what: 2 } });
    await turn('אפשר לשבת לידו, ואפשר לתת לו לסיים לבד', {
      slots: { alternatives: 2 },
      alternatives: ['לשבת לידו', 'לתת לו לסיים לבד'],
    });
    const shown = await turn('שיעשה שיעורים בשקט', { slots: { goal: 2 }, ...beforeBoard });
    return { shown, state: () => state, turn };
  }

  it('the model’s rows are the board when it sent any', async () => {
    const { shown, state } = await toBoard({
      ok: true,
      message: 'הנה מה שאספנו. במה את בוחרת?',
      evaluation: { board: [{ option: 'לשבת לידו', pro: 'שקט', con: 'זמן' }, { option: '' }, null, 'לא שורה'] },
    });
    expect(shown.decision).toBe(Decision.SHOW_BOARD);
    // only what can be drawn: an object with an option in words
    expect(state().board).toEqual([{ option: 'לשבת לידו', pro: 'שקט', con: 'זמן' }]);
    expect(shown.failure ?? null).toBeNull();
    expect(state().coverage.stage3.board_presented).toBe(2);
  });

  it('a board that came back as words alone is laid out by the code from what was gathered', async () => {
    const { shown, state } = await toBoard({ ok: true, message: 'הנה מה שאספנו. במה את בוחרת?', evaluation: null });
    expect(state().board).toEqual([
      { option: 'לשבת לידו', pro: '', con: '' },
      { option: 'לתת לו לסיים לבד', pro: '', con: '' },
    ]);
    expect(shown.reply).toBe('הנה מה שאספנו. במה את בוחרת?');
    // …and the fact is on record, with no content in it
    expect(shown.failure).toMatchObject({ kind: 'board_no_rows', mode: 'board', stage: 3 });
    expect(JSON.stringify(shown.failure)).not.toContain('לשבת');
    expect(state().coverage.stage3.board_presented).toBe(2);
  });

  it('so is an empty list, and a list with nothing that can be drawn', async () => {
    for (const board of [[], [{ pro: 'שקט' }, { option: '   ' }]]) {
      const { state } = await toBoard({ ok: true, message: 'במה את בוחרת?', evaluation: { board } });
      expect(state().board.map((r) => r.option)).toEqual(['לשבת לידו', 'לתת לו לסיים לבד']);
    }
  });

  it('when the board call failed the options are still on the table, the static question asks, and the call’s own failure is the one on record', async () => {
    const failure = { kind: 'http', status: 529, requestId: 'req_x', stage: 3, mode: 'board', attempt: 3 };
    const { shown, state } = await toBoard({ ok: false, message: 'שגיאה', evaluation: null, failure });
    expect(state().board.map((r) => r.option)).toEqual(['לשבת לידו', 'לתת לו לסיים לבד']);
    expect(shown.reply).toBe('הנה האפשרויות שאספנו. במה אתה בוחר?');
    expect(shown.failure).toEqual(failure);
  });

  it('a choice made before the board is cleared whole: the scores, the sharpness, the change measure and the chosen option', async () => {
    const { state, turn } = await toBoard(
      { ok: true, message: 'במה את בוחרת?', evaluation: { board: [{ option: 'לשבת לידו' }] } },
      {
        beforeBoard: {
          slots: { goal: 2, sharp_decision: 2, package_test: 2 },
          // The keys the loop reads off a parsed report (responseParser.js): with
          // the report's own snake_case names nothing was written, and the two
          // resets below held vacuously (router-guard, 22.12.2026).
          decisionType: 'vague',
          differsFromAutomatic: true,
          decision: { chosen: 'לשבת לידו', gain: 'שקט', cost: 'זמן' },
        },
      }
    );
    const s = state();
    expect(s.coverage.stage3).toMatchObject({ goal: 2, board_presented: 2, sharp_decision: 0, package_test: 0 });
    expect(s.decision).toEqual({});
    expect(s.meta.kpi.decisionType).toBeNull();
    expect(s.meta.kpi.differsFromAutomatic).toBeNull();
    expect(s.meta.sessionComplete).toBe(false);
    // A sharp choice made facing the board is not held by the earlier `vague`.
    const r = await turn('אשב לידו. אני מרוויחה שקט ומשלמת בזמן', {
      slots: { sharp_decision: 2, package_test: 2 },
      decisionType: 'sharp',
    });
    expect(r.decision).toBe(Decision.REQUEST_CONFIRMATION);
    expect(state().meta.currentStage).toBe(4);
    expect(state().meta.kpi.decisionType).toBe('sharp');
  });

  it('a goal the person cannot word is asked once, and the board is shown all the same', async () => {
    let probe = {};
    const complete = async (req) => {
      if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…' };
      if (req.mode === 'opener') return { ok: true, message: 'נמשיך. מה עוד?' };
      if (req.mode === 'board') return { ok: true, message: 'במה את בוחרת?', evaluation: { board: [{ option: 'לשבת לידו' }] } };
      return { ok: true, message: 'ומה אז?', evaluation: { slots: {}, ...probe } };
    };
    const interview = createEngine({ pack: after, prompts: texts, complete });
    let state = interview.createState();
    let history = [];
    const turn = async (text, report) => {
      probe = report;
      const r = await interview.runTurn(state, history, text);
      state = r.nextState;
      history = [...history, { role: 'user', content: text }, { role: 'assistant', content: r.reply }];
      return r;
    };
    await turn('הוא נתן פליק לאח', { slots: { what: 2 } });
    await turn('אפשר לשבת לידו', { slots: { alternatives: 2 }, alternatives: ['לשבת לידו'] });
    expect(state.meta.currentStage).toBe(3);
    // nothing scored yet: the stage asks for the goal
    expect((await turn('לא יודעת', { slots: {} })).decision).toBe(Decision.STAY);
    // the interviewer reports that it cannot be known: U is a final value
    expect((await turn('באמת שאין לי מושג מה אני רוצה', { slots: { goal: 'U' } })).decision).toBe(Decision.SHOW_BOARD);
    expect(state.board).toEqual([{ option: 'לשבת לידו' }]);
  });
});

describe('the options stage is not left with nothing gathered', () => {
  const texts = { ...fourPrompts, registrar: null, stages: { stage1: '[s1]', stage2: '[s2]', stage3: '[s3]', stage4: '[s4]' } };

  it('scores that say "covered" with an empty basket keep the stage; an option reported later moves it', async () => {
    let probe = {};
    const complete = async (req) => {
      if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…' };
      if (req.mode === 'opener') return { ok: true, message: 'נמשיך. מה עוד?' };
      return { ok: true, message: 'ומה אז?', evaluation: { slots: {}, ...probe } };
    };
    const interview = createEngine({ pack: after, prompts: texts, complete });
    let state = interview.createState();
    let history = [];
    const turn = async (text, report) => {
      probe = report;
      const r = await interview.runTurn(state, history, text);
      state = r.nextState;
      history = [...history, { role: 'user', content: text }, { role: 'assistant', content: r.reply }];
      return r;
    };
    await turn('הוא נתן פליק לאח', { slots: { what: 2 } });
    expect(state.meta.currentStage).toBe(2);
    // The model scored the options slot full and reported no option.
    const held = await turn('אפשר לשבת לידו', { slots: { alternatives: 2 } });
    expect(held.decision).toBe(Decision.STAY);
    expect(state.meta.currentStage).toBe(2);
    expect(state.basket).toEqual([]);
    // The next turn reports it: the stage moves, and the board has it.
    const moved = await turn('כמו שאמרתי, לשבת לידו', { slots: { alternatives: 2 }, alternatives: ['לשבת לידו'] });
    expect(moved.decision).toBe(Decision.REQUEST_CONFIRMATION);
    expect(state.meta.currentStage).toBe(3);
    expect(state.basket.map((o) => o.text)).toEqual(['לשבת לידו']);
  });

  it('an option reported before the options stage is not on the table yet: the basket fills where options are gathered, and where the choice is made', async () => {
    // Until 22.12.2026 this was a rule of the texts alone ("מאגר החלופות מתמלא רק
    // ממה שנאמר בשלב 6"); the loop took `alternatives` from any stage's report,
    // and since the basket gate that would also have let the options stage close
    // with nothing gathered in it (router-guard, 22.12.2026).
    let probe = {};
    const complete = async (req) => {
      if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…' };
      if (req.mode === 'opener') return { ok: true, message: 'נמשיך. מה עוד?' };
      if (req.mode === 'board') return { ok: true, message: 'במה את בוחרת?', evaluation: { board: [] } };
      return { ok: true, message: 'ומה אז?', evaluation: { slots: {}, ...probe } };
    };
    const interview = createEngine({ pack: after, prompts: texts, complete });
    let state = interview.createState();
    let history = [];
    const turn = async (text, report) => {
      probe = report;
      const r = await interview.runTurn(state, history, text);
      state = r.nextState;
      history = [...history, { role: 'user', content: text }, { role: 'assistant', content: r.reply }];
      return r;
    };
    // Stage 1: while telling what happened, the person says what they think of
    // doing, and the model reports it as an option.
    await turn('הוא נתן פליק לאח, ואני חושבת פשוט לשבת לידו', { slots: { what: 1 }, alternatives: ['לשבת לידו'] });
    expect(state.meta.currentStage).toBe(1);
    expect(state.basket).toEqual([]);
    await turn('זה היה אתמול בערב', { slots: { what: 2 } });
    expect(state.meta.currentStage).toBe(2);
    // So the options stage does not close on its score: nothing was gathered in it.
    const held = await turn('כבר אמרתי מה אני חושבת לעשות', { slots: { alternatives: 2 } });
    expect(held.decision).toBe(Decision.STAY);
    expect(state.basket).toEqual([]);
    // Said in the options stage, it is on the table.
    await turn('לשבת לידו, או לתת לו לסיים לבד', { slots: { alternatives: 2 }, alternatives: ['לשבת לידו', 'לתת לו לסיים לבד'] });
    expect(state.meta.currentStage).toBe(3);
    expect(state.basket.map((o) => o.text)).toEqual(['לשבת לידו', 'לתת לו לסיים לבד']);
    // And the stage that decides still adds one: an option said facing the goal.
    await turn('ואולי גם לדבר עם המורה', { slots: { goal: 1 }, alternatives: ['לדבר עם המורה'] });
    expect(state.basket.map((o) => o.text)).toEqual(['לשבת לידו', 'לתת לו לסיים לבד', 'לדבר עם המורה']);
  });

  it('the stage’s question cap still moves it, as the safety net it always was', () => {
    const s = at(after, 2, { alternatives: 2 }, { questionCount: 12 });
    expect(route(s, after)).toMatchObject({ decision: Decision.REQUEST_CONFIRMATION, reason: 'load_guard' });
  });
});
