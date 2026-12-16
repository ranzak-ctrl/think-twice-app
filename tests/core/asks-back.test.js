// When does the person's message ask something (Ran, 16.12.2026)? When it ends in a
// question mark — past a closing quote, a bracket or an emoji. Then the turn tells
// the adapter to send a reply that does not answer it back once (answerFirst).

import { describe, it, expect } from 'vitest';
import { asksBack } from '../../src/core/session.js';
import { createEngine } from '../../src/core/engine.js';
import { four, prompts } from '../helpers/four-stage.js';

describe('asksBack', () => {
  it('reads a message that ends in a question as a question', () => {
    for (const t of ['למה אתה שואל את זה?', 'ומה עכשיו?', 'הבנת אותי?)', 'מה זאת אומרת? 🙂', 'ما هذا؟', 'רגע, מה?  ', 'ומה מצפים ממני עכשיו?!', 'נו? :)', 'מה עכשיו? 🙏🏽', 'למה? 🤷‍♂️']) expect(asksBack(t)).toBe(true);
  });
  it('and nothing else: a story with a question in its middle, an answer, nothing', () => {
    // A message that ends on a quoted question is the story, not a question to the
    // interviewer (router-guard, 16.12.2026) — as the adapter reads quoted speech.
    for (const t of ['הוא שאל אותי "מה את עושה?" ואני יצאתי', 'ואז היא אמרה לי "מה אתה רוצה ממני?"', 'והוא: ״למה את תמיד מאחרת?״', "היא שאלה 'מה קרה?'", 'כעסתי.', 'ועצב', '', null]) expect(asksBack(t)).toBe(false);
  });
});

describe('the turn tells the adapter', () => {
  const run = async (userText) => {
    const calls = [];
    const complete = async (req) => {
      calls.push(req);
      if (req.mode) return { ok: true, raw: '{}', message: 'סיכום.', evaluation: null };
      return { ok: true, message: 'אני שואל כדי להבין. מה קרה אז?', evaluation: { slots: {}, new_info: false } };
    };
    const e = createEngine({ pack: four, prompts: { ...prompts, stages: Object.fromEntries(four.stages.map((s) => [s.key, `[${s.key}]`])) }, complete });
    await e.runTurn(e.createState(), [{ role: 'assistant', content: 'מה קרה?' }], userText);
    return calls.find((c) => !c.mode);
  };
  it('to answer first when the person asked something, and not otherwise', async () => {
    expect((await run('למה אתה שואל את זה?')).answerFirst).toBe(true);
    expect((await run('הוא צעק עליי')).answerFirst).toBeUndefined();
  });
});
