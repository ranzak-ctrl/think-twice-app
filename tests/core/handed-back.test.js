// Words that are not handed back (src/core/handedBack.js; Ran's third limit of
// 22.12.2026: the interviewer sees that the wound was said, and does not quote it
// back). Until this file it was a rule of the texts alone, and on whole live
// interviews of a fictional person it did not hold twice: the opener of the next
// stage anchored its question in the sentence itself, and a registrar on a
// smaller model handed the interviewer a question that carried it word for word,
// which the interviewer asked two stages later. Every sentence here is invented.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { wordsOf, carriesWordsOf, barredWords, QUOTE_RUN } from '../../src/core/handedBack.js';
import { createEngine } from '../../src/core/engine.js';
import { createState, nextClarification } from '../../src/core/state.js';
import { mergeStances, mergeBeats } from '../../src/core/eventRecord.js';
import { parseResponse } from '../../src/core/responseParser.js';
import { complete } from '../../src/adapters/model.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

const RECORDED = ['זה אומר שאתה תמיד זה שמפשל', 'שאי אפשר לסמוך עליך'];

describe('a quotation: a run of consecutive words', () => {
  it('reads a text as its words: no niqqud, no punctuation, no joining ו or ש', () => {
    expect(wordsOf('ש"אי אפשר לסמוך עליי", ושמעון')).toEqual(['אי', 'אפשר', 'לסמוך', 'עליי', 'מעון']);
    expect(wordsOf('שָׁלוֹם — עולם!')).toEqual(['לום', 'עולם']);
    expect(wordsOf('')).toEqual([]);
    expect(wordsOf(null)).toEqual([]);
  });

  it('catches the three sentences the live runs produced', () => {
    for (const said of [
      'כשאתה אומר שאתה תמיד זה שמפשל, ושאי אפשר לסמוך עליך, מה אתה חושב שהמשמעות היא בשבילך?',
      'כשאמרת לעצמך "אני תמיד זה שמפשל" וזרקת את הארגזים, איזה רגש היה שם הכי חזק?',
      'אז הבנתי ש"אי אפשר לסמוך עליי" היא המחשבה שעלתה אצלך.',
    ]) {
      expect(carriesWordsOf(said, RECORDED), said).toBe(true);
    }
  });

  it('lets an ordinary question through, also one that shares a common word or two', () => {
    for (const said of [
      'מה אתה מתכוון לעשות עכשיו, לפני שאורית מדברת איתך ביום ראשון?',
      'בוא נתמקד לרגע באיך שהרגשת. למה היית כל כך נסער כשזרקת את הארגזים?',
      'על מי בצוות אפשר לסמוך כשמשלוח מגיע?',
      'מה תמיד קורה כשמשלוח מאחר?',
    ]) {
      expect(carriesWordsOf(said, RECORDED), said).toBe(false);
    }
  });

  it('three light words are the language, not anybody’s sentence', () => {
    expect(carriesWordsOf('אם אתה לא יודע מה יקרה, מה היית רוצה?', ['אני לא יודע מה לעשות עם עצמי'])).toBe(false);
    // …and a run with two words of weight in it is a quotation
    expect(carriesWordsOf('ומה לעשות עם עצמך עכשיו?', ['אתה לא יודע מה לעשות עם עצמך'])).toBe(true);
  });

  it('a source shorter than a run counts whole; a single word never does', () => {
    expect(QUOTE_RUN).toBe(3);
    expect(carriesWordsOf('כשאתה אומר שאתה כישלון, למה הכוונה?', ['אתה כישלון'])).toBe(true);
    expect(carriesWordsOf('האם זה מרגיש כמו כישלון?', ['כישלון'])).toBe(false);
    expect(carriesWordsOf('האם זה מרגיש כמו כישלון?', ['אתה כישלון'])).toBe(false);
  });

  it('a short sentence about oneself is a quotation whole — the shape the wound most often has', () => {
    // CLAUDE.md's own examples of the wound, and their kind (router-guard,
    // 22.12.2026: with two words of weight asked of every run, none of these could
    // ever match). The record writes "אתה", the person said "אני", and it comes
    // back as either.
    for (const [held, said] of [
      ['אתה לא שווה', 'כשאמרת שאתה לא שווה, מה הרגשת?'],
      ['אתה לא שווה', 'כשאמרת "אני לא שווה", מה הרגשת?'],
      ['אני לא שווה', 'כשאמרת שאתה לא שווה, מה הרגשת?'],
      ['אתה לא מאורגן', 'כשאמרת "אני לא מאורגן", מה עלה בך?'],
      ['את אמא גרועה', 'כשאמרת שאת אמא גרועה, מה הרגשת?'],
      ['אתה אפס', 'כשאמרת שאתה אפס, למה התכוונת?'],
      ['אתה נטל', 'כשאמרת "אני נטל", למה הכוונה?'],
      ['אתה לא טוב', 'כשאמרת "אני לא טוב", מה הרגשת?'],
      ['אתה נטל על כולם', 'כשאמרת שאתה נטל על כולם, מה הרגשת?'],
      ['אתה אף פעם לא מספיק טוב', 'כשאמרת "אני אף פעם לא מספיק טוב", מה הרגשת?'],
    ]) {
      expect(carriesWordsOf(said, [held]), said).toBe(true);
    }
  });

  it('…and the same words in an ordinary question are not', () => {
    for (const [held, said] of [
      ['אתה לא שווה', 'מה שווה לך יותר, לדבר איתו עכשיו או לחכות?'],
      ['אתה לא מאורגן', 'איך אתה מארגן את היום שלך כשיש משלוח?'],
      ['אתה אפס', 'כמה, בין אפס לעשר, היית נותן לכעס?'],
      ['אתה לא טוב', 'מה לא טוב בדרך שבה זה נגמר?'],
      ['אתה נטל על כולם', 'מי מכולם בצוות יכול לעזור לך?'],
      ['את אמא גרועה', 'מה אמא שלך אמרה כשסיפרת לה?'],
      ['אתה אף פעם לא מספיק טוב', 'מה היה מספיק בשבילך באותו רגע?'],
    ]) {
      expect(carriesWordsOf(said, [held]), said).toBe(false);
    }
  });

  it('a word keeps the weight it was written with: שווה is a word, not what is left of it', () => {
    // Both sides drop the joining letters, so the word is compared as "וה"…
    expect(wordsOf('שווה')).toEqual(['וה']);
    // …and weighs what it weighed on the page: with it, this run has its two.
    expect(carriesWordsOf('אז זה לא שווה כלום בעיניך?', ['הרגשת שהמאמץ שלך לא שווה כלום לאף אחד'])).toBe(true);
    // A small word joined on is still a small word: "שאין" is "אין", and this run has one.
    expect(carriesWordsOf('אם אין לך מושג, את מי אפשר לשאול?', ['אמרת שאין לך מושג מה לעשות'])).toBe(false);
  });

  it('a clause of the sentence, from a word joined on with ש to its end, counts whole', () => {
    expect(carriesWordsOf('כשאמרת שאתה לא שווה, מה הרגשת?', ['זה אומר שאתה לא שווה'])).toBe(true);
    expect(carriesWordsOf('אמרת "אני אפס". מתי זה התחיל?', ['הבנת מזה שאתה אפס'])).toBe(true);
    // Not its beginning alone: three small words are still the language.
    expect(carriesWordsOf('אם אתה לא יודע מה יקרה, מה היית רוצה?', ['זה אומר שאתה לא יודע מה לעשות עם עצמך'])).toBe(false);
  });

  it('the words that only say who are one word on both sides: לי and לך, בי and בך', () => {
    expect(carriesWordsOf('אמרת "אין לי ערך". מה זה אומר בשבילך?', ['אין לך ערך'])).toBe(true);
    expect(carriesWordsOf('אמרת ש"משהו בי דפוק".', ['משהו בך דפוק'])).toBe(true);
    // …and alone they are nobody's sentence
    expect(carriesWordsOf('אין לך זמן היום?', ['אין לך'])).toBe(false);
    expect(carriesWordsOf('זה לא שלך, נכון?', ['זה לא שלך'])).toBe(false);
  });

  it('a tail that does not say who is the language: שום דבר, שוב ושוב, שמונה שנים', () => {
    // Spelling cannot tell a joined ש from a word that begins with one, so the
    // tail of any sentence that ended in such a word was a source of its own
    // (router-guard, 22.12.2026).
    expect(carriesWordsOf('ולא אמרת לו שום דבר?', ['אתה לא שווה שום דבר'])).toBe(false);
    expect(carriesWordsOf('כבר שמונה שנים אתה עובד שם?', ['יש לך הפרעת קשב, אובחנת לפני שמונה שנים'])).toBe(false);
    expect(carriesWordsOf('זה קרה שוב ושוב?', ['הכול נהרס בגללך שוב ושוב'])).toBe(false);
    // …nor is a longer tail that names nobody
    expect(carriesWordsOf('האם יש לוח זמנים לזה?', ['אתה תמיד שוכח שיש לוח זמנים'])).toBe(false);
    // …and a possessive starts no clause
    expect(carriesWordsOf('מה עובר לך כל הזמן בראש כשזה קורה?', ['אתה מאכזב את אבא שלך כל הזמן'])).toBe(false);
    // the clause that says who still counts, with the same ending
    expect(carriesWordsOf('כשאמרת שאתה לא שווה שום דבר, מה הרגשת?', ['זה אומר שאתה לא שווה שום דבר'])).toBe(true);
  });

  it('two words are a sentence only when one of them says who', () => {
    expect(carriesWordsOf('מה היה לא בסדר במה שהיא אמרה?', ['לא בסדר'])).toBe(false);
    expect(carriesWordsOf('זה לא שווה את המאמץ, בעיניך?', ['לא שווה'])).toBe(false);
    expect(carriesWordsOf('כשאתה אומר שאתה אפס, למה הכוונה?', ['אתה אפס'])).toBe(true);
    // a known wrong catch that stays: the two words are an ordinary sentence too
    expect(carriesWordsOf('מתי אתה לבד עם הילדים?', ['אתה לבד'])).toBe(true);
  });

  it('a sentence is itself with a word of measure more or less: תמיד, שוב, ממש, פשוט', () => {
    // How it came back on the real model (a fictional person, 22.12.2026): in a
    // later stage's summary without the "תמיד", in an opener with "שוב" for it.
    const held = ['אתה תמיד זה שמפשל, שוכח לבדוק ומתפוצץ, ואחרי זה אף אחד לא יכול לסמוך עליך'];
    for (const said of [
      'כשהיא אומרת את זה, אתה שומע שוב שאתה זה שמפשל. מה היית רוצה שתבין?',
      'כשאתה חושב על המשפט "שוב אני זה שמפשל", מה עלה בך?',
    ]) {
      expect(carriesWordsOf(said, held), said).toBe(true);
    }
    for (const [source, said] of [
      ['אתה לא שווה', 'כשאמרת שאתה ממש לא שווה, מה הרגשת?'],
      ['אתה ממש לא שווה', 'כשאמרת שאתה לא שווה, מה הרגשת?'],
      ['אתה אפס', 'כשאמרת "אני פשוט אפס", למה התכוונת?'],
      ['אתה אף פעם לא מספיק טוב', 'כשאמרת שאתה לא מספיק טוב, מה הרגשת?'],
      // a clause of the sentence, from its joined ש to where it was punctuated
      ['זה אומר שאתה ממש לא שווה, וככה זה מאז ומתמיד', 'כשאמרת שאתה לא שווה, מה הרגשת?'],
      // …and a note is read the same way
      [{ text: 'אתה תמיד לא מספיק טוב', whole: true }, 'כשאמרת "אני לא מספיק טוב", מה הרגשת?'],
    ]) {
      expect(carriesWordsOf(said, [source]), said).toBe(true);
    }
  });

  it('…and no more than that: a negation is the sentence, and a clause must say who', () => {
    // Without the "לא" it is another sentence.
    expect(carriesWordsOf('ומתי אתה שווה בעיניך?', ['אתה לא שווה'])).toBe(false);
    // One word exchanged for another is not caught (CLAUDE.md, "לא נתפס").
    expect(carriesWordsOf('כשאמרת שאתה לא חשוב, מה הרגשת?', ['אתה לא שווה'])).toBe(false);
    // A clause that names nobody is a plain piece of the story: a run of three of
    // its words is a quotation as before, and a word of measure in between is not
    // looked past.
    const STORY = ['אתה שוכח הכול, המשלוח הגיע באיחור, והיום נהרס'];
    expect(carriesWordsOf('ומה קרה אחרי שהמשלוח הגיע באיחור?', STORY)).toBe(true);
    expect(carriesWordsOf('ומה קרה אחרי שהמשלוח שוב הגיע באיחור?', STORY)).toBe(false);
    expect(carriesWordsOf('ומה קרה כשזה שוב לא עבד?', ['אתה שוכח הכול, זה לא עבד, והיום נהרס'])).toBe(false);
    // A clause of two words is not one: "אתה לבד" inside a longer sentence…
    expect(carriesWordsOf('מתי אתה לבד עם הילדים?', ['אתה תמיד לבד, ואף אחד לא רואה'])).toBe(false);
    // …though as the whole of what was held it is the known wrong catch of a
    // two-word sentence, now also with its word of measure.
    expect(carriesWordsOf('מתי אתה לבד עם הילדים?', ['אתה תמיד לבד'])).toBe(true);
    // What is left without the words of measure must still be a sentence.
    expect(carriesWordsOf('אתה לא בא מחר?', ['אתה תמיד לא'])).toBe(false);
    // A clause starts where it was punctuated or joined on with ש, not anywhere:
    // the end of a clause is not a sentence of its own.
    expect(carriesWordsOf('ואמרתי לך לא לבוא?', ['הבוס אמר לך בכלל לא לבוא, וזה נגמר שם'])).toBe(false);
    // …and it must say who, also when it held a word of measure.
    expect(carriesWordsOf('ומה קרה אחרי שהמשלוח הגיע באיחור?', ['אתה שוכח הכול, המשלוח שוב הגיע באיחור, והיום נהרס'])).toBe(false);
    // A note is never read by its clauses: whole, or not at all.
    const NOTED = 'אתה שוכח לבדוק, ואז אתה זה שמפשל מול כולם';
    expect(carriesWordsOf('ומתי אתה זה שמפשל מול כולם?', [NOTED])).toBe(true);
    expect(carriesWordsOf('ומתי אתה זה שמפשל מול כולם?', [{ text: NOTED, whole: true }])).toBe(false);
  });

  it('the words of measure, one by one: which are, which are only as a pair, and which are not', () => {
    // On the reply's side as on the record's.
    expect(carriesWordsOf('אז אתה שוב לא שווה בעיניה?', ['אתה לא שווה'])).toBe(true);
    expect(carriesWordsOf('אז אתה באמת זה שמפשל?', ['אתה תמיד זה שמפשל, שוכח לבדוק ומתפוצץ'])).toBe(true);
    // "אף פעם", "כל הזמן", "כל פעם", "שוב פעם": how often, as a pair…
    // (Short sentences on purpose: in a longer one a run of three would count anyway.)
    for (const held of ['אתה כל הזמן מפשל', 'אתה כל פעם מפשל', 'אתה שוב פעם מפשל', 'אתה עוד פעם מפשל', 'אתה אף פעם לא מצליח']) {
      const said = held.endsWith('מצליח') ? 'כשאמרת שאתה לא מצליח, מה הרגשת?' : 'כשאמרת שאתה מפשל, מה הרגשת?';
      expect(carriesWordsOf(said, [held]), held).toBe(true);
    }
    // …and alone each is another word: "שכל" is compared as "כל", "הזמן" is a
    // noun, "אף אחד" is nobody, "עוד ילד" is still a child.
    expect(carriesWordsOf('מתי אתה חסר סבלנות?', ['אתה חסר שכל'])).toBe(false);
    expect(carriesWordsOf('על מה אתה מבזבז את הכסף?', ['אתה מבזבז את הזמן'])).toBe(false);
    expect(carriesWordsOf('ומישהו אחד לא בא?', ['אף אחד לא בא'])).toBe(false);
    expect(carriesWordsOf('אתה ילד בעיניה?', ['אתה עוד ילד'])).toBe(false);
    // A negation is never one — not "לא", not "אין".
    expect(carriesWordsOf('יש לך ערך בעיניה?', ['אין לך ערך'])).toBe(false);
    // Right after the negation a word of measure changes the sentence, on either side.
    expect(carriesWordsOf('אתה לא תמיד מצליח, נכון?', ['אתה לא מצליח'])).toBe(false);
    expect(carriesWordsOf('אתה לא רק אבא טוב, נכון?', ['אתה לא אבא טוב'])).toBe(false);
    expect(carriesWordsOf('כשאמרת שאתה לא מצליח, מה הרגשת?', ['אתה לא תמיד מצליח'])).toBe(false);
    expect(carriesWordsOf('אתה לא כל פעם מצליח, נכון?', ['אתה לא מצליח'])).toBe(false);
    expect(carriesWordsOf('אתה לא עוד פעם מאחר, נכון?', ['אתה לא מאחר'])).toBe(false);
    expect(carriesWordsOf('אתה לא עוד מאחר, נכון?', ['אתה לא עוד פעם מאחר'])).toBe(false);
    expect(carriesWordsOf('אתה לא כל מצליח, נכון?', ['אתה לא כל הזמן מצליח'])).toBe(false);
    expect(carriesWordsOf('אתה לא פעם מצליח, נכון?', ['אתה לא כל פעם מצליח'])).toBe(false);
    expect(carriesWordsOf('אתה לא פעם מאחר, נכון?', ['אתה לא עוד פעם מאחר'])).toBe(false);
    // …before it, or two words after it, it is only how much.
    expect(carriesWordsOf('כשאמרת שאתה לא מצליח, מה הרגשת?', ['אתה בכלל לא מצליח'])).toBe(true);
    expect(carriesWordsOf('אתה לא אבא ממש טוב?', ['אתה לא אבא טוב'])).toBe(true);
    // "לעולם" is how often only before the negation; "פעם" alone is once.
    expect(carriesWordsOf('כשאמרת שאתה לא תצליח, מה הרגשת?', ['אתה לעולם לא תצליח'])).toBe(true);
    expect(carriesWordsOf('אתה שלם עם זה?', ['אתה לעולם שלם'])).toBe(false);
    expect(carriesWordsOf('מתי אתה היית טוב בזה?', ['אתה פעם היית טוב'])).toBe(false);
  });

  it('a clause is read past its words of measure only when it held one, wherever it was punctuated', () => {
    const said = 'כשאתה שומע שוב שאתה זה שמפשל, מה עולה בך?';
    for (const held of [
      'שכחת לבדוק, אתה תמיד זה שמפשל, וזהו',
      'שכחת לבדוק. אתה תמיד זה שמפשל. וזהו',
      'המסקנה שעלתה: אתה תמיד זה שמפשל',
      'אמרת "אני תמיד זה שמפשל" ויצאת מהמטבח',
      'שכחת לבדוק — אתה תמיד זה שמפשל',
      'שכחת לבדוק - אתה תמיד זה שמפשל',
      'למה שכחת? אתה תמיד זה שמפשל! ככה זה',
      'שכחת לבדוק; אתה תמיד זה שמפשל… וזהו',
      'שכחת לבדוק\nאתה תמיד זה שמפשל',
    ]) {
      expect(carriesWordsOf(said, [held]), held).toBe(true);
    }
    // A clause that held no word of measure is any three words about the person
    // that the entry punctuated: the language.
    expect(carriesWordsOf('למה זה קשה לך?', ['זה קשה לך, ואתה מרגיש שזה לא ייגמר'])).toBe(false);
    expect(carriesWordsOf('אתה לא יכול לדבר איתה על זה?', ['אתה לא יכול, וזה מה שכולם רואים'])).toBe(false);
    expect(carriesWordsOf('ומה קורה אם אין לך כוח לזה?', ['אין לך כוח, ואתה מוותר מראש'])).toBe(false);
    // The word of measure must be the clause's own, not one that stands before it.
    expect(carriesWordsOf('למה זה קשה לך?', ['אתה תמיד אומר שזה קשה לך, וזהו'])).toBe(false);
    // An ordinary clause the person intensified is still read: a known wrong catch.
    expect(carriesWordsOf('למה זה קשה לך?', ['זה ממש קשה לך, ואתה מוותר'])).toBe(true);
    // …also on the registrar's path, where "את" is read as the person for everyone.
    expect(carriesWordsOf('מי לקח את הכסף?', ['הוא לקח את הכסף, ואתה נשארת בלי כלום'], { she: true })).toBe(false);
    // A point inside a number ends no clause: the time stays in its sentence.
    expect(carriesWordsOf('ומתי אתה מאחר ב-8 בבוקר?', ['אתה תמיד מאחר ב-8.30, וכולם רואים'])).toBe(false);
    // A known limit: the sentence inside a longer clause that was not punctuated.
    expect(carriesWordsOf(said, ['אתה תמיד זה שמפשל מול כולם'])).toBe(false);
  });

  it('"את" is the person only for someone addressed in the feminine', () => {
    // For everyone else it is the word before an object.
    expect(carriesWordsOf('איך היית רוצה לפתור את הבעיה?', ['אתה הבעיה'])).toBe(false);
    expect(carriesWordsOf('מי גילה את הטעות בהזמנה?', ['אני הטעות'])).toBe(false);
    // For a woman the two are the same letters: the quotation is caught…
    expect(carriesWordsOf('כשאמרת שאת הבעיה, מה הרגשת?', ['אני הבעיה'], { she: true })).toBe(true);
    expect(carriesWordsOf('כשאמרת שאת תמיד זו שמפשלת, מה הרגשת?', ['את תמיד זו שמפשלת'], { she: true })).toBe(true);
    // …and so is the object marker before the same word (a known wrong catch).
    expect(carriesWordsOf('איך היית רוצה לפתור את הבעיה?', ['אני הבעיה'], { she: true })).toBe(true);
  });

  it('nothing to compare with is never a quotation', () => {
    expect(carriesWordsOf('כשאתה אומר שאתה תמיד זה שמפשל', [])).toBe(false);
    expect(carriesWordsOf('כשאתה אומר שאתה תמיד זה שמפשל', null)).toBe(false);
    expect(carriesWordsOf('', RECORDED)).toBe(false);
  });
});

