// Two repairs added on 16.12.2026, both from the live persona run of 8.12.2026
// (docs/test-plan.md §ו):
//   · two questions under one question mark ("מתי זה היה, ומי היה שם?") count as
//     two, and the turn goes back once like any second question;
//   · a sentence about the format, the output or the JSON — the model answering
//     the adapter's own repair note inside the person's message — is cut before
//     it is shown, or the turn goes back once when the question itself carries it.
// And the repair notes now say they are from the system, not the person.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { complete, countQuestions, withoutInstrumentTalk, plainQuestion } from '../../src/adapters/model.js';

function makeFetch(rawTexts) {
  let i = 0;
  return vi.fn(async () => {
    const text = rawTexts[Math.min(i, rawTexts.length - 1)];
    i++;
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }),
      text: async () => '',
    };
  });
}
const turn = (message) => JSON.stringify({ message, evaluation: { slots: { event: 1 } } });
const ARGS = { stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'קרה משהו' }], requireQuestion: true };
const lastNote = (fetchStub, call) => {
  const body = JSON.parse(fetchStub.mock.calls[call][1].body);
  return body.messages[body.messages.length - 1].content;
};

describe('countQuestions — the question words that open a clause', () => {
  // Every reply below is from the live run of 8.12.2026, or shaped like one.
  it.each([
    ['מה קרה?', 1],
    ['מה קרה? ואיפה?', 2],
    ['מתי זה היה, ומי היה שם?', 2],
    ['מה קרה בדיוק בבוקר ההוא, מתי הגיעה המשלוח ומה ראית בבשר?', 2],
    ['מי התקשר לספק בפועל, ואז מי ענה לך שזה כבר סוכם?', 2],
    ['איזה רגע היה הכי קשה, ולמה?', 2],
    ['אז מה קרה, ומי היה שם?', 2],
    ['מה קרה — ומה הוא אמר?', 2],
    ['עכשיו, כשהמנהל שאל מה קורה ולא עניתה לו, מה קרה אחרי זה, ואיפה הדברים עומדים היום?', 2],
    ['מה קרה בבוקר, ומה ראית בבשר?', 2],
  ])('%s → %i', (text, n) => {
    expect(countQuestions(text)).toBe(n);
  });

  it.each([
    ['a frame, then one question', 'כשהוא צעק, מה הרגשת?'],
    ['a question word inside a clause', 'מה עשית אחרי שהבנת מה קרה?'],
    ['a question word reported, not asked', 'איך הגבת כשהבנת מי עשה את זה?'],
    ['a relative "ומה ש…"', 'ספר לי על הוויכוח ומה שקרה אחריו?'],
    ['alternatives', 'הספק צעק עליך לפני שזרקת את הבשר, או אחרי?'],
    ['a choice after a colon', 'מה קרה ראשון: התקשרת לספק, או שהסו-שף אמר שהריח לא בסדר?'],
    ['an aside between commas', 'מי, לדעתך, צריך לקחת אחריות?'],
    ['an opener word', 'רגע, מה קרה קודם?'],
    ['"ואחר כך"', 'ואחר כך מה קרה?'],
    ['quoted speech', 'כשאמרה "מה אתה רוצה?" — מה ענית?'],
    ['the same question said again after a dash', 'ואיך אתה מבין את זה — מה זה אומר עליך, בעיניך?'],
    ['the same question said again after a comma (live, 16.12.2026)', 'ומה קרה עם הבשר בסוף, איפה הוא עומד עכשיו?'],
    ['a list after a comma, no ו', 'כשזה קורה לך, איך זה נראה בדרך כלל, מה אתה עושה ברגע הראשון?'],
    ['a frame after a dash', 'לפני שזרקת את הארגזים — מה קרה בדיוק?'],
  ])('one question: %s', (_why, text) => {
    expect(countQuestions(text)).toBe(1);
  });

  it('a question word joined after an embedded one is still a second question', () => {
    expect(countQuestions('ספר לי מה הוא אמר ומה היא ענתה?')).toBe(2);
  });

  it('a salvaged plain question is still read by its marks: a joined one beats a lost turn', () => {
    expect(plainQuestion('מתי זה היה, ומי היה שם?')).toBe('מתי זה היה, ומי היה שם?');
  });
});

