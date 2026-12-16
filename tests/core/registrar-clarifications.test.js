// What the registrar could not settle — `clarifications` (Ran, 8.12.2026). The
// store, its merge, the parser's new key, the ids the registrar now sees in its own
// account, and the list of its open questions in its prompt.

import { describe, it, expect } from 'vitest';
import { parseRegistrarResponse, applyRegistrar } from '../../src/core/registrar.js';
import {
  createState,
  importState,
  mergeClarifications,
  nextClarification,
  CLARIFICATION_KINDS,
  CLARIFICATIONS_MAX,
} from '../../src/core/state.js';
import { createEventRecord, mergeBeats, mergeStances, mergeEmotions } from '../../src/core/eventRecord.js';
import { renderEvent } from '../../src/core/eventView.js';
import { buildRegistrarPrompt, buildSystemPrompt, buildSummaryPrompt } from '../../src/core/promptBuilder.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

const texts = { ...fourPrompts, stages: Object.fromEntries(four.stages.map((st) => [st.key, `[${st.key}]`])) };
const report = (o) => JSON.stringify(o);

describe('the report carries clarifications', () => {
  it('parses the key, defaults it, and folds clarification_updates into it', () => {
    expect(parseRegistrarResponse('{}').deltas.clarifications).toEqual([]);
    const r = parseRegistrarResponse(report({
      clarifications: [{ id: 'a', question: 'מתי?', about: 'order' }],
      clarification_updates: [{ id: 'b', question: 'מי?', about: 'actor' }],
    }));
    expect(r.ok).toBe(true);
    expect(r.deltas.clarifications.map((c) => c.id)).toEqual(['a', 'b']);
    expect(r.unknown).toEqual({ folded: ['clarification_updates'], other: 0 });
  });

  it('a report that is only clarifications is a report', () => {
    expect(parseRegistrarResponse(report({ clarifications: [] })).ok).toBe(true);
  });

  it('applyRegistrar stores them beside the record, and nothing else moves', () => {
    const s0 = createState(four);
    const s = applyRegistrar(s0, parseRegistrarResponse(report({
      clarifications: [{ id: 'shout_when', question: 'מתי היא צעקה?', about: 'order' }],
    })).deltas, 1, four);
    expect(s.clarifications.shout_when).toEqual({
      id: 'shout_when', question: 'מתי היא צעקה?', about: 'order', askedStage: null, settled: false, askedTurn: null, seq: 1,
    });
    expect(s.coverage).toEqual(s0.coverage);
    expect(s.meta).toEqual(s0.meta);
    expect(s.eventRecord).toEqual(s0.eventRecord);
  });
});