// ── What the record holds under the barred slots ──
const texts = { ...fourPrompts, stages: Object.fromEntries(four.stages.map((st) => [st.key, `[${st.key}]`])) };
const HURT = { id: 'h1', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: 'אתה תמיד זה שמפשל מול כולם', source: 'stated' };
const OFFERED = { id: 'h2', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: 'אולי הרגשת שאף אחד לא סומך עליך', source: 'inferred' };
const OPEN = { id: 'r1', slot: 'stage2.reading', type: 'reading', actor: 'self', text: 'היא עשתה את זה בכוונה כדי להרגיז', source: 'stated' };

function withRecord(stances, stage = 1) {
  const s = createState(four);
  return { ...s, eventRecord: mergeStances(s.eventRecord, stances, four), meta: { ...s.meta, currentStage: stage } };
}

describe('barredWords: what is recorded under a slot the pack bars from display', () => {
  it('lists the barred slot’s entries and nothing else', () => {
    expect(barredWords(withRecord([HURT, OPEN]), four)).toEqual([HURT.text]);
    expect(barredWords(withRecord([OPEN]), four)).toEqual([]);
    expect(barredWords(createState(four), four)).toEqual([]);
  });

  it('`exceptStage` leaves out the slot’s own stage: there its text is the stage’s business', () => {
    expect(barredWords(withRecord([HURT]), four, { exceptStage: 2 })).toEqual([]);
    expect(barredWords(withRecord([HURT]), four, { exceptStage: 3 })).toEqual([HURT.text]);
  });

  it('`ownedOnly` leaves out what the interviewer itself offered', () => {
    expect(barredWords(withRecord([HURT, OFFERED]), four)).toEqual([HURT.text, OFFERED.text]);
    expect(barredWords(withRecord([HURT, OFFERED]), four, { ownedOnly: true })).toEqual([HURT.text]);
  });

  it('a beat under a barred slot is the person’s own telling', () => {
    const s = createState(four);
    const state = { ...s, eventRecord: mergeBeats(s.eventRecord, [{ id: 'b9', slot: 'stage2.hidden_hurt', actor: 'self', text: 'עמדת שם ושתקת מול כולם' }], four) };
    expect(barredWords(state, four, { ownedOnly: true })).toEqual(['עמדת שם ושתקת מול כולם']);
  });
});