describe('withoutInstrumentTalk', () => {
  it('cuts the sentence that answers the adapter, and keeps the question', () => {
    expect(withoutInstrumentTalk('לא, אני לא מחזיר JSON עכשיו. אני כאן כדי לשמוע אותך. מה עזר לך בזה?')).toEqual({
      text: 'אני כאן כדי לשמוע אותך. מה עזר לך בזה?',
      cut: 1,
    });
    expect(
      withoutInstrumentTalk('לא הבנתי שהפלט הקודם לא היה בפורמט הנכון, ולכן אני מחזיר עכשיו רק את אובייקט ה-JSON. מי היה במטבח כשזרקת את הבשר לפח?')
    ).toEqual({ text: 'מי היה במטבח כשזרקת את הבשר לפח?', cut: 1 });
  });

  it('leaves a clean message alone', () => {
    expect(withoutInstrumentTalk('מה קרה אחר כך?')).toEqual({ text: 'מה קרה אחר כך?', cut: 0 });
    // Production, 16.12.2026: answering the note that sent its reply back, the
    // interviewer told the person its message had not been sent.
    expect(withoutInstrumentTalk('ההודעה הקודמת שלי לא נשלחה בצורה הנכונה, אז נמשיך מאותה נקודה. מה קרה ביניכם אחרי שצעקת עליו?')).toEqual({
      text: 'מה קרה ביניכם אחרי שצעקת עליו?',
      cut: 1,
    });
    // A reflection that checks it understood is not the instrument talking.
    expect(withoutInstrumentTalk('אני רוצה לוודא שהבנתי אותך בצורה הנכונה. זה נכון?').cut).toBe(0);
    // And a phrase the person used about the story is theirs.
    expect(withoutInstrumentTalk('ההודעה לא נשלחה אליו, ומה עשית אז?', 'שלחתי לו הודעה והיא לא נשלחה').cut).toBe(0);
  });

  // Production, 16.12.2026, on a continued answer: the interviewer told the person
  // that what they added was recorded. The record is the registrar's.
  it('cuts the sentence that says something was recorded; "נרשם" of the story, and an impression, stay', () => {
    expect(withoutInstrumentTalk('הבושה נרשמה לצד העלבון. עכשיו, מה קרה בינך לבין אחיך מאז אותו ערב?')).toEqual({
      text: 'עכשיו, מה קרה בינך לבין אחיך מאז אותו ערב?',
      cut: 1,
    });
    expect(withoutInstrumentTalk('מתי היא נרשמה לחוג?', 'הבת שלי נרשמה לחוג בלי לשאול אותי').cut).toBe(0);
    expect(withoutInstrumentTalk('איזה רושם זה השאיר עליך?').cut).toBe(0);
    expect(withoutInstrumentTalk('מתי נרשמת לקורס?').cut).toBe(0);
  });

  // router-guard, 16.12.2026: the person's words reach the check only from the
  // interviewer's window, and only as written — "להירשם" is not "נרשמה". A question
  // is the story's, so the record's words are never cut from the sentence that asks.
  it('never cuts the record words from the sentence that asks', () => {
    expect(withoutInstrumentTalk('מתי היא נרשמה לחוג?', 'הבת שלי הלכה להירשם לחוג')).toEqual({ text: 'מתי היא נרשמה לחוג?', cut: 0 });
    expect(withoutInstrumentTalk('כשזה נרשם בתיק שלך, מה הרגשת?', 'המורה רשם לי הערה בתיק').cut).toBe(0);
    // A statement before it still goes.
    expect(withoutInstrumentTalk('זה נרשם. ומה הרגשת אז?')).toEqual({ text: 'ומה הרגשת אז?', cut: 1 });
  });

  it('a word the person said is theirs, not the instrument’s', () => {
    const q = 'כשהמנהל צעק על הפרומפט ששברת, מה הרגשת?';
    expect(withoutInstrumentTalk(q, 'המנהל צעק עליי שהפרומפט שלי שבר את המערכת')).toEqual({ text: q, cut: 0 });
    expect(withoutInstrumentTalk(q, 'המנהל צעק עליי').cut).toBe(1);
  });

  it('matches "פלט" as a Hebrew word, and not inside another word', () => {
    expect(withoutInstrumentTalk('זה הפלט שלי. מה קרה?').cut).toBe(1);
    expect(withoutInstrumentTalk('קיבלתי פלט חדש. מה קרה?').cut).toBe(1);
    expect(withoutInstrumentTalk('חיפשת מפלט מהצעקות. מה עשית אז?').cut).toBe(0);
  });
});

