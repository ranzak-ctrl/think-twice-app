import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { complete } from '../../src/adapters/model.js';

// A stage's hand-over is one turn to the person: a summary that asks nothing, then
// an opener — a framing sentence and one question. And the decision board asks
// one question, at its end. None of the three went through the turn's shape
// repair; a whole live interview on Sonnet 5.5 (16.12.2026) opened one stage with
// two questions ("איפה בגוף אתה מרגיש אותה, ומה היא עושה לך?"), another with three
// sentences before its question, and its board asked twice. Each is sent back
// once, in its own form.

function makeFetch(rawTexts) {
  let i = 0;
  return vi.fn(async () => {
    const text = rawTexts[Math.min(i, rawTexts.length - 1)];
    i++;
    return { ok: true, json: async () => ({ content: [{ type: 'text', text }], usage: { input_tokens: 10, output_tokens: 5 } }), text: async () => '' };
  });
}
const ARGS = { stage: 3, systemPrompt: 'sys', messages: [{ role: 'user', content: 'hi' }] };
const lastNote = (stub) => JSON.parse(stub.mock.calls[stub.mock.calls.length - 1][1].body).messages.at(-1).content;

beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'false'));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the opener', () => {
  const TWO = 'כשאתה חושב על הבושה מול הצוות, איפה בגוף אתה מרגיש אותה, ומה היא עושה לך?';
  const LONG = 'בוא נעבור עכשיו למה אפשר לעשות. לא כדי להחליט, רק כדי להניח הכול על השולחן. ברגע ההוא זרקת את הארגזים. מה עוד היה אפשר?';
  const GOOD = 'בוא נעבור למה אפשר לעשות. מה עוד היה אפשר לעשות באותו רגע?';

  it('with two questions, or three sentences before its one, is written once more — plain text', async () => {
    for (const off of [TWO, LONG]) {
      const f = makeFetch([off, GOOD]);
      vi.stubGlobal('fetch', f);
      const r = await complete({ ...ARGS, mode: 'opener' });
      expect(f).toHaveBeenCalledTimes(2);
      expect(r).toMatchObject({ ok: true, message: GOOD });
      expect(r.failure).toBeUndefined();
      expect(lastNote(f)).toContain('שאלה אחת בלבד');
    }
  });

  it('still off after that, the first is kept, with the fact on record', async () => {
    const f = makeFetch([TWO, LONG]);
    vi.stubGlobal('fetch', f);
    const r = await complete({ ...ARGS, mode: 'opener' });
    expect(f).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: TWO, failure: { kind: 'two_questions', mode: 'opener' } });
  });

  it('in shape, it goes through on the first call', async () => {
    const f = makeFetch([GOOD]);
    vi.stubGlobal('fetch', f);
    const r = await complete({ ...ARGS, mode: 'opener' });
    expect(f).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, message: GOOD });
  });
});

describe('the summary', () => {
  it('asks nothing: one with a question is written once more without it', async () => {
    const f = makeFetch(['אז הבנתי שצעקת עליו. נכון?', 'אז הבנתי שצעקת עליו וניתקת.']);
    vi.stubGlobal('fetch', f);
    const r = await complete({ ...ARGS, mode: 'summary' });
    expect(f).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: 'אז הבנתי שצעקת עליו וניתקת.' });
    expect(lastNote(f)).toContain('בלי שום שאלה');
  });
});

describe('the board', () => {
  const board = (message) => JSON.stringify({ message, evaluation: { board: [{ option: 'להתקשר לשמעון' }] } });

  it('asks once, at its end: two questions go back once, in its JSON', async () => {
    const f = makeFetch([
      board('איזו דרך נראית לך נכונה עכשיו?\n\n1. להתקשר לשמעון\n\nבאיזו אפשרות אתה בוחר?'),
      board('הנה מה שעלה:\n\n1. להתקשר לשמעון\n\nבאיזו אפשרות אתה בוחר?'),
    ]);
    vi.stubGlobal('fetch', f);
    const r = await complete({ ...ARGS, stage: 7, mode: 'board' });
    expect(f).toHaveBeenCalledTimes(2);
    expect(r.message).toBe('הנה מה שעלה:\n\n1. להתקשר לשמעון\n\nבאיזו אפשרות אתה בוחר?');
    expect(r.evaluation.board).toHaveLength(1);
    expect(lastNote(f)).toContain('שאלה אחת בלבד, בסוף');
  });
});

// router-guard, 16.12.2026: a usable first reply is never traded for an error. A
// summary or an opener that came back off its shape, whose repair call then fails,
// is the reply — otherwise the summary's failure cost the transition, and the
// opener's the anchored question.
describe('when the repair call fails, the first summary or opener stands', () => {
  const failing = (first, second) => {
    let i = 0;
    return vi.fn(async () => {
      i += 1;
      if (i === 1) return { ok: true, json: async () => ({ content: [{ type: 'text', text: first }], usage: { input_tokens: 1, output_tokens: 1 } }), text: async () => '' };
      return second();
    });
  };
  const http500 = () => ({ ok: false, status: 500, json: async () => ({}), text: async () => 'upstream error', headers: { get: () => null } });
  const empty = () => ({ ok: true, json: async () => ({ content: [{ type: 'text', text: '   ' }], usage: { input_tokens: 1, output_tokens: 1 } }), text: async () => '' });
  const network = () => {
    throw new TypeError('fetch failed');
  };

  it('a summary that asked, when its repair gets an HTTP error', async () => {
    vi.stubGlobal('fetch', failing('אז הבנתי שהוא צעק ויצאת. זה מדויק?', http500));
    const r = await complete({ ...ARGS, mode: 'summary' });
    expect(r).toMatchObject({ ok: true, message: 'אז הבנתי שהוא צעק ויצאת. זה מדויק?', failure: { kind: 'two_questions', mode: 'summary' } });
    expect(r.failure.detail).toContain('the first was kept');
  });

  it('an opener with two questions, when its repair hits the network, or comes back empty', async () => {
    const TWO = 'איפה בגוף אתה מרגיש אותה, ומה היא עושה לך?';
    for (const second of [network, empty]) {
      vi.stubGlobal('fetch', failing(TWO, second));
      const r = await complete({ ...ARGS, mode: 'opener' });
      expect(r).toMatchObject({ ok: true, message: TWO, failure: { kind: 'two_questions', mode: 'opener' } });
    }
  });
});