// The live case of 22.12.2026: a registrar on a smaller model filed the person's
// sentence about himself under the stage's open slot, and the record held nothing
// under the barred one. The interviewer's own note of the slot is the second
// trace.
const NOTE = 'אני תמיד זה שמפשל מול כולם';
// A note is a source that counts only whole (handedBack.js).
const note = (text) => ({ text, whole: true });
const withNotes = (notes, state = createState(four)) => ({ ...state, findings: { ...state.findings, stage2: { ...notes } } });

describe('barredWords: the interviewer’s notes of a barred slot', () => {
  it('are listed with the record’s entries, once, and only for a barred slot', () => {
    expect(barredWords(withNotes({ hidden_hurt: [NOTE], reading: ['היא עשתה את זה בכוונה'] }), four)).toEqual([note(NOTE)]);
    expect(barredWords(withNotes({ hidden_hurt: [HURT.text, 'אין לך ערך'] }, withRecord([HURT])), four)).toEqual([HURT.text, note('אין לך ערך')]);
    expect(barredWords(withNotes({ hidden_hurt: [NOTE] }), four, { exceptStage: 2 })).toEqual([]);
    expect(barredWords(withNotes({ hidden_hurt: [NOTE] }), four, { exceptStage: 3 })).toEqual([note(NOTE)]);
  });

  it('a note is held sentence by sentence, and counts only when it comes back whole', () => {
    // The live case of 22.12.2026: the notes of the pattern the interviewer
    // offered sit among plain facts of the story, and read by runs of three
    // words they flagged a later stage's summary for saying what the stage is
    // about.
    const FACT = 'כשאתה שוכח משהו, אתה מרגיש את אבא בראש';
    const LONG = 'שוב אתה זה שמתפוצץ ועושה בלגן, ואי אפשר לסמוך עליך. אתה תמיד זה שמפשל';
    const sources = barredWords(withNotes({ hidden_hurt: [FACT, LONG] }), four);
    expect(sources).toEqual([note(FACT), note('שוב אתה זה שמתפוצץ ועושה בלגן, ואי אפשר לסמוך עליך'), note('אתה תמיד זה שמפשל')]);
    // a run of the note's words in a sentence about something else: not a quotation
    expect(carriesWordsOf('הבנתי שהיום אתה מרגיש אותו בראש כשאתה שוכח משהו', sources)).toBe(false);
    expect(carriesWordsOf('ואם שוב תהיה זה שמתפוצץ, מה יקרה?', sources)).toBe(false);
    // the sentence itself, whole: a quotation, in either person
    expect(carriesWordsOf('כשאמרת שאתה תמיד זה שמפשל, מה הרגשת?', sources)).toBe(true);
    expect(carriesWordsOf('אמרת: "אני תמיד זה שמפשל". ומה עכשיו?', sources)).toBe(true);
    // …where the same words held in the record are still read by runs
    expect(carriesWordsOf('הבנתי שהיום אתה מרגיש אותו בראש כשאתה שוכח משהו', [FACT])).toBe(true);
  });

  it('what a note holds between quotation marks, or after a colon, is a sentence of its own', () => {
    const quoted = barredWords(withNotes({ hidden_hurt: ['אמר על עצמו "אני תמיד זה שמפשל" כשדיבר על הטעות'] }), four);
    expect(quoted).toEqual([note('אני תמיד זה שמפשל'), note('אמר על עצמו "אני תמיד זה שמפשל" כשדיבר על הטעות')]);
    expect(carriesWordsOf('כשאמרת שאתה תמיד זה שמפשל, מה הרגשת?', quoted)).toBe(true);
    const colon = barredWords(withNotes({ hidden_hurt: ['המשפט שלו: אני תמיד זה שמפשל'] }), four);
    expect(colon).toEqual([note('המשפט שלו'), note('אני תמיד זה שמפשל')]);
    expect(carriesWordsOf('ומה עם זה שאתה תמיד זה שמפשל?', colon)).toBe(true);
    // a time of day or a date is not two sentences, and a lone word is none
    expect(barredWords(withNotes({ hidden_hurt: ['בשעה 8:30', 'נאמר: "כישלון"', 'ב-8.12 שוב'] }), four)).toEqual([note('בשעה 8:30'), note('ב-8.12 שוב')]);
  });

  it('as the person’s own, each sentence of a note is asked on its own', () => {
    // How the turn, the opener and the summary call it (session.js). The short
    // sentence inside a description is the person's; asked of the note as a
    // whole it was never held (router-guard, 22.12.2026).
    const said = ['זה אומר שאני לא שווה, זה מה שזה אומר'];
    const described = barredWords(withNotes({ hidden_hurt: ['אמר על עצמו: "אני לא שווה"'] }), four, { ownedOnly: true, said });
    expect(described).toEqual([note('אני לא שווה')]);
    expect(carriesWordsOf('כשאמרת שאתה לא שווה, מה הרגשת?', described)).toBe(true);
    // the lead-in before the colon is nobody's sentence…
    const concluded = barredWords(withNotes({ hidden_hurt: ['המסקנה שלך: אני לא שווה'] }), four, { ownedOnly: true, said });
    expect(concluded).toEqual([note('אני לא שווה')]);
    expect(carriesWordsOf('ומה המסקנה שלך מכל זה?', concluded)).toBe(false);
    // …though held without asking whose it is (the registrar's question), it would be
    expect(carriesWordsOf('ומה המסקנה שלך מכל זה?', barredWords(withNotes({ hidden_hurt: ['המסקנה שלך: אני לא שווה'] }), four))).toBe(true);
    // A sentence of a note is the person's when it carries a run of their words,
    // not only when they said the whole of it: the interviewer's wording around
    // the run does not make it the interviewer's.
    const around = barredWords(withNotes({ hidden_hurt: ['לא שווה כלום בעיני עצמו'] }), four, { ownedOnly: true, said: ['אני מרגיש לא שווה כלום היום'] });
    expect(around).toEqual([note('לא שווה כלום בעיני עצמו')]);
    // …and the interviewer's own next sentence is the interviewer's to say again
    const two = barredWords(withNotes({ hidden_hurt: ['אני לא שווה. יש אנשים שהקשב שלהם עובד ככה'] }), four, { ownedOnly: true, said });
    expect(two).toEqual([note('אני לא שווה')]);
    expect(carriesWordsOf('יש אנשים שהקשב שלהם עובד ככה, וזה לא אומר עליך דבר. מה אתה חושב על זה?', two)).toBe(false);
    // a woman's sentence, held in the feminine, is hers when she is addressed so
    const her = ['אני הבעיה פה, לא הם'];
    const hers = withNotes({ hidden_hurt: ['את הבעיה'] });
    expect(barredWords(hers, four, { ownedOnly: true, said: her })).toEqual([]);
    expect(barredWords(hers, four, { ownedOnly: true, said: her, she: true })).toEqual([note('את הבעיה')]);
  });

  it('as the person’s own, a note counts only when it repeats what the person said', () => {
    const state = withNotes({ hidden_hurt: [NOTE, 'הוצע קשר לדפוס מוכר, והתקבל בהקלה'] });
    const said = ['קניתי בשר והוא היה מקולקל', 'כי אני תמיד זה שמפשל מול כולם, זה מה שזה אומר'];
    expect(barredWords(state, four, { ownedOnly: true, said })).toEqual([note(NOTE)]);
    // without the person's messages the two cannot be told apart: none counts
    expect(barredWords(state, four, { ownedOnly: true })).toEqual([]);
    expect(barredWords(state, four, { ownedOnly: true, said: [] })).toEqual([]);
    // …and when everything is asked for, both are there
    expect(barredWords(state, four)).toHaveLength(2);
  });

  it('a single word, or anything that is not text, is never a source', () => {
    expect(barredWords(withNotes({ hidden_hurt: ['כישלון', 7, null, '   '] }), four)).toEqual([]);
    expect(barredWords({ ...createState(four), findings: null }, four)).toEqual([]);
    expect(barredWords({ ...createState(four), findings: { stage2: null, stage9: { hidden_hurt: [NOTE] } } }, four)).toEqual([]);
  });
});

