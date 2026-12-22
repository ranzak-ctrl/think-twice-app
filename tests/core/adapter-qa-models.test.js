// One model for the interviewer, another for everything else — on the QA link
// (Ran, 22.12.2026: "בוא תראה לי תחילה מהלך ראיון שעובד גם אם עולה 1$ אחכ נחשוב
// איך לייעל"). On a whole live interview of a fictional person every call on
// Haiku 5.5 had not reached a decision after 90 turns; the interviewer's calls on
// Sonnet 5.5 with the rest on Haiku 5.5 closed sharp in 15. Production is not
// changed: every call there is Haiku 5.5.
//
// This file stands on the QA link: deployment.js is replaced, so the adapter
// believes the bundle is a Preview build. What it pins is the request that
// leaves — the model named in its body, and the thinking field that model takes
// (the wrong one is a 400, and the call is a person's turn).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../../src/adapters/deployment.js', () => ({
  PRODUCTION_HOSTS: [],
  PREVIEW_BUILD: true,
  onProductionHost: () => false,
  onQaLink: () => true,
}));

const { complete, chooseModel } = await import('../../src/adapters/model.js');
const { addUsage } = await import('../../src/core/session.js');

const SONNET = 'claude-sonnet-5-5';
const HAIKU = 'claude-haiku-5-5';

function makeFetch(text) {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 20 } }),
    text: async () => '',
  }));
}
const bodyOf = (stub, n = 0) => JSON.parse(stub.mock.calls[n][1].body);
const ARGS = { stage: 2, systemPrompt: 'sys', messages: [{ role: 'user', content: 'קרה משהו' }] };
const TURN = JSON.stringify({ evaluation: { slots: { causal: 1 }, new_info: true }, message: 'ומה חשבת באותו רגע?' });

describe('on the QA link each kind of call goes to its own model', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
    // The container this suite runs in names a model for every call; the QA link
    // names none.
    vi.stubEnv('VITE_MODEL', undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('the test stands where it says it does', () => {
    expect(chooseModel()).toBe(SONNET);
    expect(chooseModel({ mode: 'registrar' })).toBe(HAIKU);
  });

  it('the turn goes to Sonnet 5.5, with the thinking field that model takes', async () => {
    const fetchImpl = makeFetch(TURN);
    const r = await complete({ ...ARGS, fetchImpl });
    expect(r).toMatchObject({ ok: true, message: 'ומה חשבת באותו רגע?' });
    const body = bodyOf(fetchImpl);
    expect(body.model).toBe(SONNET);
    expect(body.thinking).toEqual({ type: 'between_tools' });
    for (const k of ['temperature', 'top_p', 'top_k', 'output_config']) expect(body).not.toHaveProperty(k);
  });

  it('so do the summary, the opener and the board', async () => {
    for (const [mode, text] of [
      ['summary', 'אז הבנתי שהמשלוח איחר ושכעסת.'],
      ['opener', 'בוא נעבור למה שחשבת. מה עבר לך בראש?'],
      ['board', JSON.stringify({ message: 'במה אתה בוחר?', evaluation: { board: [{ option: 'לדבר איתו' }] } })],
    ]) {
      const fetchImpl = makeFetch(text);
      const r = await complete({ ...ARGS, mode, fetchImpl });
      expect(r.ok, mode).toBe(true);
      expect(bodyOf(fetchImpl).model, mode).toBe(SONNET);
      expect(bodyOf(fetchImpl).thinking, mode).toEqual({ type: 'between_tools' });
    }
  });

  it('the registrar, the check for a continued answer and the intake agent stay on Haiku 5.5', async () => {
    for (const [mode, text] of [
      ['registrar', JSON.stringify({ beats: [] })],
      ['continuation', '{"continuation": false}'],
      ['intake', '{"details": false}'],
    ]) {
      const fetchImpl = makeFetch(text);
      const r = await complete({ ...ARGS, mode, fetchImpl });
      expect(r.ok, mode).toBe(true);
      expect(bodyOf(fetchImpl).model, mode).toBe(HAIKU);
      expect(bodyOf(fetchImpl).thinking, mode).toEqual({ type: 'disabled' });
    }
  });

  it('a repair goes to the same model as the reply it repairs', async () => {
    const two = JSON.stringify({ evaluation: { slots: {} }, message: 'מה קרה אז? ומה עשית אחר כך?' });
    let n = 0;
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ content: [{ type: 'text', text: n++ === 0 ? two : TURN }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 20 } }),
      text: async () => '',
    }));
    await complete({ ...ARGS, requireQuestion: true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchImpl, 0).model).toBe(SONNET);
    expect(bodyOf(fetchImpl, 1).model).toBe(SONNET);
  });

  it('a caller that names a model is obeyed (the live test harness does)', async () => {
    const fetchImpl = makeFetch(TURN);
    await complete({ ...ARGS, model: HAIKU, fetchImpl });
    expect(bodyOf(fetchImpl).model).toBe(HAIKU);
  });

  it('VITE_MODEL, when the build names one, is every call’s model here too', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-haiku-5-5');
    const fetchImpl = makeFetch(TURN);
    await complete({ ...ARGS, fetchImpl });
    expect(bodyOf(fetchImpl).model).toBe(HAIKU);
  });

  // ── The tally: tokens per model, so each is priced at its own rate ──
  it('the usage a call returns names the model it was sent to', async () => {
    const turn = await complete({ ...ARGS, fetchImpl: makeFetch(TURN) });
    expect(turn.usage).toMatchObject({ input_tokens: 100, output_tokens: 20, model: SONNET });
    const registrar = await complete({ ...ARGS, mode: 'registrar', fetchImpl: makeFetch(JSON.stringify({ beats: [] })) });
    expect(registrar.usage).toMatchObject({ input_tokens: 100, output_tokens: 20, model: HAIKU });
  });

  it('the session’s tally keeps the split, and the total is what it always was', async () => {
    const zero = { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, calls: 0 };
    const turn = await complete({ ...ARGS, fetchImpl: makeFetch(TURN) });
    const registrar = await complete({ ...ARGS, mode: 'registrar', fetchImpl: makeFetch(JSON.stringify({ beats: [] })) });
    let tally = addUsage(zero, registrar.usage, 2);
    tally = addUsage(tally, turn.usage);
    tally = addUsage(tally, turn.usage);
    expect(tally).toEqual({
      inputTokens: 300,
      outputTokens: 60,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      calls: 4,
      byModel: {
        [HAIKU]: { inputTokens: 100, outputTokens: 20, cacheWriteTokens: 0, cacheReadTokens: 0, calls: 2 },
        [SONNET]: { inputTokens: 200, outputTokens: 40, cacheWriteTokens: 0, cacheReadTokens: 0, calls: 2 },
      },
    });
  });
});

