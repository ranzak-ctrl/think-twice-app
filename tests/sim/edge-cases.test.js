// The edge cases of the person, and of the registrar taking the wheel (Ran,
// 8.12.2026: "מרואיין ששואל שאלות, מרואיין שמתקן את עצמו, מרואיין שאומר משהו מחוץ
// לקונטקסט, מרואיין מעיר למראיין על התפקוד שלו, מרואיין שחוזר על אותו פרט מידע
// פעמיים. ראיון עם פער מידע באמצע הראיון. כל מצבי הקצה בהם הרשם צריך להתערב
// ולהשלים … וצריך לוודא שאחר כך הראיון חוזר למסלול").
//
// Each case is one interview on the four-stage pack with a scripted model (the
// person's words and the model's replies are the script; the engine is the thing
// under test), run the way the shell runs it. What is asserted is the CODE's part:
// what the Router does with the turn, what the registrar's intervention changes in
// the state and in the drawing, what the interviewer is handed next — and that the
// interview is back on its track afterwards. The model's side of each case (does
// Haiku actually report the flag, raise the clarification, settle it) is the live
// personas' question (live-personas.test.js), not this file's.

import { describe, it, expect } from 'vitest';
import { simulate, scriptedComplete, routerView, beatsInOrder, systemText } from './harness.js';
import { four } from '../helpers/four-stage.js';
import { REGISTRAR_ASK_MAX_STREAK } from '../../src/core/session.js';

// The pack as shipped draws the map from the registrar's record (both Think Twice
// interviews do, since 24.10.2026); the four-stage pack defaults to the
// interviewer's cubes, so the cases about the drawing switch it over.
const drawn = { ...four, map: { ...four.map, source: 'record' } };
// A soft threshold two slots can meet with one of them at 2 — so that saturation,
// not full coverage, is what closes the stage.
const lax = { ...four, routing: { ...four.routing, softThreshold: 0.5 } };

const say = (message, evaluation = {}) => ({ message, evaluation });
const turnsOf = (seen) => seen.filter((q) => (q.mode ?? 'turn') === 'turn');
const registrarCalls = (seen) => seen.filter((q) => q.mode === 'registrar');

// The two beats of a small story, as the registrar records them.
const SHOUT = { id: 'shout', slot: 'stage1.event', actor: 'הבת', toward: 'self', text: 'היא צעקה עליי', label: 'הצעקה', camera: true };
const SIT = { id: 'sit', slot: 'stage1.event', actor: 'self', toward: 'הבת', text: 'אמרתי לה לשבת בשקט', label: 'תשב בשקט', phase: 'during', camera: true };
const ORDER = { id: 'shout_when', question: 'מתי היא צעקה — לפני שאמרת לה לשבת בשקט, או אחרי?', about: 'order' };

describe('השואל — the person answers a question with a question', () => {
  it('the interviewer answers with one question of its own; the turn counts, the stage waits, and the story goes on where it stopped', async () => {
    const { complete } = scriptedComplete({
      interviewer: [
        say('ומה קרה?', { slots: { event: 1, when: 2 }, asks: 'stage1.event' }),
        say('כדי שנבין את הסדר. מה קרה אתמול?', { slots: {}, new_info: false, asks: 'stage1.event' }),
        say('ומה אמרת לה?', { slots: { event: 2 }, asks: 'stage1.event' }),
      ],
    });
    const run = await simulate({ complete, person: ['קרה משהו עם הבת שלי אתמול', 'למה אתה שואל את זה בכלל?', 'בסדר. היא צעקה עליי בארוחת הערב'] });
    const [t1, t2, t3] = run.trace;
    expect(t1.stage).toBe(1);
    // The question back: a regular turn. No stage moves on it, nothing is lost,
    // and — by the protocol — it is a turn that brought the stage nothing new.
    expect(t2).toMatchObject({ stage: 1, decision: 'stay', lost: false, saturation: 1, questions: 2 });
    expect(t2.reply).toBe('כדי שנבין את הסדר. מה קרה אתמול?');
    // The answer that follows resets the count and closes the stage on coverage.
    expect(t3).toMatchObject({ stageBefore: 1, stage: 2, decision: 'requestConfirmation' });
    expect(t3.log.at(-2)).toMatchObject({ decision: 'requestConfirmation', reason: 'full_coverage', stage: 1 });
    // The model read the question back as the person's words, in order.
    expect(t3.modelRead.map((m) => m.content)).toContain('למה אתה שואל את זה בכלל?');
  });
});