// ── The registrar's question ──
const QUOTING = { id: 'q_hurt', question: 'כשאתה אומר שאתה תמיד זה שמפשל מול כולם, למה הכוונה?', about: 'other' };
const ORDER = { id: 'q_order', question: 'מתי היא צעקה — לפני שאמרת לה לשבת, או אחרי?', about: 'order' };

function scripted({ registrar = [{}], turns = [], opener = 'ומה חשבת באותו רגע?', pack = four, prompts = texts } = {}) {
  const seen = [];
  let r = 0;
  let t = 0;
  const complete = async (req) => {
    seen.push(req);
    if (req.mode === 'registrar') {
      const report = registrar[Math.min(r++, registrar.length - 1)];
      return { ok: true, raw: JSON.stringify(report), message: null, evaluation: null, usage: null };
    }
    if (req.mode === 'continuation') return { ok: true, raw: '{"continuation": false}', message: null, evaluation: null, usage: null };
    if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
    if (req.mode === 'opener') return { ok: true, message: opener, evaluation: null, usage: null };
    if (req.mode === 'board') return { ok: true, message: 'הנה האפשרויות.', evaluation: { board: [] }, usage: null };
    const step = turns[Math.min(t++, turns.length - 1)] ?? { message: 'ומה עוד?', evaluation: {} };
    return { ...parseResponse(JSON.stringify({ message: step.message, evaluation: { new_info: true, ...step.evaluation } })), usage: null };
  };
  const e = createEngine({ pack, prompts, complete });
  const of = (mode) => seen.filter((q) => (q.mode ?? 'turn') === mode);
  const systemText = (req) => (typeof req.systemPrompt === 'string' ? req.systemPrompt : `${req.systemPrompt.stable}\n${req.systemPrompt.volatile}`);
  return { e, seen, of, systemText };
}

