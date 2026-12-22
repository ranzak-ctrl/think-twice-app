// ── WORDS THAT ARE NOT HANDED BACK ──
//
// A pack bars some slots from display (pack.js, `barred` — in Think Twice the
// wound and the ADHD pattern): what the person said under them is kept, counted,
// and never shown. Since 22.12.2026 the interviewer is told as much on its own
// page — "נאמר (n), הטקסט לא מוצג כאן" (stagePicture.js) — and its guidelines say
// what that means: not quoted, not hinted at (Ran's third limit of 22.12.2026:
// the interviewer sees that it was said, and does not quote it back).
//
// A rule of the texts alone, and on whole live interviews of a fictional person
// (22.12.2026) it did not hold twice:
//   · the interviewer that opens the next stage anchored its question in the
//     sentence itself ('כשאמרת לעצמך "…" …') — it reads the conversation, and the
//     sentence was two answers up;
//   · the registrar, on a smaller model, used its question channel for it: the
//     question it handed the interviewer carried the sentence, word for word, and
//     the interviewer asked it, two stages later.
//
// So the code checks the words. Nothing here judges MEANING — a paraphrase is the
// guidelines' to prevent. This catches a quotation: words of what was held under a
// barred slot, in the order they were held, appearing in a text that is about to
// be said to the person.
//
// Pure. No score, gate or transition reads it. One thing the Router's counters
// do follow from it: a registrar's question that quotes is passed over
// (session.js), and whose turn it is — so whether the turn is counted toward
// saturation — follows from the question that was chosen instead. The range is
// the one a registrar's question always had: never earlier than an interview
// with no such question, never later than one where it was asked
// (tests/transitions/registrar-neutrality.test.js).
import { displayable } from './eventRecord.js';
import { DEFAULT_PACK, parseSlotRef } from './pack.js';
import { OWNED_SOURCES } from './vocabulary.js';

// How many consecutive words make a quotation out of the middle of a sentence,
// and how many of them must be words of some weight. Three words with two of four
// letters or more: "תמיד זה שמפשל" is one; "אתה לא יודע" out of a longer sentence
// is the language, not anybody's sentence.
export const QUOTE_RUN = 3;
const WEIGHTY_LETTERS = 4;
const WEIGHTY_IN_RUN = 2;

// The record writes the person in the second person ("אתה תמיד זה שמפשל", "אי אפשר
// לסמוך עליך"), the person said "אני" and "עליי", and a quotation comes back as
// either. So each word that only says WHO is one word on both sides of a
// comparison: the three pronouns, and the short words that carry the person as a
// suffix. (A leading ש is already gone by then, so "שלי" arrives here as "לי".)
// "את" is not among them: it is the person only when the person is addressed in
// the feminine (`she`, below), and everywhere else it is the word before an
// object — folded for everyone, "איך לפתור את הבעיה?" read as "אתה הבעיה"
// (router-guard, 22.12.2026).
const SAME_PERSON = new Map([
  ['אני', 'אתה'],
  ['לי', 'לך'], ['בי', 'בך'], ['אותי', 'אותך'], ['ממני', 'ממך'],
  ['עליי', 'עליך'], ['עלי', 'עליך'], ['עלייך', 'עליך'],
  ['אליי', 'אליך'], ['אלי', 'אליך'], ['אלייך', 'אליך'],
  ['עצמי', 'עצמך'], ['לעצמי', 'לעצמך'], ['בעצמי', 'בעצמך'], ['מעצמי', 'מעצמך'],
  ['איתי', 'איתך'], ['אתי', 'איתך'], ['אתך', 'איתך'],
  ['אצלי', 'אצלך'], ['בשבילי', 'בשבילך'], ['כמוני', 'כמוך'], ['מולי', 'מולך'],
  ['בעיניי', 'בעיניך'], ['בעינייך', 'בעיניך'], ['לגביי', 'לגביך'], ['כלפיי', 'כלפיך'],
]);

