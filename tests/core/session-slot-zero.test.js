import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createState } from '../../src/core/state.js';
import { runTurn } from '../helpers/engine.js';

// A reported 0 is "not touched" (evaluator.md: "0 (לא נגעו)"), and a slot once
// touched stays touched. Until 16.12.2026 the current stage's slots were written
// exactly as reported, so a model that listed every slot of the stage — the ones it
// learned nothing about this turn at 0 — wiped the stage's progress: in a whole live
// interview (tests/sim/live-full-interview.test.js) stage 2 went from 1·1·1·0 to
// 0·0·0·0 on one turn, stage 3 likewise, and stage 2 closed on its load guard.
beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'true'));
afterEach(() => vi.unstubAllEnvs());

async function runWithEval(evaluation, state) {
  const { MOCK_RESPONSES, resetMockCounters } = await import('../../src/adapters/model.js');
  resetMockCounters();
  const saved = MOCK_RESPONSES['1:0'];
  MOCK_RESPONSES['1:0'] = { message: 'ומה קרה אז?', evaluation: { new_info: true, ...evaluation } };
  const result = await runTurn(state, [], 'תשובה');
  MOCK_RESPONSES['1:0'] = saved;
  return result;
}

const at = (slots) => {
  const s = createState();
  return { ...s, coverage: { ...s.coverage, stage1: { ...s.coverage.stage1, ...slots } } };
};

describe('a reported 0 never takes back a slot already touched', () => {
  it('a 0 over a 1, a 2 or a U leaves it as it was', async () => {
    const { nextState } = await runWithEval(
      { slots: { trigger: 0, timeline: 0, status: 0 } },
      at({ trigger: 2, timeline: 1, status: 'U' })
    );
    expect(nextState.coverage.stage1.trigger).toBe(2);
    expect(nextState.coverage.stage1.timeline).toBe(1);
    expect(nextState.coverage.stage1.status).toBe('U');
  });

  it('a slot still at 0 takes the number reported for it, in the same report', async () => {
    const { nextState } = await runWithEval({ slots: { trigger: 0, auto_reaction: 2 } }, at({ trigger: 2 }));
    expect(nextState.coverage.stage1.trigger).toBe(2);
    expect(nextState.coverage.stage1.auto_reaction).toBe(2);
  });

  it('a slot can still go down on new information: from 2 to 1', async () => {
    const { nextState } = await runWithEval({ slots: { trigger: 1 } }, at({ trigger: 2 }));
    expect(nextState.coverage.stage1.trigger).toBe(1);
  });

  it('a wiped report is not progress either: the saturation count still moves', async () => {
    const before = at({ trigger: 2, timeline: 2 });
    const { nextState } = await runWithEval({ new_info: false, slots: { trigger: 0, timeline: 0 } }, before);
    expect(nextState.coverage.stage1).toEqual(before.coverage.stage1);
    expect(nextState.meta.saturationCount).toBe(before.meta.saturationCount + 1);
  });
});

// router-guard, 16.12.2026: one filter on the write.
describe('only a score is written, and never over the code\'s own slot', () => {
  it('null, "2", 3 or true over a touched slot leave it as it was; over an untouched one too', async () => {
    const { nextState } = await runWithEval(
      { slots: { trigger: null, timeline: '2', status: 3, auto_reaction: true } },
      at({ trigger: 2, timeline: 1 })
    );
    expect(nextState.coverage.stage1.trigger).toBe(2);
    expect(nextState.coverage.stage1.timeline).toBe(1);
    expect(nextState.coverage.stage1.status).toBe(0);
    expect(nextState.coverage.stage1.auto_reaction).toBe(0);
  });

  it('a model that reports the board as presented, before it was, changes nothing: the code presents it', async () => {
    const { MOCK_RESPONSES, resetMockCounters } = await import('../../src/adapters/model.js');
    resetMockCounters();
    const s = createState();
    const at7 = { ...s, meta: { ...s.meta, currentStage: 6 }, coverage: { ...s.coverage } };
    // Reported as a cross-stage key from stage 6, and as a bare key in stage 7.
    const saved = MOCK_RESPONSES['6:0'];
    MOCK_RESPONSES['6:0'] = { message: 'ומה עוד אפשר?', evaluation: { new_info: true, slots: { 'stage7.board_presented': 2 } } };
    const r6 = await runTurn(at7, [], 'תשובה');
    MOCK_RESPONSES['6:0'] = saved;
    expect(r6.nextState.coverage.stage7.board_presented).toBe(0);

    resetMockCounters();
    const in7 = { ...s, meta: { ...s.meta, currentStage: 7 } };
    const saved7 = MOCK_RESPONSES['7:0'];
    MOCK_RESPONSES['7:0'] = { message: 'מה אתה רוצה שיקרה?', evaluation: { new_info: true, slots: { board_presented: 1 } } };
    const r7 = await runTurn(in7, [], 'תשובה');
    MOCK_RESPONSES['7:0'] = saved7;
    expect(r7.nextState.coverage.stage7.board_presented).toBe(0);
  });
});

// router-guard, 16.12.2026: a later stage's report on a slot already at 'U' wrote
// NaN (Math.max('U', 1)), which a saved file carries as null — an untouched slot.
describe('a cross-stage report leaves a U as it is', () => {
  it('stage 2 wound at U, then stage2.wound: 1 reported from stage 3 — still U', async () => {
    const { MOCK_RESPONSES, resetMockCounters } = await import('../../src/adapters/model.js');
    resetMockCounters();
    const s = createState();
    const in3 = {
      ...s,
      meta: { ...s.meta, currentStage: 3 },
      coverage: { ...s.coverage, stage2: { causal: 2, meaning: 2, wound: 'U', adhd_pattern: 2 } },
    };
    const saved = MOCK_RESPONSES['3:0'];
    MOCK_RESPONSES['3:0'] = { message: 'ומה הרגשת?', evaluation: { new_info: true, slots: { 'stage2.wound': 1 } } };
    const r = await runTurn(in3, [], 'תשובה');
    MOCK_RESPONSES['3:0'] = saved;
    expect(r.nextState.coverage.stage2.wound).toBe('U');
  });
});