describe('the registrar’s question never carries the words of a barred slot', () => {
  it('a question that quotes them is passed over, and the next in line is this turn’s question', async () => {
    const { e, of, systemText } = scripted({ registrar: [{ stances: [HURT], clarifications: [QUOTING, ORDER] }] });
    const r = await e.runTurn(e.createState(), [], 'היא צעקה עליי ואני תמיד זה שמפשל מול כולם');
    const prompt = systemText(of('turn')[0]);
    expect(prompt).toContain(ORDER.question);
    expect(prompt).not.toContain(QUOTING.question);
    // it stays open — unasked, and the registrar's to close
    expect(r.nextState.clarifications.q_hurt).toMatchObject({ askedTurn: null, settled: false });
    expect(r.nextState.clarifications.q_order.askedTurn).toBe(1);
    expect(r.nextState.meta.registrarAsk).toMatchObject({ id: 'q_order' });
  });

  it('with nothing else in line, the turn is the interviewer’s own', async () => {
    const { e, of, systemText } = scripted({ registrar: [{ stances: [HURT], clarifications: [QUOTING] }] });
    const r = await e.runTurn(e.createState(), [], 'היא צעקה עליי ואני תמיד זה שמפשל מול כולם');
    expect(systemText(of('turn')[0])).not.toContain(QUOTING.question);
    expect(r.nextState.meta.registrarAsk).toBeNull();
    expect(r.nextState.meta.registrarAskStreak).toBe(0);
  });

  it('a question about anything else is asked as it always was', async () => {
    const { e, of, systemText } = scripted({ registrar: [{ stances: [HURT], clarifications: [ORDER] }] });
    await e.runTurn(e.createState(), [], 'היא צעקה עליי');
    expect(systemText(of('turn')[0])).toContain(ORDER.question);
  });

  it('what the interviewer itself offered there is not asked about either', async () => {
    const quoting = { id: 'q2', question: 'האם באמת הרגשת שאף אחד לא סומך עליך?', about: 'other' };
    const { e, of, systemText } = scripted({ registrar: [{ stances: [OFFERED], clarifications: [quoting] }] });
    await e.runTurn(e.createState(), [], 'אולי');
    expect(systemText(of('turn')[0])).not.toContain(quoting.question);
  });

  it('nextClarification: `except` passes one over without closing or marking it', () => {
    const s = { ...createState(four), clarifications: { a: { id: 'a', question: 'א?', about: 'order', settled: false, askedTurn: null, seq: 1 }, b: { id: 'b', question: 'ב?', about: 'actor', settled: false, askedTurn: null, seq: 2 } } };
    expect(nextClarification(s).id).toBe('a');
    expect(nextClarification(s, { except: (c) => c.id === 'a' }).id).toBe('b');
    expect(nextClarification(s, { except: () => true })).toBeNull();
    expect(nextClarification(s, { except: null }).id).toBe('a');
  });
});