describe('המתקן — the person corrects something already said', () => {
  it('the registrar moves the beat in time under its id: no duplicate, the drawing reorders, the interviewer reads the corrected story', async () => {
    const { complete } = scriptedComplete({
      registrar: [
        { beats: [{ ...SHOUT, phase: 'before' }, SIT] }, // as first told: she shouted, then I said sit
        { beats: [{ id: 'shout', phase: 'after' }] }, // the correction: a delta on the same id
        {},
      ],
      interviewer: [
        say('ומתי זה היה?', { slots: { event: 2 }, asks: 'stage1.when' }),
        say('הבנתי — קודם אמרת לה לשבת, ואז היא צעקה. ומתי זה היה?', { slots: { event: 2 }, new_info: false, asks: 'stage1.when' }),
        say('ומה חשבת באותו רגע?', { slots: { when: 2 } }),
      ],
    });
    const seenOrders = [];
    // Watch the drawing after every turn.
    const run = await simulate({
      pack: drawn,
      complete: async (req) => {
        const r = await complete(req);
        return r;
      },
      person: ['היא צעקה עליי, ואמרתי לה לשבת בשקט', 'רגע, לא — אמרתי לה לשבת בשקט, ורק אז היא צעקה', 'אתמול בערב'],
    });
    // Re-walk the trace through the engine's map to see the order per turn.
    const e = run.engine;
    const beats = run.state.eventRecord.beats;
    expect(Object.keys(beats)).toEqual(['shout', 'sit']); // two beats, not three
    expect(beats.shout).toMatchObject({ text: 'היא צעקה עליי', actor: 'הבת', toward: 'self', phase: 'after' });
    expect(beatsInOrder(e, run.state)).toEqual(['beat:sit', 'beat:shout']);
    seenOrders.push(beatsInOrder(e, run.state));

    const [t1, t2, t3] = run.trace;
    // The correction is an ordinary turn for the Router: the stage waits, nothing
    // re-opens, and the next answer closes it on coverage.
    expect(t2).toMatchObject({ stage: 1, decision: 'stay', saturation: 1 });
    expect(t3).toMatchObject({ stage: 2, decision: 'requestConfirmation' });
    // The interviewer's third prompt carries the story in its corrected order —
    // "sit" under what happened during, "shout" under after.
    const third = systemText(turnsOf(run.seen)[2]);
    expect(third.indexOf('אמרתי לה לשבת בשקט')).toBeGreaterThan(-1);
    expect(third.indexOf('אמרתי לה לשבת בשקט')).toBeLessThan(third.indexOf('היא צעקה עליי'));
  });

  it('the drawing before the correction had the beats the other way round', async () => {
    const { complete } = scriptedComplete({
      registrar: [{ beats: [{ ...SHOUT, phase: 'before' }, SIT] }],
      interviewer: [say('ומתי זה היה?', { slots: { event: 2 } })],
    });
    const run = await simulate({ pack: drawn, complete, person: ['היא צעקה עליי, ואמרתי לה לשבת בשקט'] });
    expect(beatsInOrder(run.engine, run.state)).toEqual(['beat:shout', 'beat:sit']);
  });

  it('OPEN — a fact contradicted after its stage closed does not re-open the stage: the Router has no path for it (Ran, 24.10.2026: "מידע סותר פותח את השלב מחדש")', async () => {
    const { complete } = scriptedComplete({
      interviewer: [
        say('ומה הרגשת?', { slots: { event: 2, when: 2 } }), // closes stage 1
        say('ומה עוד עלה?', { slots: { reading: 1 } }),
        // The person moves the event by a week; the model lowers the closed stage's
        // slot and flags a contradiction.
        say('לפני שבוע — ומה זה אמר לך?', { slots: { 'stage1.when': 0, reading: 1 }, flag_contradiction: true, new_info: false }),
      ],
    });
    const run = await simulate({ complete, person: ['היא צעקה עליי אתמול בערב', 'שאני לא מצליח', 'בעצם זה לא היה אתמול, זה היה לפני שבוע'] });
    const [, , t3] = run.trace;
    // What the code does today, pinned so that a change here is a decision and
    // not an accident: the flag is recorded, the closed slot cannot be lowered
    // from another stage (session.js: cross-stage reports pre-seed to 1 at most),
    // and the Router's REOPEN exists only for the decision stage's merge and for
    // an empty basket (router.js). The interview stays in stage 2.
    expect(t3.signals.contradiction).toBe(true);
    expect(run.state.coverage.stage1.when).toBe(2);
    expect(t3).toMatchObject({ stage: 2, decision: 'stay' });
    expect(t3.log.some((d) => d.decision === 'reopen')).toBe(false);
  });
});