describe('mergeClarifications — the code owns the bookkeeping', () => {
  const one = (patch = {}) => ({ id: 'q1', question: 'מי יצא קודם?', about: 'actor', ...patch });

  it('a new one needs a question; a known one takes a delta of settled alone', () => {
    let s = mergeClarifications(createState(), [{ id: 'no_question', about: 'order' }]);
    expect(s.clarifications).toEqual({});
    s = mergeClarifications(s, [one()]);
    s = mergeClarifications(s, [{ id: 'q1', settled: true }]);
    expect(s.clarifications.q1).toMatchObject({ question: 'מי יצא קודם?', about: 'actor', settled: true });
  });

  // The turn a continued answer put it off (session.js; router-guard, 16.12.2026):
  // the registrar never writes it, a later report keeps it, and a clarification
  // that was never put off has no such field at all, as in every older file.
  it('keeps the mark of a question put off, and adds none to one that was not', () => {
    let s = mergeClarifications(createState(), [one()]);
    expect(s.clarifications.q1).not.toHaveProperty('deferredTurn');
    s = { ...s, clarifications: { q1: { ...s.clarifications.q1, deferredTurn: 4 } } };
    s = mergeClarifications(s, [one({ deferredTurn: null, settled: false })]);
    expect(s.clarifications.q1.deferredTurn).toBe(4);
    expect(mergeClarifications(createState(), [one({ deferredTurn: 9 })]).clarifications.q1).not.toHaveProperty('deferredTurn');
  });

  it('keeps the kinds to a closed list and reads anything else as other', () => {
    expect(CLARIFICATION_KINDS).toEqual(['order', 'actor', 'promised', 'done', 'said', 'other']);
    const s = mergeClarifications(createState(), [one({ id: 'x', about: 'the_story_in_a_key' }), one({ id: 'y', question: 'מי נכנס אחרון?', about: undefined })]);
    expect(s.clarifications.x.about).toBe('other');
    expect(s.clarifications.y.about).toBe('other');
  });

  it('only an explicit boolean moves settled; askedTurn and seq survive a re-report', () => {
    let s = mergeClarifications(createState(), [one()]);
    s = { ...s, clarifications: { ...s.clarifications, q1: { ...s.clarifications.q1, askedTurn: 3 } } };
    s = mergeClarifications(s, [one({ question: 'מי יצא מהחדר קודם?', settled: 'yes' })]);
    expect(s.clarifications.q1).toMatchObject({ question: 'מי יצא מהחדר קודם?', settled: false, askedTurn: 3, seq: 1 });
  });

  it('trims the question, caps its length and the id’s, and keys a nameless one by its question', () => {
    const long = 'מ'.repeat(200);
    const s = mergeClarifications(createState(), [
      { question: '  מה   הובטח?  ', about: 'promised' },
      { id: 'i'.repeat(80), question: long, about: 'said' },
    ]);
    expect(s.clarifications['מה הובטח?']).toMatchObject({ id: 'מה הובטח?', question: 'מה הובטח?' });
    const longId = Object.keys(s.clarifications).find((k) => k.startsWith('iii'));
    expect(longId).toHaveLength(60);
    expect(s.clarifications[longId].question).toHaveLength(160);
  });

  it('is capped: a new one beyond the cap is dropped, a correction still lands', () => {
    let s = createState();
    for (let i = 0; i < CLARIFICATIONS_MAX + 3; i++) s = mergeClarifications(s, [one({ id: `c${i}`, question: `שאלה ${i}` })]);
    expect(Object.keys(s.clarifications)).toHaveLength(CLARIFICATIONS_MAX);
    s = mergeClarifications(s, [{ id: 'c0', settled: true }]);
    expect(s.clarifications.c0.settled).toBe(true);
  });

  it('nextClarification is the oldest open, unasked one — or null', () => {
    let s = createState();
    expect(nextClarification(s)).toBeNull();
    s = mergeClarifications(s, [one({ id: 'a', question: 'א' }), one({ id: 'b', question: 'ב' }), one({ id: 'c', question: 'ג' })]);
    expect(nextClarification(s).id).toBe('a');
    s = { ...s, clarifications: { ...s.clarifications, a: { ...s.clarifications.a, askedTurn: 1 } } };
    expect(nextClarification(s).id).toBe('b');
    s = mergeClarifications(s, [{ id: 'b', settled: true }]);
    expect(nextClarification(s).id).toBe('c');
    expect(nextClarification({})).toBeNull();
  });

  // 16.12.2026: on the live run of 8.12.2026 the registrar closed a question and
  // raised its twin under a fresh id, turn after turn; each twin was "new", so each
  // was asked.
  it('the same question under a new id is dropped, open or settled, whatever its punctuation', () => {
    let s = mergeClarifications(createState(), [one({ id: 'a', question: 'מי צעק קודם?' })]);
    s = mergeClarifications(s, [one({ id: 'b', question: 'מי  צעק קודם' })]);
    expect(Object.keys(s.clarifications)).toEqual(['a']);
    s = mergeClarifications(s, [{ id: 'a', settled: true }]);
    s = mergeClarifications(s, [one({ id: 'c', question: 'מי, צעק קודם?!' })]);
    expect(Object.keys(s.clarifications)).toEqual(['a']);
    // A different question is a different hole.
    s = mergeClarifications(s, [one({ id: 'd', question: 'מי צעק אחרון?' })]);
    expect(Object.keys(s.clarifications)).toEqual(['a', 'd']);
    // A correction to a known one is never a duplicate of itself.
    s = mergeClarifications(s, [one({ id: 'd', question: 'מי צעק אחרון?', settled: true })]);
    expect(s.clarifications.d.settled).toBe(true);
  });

  it('in one stage, at most maxPerKind of one kind are asked; then a hole of that kind waits', () => {
    let s = mergeClarifications(createState(), [
      one({ id: 'o1', question: 'מה קודם, א או ב?', about: 'order' }),
      one({ id: 'o2', question: 'מה קודם, ג או ד?', about: 'order' }),
      one({ id: 'o3', question: 'מה קודם, ה או ו?', about: 'order' }),
      one({ id: 'w1', question: 'מי אמר את זה?', about: 'actor' }),
    ]);
    const ask = (st, id, turn, stage) => ({ ...st, clarifications: { ...st.clarifications, [id]: { ...st.clarifications[id], askedTurn: turn, askedStage: stage } } });
    s = ask(ask(s, 'o1', 1, 1), 'o2', 2, 1);
    // Two "order" asked in stage 1, bound of two: the next order waits, the actor goes.
    expect(nextClarification(s, { stage: 1, maxPerKind: 2 }).id).toBe('w1');
    // Under a bound of three the order is next; in another stage the count starts over.
    expect(nextClarification(s, { stage: 1, maxPerKind: 3 }).id).toBe('o3');
    expect(nextClarification(s, { stage: 2, maxPerKind: 2 }).id).toBe('o3');
    // No stage, no bound.
    expect(nextClarification(s).id).toBe('o3');
  });

  it('an older export without the store imports with it empty', () => {
    const s = createState();
    const { clarifications: _gone, ...older } = s;
    expect(importState(JSON.stringify(older)).clarifications).toEqual({});
  });
});

