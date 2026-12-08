// The adapter's two newest repairs (8.12.2026, Ran's "return to track" mechanism):
// a turn with no question is sent back once, and three replies that never parse
// are read as a plain question when one of them is one — the last resort before a
// lost turn. Both on the real (network) path with a stubbed fetch, like
// adapter.test.js.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { complete, plainQuestion } from '../../src/adapters/model.js';

function makeFetch(rawTexts, stop = 'end_turn') {
  let i = 0;
  return vi.fn(async () => {
    const text = rawTexts[Math.min(i, rawTexts.length - 1)];
    i++;
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ content: [{ type: 'text', text }], stop_reason: stop, usage: { input_tokens: 10, output_tokens: 5 } }),
      text: async () => '',
    };
  });
}

const turn = (message) => JSON.stringify({ message, evaluation: { slots: { event: 1 } } });
const ARGS = { stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'קרה משהו' }] };

describe('a turn without a question', () => {
  beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'false'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('is sent back once where a question is required, and the repaired reply is the turn', async () => {
    const fetchStub = makeFetch([turn('הבנתי.'), turn('הבנתי. ומה קרה אז?')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete({ ...ARGS, requireQuestion: true });
    expect(result.ok).toBe(true);
    expect(result.message).toBe('הבנתי. ומה קרה אז?');
    expect(fetchStub).toHaveBeenCalledTimes(2);
    // The nudge rides on the conversation, after the model's own reply.
    const second = JSON.parse(fetchStub.mock.calls[1][1].body);
    expect(second.messages[second.messages.length - 1].content).toContain('אין שאלה');
  });

  it('is kept, with the fact on record, when the repair still has none', async () => {
    const fetchStub = makeFetch([turn('הבנתי.'), turn('בסדר.')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete({ ...ARGS, requireQuestion: true });
    expect(result.ok).toBe(true);
    expect(result.message).toBe('בסדר.');
    expect(result.failure.kind).toBe('no_question');
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it('is left alone where a question is not required — the stage that decides, a closing stage, a caller that did not say', async () => {
    const fetchStub = makeFetch([turn('הבנתי. ההחלטה שלך.')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete({ ...ARGS, requireQuestion: false });
    expect(result.ok).toBe(true);
    expect(result.message).toBe('הבנתי. ההחלטה שלך.');
    expect(result.failure).toBeUndefined();
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const plain = await complete(ARGS);
    expect(plain.ok).toBe(true);
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it('never fires on a summary, an opener or a registrar call', async () => {
    const fetchStub = makeFetch(['אז הבנתי שהבשר הגיע והוא העיר.']);
    vi.stubGlobal('fetch', fetchStub);
    const summary = await complete({ ...ARGS, mode: 'summary', requireQuestion: true });
    expect(summary.ok).toBe(true);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    const registrar = await complete({ ...ARGS, mode: 'registrar', requireQuestion: true });
    expect(registrar.ok).toBe(true);
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });
});

describe('the last resort before a lost turn: a reply read as a plain question', () => {
  beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'false'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const PROSE = 'ומה קרה אחרי שהוא יצא מהמטבח?';

  it('after three replies that never parse, the first that is one plain question is the turn — and nothing was scored', async () => {
    const fetchStub = makeFetch([PROSE, 'אני מבין. מה קרה אחר כך?', PROSE]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(fetchStub).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(true);
    expect(result.salvaged).toBe(true);
    expect(result.message).toBe(PROSE);
    expect(result.evaluation).toBeNull();
    expect(result.failure.kind).toBe('parse_failed');
    expect(result.failure.detail).toContain('salvaged');
    // The replies that could not be used are still kept for the readable export.
    expect(result.rawReplies).toHaveLength(3);
  });

  it('reads the first reply only: the first answered the person, the later ones answered a nudge and may be addressed to it', async () => {
    const fetchStub = makeFetch(['זה נשמע קשה. מה קרה אז? ומה עשית?', PROSE, 'האם לנסח שוב?']);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(result.ok).toBe(false);
    expect(result.salvaged).toBeUndefined();
    expect(result.failure.kind).toBe('parse_failed');
    expect(result.rawReplies).toHaveLength(3);
  });

  it('does not read two questions, a half JSON, a fenced block or an essay as the turn', async () => {
    for (const raw of [
      'מה קרה? ומה עשית?',
      '{"message": "ומה קרה אז?", "evaluation": {',
      '```json\nומה קרה אז?\n```',
      `${'זה היה רגע קשה. '.repeat(60)}מה קרה אז?`,
    ]) {
      vi.stubGlobal('fetch', makeFetch([raw]));
      const result = await complete(ARGS);
      expect(result.ok, raw.slice(0, 40)).toBe(false);
      expect(result.salvaged).toBeUndefined();
      expect(result.failure.kind).toBe('parse_failed');
    }
  });

  it('is a turn-only rescue: a registrar reply that is prose stays unusable', async () => {
    vi.stubGlobal('fetch', makeFetch([PROSE]));
    const result = await complete({ ...ARGS, mode: 'registrar' });
    // The registrar's reply is handed back raw for parseRegistrarResponse; the
    // adapter never turns it into a question.
    expect(result.ok).toBe(true);
    expect(result.salvaged).toBeUndefined();
    expect(result.raw).toBe(PROSE);
    expect(result.message).toBeNull();
  });

  it('plainQuestion: one question, no JSON, short, with letters', () => {
    expect(plainQuestion(PROSE)).toBe(PROSE);
    expect(plainQuestion(`  ${PROSE}\n`)).toBe(PROSE);
    expect(plainQuestion('מה קרה? ומה עשית?')).toBeNull();
    expect(plainQuestion('בסדר.')).toBeNull();
    expect(plainQuestion('{"a":1}')).toBeNull();
    expect(plainQuestion('[x]?')).toBeNull();
    expect(plainQuestion('???')).toBeNull();
    expect(plainQuestion('')).toBeNull();
    expect(plainQuestion(null)).toBeNull();
    // A question that closes quoted speech is the person's words, not ours.
    expect(plainQuestion('היא אמרה "מה אתה רוצה?"')).toBeNull();
  });
});