describe('הנודד — the person says something out of context', () => {
  it('flight: the Router closes the aperture and keeps the thread; the next answer opens it again and the stage closes on coverage', async () => {
    const { complete } = scriptedComplete({
      interviewer: [
        say('מה קרה?', { slots: { when: 2 }, asks: 'stage1.event' }),
        say('נחזור לזה. מה קרה אתמול?', { slots: {}, new_info: false, flag_flight: true, drifted_topic: 'המשחק', question_aperture: 'closed', asks: 'stage1.event' }),
        say('ומה אמרת לה?', { slots: { event: 2 }, question_aperture: 'open' }),
      ],
    });
    const run = await simulate({ complete, person: ['קרה משהו אתמול', 'אגב, ראית את המשחק אתמול? איזה משחק זה היה', 'כן, סליחה. היא צעקה עליי'] });
    const [, t2, t3] = run.trace;
    expect(t2).toMatchObject({ stage: 1, decision: 'stay', resistance: 'flight', aperture: 'closed', threads: ['המשחק'] });
    expect(t2.signals.flight).toBe(true);
    // The interviewer's next prompt names the resistance and the saved thread.
    const third = systemText(turnsOf(run.seen)[2]);
    expect(third).toContain('resistance: flight');
    expect(third).toContain('המשחק');
    // Back on track: the flag clears, the aperture opens, the thread is kept, the
    // stage closes.
    expect(t3).toMatchObject({ stage: 2, resistance: null, aperture: 'open', threads: ['המשחק'] });
  });

  it('the interviewer strays instead: the deviation is noted, corrected on the next prompt, and gone once it asks in its stage', async () => {
    const { complete } = scriptedComplete({
      interviewer: [
        say('ומה חשבת על זה?', { slots: { event: 1 }, asks: 'stage2.reading' }), // a stage-2 question in stage 1
        say('ומתי זה היה?', { slots: {}, new_info: false, asks: 'stage1.when' }),
        say('ומה אז?', { slots: { event: 2, when: 2 } }),
      ],
    });
    const run = await simulate({ complete, person: ['קרה משהו', 'לא יודע מה חשבתי', 'אתמול, בערב'] });
    const [t1, t2, t3] = run.trace;
    expect(t1.offStage).toEqual({ asked: 'stage2.reading', stage: 'stage1' });
    expect(t1.correction).toBe(false); // the first prompt had nothing to correct
    expect(t2.correction).toBe(true); // the second carries "תיקון מסלול"
    expect(t2.offStage).toBeNull();
    expect(t3.correction).toBe(false);
    expect(t3.stage).toBe(2);
  });
});

describe('המבקר — the person criticizes the interviewer', () => {
  it('cynicism is a signal, not a transition: the flag is recorded, the aperture stays the model’s, the next answer continues the stage', async () => {
    const { complete } = scriptedComplete({
      interviewer: [
        say('מה קרה?', { slots: { when: 2 } }),
        say('אני איתך. מה קרה אתמול?', { slots: {}, new_info: false, flag_cynicism: true }),
        say('ומה אמרת?', { slots: { event: 2 } }),
      ],
    });
    const run = await simulate({ complete, person: ['קרה משהו אתמול', 'השאלות שלך לא עוזרות לי בכלל, זה מרגיש כמו שאלון', 'טוב. היא צעקה עליי'] });
    const [, t2, t3] = run.trace;
    expect(t2).toMatchObject({ stage: 1, decision: 'stay', resistance: 'cynicism', aperture: 'open', saturation: 1 });
    expect(systemText(turnsOf(run.seen)[2])).toContain('resistance: cynicism');
    expect(t3).toMatchObject({ stage: 2, resistance: null });
  });
});