// The two letters a sentence is most often joined on with — ו and ש — off the front
// of a word that stays a word without them.
const withoutJoin = (w) => {
  let out = w;
  for (let i = 0; i < 2 && out.length > 2 && (out[0] === 'ו' || out[0] === 'ש'); i += 1) out = out.slice(1);
  return out;
};

// Words that carry no weight whatever their length: the person, and the small
// words a sentence is held together with. A run of three needs two words that are
// not these; so "שאין", four letters as written, is still the word "אין".
const LIGHT = new Set([
  'אתה',
  'לא', 'כן', 'זה', 'זאת', 'זו', 'הוא', 'היא', 'הם', 'הן', 'מה', 'מי', 'של', 'על', 'עם', 'אל', 'אם',
  'או', 'כי', 'אז', 'גם', 'רק', 'עוד', 'כבר', 'כמו', 'כל', 'אין', 'יש', 'פה', 'שם', 'כך', 'ככה',
  'אבל', 'אף', 'פעם', 'הכי', 'היה', 'היו',
]);
// …and, for a sentence that counts WHOLE, the words that only say who: "אין לך"
// and "זה שלך" are nobody's sentence, "אתה אפס" is.
const ONLY_WHO = new Set([...SAME_PERSON.values()]);
const saysWho = (t) => ONLY_WHO.has(t.w);
// Words a sentence gains or loses and stays the same sentence: how much, and how
// often. "אתה תמיד זה שמפשל" came back as "אתה זה שמפשל" in a later stage's summary
// and as "שוב אני זה שמפשל" in an opener (two live runs of a fictional person,
// 22.12.2026), and neither is a run of three of its words. A negation is not one of
// these: "אתה שווה" is not "אתה לא שווה". Held as the words are compared, without
// their joining letters ("שוב" arrives as "וב").
const AGAIN = withoutJoin('שוב');
const HOW_MUCH = new Set(
  [
    'תמיד', 'שוב', 'ממש', 'פשוט', 'סתם', 'באמת', 'בכלל', 'לגמרי', 'מאוד', 'מאד', 'קצת', 'די', 'הכי',
    'גם', 'רק', 'אפילו', 'כזה', 'כזו', 'כזאת', 'כנראה', 'אולי', 'בעצם',
  ].map((w) => withoutJoin(w))
);
// …and the words that say how often only as a pair: "אף פעם", "כל פעם", "עוד פעם",
// "שוב פעם", "כל הזמן", and "לעולם" before the negation ("לעולם לא"). Alone each
// is another word — "אף אחד", "עוד ילד", "הזמן שלך", "לעולם הזה", and "שכל", which
// is compared as "כל" (router-guard, 22.12.2026).
const BEFORE_TIMES = new Set(['אף', 'כל', 'עוד', AGAIN]);
const NEVER = withoutJoin('לעולם');
const NOT = 'לא';
// A text's words without its words of measure. One that comes right after the
// negation stays, a pair whole: "לא תמיד מצליח" is not "לא מצליח", "לא רק אבא טוב"
// is the opposite of "לא אבא טוב", and "לא כל פעם" is not "לא".
const unmeasured = (tokens) =>
  tokens.filter((t, i) => {
    const prev = i > 0 ? tokens[i - 1].w : null;
    const before = i > 1 ? tokens[i - 2].w : null;
    const next = i + 1 < tokens.length ? tokens[i + 1].w : null;
    if (t.w === 'פעם') return !BEFORE_TIMES.has(prev) || before === NOT;
    if (t.w === 'הזמן') return prev !== 'כל' || before === NOT;
    if (t.w === 'כל') return !(next === 'פעם' || next === 'הזמן') || prev === NOT;
    if (t.w === 'אף' || t.w === 'עוד') return next !== 'פעם' || prev === NOT;
    if (t.w === NEVER) return next !== NOT || prev === NOT;
    if (!HOW_MUCH.has(t.w)) return true;
    return prev === NOT;
  });