describe('addUsage: the split by model', () => {
  const zero = { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, calls: 0 };

  it('a usage that names no model adds to the total only — the tally has no split, as before', () => {
    const t = addUsage(zero, { input_tokens: 5, output_tokens: 7 });
    expect(t).toEqual({ inputTokens: 5, outputTokens: 7, cacheWriteTokens: 0, cacheReadTokens: 0, calls: 1 });
    expect('byModel' in t).toBe(false);
  });

  it('nothing to add is nothing changed', () => {
    expect(addUsage(zero, null)).toBe(zero);
    const split = { ...zero, byModel: { [HAIKU]: { ...zero, calls: 1 } } };
    expect(addUsage(split, undefined)).toBe(split);
  });

  it('a split that exists is carried by a usage that names no model', () => {
    const split = addUsage(zero, { input_tokens: 10, output_tokens: 1, model: HAIKU });
    const t = addUsage(split, { input_tokens: 5, output_tokens: 7 });
    expect(t.inputTokens).toBe(15);
    expect(t.byModel).toEqual(split.byModel);
  });

  it('the cache buckets are split too', () => {
    const t = addUsage(zero, { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 30, cache_read_input_tokens: 400, model: SONNET });
    expect(t.byModel[SONNET]).toEqual({ inputTokens: 1, outputTokens: 2, cacheWriteTokens: 30, cacheReadTokens: 400, calls: 1 });
  });

  it('a file from before the split has a tally without it, and adding to it starts one', () => {
    const old = { inputTokens: 1000, outputTokens: 100, calls: 9 };
    const t = addUsage(old, { input_tokens: 10, output_tokens: 1, model: HAIKU });
    expect(t.inputTokens).toBe(1010);
    expect(t.calls).toBe(10);
    expect(t.byModel).toEqual({ [HAIKU]: { inputTokens: 10, outputTokens: 1, cacheWriteTokens: 0, cacheReadTokens: 0, calls: 1 } });
  });
});