describe('החוזר — the person repeats the same information', () => {
  const interviewer = [
    say('מתי בדיוק?', { slots: { event: 2, when: 1 } }),
    say('ומתי בדיוק זה היה?', { slots: { event: 2, when: 1 }, new_info: false }),
    say('באיזו שעה?', { slots: { event: 2, when: 1 }, new_info: false }),
    say('ומה חשבת?', { slots: { when: 2 } }),
  ];
  const person = ['היא צעקה עליי אתמול', 'כמו שאמרתי, היא צעקה עליי', 'שוב — היא צעקה עליי, אתמול', 'אתמול בערב, אחרי האוכל'];

  it('two repeats exhaust the stage; with a threshold the coverage does not meet, the stage still waits for the missing detail', async () => {
    const run = await simulate({ complete: scriptedComplete({ interviewer }).complete, person });
    expect(run.trace.map((t) => t.saturation)).toEqual([0, 1, 2, 0]);
    expect(run.trace.map((t) => t.stage)).toEqual([1, 1, 1, 2]);
    expect(run.trace[3].log.at(-2)).toMatchObject({ reason: 'full_coverage', stage: 1 });
  });

  it('with a threshold the coverage meets, the second repeat closes the stage as exhausted and the interview moves on', async () => {
    const run = await simulate({ pack: lax, complete: scriptedComplete({ interviewer }).complete, person });
    expect(run.trace.map((t) => t.stage)).toEqual([1, 1, 2, 2]);
    expect(run.trace[2].log.at(-2)).toMatchObject({ decision: 'requestConfirmation', reason: 'exhausted', stage: 1 });
    // The fourth answer lands in stage 2 and is scored there: a bare `when` is read
    // against the current stage, which has no such slot, so it is ignored — a turn
    // with nothing new for stage 2 (saturation 1 there), and stage 1 stays where
    // the Router left it.
    expect(run.trace.map((t) => t.saturation)).toEqual([0, 1, 0, 1]);
    expect(run.state.coverage.stage1).toEqual({ event: 2, when: 1 });
  });
});