const measured = (tokens) => unmeasured(tokens).length < tokens.length;
// "שלך", "שלי", "של": spelled with a leading ש, and no clause starts there.
const POSSESSIVE = /^ו?של(?:י|ך|ו|ה|נו|כם|כן|הם|הן)?$/;

// A text as the words it is made of: no niqqud, no punctuation, one form of each
// letter sequence. A quotation mark inside a word leaves no gap (ש"אי אפשר" is
// "שאי אפשר"), and the two letters a sentence is most often joined on with — ו and
// ש — are dropped (withoutJoin, above), so "ושאי אפשר לסמוך" and "אי אפשר לסמוך"
// are the same three words. Both sides of a comparison go through here, so what it
// folds together it folds on both.
const writtenWords = (text) =>
  String(text ?? '')
    .normalize('NFC')
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/["'`\u05F3\u05F4\u2018\u2019\u201C\u201D]/g, '')
    .replace(/[\p{P}\p{S}\s]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

export function wordsOf(text) {
  return writtenWords(text).map(withoutJoin);
}

// The same words as they are compared.
//   w        the word, without its joining letters and with one form for the person
//   heavy    a word of weight: four letters or more AS WRITTEN — dropping the
//            joining letters turned "שווה" into "וה", a word of no weight, and the
//            sentence built on it could never match (router-guard, 22.12.2026) —
//            and not one of the small words
//   content  not a small word and not a word that only says who
//   clause   it was joined on with ש: a clause of the sentence may start here.
//            The spelling cannot tell a joined ש from a word that begins with
//            one ("שווה", "שום", "שמונה"), so the mark is only where to look —
//            what makes a tail count is in carriesWordsOf.
// `she`: the person is addressed in the feminine, so "את" is the person too.
function comparable(text, she = false) {
  return writtenWords(text).map((written) => {
    const bare = withoutJoin(written);
    const w = she && bare === 'את' ? 'אתה' : (SAME_PERSON.get(bare) ?? bare);
    const light = LIGHT.has(w);
    return {
      w,
      heavy: !light && written.length >= WEIGHTY_LETTERS,
      content: !light && !ONLY_WHO.has(w),
      clause: written.slice(0, written.length - bare.length).indexOf('ש') >= 0 && !POSSESSIVE.test(written),
    };
  });
}

// The clauses of a sentence, as they were punctuated. The record often holds the
// person's sentence beside others, in one entry ("אתה תמיד זה שמפשל, שוכח לבדוק
// ומתפוצץ"), and what comes back is the one. A point or a colon inside a number
// ends nothing ("8.12", "8:30"); a comma there does, and only shortens a clause.
// Parentheses and single quotation marks end nothing.
const clausesOf = (text) => String(text ?? '').split(/[,;!?\u2026\n\u2013\u2014"\u201C\u201D\u05F4]+|[.:]+(?!\d)|\s-\s/).filter((c) => c.trim());

// Does `text` carry a quotation of any of `sources`? Five ways, each over
// consecutive words in the order they were held:
//   · the whole source, when it holds a word that is not a small word — the
//     commonest shape of the sentence this file exists for is the shortest:
//     "אתה לא שווה", "אתה לא מאורגן", "אתה אפס". A source of two words counts
//     only when one of them says who: "אתה אפס" is somebody's sentence, "לא
//     בסדר" and "לא שווה" are the language ("מה היה לא בסדר במה שהיא אמרה?");
//   · a clause of it, from a word joined on with ש to its end, on the same terms
//     and only when the clause says who — the record often holds the sentence
//     as "זה אומר שאתה לא שווה", and what comes back is the clause. Without the
//     who, the tail of any sentence that ends in a word spelled with ש was a
//     source of its own: "שום דבר", "שוב ושוב", "שמונה שנים" flagged every
//     question that carried them (router-guard, 22.12.2026);
//   · the whole source again, whatever words of measure it gained or lost on the
//     way (HOW_MUCH): "אתה ממש לא שווה" is "אתה לא שווה", "אתה פשוט אפס" is "אתה
//     אפס";
//   · in the record's entries only, a clause that held a word of measure and says
//     who — between its punctuation marks, or from a word joined on with ש to the
//     clause's end — of three words or more without those words. Only a clause
//     that held one: without it this is any three words about the person that
//     the entry punctuated ("זה קשה לך", "אין לך כוח", "אתה לא יודע"), which is the
//     language (router-guard, 22.12.2026). A note is never read by its clauses:
//     it counts whole (below);
//   · any run of `run` words, two of them words of weight.
// A single word is never a quotation. What this does not catch is listed in
// CLAUDE.md, beside the rule.
//
// A source is a text, or `{ text, whole: true }` for one that counts only when it
// comes back whole (or as a clause of it): the interviewer's own notes, which sit
// beside ordinary facts of the story — see barredWords.
const textOf = (source) => (typeof source === 'string' ? source : source && typeof source === 'object' && typeof source.text === 'string' ? source.text : '');
const wholeOnly = (source) => Boolean(source && typeof source === 'object' && source.whole === true);

export function carriesWordsOf(text, sources, { run = QUOTE_RUN, she = false } = {}) {
  const said = comparable(text, she);
  if (said.length < 2) return false;
  const inOrder = (tokens) => {
    const joined = ` ${tokens.map((t) => t.w).join(' ')} `;
    return (piece) => joined.includes(` ${piece.map((t) => t.w).join(' ')} `);
  };
  const there = inOrder(said);
  const whole = (piece, at = there) =>
    piece.length >= 2 && piece.some((t) => t.content) && (piece.length > 2 || piece.some(saysWho)) && at(piece);
  // The same text without the words that say how much or how often.
  const thereUnmeasured = inOrder(unmeasured(said));
  for (const source of Array.isArray(sources) ? sources : []) {
    const words = comparable(textOf(source), she);
    if (words.length < 2) continue;
    if (whole(words)) return true;
    for (let i = 1; i < words.length; i += 1) {
      if (!words[i].clause) continue;
      const tail = words.slice(i);
      if (tail.some(saysWho) && whole(tail)) return true;
    }
    if (whole(unmeasured(words), thereUnmeasured)) return true;
    if (wholeOnly(source)) continue;
    for (const clause of clausesOf(textOf(source))) {
      const tokens = comparable(clause, she);
      for (let i = 0; i < tokens.length; i += 1) {
        if (i > 0 && !tokens[i].clause) continue;
        const held = tokens.slice(i);
        if (!measured(held)) continue;
        const piece = unmeasured(held);
        if (piece.length > 2 && piece.some(saysWho) && whole(piece, thereUnmeasured)) return true;
      }
    }
    for (let i = 0; i + run <= words.length; i += 1) {
      const piece = words.slice(i, i + run);
      if (piece.filter((t) => t.heavy).length >= WEIGHTY_IN_RUN && there(piece)) return true;
    }
  }
  return false;
}

const STORES = ['beats', 'stances', 'emotions'];

// What is held, in words, under the pack's barred slots — in the registrar's
// record, and in the interviewer's own notes of what was said (state.findings:
// "בניסוח תמציתי במילות המשתמש", evaluator.md). Two traces of the same sentence:
// on a whole live interview (22.12.2026) a registrar on a smaller model filed the
// person's own sentence about himself under the stage's open slot, and the record
// alone held nothing to guard.
//   exceptStage  leave out the entries of slots that belong to this stage: in a
//                barred slot's own stage, what is done with it is that stage's
//                instructions (the guidelines' `@on-record`).
//   ownedOnly    only what is the person's own: what the interviewer itself
//                offered is the interviewer's to say again. In the record that is
//                a beat, or a reading or feeling the person stated or attributed
//                (vocabulary.js, OWNED_SOURCES). A note carries no source, so it
//                counts only when it repeats words the person said —
//   said         — the person's own messages. Without them no note counts as the
//                person's. Each sentence of a note is asked on its own: the
//                interviewer writes the sentence down inside a description
//                ("אמר על עצמו: "אני לא שווה""), and asked of the note as a
//                whole, the short sentence inside it was never the person's —
//                while the lead-in ("המסקנה שלך") and the interviewer's own
//                next sentence were held with it (router-guard, 22.12.2026).
//   she          the person is addressed in the feminine (see `comparable`).
//
// What comes back: the record's entries as texts, and each sentence of a note as
// `{ text, whole: true }`. A note is matched WHOLE, never by a run of its words:
// the interviewer's notes of the pattern it offered sit among plain facts of the
// story ("שכחת לבדוק את אישור ההזמנה"), and matched by runs they flagged the
// summary of a later stage for saying what that stage is about — the first whole
// live interview with the notes read, 22.12.2026. The sentence the notes are read
// for is short, and comes back whole.
// A note's sentences — and, each on its own, what it holds between quotation
// marks: the interviewer often writes the sentence down as a quotation inside a
// description of its own ("אמר על עצמו: "אני לא שווה""), and what comes back is
// the quotation.
const QUOTED = /["\u201C\u201D\u05F4]([^"\u201C\u201D\u05F4]+)["\u201C\u201D\u05F4]/g;
const sentencesOf = (text) => {
  const whole = String(text);
  const out = [];
  QUOTED.lastIndex = 0;
  for (let m = QUOTED.exec(whole); m; m = QUOTED.exec(whole)) out.push(m[1]);
  // A point or a colon inside a number ("8:30", "8.12") ends no sentence.
  out.push(...whole.split(/[!?\u2026\n]+|[.:]+(?!\d)/));
  // …and a piece that is itself the quotation ('"אני לא שווה"' after a colon) is
  // the sentence without its marks, held once.
  return out.map((t) => t.trim().replace(/^["\u201C\u201D\u05F4]+|["\u201C\u201D\u05F4]+$/g, '').trim()).filter(Boolean);
};

export function barredWords(state, pack = DEFAULT_PACK, { exceptStage = null, ownedOnly = false, said = null, she = false } = {}) {
  const record = state?.eventRecord ?? {};
  const out = [];
  const held = new Set();
  const keep = (text) => {
    const t = typeof text === 'string' ? text.trim() : '';
    if (t && wordsOf(t).length >= 2 && !held.has(t)) {
      held.add(t);
      out.push(t);
    }
  };
  const keepNote = (text, isThePersons) => {
    for (const t of sentencesOf(text)) {
      if (wordsOf(t).length < 2 || held.has(t)) continue;
      if (isThePersons && !isThePersons(t)) continue;
      held.add(t);
      out.push({ text: t, whole: true });
    }
  };
  for (const store of STORES) {
    for (const e of Object.values(record[store] ?? {})) {
      if (!e || displayable(e, pack)) continue;
      const ref = parseSlotRef(pack, e.slot ?? '');
      if (!ref) continue;
      if (exceptStage != null && ref.stage === exceptStage) continue;
      if (ownedOnly && store !== 'beats' && !OWNED_SOURCES.has(e.source)) continue;
      keep(typeof e.text === 'string' && e.text.trim() ? e.text : e.name);
    }
  }
  const personSaid = (Array.isArray(said) ? said : said == null ? [] : [said]).filter((m) => typeof m === 'string').join('\n');
  for (const [stageKey, slots] of Object.entries(state?.findings ?? {})) {
    for (const [slot, items] of Object.entries(slots && typeof slots === 'object' ? slots : {})) {
      const ref = parseSlotRef(pack, `${stageKey}.${slot}`);
      if (!ref || displayable({ slot: `${stageKey}.${slot}` }, pack)) continue;
      if (exceptStage != null && ref.stage === exceptStage) continue;
      for (const item of Array.isArray(items) ? items : []) {
        if (typeof item !== 'string') continue;
        keepNote(item, ownedOnly ? (t) => carriesWordsOf(personSaid, [t], { she }) : null);
      }
    }
  }
  return out;
}
