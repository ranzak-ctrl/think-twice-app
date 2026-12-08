// The interview comes back on track after it "crashes" (Ran, 8.12.2026: "צריך
// להיות מנגנון שמחזיר את הראיון למסלול גם אחרי שהוא 'קורס' מסיבה כל שהיא"; Ran,
// 24.10.2026: "ראיון תמיד אפשר לתקן ולהחזיר למסלול").
//
// Every place a call can fail, simulated against a control run in which it did
// not, so that "back on track" is a comparison and not an impression:
//   · the interviewer's call, on the very turn that closes a stage — every kind
//     of outage, then the same words sent again;
//   · the summary, the opener;
//   · the registrar, for several turns in a row, then its catch-up;
//   · the locked door (401);
//   · the three rungs under the interviewer's reply: repaired, salvaged, lost.
// The four-stage pack with a scripted model, the way the shell runs it.

import { describe, it, expect } from 'vitest';
import { simulate, scriptedComplete, routerView, OUTAGE, fourTexts } from './harness.js';
import { four } from '../helpers/four-stage.js';
import { signpostForStage } from '../../src/content/signposting.js';

const say = (message, evaluation = {}) => ({ message, evaluation });
const registrarCalls = (seen) => seen.filter((q) => q.mode === 'registrar');
const spoken = (history) => history.filter((m) => m.role !== 'notice');
const beatsOf = (s) => Object.values(s.eventRecord?.beats ?? {}).map((b) => [b.id, b.text, b.phase, b.seq]);

const B = (id, text, phase = 'during') => ({ id, slot: 'stage1.event', actor: 'self', text, label: text, phase, camera: true });
const SIT = B('sit', 'אמרתי לה לשבת בשקט');
const SHOUT = { ...B('shout', 'היא צעקה עליי', 'after'), actor: 'הבת', toward: 'self' };

// A two-turn story that closes the first stage on its second turn.
const CLOSING = [say('ומתי?', { slots: { event: 2 } }), say('ומה חשבת באותו רגע?', { slots: { when: 2 } })];
const OPENER = [{ message: 'נעבור למה שזה אמר לך. מה עבר לך בראש?' }];
const WORDS = ['היא צעקה עליי ואמרתי לה לשבת', 'אתמול בערב'];

async function control() {
  return simulate({ complete: scriptedComplete({ interviewer: CLOSING, registrar: [{ beats: [SIT] }, { beats: [SHOUT] }], opener: OPENER }).complete, person: WORDS });
}

describe('the interviewer’s call is lost on the turn that closes a stage', () => {
  for (const kind of ['network', 'http', 'refusal', 'truncated', 'parse']) {
    it(`${kind}: the person sees a notice, nothing moves, and the same words sent again bring the run level with the control`, async () => {
      const base = await control();
      const run = await simulate({
        complete: scriptedComplete({ interviewer: [CLOSING[0], { fail: kind }, CLOSING[1]], registrar: [{ beats: [SIT] }, { beats: [SHOUT] }], opener: OPENER }).complete,
        person: [...WORDS, 'נסה שוב'],
      });
      const [t1, lost, retry] = run.trace;
      expect(lost).toMatchObject({ lost: true, decision: null, stage: 1, failure: OUTAGE[kind].failure.kind });
      expect(lost.reply).toBe(OUTAGE[kind].message);
      // Nothing the Router reads moved on the lost turn.
      expect([lost.questions, lost.saturation, lost.signals, lost.aperture]).toEqual([t1.questions, t1.saturation, t1.signals, t1.aperture]);
      // The retry is the closing turn.
      expect(retry).toMatchObject({ retry: true, lost: false, stageBefore: 1, stage: 2, decision: 'requestConfirmation' });
      expect(retry.reply).toBe(base.trace[1].reply);
      // Level with the control: the Router's view, the record, the transcript, what
      // the model read on that turn, and how many times the registrar was called.
      expect(routerView(run.state)).toEqual(routerView(base.state));
      expect(beatsOf(run.state)).toEqual(beatsOf(base.state));
      expect(spoken(run.history)).toEqual(base.history);
      expect(retry.modelRead).toEqual(base.trace[1].modelRead);
      expect(registrarCalls(run.seen)).toHaveLength(registrarCalls(base.seen).length);
      expect(retry.registrar.held).toBe(true);
      expect(run.state.meta.lostTurn).toBeNull();
    });
  }

  it('two outages in a row, then the retry: still level with the control', async () => {
    const base = await control();
    const run = await simulate({
      complete: scriptedComplete({ interviewer: [CLOSING[0], { fail: 'http' }, { fail: 'network' }, CLOSING[1]], registrar: [{ beats: [SIT] }, { beats: [SHOUT] }], opener: OPENER }).complete,
      person: [...WORDS, 'נסה שוב', 'נסה שוב'],
    });
    expect(run.trace.map((t) => t.lost)).toEqual([false, true, true, false]);
    expect(run.trace.map((t) => t.stage)).toEqual([1, 1, 1, 2]);
    expect(routerView(run.state)).toEqual(routerView(base.state));
    expect(beatsOf(run.state)).toEqual(beatsOf(base.state));
    expect(registrarCalls(run.seen)).toHaveLength(2);
  });

  it('the person types new words instead of retrying: both answers reach the model as one, and the stage still closes on them', async () => {
    const run = await simulate({
      complete: scriptedComplete({ interviewer: [CLOSING[0], { fail: 'http' }, CLOSING[1]], registrar: [{ beats: [SIT] }, { beats: [SHOUT] }, {}], opener: OPENER }).complete,
      person: [...WORDS, 'בערב, אחרי האוכל'],
    });
    const [, lost, next] = run.trace;
    expect(lost.lost).toBe(true);
    expect(next).toMatchObject({ lost: false, stage: 2 });
    const last = next.modelRead.at(-1);
    expect(last.role).toBe('user');
    expect(last.content).toBe('אתמול בערב\n\nבערב, אחרי האוכל');
    expect(JSON.stringify(next.modelRead)).not.toContain(OUTAGE.http.message);
    // The registrar read the new words as a turn of their own.
    expect(registrarCalls(run.seen)).toHaveLength(3);
    expect(next.registrar.held).toBe(false);
  });
});