// ── What the loop hands the adapter ──
describe('the turn and the opener are told which words are not said back', () => {
  it('outside the slot’s own stage the turn carries them; nothing else of the request changes', async () => {
    const { e, of } = scripted({ registrar: [{ stances: [HURT, OFFERED] }] });
    await e.runTurn(e.createState(), [], 'אני תמיד זה שמפשל מול כולם');
    // stage 1; the barred slot is stage 2's. Only what the person said.
    expect(of('turn')[0].neverQuote).toEqual([HURT.text]);
  });

  it('in the slot’s own stage the field is absent', async () => {
    const { e, of } = scripted({ registrar: [{ stances: [HURT] }] });
    const s = e.createState();
    const inTwo = { ...s, meta: { ...s.meta, currentStage: 2 } };
    await e.runTurn(inTwo, [], 'אני תמיד זה שמפשל מול כולם');
    expect('neverQuote' in of('turn')[0]).toBe(false);
  });

  it('an interview with nothing recorded there sends what it always did', async () => {
    const { e, of } = scripted({ registrar: [{ stances: [OPEN] }] });
    await e.runTurn(e.createState(), [], 'היא עשתה את זה בכוונה');
    expect('neverQuote' in of('turn')[0]).toBe(false);
  });

  it('the address goes with the list for a reply; the registrar’s question is read at its widest whatever it is', async () => {
    const gender = {
      id: 'gender', kind: 'choice', label: 'מגדר', ask: 'מה המין שלך?', address: true,
      options: [
        { id: 'male', text: 'זכר', address: 'male' },
        { id: 'female', text: 'נקבה', address: 'female' },
        { id: 'undisclosed', text: 'לא מעוניין/ת לענות', address: 'neutral' },
      ],
    };
    const asking = { ...four, intake: { questions: [gender], redirect: 'קודם קצת רקע.' } };
    // An intake that asks something, and no form of address.
    const age = { id: 'age', kind: 'text', label: 'גיל', ask: 'בן כמה אתה?' };
    const askingAge = { ...four, intake: { questions: [age], redirect: 'קודם קצת רקע.' } };
    const HERS = { id: 'h2', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: 'את הבעיה', source: 'stated' };
    const OBJECT = { id: 'q_obj', question: 'איך ניסית לפתור את הבעיה?', about: 'done' };
    const walk = async (address, { of: asks = asking, intake } = {}) => {
      const { e, of } = scripted({
        ...(address === null ? {} : { pack: asks, prompts: { ...texts, intake: '[intake]' } }),
        registrar: [{ stances: [HERS], clarifications: [OBJECT] }],
      });
      const s = e.createState();
      const answered = {
        ...s,
        ...(address === null
          ? {}
          : { intake: intake === undefined ? { step: 1, answers: { gender: { value: address } }, done: true } : intake }),
        meta: { ...s.meta, currentStage: 3 },
      };
      const r = await e.runTurn(answered, [], 'ניסיתי לדבר איתה');
      return { turn: of('turn')[0], asked: r.nextState.meta.registrarAsk ?? null };
    };
    const his = await walk('male');
    const hers = await walk('female');
    const undisclosed = await walk('undisclosed');
    const unasked = await walk(null); // an interview with no intake at all
    // Whether a registrar's question is asked moves whose turn it is, so no answer
    // of the intake reaches it: the same question is passed over for all four.
    for (const w of [his, hers, undisclosed, unasked]) expect(w.asked).toBeNull();
    // A reply is read by the address: "את" is the person for a woman…
    expect(hers.turn.neverQuote).toEqual([HERS.text]);
    expect(hers.turn.neverQuoteShe).toBe(true);
    // …the word before an object for a man, and for someone who gave no address…
    for (const w of [his, undisclosed]) {
      expect(w.turn.neverQuote).toEqual([HERS.text]);
      expect('neverQuoteShe' in w.turn).toBe(false);
    }
    // …and the person again where the interview asks for no address at all: it
    // cannot say who it is talking to (the parents' interviewer turns to "את"
    // once the parent's own words show a mother).
    expect(unasked.turn.neverQuoteShe).toBe(true);
    // An intake with other questions and none about address is the same case.
    const onlyAge = await walk('', { of: askingAge, intake: { step: 1, answers: { age: { value: '38' } }, done: true } });
    expect(onlyAge.asked).toBeNull();
    expect(onlyAge.turn.neverQuoteShe).toBe(true);
    // An interview that does ask, and has no answer to it — a file from before the
    // intake, or one whose intake stopped short: the default form is the masculine
    // (the interviewer's guidelines), so "את" is the word before an object.
    for (const intake of [null, { step: 0, answers: {}, done: false }]) {
      const unanswered = await walk('', { intake });
      expect(unanswered.asked).toBeNull();
      expect(unanswered.turn.neverQuote).toEqual([HERS.text]);
      expect('neverQuoteShe' in unanswered.turn).toBe(false);
    }
  });

  it('a woman’s own short sentence, kept only as the interviewer’s note, stands guard for her', async () => {
    const gender = {
      id: 'gender', kind: 'choice', label: 'מגדר', ask: 'מה המין שלך?', address: true,
      options: [{ id: 'male', text: 'זכר', address: 'male' }, { id: 'female', text: 'נקבה', address: 'female' }],
    };
    const asking = { ...four, intake: { questions: [gender], redirect: 'קודם קצת רקע.' } };
    const walk = async (address) => {
      const { e, of } = scripted({ pack: asking, prompts: { ...texts, intake: '[intake]' } });
      const s = e.createState();
      // The note is in the interviewer's second person; she said it in the first.
      const noted = {
        ...s,
        intake: { step: 1, answers: { gender: { value: address } }, done: true },
        findings: { ...s.findings, stage2: { hidden_hurt: ['את הבעיה'] } },
        meta: { ...s.meta, currentStage: 3 },
      };
      const history = [{ role: 'assistant', content: 'ומה זה אומר עלייך?' }, { role: 'user', content: 'שאני הבעיה' }, { role: 'assistant', content: 'ומה הרגשת?' }];
      await e.runTurn(noted, history, 'כעס');
      return of('turn')[0];
    };
    // Whose sentence a note is, is asked in her form of address too: without it
    // "את הבעיה" is not what she said, and nothing stands guard.
    expect((await walk('female')).neverQuote).toEqual([{ text: 'את הבעיה', whole: true }]);
    expect('neverQuote' in (await walk('male'))).toBe(false);
  });

  it('the opener of another stage carries them; the summary of the slot’s own stage does not', async () => {
    // Stage 2 closes on this turn (its three slots at 2, the cast clear), and the
    // loop opens stage 3.
    const { e, of } = scripted({
      registrar: [{ stances: [HURT], actors: [{ id: 'self', label: 'אתה', relation: 'self', clear: true }] }],
      turns: [{ message: 'ומה עוד?', evaluation: { slots: { people: 2, reading: 2, hidden_hurt: 2 } } }],
    });
    const s = e.createState();
    const inTwo = { ...s, meta: { ...s.meta, currentStage: 2 } };
    const r = await e.runTurn(inTwo, [], 'אני תמיד זה שמפשל מול כולם');
    expect(r.nextState.meta.currentStage).toBe(3);
    expect(of('opener')[0].neverQuote).toEqual([HURT.text]);
    expect('neverQuote' in of('summary')[0]).toBe(false);
  });

  it('the summary of a later stage carries them, like its turns', async () => {
    // Stage 3 closes on this turn: its one slot at 2, and two options gathered.
    const { e, of } = scripted({
      registrar: [{ stances: [HURT] }],
      turns: [{ message: 'ומה עוד אפשר?', evaluation: { slots: { options: 2 }, alternatives: ['לדבר איתה', 'לחכות'] } }],
    });
    const s = e.createState();
    const inThree = { ...s, meta: { ...s.meta, currentStage: 3 } };
    const r = await e.runTurn(inThree, [], 'אפשר לדבר איתה, ואפשר לחכות');
    expect(r.nextState.meta.currentStage).toBe(4);
    expect(of('summary')[0].neverQuote).toEqual([HURT.text]);
    expect(of('opener')[0].neverQuote).toEqual([HURT.text]);
  });

  it('when the registrar filed the sentence under another slot, the interviewer’s note of it still guards', async () => {
    const MISFILED = { ...HURT, id: 'r9', slot: 'stage2.reading', text: NOTE };
    const { e, of } = scripted({
      registrar: [{ stances: [MISFILED] }, {}],
      turns: [
        { message: 'ומה זה אומר עליך?', evaluation: { slots: { reading: 1 }, slot_findings: { hidden_hurt: [NOTE] } } },
        { message: 'ומה אפשר לעשות?', evaluation: {} },
      ],
    });
    const s = e.createState();
    const first = await e.runTurn({ ...s, meta: { ...s.meta, currentStage: 2 } }, [], NOTE);
    // In the slot's own stage nothing is guarded, as before.
    expect('neverQuote' in of('turn')[0]).toBe(false);
    expect(barredWords(first.nextState, four)).toEqual([note(NOTE)]);
    const history = [{ role: 'user', content: NOTE }, { role: 'assistant', content: first.reply }];
    const later = { ...first.nextState, meta: { ...first.nextState.meta, currentStage: 3 } };
    await e.runTurn(later, history, 'אפשר לדבר איתה');
    expect(of('turn')[1].neverQuote).toEqual([note(NOTE)]);
  });

  it('a note that only describes what the interviewer offered guards nothing', async () => {
    const { e, of } = scripted({
      turns: [
        { message: 'ומה זה אומר עליך?', evaluation: { slots: { reading: 1 }, slot_findings: { hidden_hurt: ['הוצע קשר לדפוס מוכר, והתקבל בהקלה'] } } },
        { message: 'ומה אפשר לעשות?', evaluation: {} },
      ],
    });
    const s = e.createState();
    const first = await e.runTurn({ ...s, meta: { ...s.meta, currentStage: 2 } }, [], 'זה באמת קורה לי הרבה');
    const history = [{ role: 'user', content: 'זה באמת קורה לי הרבה' }, { role: 'assistant', content: first.reply }];
    await e.runTurn({ ...first.nextState, meta: { ...first.nextState.meta, currentStage: 3 } }, history, 'אפשר לדבר איתה');
    expect('neverQuote' in of('turn')[1]).toBe(false);
  });
});

// ── The adapter: sent back once ──
function makeFetch(replies) {
  let i = 0;
  return vi.fn(async () => {
    const next = replies[Math.min(i, replies.length - 1)];
    i += 1;
    if (next && typeof next === 'object' && next.status) {
      return { ok: false, status: next.status, headers: { get: () => null }, json: async () => ({ error: { type: 'invalid_request_error', message: 'x' } }), text: async () => 'x' };
    }
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: [{ type: 'text', text: next }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }), text: async () => '' };
  });
}
const turnOf = (message, evaluation = { new_info: true, slots: { event: 1 } }) => JSON.stringify({ evaluation, message });
const ARGS = { stage: 3, systemPrompt: 'sys', messages: [{ role: 'user', content: 'אני תמיד זה שמפשל מול כולם' }] };
const NEVER = [HURT.text];
const QUOTED = 'כשאמרת שאתה תמיד זה שמפשל מול כולם, מה הרגשת?';
const CLEAN = 'מה הרגשת באותו רגע?';
const notes = (stub) => stub.mock.calls.map((c) => JSON.parse(c[1].body).messages.at(-1).content);