describe('the adapter, on the network path', () => {
  beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'false'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('a sentence about the format is cut, the turn is shown without it, and it is on record — no second call', async () => {
    const fetchStub = makeFetch([turn('לא, אני לא מחזיר JSON עכשיו. מה עזר לך בזה?')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(result.ok).toBe(true);
    expect(result.message).toBe('מה עזר לך בזה?');
    expect(result.failure.kind).toBe('instrument_leak');
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it('a question that itself talks about the format goes back once, and the clean repair is the turn', async () => {
    const fetchStub = makeFetch([turn('מה עוד תרצה לראות בפורמט הזה?'), turn('מה עוד קרה באותו בוקר?')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(result.ok).toBe(true);
    expect(result.message).toBe('מה עוד קרה באותו בוקר?');
    expect(result.failure).toBeUndefined();
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(lastNote(fetchStub, 1)).toContain('מדבר על הפורמט');
  });

  it('two questions under one mark go back once, and the note says what a joined question is', async () => {
    const fetchStub = makeFetch([turn('מתי זה היה, ומי היה שם?'), turn('מתי זה היה?')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(result.message).toBe('מתי זה היה?');
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(lastNote(fetchStub, 1)).toContain('ומי היה שם');
  });

  it('a repair that answers the note in the message is cut, not shown', async () => {
    // The live case: the first reply did not parse; the model answered the repair
    // note inside the message it wrote for the person.
    const fetchStub = makeFetch(['רק שאלה בפרוזה', turn('הבנתי, אני מחזיר עכשיו רק את אובייקט ה-JSON. מי היה במטבח?')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(result.ok).toBe(true);
    expect(result.message).toBe('מי היה במטבח?');
    expect(result.failure.kind).toBe('instrument_leak');
  });

  it('a reply that is nothing but talk about the format is never shown — not even as a fallback', async () => {
    // router-guard, 16.12.2026: the live case of 8.12 with nothing else in it.
    const fetchStub = makeFetch(['רק פרוזה', turn('הבנתי, אני מחזיר עכשיו רק את אובייקט ה-JSON.'), 'שוב פרוזה']);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('JSON');
    expect(result.rawReplies.map((r) => r.error)).toContain('instrument_leak');
  });

  it('an all-format reply is asked for once more, and a clean repair is the turn', async () => {
    const fetchStub = makeFetch([turn('אני מחזיר עכשיו רק את אובייקט ה-JSON.'), turn('מי היה במטבח?')]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete(ARGS);
    expect(result.ok).toBe(true);
    expect(result.message).toBe('מי היה במטבח?');
    expect(lastNote(fetchStub, 1)).toContain('מדבר על הפורמט');
  });

  it('the person’s own word in the question is kept, and the turn is not sent back', async () => {
    const q = 'כשהמנהל צעק על הפרומפט ששברת, מה הרגשת?';
    const fetchStub = makeFetch([turn(q)]);
    vi.stubGlobal('fetch', fetchStub);
    const result = await complete({ ...ARGS, messages: [{ role: 'user', content: 'המנהל צעק עליי שהפרומפט שלי שבר הכול' }] });
    expect(result.message).toBe(q);
    expect(result.failure).toBeUndefined();
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it('every repair note says it is from the system and that the message is the person’s to read', async () => {
    const fetchStub = makeFetch(['לא JSON', turn('מתי זה היה, ומי היה שם?'), turn('מתי זה היה?')]);
    vi.stubGlobal('fetch', fetchStub);
    await complete(ARGS);
    for (const call of [1, 2]) {
      expect(lastNote(fetchStub, call)).toContain('הודעה טכנית מהמערכת, לא מהמרואיין');
    }
  });
});