describe('הפער — a gap in the story, and the registrar takes the wheel', () => {
  it('the registrar raises the question, the interviewer asks it as its own, the registrar settles it from the answer and fixes the order; then the interviewer’s own question, and the stage closes on coverage', async () => {
    const { complete } = scriptedComplete({
      registrar: [
        { beats: [SHOUT, SIT], clarifications: [ORDER] }, // the shout could not be placed
        { beats: [{ id: 'shout', phase: 'after' }], clarifications: [{ id: 'shout_when', settled: true }] },
        {},
      ],
      interviewer: [
        say('מתי היא צעקה — לפני שאמרת לה לשבת, או אחרי?', { slots: { event: 2, when: 1 }, asks: 'stage2.reading' }),
        say('ובאיזו שעה זה היה?', { slots: {}, new_info: false, asks: 'stage1.when' }),
        say('ומה זה אמר לך?', { slots: { when: 2 } }),
      ],
    });
    const run = await simulate({
      pack: drawn,
      complete,
      person: ['היא צעקה עליי ואמרתי לה לשבת בשקט, בארוחת הערב אתמול', 'קודם אמרתי לה לשבת, ואז היא צעקה', 'בשבע בערב'],
    });
    const [t1, t2, t3] = run.trace;

    // Turn 1: the registrar's question is this turn's question.
    expect(t1).toMatchObject({ directive: true, asked: 'shout_when', streak: 1, open: ['shout_when'], stage: 1, decision: 'stay' });
    expect(systemText(turnsOf(run.seen)[0])).toContain(ORDER.question);
    // A question outside the stage is not a deviation on a commanded turn.
    expect(t1.offStage).toBeNull();
    expect(t1.correction).toBe(false);

    // Turn 2: the answer settles it. No open question, so the interviewer's own
    // turn — and the registrar's own prompt listed the open question while it was.
    expect(t2).toMatchObject({ directive: false, asked: null, streak: 0, open: [], stage: 1, decision: 'stay' });
    expect(run.state.clarifications.shout_when).toMatchObject({ settled: true, askedTurn: 1, about: 'order' });
    expect(systemText(registrarCalls(run.seen)[1])).toMatch(/\nclarifications: .*מתי היא צעקה/);
    // Once settled it leaves the open list and is shown as settled (16.12.2026), so
    // the registrar sees the hole is closed instead of raising its twin.
    expect(systemText(registrarCalls(run.seen)[2])).not.toMatch(/\nclarifications: /);
    expect(systemText(registrarCalls(run.seen)[2])).toMatch(/\nsettled_clarifications: .*מתי היא צעקה/);
    // The story is now in the order it happened, not the order it was told.
    expect(beatsInOrder(run.engine, run.state)).toEqual(['beat:sit', 'beat:shout']);
    expect(Object.keys(run.state.eventRecord.beats)).toHaveLength(2);
    // The interviewer's third prompt reads it that way.
    const third = systemText(turnsOf(run.seen)[2]);
    expect(third.indexOf('אמרתי לה לשבת בשקט')).toBeLessThan(third.indexOf('היא צעקה עליי'));
    expect(third).not.toContain('שאלת הרשם');

    // Turn 3: back on track — the stage closes on coverage.
    expect(t3).toMatchObject({ stage: 2, decision: 'requestConfirmation', directive: false });
    expect(t3.log.at(-2)).toMatchObject({ reason: 'full_coverage', stage: 1 });
  });

  it('a commanded turn that brought the stage nothing new is not counted toward saturation; the question still counts for the load guard', async () => {
    const { complete } = scriptedComplete({
      // The registrar reads each turn before the interviewer answers it: raised on
      // the second reading, the question is turn 2's.
      registrar: [{}, { clarifications: [ORDER] }, {}],
      interviewer: [
        say('מתי בדיוק?', { slots: { event: 2, when: 1 } }),
        say(ORDER.question, { slots: {}, new_info: false }), // commanded — nothing new for the stage
        say('ובאיזו שעה?', { slots: {}, new_info: false }), // the interviewer's own — counts
      ],
    });
    const run = await simulate({ complete, person: ['היא צעקה עליי אתמול', 'קודם אמרתי לה לשבת', 'לא זוכר'] });
    expect(run.trace.map((t) => t.asked)).toEqual([null, 'shout_when', null]);
    expect(run.trace.map((t) => t.saturation)).toEqual([0, 0, 1]);
    expect(run.trace.map((t) => t.questions)).toEqual([1, 2, 3]);
  });

  it('when the summary replaces the commanded question, it goes back to the queue and is asked on the next turn, in the next stage', async () => {
    const { complete } = scriptedComplete({
      registrar: [{ beats: [SHOUT, SIT], clarifications: [ORDER] }, {}],
      interviewer: [
        say(ORDER.question, { slots: { event: 2, when: 2 } }), // closes stage 1 on this very turn
        say(ORDER.question, { slots: {} }),
      ],
    });
    const run = await simulate({ pack: drawn, complete, person: ['היא צעקה עליי ואמרתי לה לשבת, אתמול בערב', 'קודם אמרתי לה לשבת'] });
    const [t1, t2] = run.trace;
    // The person saw a summary and an opener, not the registrar's question.
    expect(t1).toMatchObject({ stage: 2, decision: 'requestConfirmation', asked: null, streak: 0, open: ['shout_when'] });
    expect(t1.reply).not.toBe(ORDER.question);
    // Asked on the next turn — stage 2 is neither the deciding nor a closing stage.
    expect(t2).toMatchObject({ stage: 2, asked: 'shout_when', streak: 1, directive: true });
    expect(run.state.clarifications.shout_when.askedTurn).toBe(2);
  });

  it('every kind of question the registrar may raise is asked once, REGISTRAR_ASK_MAX_STREAK in a row at most, and the interview keeps its own turns', async () => {
    const kinds = ['order', 'actor', 'promised', 'done', 'said', 'other'];
    const six = kinds.map((about, i) => ({ id: `c${i + 1}`, question: `שאלת רשם ${i + 1}?`, about }));
    const { complete } = scriptedComplete({
      registrar: [{ clarifications: six }, {}], // raised at once, never settled
      interviewer: [say('ו…?', { slots: { event: 1 }, new_info: false })],
    });
    const person = Array.from({ length: 8 }, (_, i) => `לא יודע ${i + 1}`);
    const run = await simulate({ complete, person });

    // Four in a row (Ran, 16.12.2026), one of the interviewer's own, the last two,
    // and then the interviewer's own again: nothing is left to ask.
    expect(run.trace.map((t) => t.asked)).toEqual(['c1', 'c2', 'c3', 'c4', null, 'c5', 'c6', null]);
    expect(run.trace.map((t) => t.streak)).toEqual([1, 2, 3, 4, 0, 1, 2, 0]);
    expect(run.trace.map((t) => t.directive)).toEqual([true, true, true, true, false, true, true, false]);
    expect(Math.max(...run.trace.map((t) => t.streak))).toBe(REGISTRAR_ASK_MAX_STREAK);
    // Saturation moves only on the interviewer's own turns (turns 5 and 8); the
    // question count moves on every turn.
    expect(run.trace.map((t) => t.saturation)).toEqual([0, 0, 0, 0, 1, 1, 1, 2]);
    expect(run.trace.at(-1).questions).toBe(8);
    expect(run.trace.every((t) => t.stage === 1)).toBe(true); // `when` is still missing
    // Each question reached the interviewer's prompt exactly once, and keeps its kind.
    const prompts = turnsOf(run.seen).map(systemText);
    for (const c of six) {
      expect(prompts.filter((p) => p.includes(c.question))).toHaveLength(1);
      expect(run.state.clarifications[c.id]).toMatchObject({ about: c.about, settled: false });
      expect(run.state.clarifications[c.id].askedTurn).not.toBeNull();
    }
  });

  it('a question raised in the stage that decides waits: the board is shown, nothing is asked in the registrar’s name', async () => {
    const { complete } = scriptedComplete({
      registrar: [{ clarifications: [ORDER] }],
      interviewer: [say('מה המטרה שלך כאן?', { slots: { goal: 1 } })],
      board: [{ message: 'הנה האפשרויות שאספנו. במה אתה בוחר?', rows: [] }],
    });
    const seed = (e) => {
      const s = e.createState();
      return {
        ...s,
        meta: { ...s.meta, currentStage: 4 },
        coverage: {
          ...s.coverage,
          stage1: { event: 2, when: 2 },
          stage2: { people: 2, reading: 2, hidden_hurt: 2 },
          stage3: { options: 2 },
        },
        basket: [{ text: 'לדבר איתה בשקט' }],
      };
    };
    const { createEngine } = await import('../../src/core/engine.js');
    const { fourTexts } = await import('./harness.js');
    const state = seed(createEngine({ pack: four, prompts: fourTexts, complete }));
    const run = await simulate({ complete, person: ['שהיא תקשיב לי'], state });
    const [t1] = run.trace;
    expect(t1).toMatchObject({ stage: 4, decision: 'showBoard', directive: false, asked: null, open: ['shout_when'] });
    expect(run.state.clarifications.shout_when.askedTurn).toBeNull();
    expect(t1.reply).toBe('הנה האפשרויות שאספנו. במה אתה בוחר?');
  });
});