describe('the summary or the opener fails on a transition', () => {
  it('summary: the stage stays with the interviewer’s own question and the failure on record; the next turn transitions', async () => {
    const run = await simulate({
      complete: scriptedComplete({
        interviewer: [...CLOSING, say('ומה עוד?', { slots: {}, new_info: false })],
        summary: [{ fail: true }, { message: 'אז הבנתי שהיא צעקה ואמרת לה לשבת.' }],
        opener: OPENER,
      }).complete,
      person: [...WORDS, 'כן, בערב'],
    });
    const [, t2, t3] = run.trace;
    expect(t2).toMatchObject({ stage: 1, decision: 'requestConfirmation', lost: false, failure: 'http' });
    expect(t2.reply).toBe(CLOSING[1].message); // not a notice, not a summary
    expect(t2.log.at(-1)).toMatchObject({ decision: 'requestConfirmation', reason: 'summary_failed', stage: 1 });
    expect(t3).toMatchObject({ stage: 2, decision: 'requestConfirmation', failure: null });
    expect(t3.reply).toBe(`אז הבנתי שהיא צעקה ואמרת לה לשבת.\n\n${OPENER[0].message}`);
  });

  it('opener: the summary is followed by the stage’s static signpost, and the failure is on record', async () => {
    const run = await simulate({
      complete: scriptedComplete({ interviewer: CLOSING, summary: [{ message: 'אז הבנתי.' }], opener: [{ fail: true }] }).complete,
      person: WORDS,
    });
    const [, t2] = run.trace;
    expect(t2).toMatchObject({ stage: 2, decision: 'requestConfirmation', failure: 'http', lost: false });
    expect(t2.reply).toBe(`אז הבנתי.\n\n${signpostForStage(2, four)}`);
  });
});