describe('the registrar sees the ids of what it recorded; the interviewer does not', () => {
  const build = () => {
    let r = createEventRecord();
    r = mergeBeats(r, [
      { id: 'told', slot: 'stage1.event', actor: 'self', toward: 'daughter', text: 'אמרת לה לשבת בשקט', camera: true, phase: 'during' },
      { id: 'shout', slot: 'stage1.event', actor: 'daughter', toward: 'self', text: 'צעקה עליך', camera: true, phase: 'during' },
      { id: 'late', slot: 'stage1.when', actor: 'daughter', text: 'הגיעה מאוחר', camera: true },
      { id: 'always', slot: 'stage1.when', actor: 'daughter', text: 'תמיד מאחרת', camera: true, scale: 'ongoing' },
    ]);
    r = mergeStances(r, [{ id: 'ignored', slot: 'stage2.reading', type: 'reading', actor: 'self', text: 'חשבת שהיא מתעלמת', source: 'stated' }]);
    r = mergeEmotions(r, [{ id: 'hurt', slot: 'stage2.reading', actor: 'self', name: 'עלבון', intensity: 7 }]);
    const s = createState(four);
    return { ...s, eventRecord: r, actorMap: { daughter: { label: 'הבת', relation: 'הבת', clear: true } } };
  };

  it('with ids: every line tagged, and a beat says whom it was aimed at', () => {
    const out = renderEvent(build(), { full: true, pack: four, ids: true });
    expect(out).toContain('[told] אתה → הבת: אמרת לה לשבת בשקט');
    expect(out).toContain('[shout] הבת → אתה: צעקה עליך');
    expect(out).toContain('לא מוקם בציר הזמן: [late] הבת: הגיעה מאוחר');
    expect(out).toContain('לאורך זמן:** [always] הבת: תמיד מאחרת');
    expect(out).toContain('פרשנות: [ignored] חשבת שהיא מתעלמת');
    expect(out).toContain('רגש: [hurt] עלבון (7/10)');
    expect(out).toContain('פעולות: [told] אמרת לה לשבת בשקט');
  });

  it('without ids: the account the interviewer always read', () => {
    const out = renderEvent(build(), { full: true, pack: four });
    expect(out).not.toContain('[told]');
    expect(out).not.toContain('אתה → הבת');
    expect(out).not.toContain('הבת → אתה');
    expect(out).toContain('אתה: אמרת לה לשבת בשקט');
    expect(out).toContain('הבת: צעקה עליך');
  });

  it('the registrar’s prompt is the one with ids and the open questions; the interviewer’s and the summary’s are not', () => {
    const s = mergeClarifications(build(), [{ id: 'who_first', question: 'מי צעק קודם?', about: 'actor' }]);
    const reg = buildRegistrarPrompt({ state: s, prompts: texts, pack: four }).volatile;
    expect(reg).toContain('[told] אתה → הבת');
    expect(reg).toContain('clarifications: [{"id":"who_first","question":"מי צעק קודם?","about":"actor","asked":false}]');
    const turn = buildSystemPrompt({ stage: 1, state: s, prompts: texts, pack: four });
    expect(turn).not.toContain('[told]');
    expect(turn).not.toContain('clarifications:');
    expect(turn).not.toContain('שאלת הרשם');          // no question was ordered this turn
    expect(buildSummaryPrompt({ state: s, prompts: texts, pack: four })).not.toContain('clarifications:');
    // A settled one leaves the open list, and is listed as settled (16.12.2026),
    // so the registrar can see the hole is closed and does not raise it again.
    const done = mergeClarifications(s, [{ id: 'who_first', settled: true }]);
    const after = buildRegistrarPrompt({ state: done, prompts: texts, pack: four }).volatile;
    expect(after).not.toMatch(/\nclarifications:/);
    expect(after).toContain('settled_clarifications: [{"id":"who_first","question":"מי צעק קודם?","about":"actor"}]');
    expect(buildSystemPrompt({ stage: 1, state: done, prompts: texts, pack: four })).not.toContain('clarifications:');
  });
});