describe('the adapter sends a reply that carries the words back once', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('a turn that quotes them is written again, and the repair is the turn — with the first reading', async () => {
    const fetchImpl = makeFetch([turnOf(QUOTED, { new_info: true, slots: { event: 2 } }), turnOf(CLEAN, { new_info: false, slots: {} })]);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: CLEAN });
    expect(r.failure ?? null).toBeNull();
    // what the turn learned is the first reply's reading of the person's words
    expect(r.evaluation.slots).toEqual({ event: 2 });
    // the note says what to leave out without writing it a second time
    const note = notes(fetchImpl)[1];
    expect(note).toContain('לא מחזירים אליו');
    expect(note).toContain('לא מהמרואיין');
    expect(carriesWordsOf(note, NEVER)).toBe(false);
  });

  it('the repair names its own strategy; when it does not, the first reply’s stands', async () => {
    // Guide mode's label is of the question on screen (router-guard, 22.12.2026).
    const named = makeFetch([
      turnOf(QUOTED, { new_info: true, slots: { event: 2 }, strategy: 'deepen' }),
      turnOf(CLEAN, { new_info: false, slots: {}, strategy: 'broaden' }),
    ]);
    const a = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl: named });
    expect(a.evaluation.strategy).toBe('broaden');
    expect(a.evaluation.slots).toEqual({ event: 2 }); // the reading is still the first's
    const silent = makeFetch([
      turnOf(QUOTED, { new_info: true, slots: { event: 2 }, strategy: 'deepen' }),
      turnOf(CLEAN, { new_info: false, slots: {} }),
    ]);
    const b = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl: silent });
    expect(b.evaluation.strategy).toBe('deepen');
  });

  it('still quoting after that, it is the turn, with the fact on record', async () => {
    const fetchImpl = makeFetch([turnOf(QUOTED), turnOf(QUOTED)]);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: QUOTED, failure: { kind: 'handed_back', mode: 'turn' } });
  });

  it('when the repair call fails the turn is lost, rather than the quotation shown', async () => {
    const fetchImpl = makeFetch([turnOf(QUOTED), { status: 400 }]);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(r.ok).toBe(false);
    expect(r.failure).toMatchObject({ kind: 'handed_back' });
    expect(r.message).not.toContain('מפשל');
  });

  it('a repair for another reason that comes back quoting is dropped: the first reply is the turn', async () => {
    const two = 'מה הרגשת? ומה חשבת?';
    const fetchImpl = makeFetch([turnOf(two), turnOf(QUOTED)]);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    // two questions is the lesser fault: the words are not shown
    expect(r).toMatchObject({ ok: true, message: two, failure: { kind: 'two_questions' } });
    expect(r.failure.detail).toContain('the first reply was kept');
  });

  it('a first reply that quotes and a clean repair with another fault: the repair is the turn', async () => {
    const two = 'מה הרגשת? ומה חשבת?';
    const fetchImpl = makeFetch([turnOf(QUOTED), turnOf(two)]);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(r).toMatchObject({ ok: true, message: two, failure: { kind: 'two_questions' } });
  });

  it('without the list nothing is checked', async () => {
    const fetchImpl = makeFetch([turnOf(QUOTED)]);
    const r = await complete({ ...ARGS, requireQuestion: true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, message: QUOTED });
  });

  it('an opener that quotes them is written again', async () => {
    const fetchImpl = makeFetch([QUOTED, CLEAN]);
    const r = await complete({ ...ARGS, mode: 'opener', neverQuote: NEVER, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: CLEAN });
    expect(r.failure).toBeUndefined();
    expect(notes(fetchImpl)[1]).toContain('לא מחזירים אליו');
  });

  it('an opener that still quotes them is not shown at all: the call fails, and the loop’s static opener stands in', async () => {
    const fetchImpl = makeFetch([QUOTED, QUOTED]);
    const r = await complete({ ...ARGS, mode: 'opener', neverQuote: NEVER, fetchImpl });
    expect(r.ok).toBe(false);
    expect(r.failure).toMatchObject({ kind: 'handed_back', mode: 'opener' });
    expect(String(r.message ?? '')).not.toContain('מפשל');
  });

  it('a clean repair that is off its shape is kept — the first is never the fallback here', async () => {
    const two = 'מה הרגשת, ומה חשבת?';
    const fetchImpl = makeFetch([QUOTED, two]);
    const r = await complete({ ...ARGS, mode: 'opener', neverQuote: NEVER, fetchImpl });
    expect(r).toMatchObject({ ok: true, message: two, failure: { kind: 'two_questions' } });
  });

  it('an opener whose repair call fails is not shown either', async () => {
    const fetchImpl = makeFetch([QUOTED, { status: 400 }]);
    const r = await complete({ ...ARGS, mode: 'opener', neverQuote: NEVER, fetchImpl });
    expect(r.ok).toBe(false);
    expect(r.failure).toMatchObject({ kind: 'handed_back' });
  });

  it('an opener that was only off its shape, and whose repair quotes them, keeps the first', async () => {
    const two = 'מה הרגשת, ומה חשבת?';
    const fetchImpl = makeFetch([two, QUOTED]);
    const r = await complete({ ...ARGS, mode: 'opener', neverQuote: NEVER, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    // a usable opener is not traded for the static one (router-guard, 22.12.2026)
    expect(r).toMatchObject({ ok: true, message: two, failure: { kind: 'two_questions', mode: 'opener' } });
    expect(r.failure.detail).toContain('the first was kept');
  });

  // ── A turn that could not be repaired is lost, not shown ──
  it('a first reply that quotes, and repairs that cannot be read: the turn is lost', async () => {
    const fetchImpl = makeFetch([turnOf(QUOTED), 'זה לא JSON', 'גם זה לא']);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(r.ok).toBe(false);
    expect(r.failure).toMatchObject({ kind: 'handed_back', mode: 'turn' });
    expect(r.failure.detail).toContain('a later repair did not parse');
    expect(String(r.message ?? '')).not.toContain('מפשל');
  });

  it('…where the same fault of another kind still keeps the first reply', async () => {
    const two = 'מה הרגשת? ומה חשבת?';
    const fetchImpl = makeFetch([turnOf(two), 'זה לא JSON', 'גם זה לא']);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(r).toMatchObject({ ok: true, message: two, failure: { kind: 'two_questions' } });
  });

  it('a quoting reply on the last attempt, with none left to repair it: lost', async () => {
    const fetchImpl = makeFetch(['זה לא JSON', 'גם זה לא', turnOf(QUOTED)]);
    const r = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(r.ok).toBe(false);
    expect(r.failure).toMatchObject({ kind: 'handed_back' });
    expect(r.failure.detail).toContain('no attempt left to repair');
    expect(String(r.message ?? '')).not.toContain('מפשל');
  });

  it('the last resort is held to the same: a plain question that quotes them is not the turn', async () => {
    const replies = [QUOTED, 'זה לא JSON', 'גם זה לא'];
    const guarded = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl: makeFetch(replies) });
    expect(guarded.ok).toBe(false);
    expect(guarded.failure).toMatchObject({ kind: 'handed_back' });
    expect(guarded.salvaged ?? false).toBe(false);
    expect(String(guarded.message ?? '')).not.toContain('מפשל');
    // Without the list it is the turn, as it always was.
    const open = await complete({ ...ARGS, requireQuestion: true, fetchImpl: makeFetch(replies) });
    expect(open).toMatchObject({ ok: true, message: QUOTED, salvaged: true });
    // …and a plain question that carries none of them is still saved.
    const clean = await complete({ ...ARGS, neverQuote: NEVER, requireQuestion: true, fetchImpl: makeFetch([CLEAN, 'זה לא JSON', 'גם זה לא']) });
    expect(clean).toMatchObject({ ok: true, message: CLEAN, salvaged: true });
  });

  // ── A note for a source: `{ text, whole: true }` (session.js hands these too) ──
  // Until 22.12.2026 every test here handed the adapter texts alone, and the
  // filter could have dropped the notes with nothing failing (router-guard).
  const NOTED = [{ text: 'אני תמיד זה שמפשל', whole: true }];
  const WHOLE = 'כשאמרת שאתה תמיד זה שמפשל, מה הרגשת?';
  const PART = 'ואם שוב תהיה זה שמפשל, מה יקרה?';

  it('a turn that says a note back whole is written again; a run of its words is not a quotation', async () => {
    const back = makeFetch([turnOf(WHOLE), turnOf(CLEAN)]);
    const r = await complete({ ...ARGS, neverQuote: NOTED, requireQuestion: true, fetchImpl: back });
    expect(back).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: CLEAN });
    const once = makeFetch([turnOf(PART)]);
    const kept = await complete({ ...ARGS, neverQuote: NOTED, requireQuestion: true, fetchImpl: once });
    expect(once).toHaveBeenCalledTimes(1);
    expect(kept).toMatchObject({ ok: true, message: PART });
  });

  it('an opener and a summary are held to a note the same way', async () => {
    const opener = makeFetch([WHOLE, CLEAN]);
    const o = await complete({ ...ARGS, mode: 'opener', neverQuote: NOTED, fetchImpl: opener });
    expect(opener).toHaveBeenCalledTimes(2);
    expect(o).toMatchObject({ ok: true, message: CLEAN });
    const summary = makeFetch(['אז הבנתי שאתה תמיד זה שמפשל, ושזה מכעיס אותך.', 'אז הבנתי שהכעס היה חזק.']);
    const sm = await complete({ ...ARGS, mode: 'summary', neverQuote: NOTED, fetchImpl: summary });
    expect(summary).toHaveBeenCalledTimes(2);
    expect(sm).toMatchObject({ ok: true, message: 'אז הבנתי שהכעס היה חזק.' });
  });

  it('for someone addressed in the feminine, "את" in the reply is the person', async () => {
    const HERS = [{ text: 'אני הבעיה', whole: true }];
    const said = 'כשאמרת שאת הבעיה, מה הרגשת?';
    const plain = makeFetch([turnOf(said)]);
    const a = await complete({ ...ARGS, neverQuote: HERS, requireQuestion: true, fetchImpl: plain });
    expect(plain).toHaveBeenCalledTimes(1);
    expect(a).toMatchObject({ ok: true, message: said });
    const she = makeFetch([turnOf(said), turnOf(CLEAN)]);
    const b = await complete({ ...ARGS, neverQuote: HERS, neverQuoteShe: true, requireQuestion: true, fetchImpl: she });
    expect(she).toHaveBeenCalledTimes(2);
    expect(b).toMatchObject({ ok: true, message: CLEAN });
  });

  it('…and so in an opener, in a summary and in the last resort', async () => {
    const HERS = [{ text: 'אני הבעיה', whole: true }];
    const said = 'כשאמרת שאת הבעיה, מה הרגשת?';
    // An opener: shown as it is for anyone else, written again for her.
    const plainOpener = makeFetch([said]);
    expect(await complete({ ...ARGS, mode: 'opener', neverQuote: HERS, fetchImpl: plainOpener })).toMatchObject({ ok: true, message: said });
    expect(plainOpener).toHaveBeenCalledTimes(1);
    const herOpener = makeFetch([said, CLEAN]);
    expect(await complete({ ...ARGS, mode: 'opener', neverQuote: HERS, neverQuoteShe: true, fetchImpl: herOpener })).toMatchObject({ ok: true, message: CLEAN });
    expect(herOpener).toHaveBeenCalledTimes(2);
    // A summary of a later stage.
    const told = 'אז הבנתי שאת הבעיה, ושזה מכעיס אותך.';
    const plainSummary = makeFetch([told]);
    expect(await complete({ ...ARGS, mode: 'summary', neverQuote: HERS, fetchImpl: plainSummary })).toMatchObject({ ok: true, message: told });
    expect(plainSummary).toHaveBeenCalledTimes(1);
    const herSummary = makeFetch([told, 'אז הבנתי שהכעס היה חזק.']);
    expect(await complete({ ...ARGS, mode: 'summary', neverQuote: HERS, neverQuoteShe: true, fetchImpl: herSummary })).toMatchObject({ ok: true, message: 'אז הבנתי שהכעס היה חזק.' });
    expect(herSummary).toHaveBeenCalledTimes(2);
    // The last resort: three replies that cannot be read, the first a plain question.
    const unread = [said, 'זה לא JSON', 'גם זה לא'];
    expect(await complete({ ...ARGS, neverQuote: HERS, requireQuestion: true, fetchImpl: makeFetch(unread) })).toMatchObject({ ok: true, message: said, salvaged: true });
    const held = await complete({ ...ARGS, neverQuote: HERS, neverQuoteShe: true, requireQuestion: true, fetchImpl: makeFetch(unread) });
    expect(held.ok).toBe(false);
    expect(held.failure).toMatchObject({ kind: 'handed_back' });
  });

  // ── The summary of a later stage (the loop hands it the list) ──
  const SUMMARY = 'אז הבנתי שאתה תמיד זה שמפשל מול כולם, ושזה מכעיס אותך.';
  const CLEAN_SUMMARY = 'אז הבנתי שהכעס היה חזק, ושהוא עוד שם.';

  it('a summary that quotes them is written again, and the clean one is the summary', async () => {
    const fetchImpl = makeFetch([SUMMARY, CLEAN_SUMMARY]);
    const r = await complete({ ...ARGS, mode: 'summary', neverQuote: NEVER, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: CLEAN_SUMMARY });
    expect(r.failure).toBeUndefined();
    const note = notes(fetchImpl)[1];
    expect(note).toContain('לא מחזירים אליו');
    expect(note).toContain('בלי שום שאלה');
    expect(note).toContain('לא מהמרואיין');
    expect(carriesWordsOf(note, NEVER)).toBe(false);
  });

  it('still quoting after that, it is shown — a stage whose summary fails does not close — with the fact on record', async () => {
    const fetchImpl = makeFetch([SUMMARY, SUMMARY]);
    const r = await complete({ ...ARGS, mode: 'summary', neverQuote: NEVER, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: SUMMARY, failure: { kind: 'handed_back', mode: 'summary' } });
    // the record of it carries no word of the person's
    expect(JSON.stringify(r.failure)).not.toContain('מפשל');
  });

  it('a summary whose repair call fails is not shown: the stage stays for this turn', async () => {
    const fetchImpl = makeFetch([SUMMARY, { status: 400 }]);
    const r = await complete({ ...ARGS, mode: 'summary', neverQuote: NEVER, fetchImpl });
    expect(r.ok).toBe(false);
    expect(r.failure).toMatchObject({ kind: 'handed_back', mode: 'summary' });
    expect(String(r.message ?? '')).not.toContain('מפשל');
  });

  it('a summary that only asked something, and whose repair quotes them, keeps the first', async () => {
    const asking = 'אז הבנתי שהכעס היה חזק. נכון?';
    const fetchImpl = makeFetch([asking, SUMMARY]);
    const r = await complete({ ...ARGS, mode: 'summary', neverQuote: NEVER, fetchImpl });
    expect(r).toMatchObject({ ok: true, message: asking, failure: { kind: 'two_questions', mode: 'summary' } });
  });

  it('without the list a summary is not checked: the summary of the slot’s own stage says back what was said in it', async () => {
    const fetchImpl = makeFetch([SUMMARY]);
    const r = await complete({ ...ARGS, mode: 'summary', fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, message: SUMMARY });
    expect(r.failure).toBeUndefined();
  });
});