describe('after every case, the Router’s view is only what the scored turns made it', () => {
  it('a control run with none of the person’s detours reaches the same place as the run with them', async () => {
    const closing = [say('ומתי?', { slots: { event: 2 } }), say('ומה חשבת?', { slots: { when: 2 } })];
    const control = await simulate({ complete: scriptedComplete({ interviewer: closing }).complete, person: ['היא צעקה עליי', 'אתמול בערב'] });
    const detours = await simulate({
      complete: scriptedComplete({
        interviewer: [
          closing[0],
          say('כדי להבין. ומתי?', { slots: {}, new_info: false }), // a question back
          say('נחזור. ומתי?', { slots: {}, new_info: false, flag_flight: true, drifted_topic: 'המשחק', question_aperture: 'closed' }),
          say('ומה חשבת?', { slots: { when: 2 }, question_aperture: 'open' }),
        ],
      }).complete,
      person: ['היא צעקה עליי', 'למה זה חשוב?', 'ראית את המשחק?', 'אתמול בערב'],
    });
    const view = (s) => ({ ...routerView(s), questions: undefined, saturation: undefined });
    expect(view(detours.state)).toEqual(view(control.state));
    expect(detours.state.meta.currentStage).toBe(2);
    // What the detours left behind is the thread — information, not routing.
    expect(detours.state.meta.savedThreads).toEqual([{ topic: 'המשחק', stage: 1 }]);
  });
});