describe('the registrar fails for several turns, then catches up', () => {
  const STORY = ['היא צעקה', 'אמרתי לה לשבת', 'היא יצאה מהחדר', 'ואני נשארתי'];
  const BEATS = [B('shout', 'היא צעקה', 'before'), B('sit', 'אמרתי לה לשבת'), B('left', 'היא יצאה מהחדר', 'after'), B('stayed', 'נשארתי', 'after')];
  const interviewer = [say('ומה אז?', { slots: { event: 1 } }), say('ומה אז?', { slots: {}, new_info: false })];

  it('the record ends equal to one written turn by turn; the Router never noticed', async () => {
    const base = await simulate({ complete: scriptedComplete({ interviewer, registrar: BEATS.map((b) => ({ beats: [b] })) }).complete, person: STORY });
    const run = await simulate({
      complete: scriptedComplete({ interviewer, registrar: [{ fail: 'http' }, { fail: 'http' }, { fail: 'http' }, { beats: BEATS }] }).complete,
      person: STORY,
    });
    expect(run.trace.map((t) => t.registrar.behind)).toEqual([1, 2, 3, 0]);
    expect(run.trace.map((t) => t.registrar.caughtUp)).toEqual([0, 0, 0, 3]);
    expect(run.trace.slice(0, 3).every((t) => t.registrar.error)).toBe(true);
    expect(run.trace[3].registrar.error).toBeNull();
    // The fourth reading was handed every turn the record lacked.
    const doc = registrarCalls(run.seen)[3].messages[0].content;
    for (const line of STORY) expect(doc).toContain(`<person>${line}</person>`);
    expect(doc.indexOf('<new>')).toBeLessThan(doc.indexOf(`<person>${STORY[0]}</person>`));
    // Level with the control.
    expect(beatsOf(run.state)).toEqual(beatsOf(base.state));
    expect(run.state.meta.recordedThroughTurn).toBe(4);
    expect(run.trace.map((t) => [t.stage, t.questions, t.saturation])).toEqual(base.trace.map((t) => [t.stage, t.questions, t.saturation]));
    // The failure never reached the person: every reply was the interviewer's.
    expect(run.trace.every((t) => !t.lost && t.failure === null)).toBe(true);
  });

  it('a reply that is not a report is asked for once more in the same turn, and the second one is recorded', async () => {
    const run = await simulate({
      complete: scriptedComplete({ interviewer, registrar: [{ prose: 'הבנתי. ספר לי עוד על הערב הזה.' }, { beats: [BEATS[0]] }] }).complete,
      person: [STORY[0]],
    });
    const [t1] = run.trace;
    expect(t1.registrar).toMatchObject({ ran: true, error: null, added: 1, attempts: 2, behind: 0 });
    expect(registrarCalls(run.seen)).toHaveLength(2);
    expect(run.state.eventRecord.beats.shout).toBeTruthy();
  });
});

describe('the locked door', () => {
  it('401: nothing moves and the words are not consumed; typed again after the door, the interview continues as if nothing happened', async () => {
    const base = await control();
    const run = await simulate({
      complete: scriptedComplete({ interviewer: [CLOSING[0], { fail: 'unauthorized' }, CLOSING[1]], registrar: [{ beats: [SIT] }, { beats: [SHOUT] }, {}], opener: OPENER }).complete,
      person: [WORDS[0], WORDS[1], WORDS[1]],
    });
    const [t1, locked, again] = run.trace;
    expect(locked).toMatchObject({ unauthorized: true, lost: false, decision: null, stage: 1 });
    expect([locked.questions, locked.saturation]).toEqual([t1.questions, t1.saturation]);
    expect(again).toMatchObject({ stage: 2, decision: 'requestConfirmation' });
    expect(routerView(run.state)).toEqual(routerView(base.state));
    expect(spoken(run.history)).toEqual(base.history);
  });
});

describe('the three rungs under the interviewer’s reply', () => {
  it('a salvaged question is the turn without a score, a lost turn is no turn, and the retry closes the stage where the control did', async () => {
    const base = await control();
    const run = await simulate({
      complete: scriptedComplete({
        interviewer: [CLOSING[0], { salvaged: 'באיזו שעה זה היה?' }, { fail: 'parse' }, CLOSING[1]],
        registrar: [{ beats: [SIT] }, {}, { beats: [SHOUT] }],
        opener: OPENER,
      }).complete,
      person: [WORDS[0], 'אתמול', WORDS[1], 'נסה שוב'],
    });
    const [t1, salvaged, lost, retry] = run.trace;
    expect(salvaged).toMatchObject({ lost: false, stage: 1, failure: 'parse_failed', questions: 2, saturation: 0 });
    expect(salvaged.reply).toBe('באיזו שעה זה היה?');
    expect(lost).toMatchObject({ lost: true, questions: 2, saturation: 0, stage: 1 });
    expect(retry).toMatchObject({ retry: true, stage: 2 });
    // The extra question the salvage asked is the one difference from the control.
    expect({ ...routerView(run.state), questions: 0 }).toEqual({ ...routerView(base.state), questions: 0 });
    expect(beatsOf(run.state)).toEqual(beatsOf(base.state));
    expect(t1.stage).toBe(1);
  });
});

// The texts the harness runs with are the four-stage pack's placeholders; this
// keeps the import used and the signpost fallback honest about where it comes from.
describe('what the fallbacks are made of', () => {
  it('the static signpost is the pack’s own, and the four-stage pack has none to give', () => {
    expect(fourTexts.stages.stage2).toBe('[stage2]');
    expect(signpostForStage(2, four)).toBe('נמשיך.');
  });
});