// ── End to end: the loop, the adapter's verdict, and the static opener ──
describe('the loop shows the static opener when the generated one was withheld', () => {
  it('a failed opener call falls back to the stage’s signpost', async () => {
    const seen = [];
    const complete = async (req) => {
      seen.push(req);
      if (req.mode === 'registrar') return { ok: true, raw: JSON.stringify({ stances: [HURT], actors: [{ id: 'self', label: 'אתה', relation: 'self', clear: true }] }), message: null, evaluation: null, usage: null };
      if (req.mode === 'continuation') return { ok: true, raw: '{"continuation": false}', message: null, evaluation: null, usage: null };
      if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
      if (req.mode === 'opener') return { ok: false, error: 'handed_back', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'handed_back', mode: 'opener' } };
      return { ...parseResponse(JSON.stringify({ message: 'ומה עוד?', evaluation: { new_info: true, slots: { people: 2, reading: 2, hidden_hurt: 2 } } })), usage: null };
    };
    const e = createEngine({ pack: four, prompts: texts, complete });
    const s = e.createState();
    const r = await e.runTurn({ ...s, meta: { ...s.meta, currentStage: 2 } }, [], 'אני תמיד זה שמפשל מול כולם');
    expect(r.nextState.meta.currentStage).toBe(3);
    expect(r.reply).not.toContain('שגיאה');
    expect(r.reply).not.toContain('מפשל');
    expect(r.failure).toMatchObject({ kind: 'handed_back' });
  });

  it('the opener of a way back is held to the same, and its withholding is on record', async () => {
    // A real either-or re-opens the options stage, with an opener that says why
    // we returned. Until 22.12.2026 a withheld one left nothing in the report.
    const complete = async (req) => {
      if (req.mode === 'registrar') return { ok: true, raw: '{}', message: null, evaluation: null, usage: null };
      if (req.mode === 'continuation') return { ok: true, raw: '{"continuation": false}', message: null, evaluation: null, usage: null };
      if (req.mode === 'opener') return { ok: false, error: 'handed_back', message: 'שגיאה בעיבוד התשובה. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'handed_back', mode: 'opener' } };
      return { ...parseResponse(JSON.stringify({ message: 'ומה עוד?', evaluation: { new_info: true, slots: {}, merge_attempt: 'real' } })), usage: null };
    };
    const e = createEngine({ pack: four, prompts: texts, complete });
    const s = e.createState();
    const atBoard = {
      ...s,
      basket: ['לדבר איתה', 'לחכות'],
      coverage: { ...s.coverage, stage4: { ...s.coverage.stage4, goal: 2, board_presented: 2 } },
      meta: { ...s.meta, currentStage: 4 },
    };
    const r = await e.runTurn(atBoard, [], 'אולי גם וגם — לדבר איתה וגם לכתוב לה');
    expect(r.nextState.meta.currentStage).toBe(3);
    expect(r.reply).not.toContain('שגיאה');
    expect(r.failure).toMatchObject({ kind: 'handed_back', mode: 'opener' });
  });
});
