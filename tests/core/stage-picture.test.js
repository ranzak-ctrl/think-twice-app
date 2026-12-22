// What the interviewer has at the start of every turn beside the whole story
// (Ran, 22.12.2026): what the record already holds under the topics of its own
// stage, and what the last answer added to the record — src/core/stagePicture.js.
//
// "המראיין חייב להכיר את התמונה הגדולה העדכנית ביותר נכון לתחילה של כל תור + את
// תמונת המידע העדכנית בתחום האחריות שלו." And: "יחד עם הסיפור המלא והעדכני אני רוצה
// שהרשם יעביר למראיין גם … מה התווסף בתור הקודם של הראיון."
//
// Three limits he approved the same day, each held here:
//   1. the registrar files content, never a score — nothing in this file moves a
//      slot, a counter or a stage, and the Router decides the same with it;
//   2. a step is asked in its stage whatever was said before it;
//   3. the wound: the interviewer sees that it was said, and never its words here.

import { describe, it, expect } from 'vitest';
import { createState, mergeEdges, mergeOpenForks } from '../../src/core/state.js';
import { createEventRecord, mergeBeats, mergeStances, mergeEmotions, mergeSetting } from '../../src/core/eventRecord.js';
import {
  stagePicture,
  renderStagePicture,
  recordedUnscored,
  recordDelta,
  renderDelta,
  collected,
  PICTURE_LINES_PER_SLOT,
  RECORDED_UNSCORED_TURNS,
} from '../../src/core/stagePicture.js';
import { route, Decision } from '../../src/core/router.js';
import { validatePack } from '../../src/core/pack.js';
import { createEngine } from '../../src/core/engine.js';
import { parseResponse } from '../../src/core/responseParser.js';
import {
  pack,
  buildSystemPromptParts,
  buildSystemPrompt,
  buildOpenerPrompt,
  buildSummaryPrompt,
  buildBoardPrompt,
  buildRegistrarPrompt,
} from '../helpers/engine.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';
import { thinkTwiceParents } from '../../src/packs/think-twice-parents/pack.js';

const PICTURE = '## מה כבר רשום בנושאים של השלב הזה';
const DELTA = '## מה התחדש מאז השאלה הקודמת שלך';
const WOUND = 'אני פשוט לא שווה כלום';

// A fictional story, as the registrar would have filed it by the end of stage 1:
// each thing under one slot, whatever stage the interview stood in when it was told.
function told() {
  let r = createEventRecord();
  r = mergeSetting(r, { place: 'במשרד', time: 'אתמול בבוקר' });
  r = mergeBeats(r, [
    { id: 'b1', slot: 'stage1.trigger', actor: 'boss', text: 'אמר מול כולם שהדוח לא שווה', camera: true, phase: 'during' },
    { id: 'b2', slot: 'stage1.auto_reaction', actor: 'self', text: 'יצאת מהחדר בלי מילה', camera: true, phase: 'during' },
    { id: 'b3', slot: 'stage1.status', actor: 'self', text: 'עוד לא דיברת איתו', camera: false, scale: 'ongoing' },
  ]);
  r = mergeStances(r, [
    { id: 's1', slot: 'stage4.planned_reaction', type: 'want', actor: 'self', text: 'חלק ממך רוצה להתפטר', source: 'stated' },
    { id: 's2', slot: 'stage2.wound', type: 'reading', actor: 'self', text: WOUND, source: 'stated' },
    { id: 's3', slot: 'stage5.perspective', type: 'reading', actor: 'boss', text: 'היה לחוץ מהלקוח', source: 'inferred' },
  ]);
  r = mergeEmotions(r, [{ id: 'e1', slot: 'stage3.emotion', actor: 'self', name: 'עלבון', granular: true, intensity: 8, source: 'stated' }]);
  return r;
}
const at = (stage, cov = {}, record = told()) => {
  const s = createState();
  return {
    ...s,
    eventRecord: record,
    actorMap: { boss: { label: 'המנהל', relation: 'הבוס הישיר', clear: true } },
    meta: { ...s.meta, currentStage: stage },
    coverage: { ...s.coverage, [`stage${stage}`]: { ...s.coverage[`stage${stage}`], ...cov } },
  };
};
const rowOf = (state, stage, slot, opts = {}) => stagePicture(state, { stage, pack, ...opts }).find((r) => r.slot === slot);
const probe = (state, extra = {}) => buildSystemPromptParts({ stage: state.meta.currentStage, state, ...extra }).volatile;

describe('what the record holds under the topics of one stage', () => {
  it('is empty when nothing was recorded, and says nothing', () => {
    expect(stagePicture(createState(), { stage: 1, pack })).toEqual([]);
    expect(renderStagePicture(createState(), { stage: 1, pack })).toBe('');
    expect(renderStagePicture(at(1), { stage: 99, pack })).toBe('');
  });

  it('gives a row to each slot that holds something, and none to a slot that holds nothing', () => {
    const rows = stagePicture(at(1), { stage: 1, pack });
    expect(rows.map((r) => r.slot)).toEqual(['trigger', 'actors', 'status', 'auto_reaction']);
    expect(rowOf(at(1), 1, 'timeline')).toBeUndefined();
  });

  it('someone else’s entry carries their name; the person’s own is already written to them', () => {
    const text = renderStagePicture(at(1), { stage: 1, pack });
    expect(text).toContain('- trigger: המנהל: אמר מול כולם שהדוח לא שווה');
    expect(text).toContain('- auto_reaction: יצאת מהחדר בלי מילה');
    expect(text).toContain('- status: עוד לא דיברת איתו');
  });

  it('the topic that asks who was there reads the cast, with a mark on anyone unclear', () => {
    expect(renderStagePicture(at(1), { stage: 1, pack })).toContain('- actors: המנהל (הבוס הישיר)');
    const muddled = { ...at(1), actorMap: { them: { label: 'הם', clear: false } } };
    expect(renderStagePicture(muddled, { stage: 1, pack })).toContain('- actors: הם ⚠ לא ברור');
  });

  it('an emotion carries its intensity, and a reading the person has not adopted is marked', () => {
    expect(renderStagePicture(at(3), { stage: 3, pack })).toContain('- emotion: עלבון (8/10)');
    expect(renderStagePicture(at(5), { stage: 5, pack })).toContain('המנהל: היה לחוץ מהלקוח (הצעת המראיין — טרם אומצה)');
  });

  it('a topic reads what was filed under the slot it shares the topic with — the reaction told in stage 1 is on stage 4’s picture', () => {
    const text = renderStagePicture(at(4), { stage: 4, pack });
    expect(text).toContain('- auto_reaction: גם תחת stage1.auto_reaction: יצאת מהחדר בלי מילה');
    expect(text).toContain('- planned_reaction: חלק ממך רוצה להתפטר');
    // and the other way: a reaction the registrar filed as stage 4's while the
    // interview stood in stage 1 is on stage 1's row
    const later = mergeBeats(told(), [{ id: 'b9', slot: 'stage4.auto_reaction', actor: 'self', text: 'שלחת לו הודעה כועסת', camera: true }]);
    expect(renderStagePicture(at(1, {}, later), { stage: 1, pack })).toContain(
      '- auto_reaction: יצאת מהחדר בלי מילה | גם תחת stage4.auto_reaction: שלחת לו הודעה כועסת'
    );
  });

  it('the options stage reads what the person already said they are weighing, and what they did — as the background of a step', () => {
    const text = renderStagePicture(at(6), { stage: 6, pack });
    expect(text).toContain('- alternatives [צעד]: גם תחת stage4.planned_reaction: חלק ממך רוצה להתפטר | גם תחת stage1.auto_reaction: יצאת מהחדר בלי מילה');
  });

  it('the options are asked for in their stage whatever was said before it: never scored from the record (router-guard, 22.12.2026)', () => {
    // Scored from what was said in stage 4, `alternatives` would let the stage
    // close with an empty basket, and the board would be built on nothing. It is
    // also Natali's open question (questions-for-natali §28, 3): until she
    // answers, the basket is filled only from what is said in stage 6.
    const s = at(6);
    expect(recordedUnscored(s, pack)).toEqual([]);
    expect(probe(s)).not.toContain('\nrecorded_not_scored_this_stage:');
    const underWay = at(6, { zero_action: 1 });
    expect(recordedUnscored(underWay, pack)).toEqual([]);
    expect(probe(underWay)).toMatch(/\nuntouched_this_stage: alternatives/);
  });

  it('holds a long slot to its first lines, in the order they were told, and says how many more', () => {
    const many = Array.from({ length: PICTURE_LINES_PER_SLOT + 3 }, (_, i) => ({
      id: `c${i}`, slot: 'stage2.causal', type: 'reading', actor: 'self', text: `קריאה ${i + 1}`, source: 'stated',
    }));
    const text = renderStagePicture(at(2, {}, mergeStances(told(), many)), { stage: 2, pack });
    expect(text).toContain(`קריאה 1 · קריאה 2`);
    expect(text).toContain(`קריאה ${PICTURE_LINES_PER_SLOT} · +3`);
    expect(text).not.toContain(`קריאה ${PICTURE_LINES_PER_SLOT + 1}`);
  });
});

describe('the stage that collects options sees what is already collected', () => {
  const withBasket = (state, ...texts) => ({ ...state, basket: texts.map((text) => ({ text })) });

  it('the basket is on the picture of the collecting stage, whole, and says so when it is empty', () => {
    expect(renderStagePicture(at(6), { stage: 6, pack })).toContain('- basket (מה שכבר במאגר): ריק');
    const many = Array.from({ length: PICTURE_LINES_PER_SLOT + 4 }, (_, i) => `אפשרות ${i + 1}`);
    const text = renderStagePicture(withBasket(at(6), ...many), { stage: 6, pack });
    expect(text).toContain(`- basket (מה שכבר במאגר): ${many.join(' · ')}`);
  });

  it('is there even when the record holds nothing under the stage’s topics', () => {
    const bare = { ...createState(), meta: { ...createState().meta, currentStage: 6 } };
    expect(renderStagePicture(bare, { stage: 6, pack })).toBe(
      '## מה כבר רשום בנושאים של השלב הזה (hidden from user)\n- basket (מה שכבר במאגר): ריק'
    );
  });

  it('and in no other stage — not even the one that decides from it', () => {
    const s = withBasket(at(7), 'להתפטר');
    expect(collected(s, { stage: 7, pack })).toBeNull();
    for (let n = 1; n <= pack.stages.length; n++) {
      if (n === 6) continue;
      expect(renderStagePicture(withBasket(at(n), 'להתפטר'), { stage: n, pack, full: true })).not.toContain('basket');
    }
  });

  it('the opener of the collecting stage reads it too; the Router reads the basket as before, and not this line', () => {
    const s = withBasket(at(6), 'להתפטר');
    expect(buildOpenerPrompt({ stage: 6, state: s })).toContain('- basket (מה שכבר במאגר): להתפטר');
    expect(probe(s)).toContain('- basket (מה שכבר במאגר): להתפטר');
    expect(route(s, pack)).toEqual(route({ ...s, eventRecord: createEventRecord() }, pack));
  });
});

describe('a step is asked in its stage whatever was said before it (limit 2)', () => {
  it('is marked while it is still to be made, with what was said earlier as its background', () => {
    const text = renderStagePicture(at(5), { stage: 5, pack });
    expect(text).toContain('- re_emotion [צעד]: גם תחת stage3.emotion: עלבון (8/10)');
  });

  it('the mark stays at 1 and goes once the stage’s interviewer scored it 2, or the person could not say', () => {
    expect(renderStagePicture(at(5, { re_emotion: 1 }), { stage: 5, pack })).toContain('- re_emotion [צעד]:');
    expect(renderStagePicture(at(5, { re_emotion: 2 }), { stage: 5, pack })).toContain('- re_emotion: גם תחת');
    expect(renderStagePicture(at(5, { re_emotion: 'U' }), { stage: 5, pack })).not.toContain('[צעד]');
  });

  it('never joins the slots scored from the record: it stays with the untouched', () => {
    const s = at(5, { perspective: 2 });
    expect(recordedUnscored(s, pack)).toEqual([]);
    expect(probe(s)).toMatch(/untouched_this_stage: .*re_emotion/);
  });

  it('the baseline intensity of stage 3 is a step too — asked there whatever number came up earlier', () => {
    const early = mergeEmotions(told(), [{ id: 'e2', slot: 'stage3.intensity', actor: 'self', name: 'כעס', intensity: 9, source: 'stated' }]);
    const s = at(3, { emotion: 2 }, early);
    expect(renderStagePicture(s, { stage: 3, pack })).toContain('- intensity [צעד]: כעס (9/10) | גם תחת stage3.emotion: עלבון (8/10)');
    expect(recordedUnscored(s, pack)).toEqual([]);
    expect(probe(s)).toMatch(/untouched_this_stage: intensity/);
  });

  it('an emotion is one entity with a name and a number: each of the two topics reads what was filed under the other', () => {
    // The usual filing: the word and the number under `emotion`. The number is on
    // the step's row, so the question rests on it.
    expect(renderStagePicture(at(3), { stage: 3, pack })).toContain('- intensity [צעד]: גם תחת stage3.emotion: עלבון (8/10)');
    // The filing seen on a live run of a fictional interview: the word under
    // `intensity`. The emotion's row still has it, so it is not asked for again.
    let r = createEventRecord();
    r = mergeEmotions(r, [{ id: 'e1', slot: 'stage3.intensity', actor: 'self', name: 'עלבון', granular: true, intensity: 8, source: 'stated' }]);
    const s = at(3, {}, r);
    expect(renderStagePicture(s, { stage: 3, pack })).toContain('- emotion: גם תחת stage3.intensity: עלבון (8/10)');
    expect(recordedUnscored(s, pack)).toEqual(['emotion']);
  });
});

describe('the barred slots: that it was said, never the words (limit 3)', () => {
  it('the interviewer’s own picture shows a count and nothing else', () => {
    const text = renderStagePicture(at(2), { stage: 2, pack, full: true });
    expect(text).toContain('- wound: נאמר (1), הטקסט לא מוצג כאן');
    expect(text).not.toContain(WOUND);
  });

  it('a redacted picture has no row for it at all — not even that something was said', () => {
    expect(rowOf(at(2), 2, 'wound')).toBeUndefined();
    expect(renderStagePicture(at(2), { stage: 2, pack })).toBe('');
  });

  it('is never named as a slot to score from the record', () => {
    expect(recordedUnscored(at(2), pack)).toEqual([]);
    expect(probe(at(2, { causal: 2 }))).not.toMatch(/recorded_not_scored_this_stage:.*wound/);
  });

  it('what the last answer added names the slot in the slot’s own stage, and hides the words', () => {
    const text = renderDelta(createState(), at(2), { pack });
    expect(text).toContain('- חדש · stage2.wound: נאמר, הטקסט לא מוצג כאן');
    expect(text).not.toContain(WOUND);
  });

  it('in any other stage it is one line with a count and no slot: that stage has no rule for it (router-guard, 22.12.2026)', () => {
    for (const n of [1, 3, 4, 5, 6, 7]) {
      const text = renderDelta(createState(), at(n), { pack });
      expect(text).toContain('- חדש: נאמר (1), הטקסט לא מוצג כאן');
      expect(text).not.toContain('wound');
      expect(text).not.toContain(WOUND);
    }
    // two of them are one line, not two
    const more = mergeStances(told(), [{ id: 's9', slot: 'stage2.wound', type: 'reading', actor: 'self', text: 'אני תמיד הורס הכול', source: 'stated' }]);
    const text = renderDelta(createState(), at(4, {}, more), { pack });
    expect(text).toContain('- חדש: נאמר (2), הטקסט לא מוצג כאן');
    expect(text.match(/הטקסט לא מוצג כאן/g)).toHaveLength(1);
    expect(text).not.toContain('אני תמיד הורס הכול');
  });

  it('one that was only corrected is "עודכן", not "חדש" — in its own stage and in any other (router-guard, 22.12.2026)', () => {
    const before = at(4);
    const fixed = mergeStances(told(), [{ id: 's2', text: 'אני פשוט לא שווה כלום בעיניו' }]);
    const elsewhere = renderDelta(before, at(4, {}, fixed), { pack });
    expect(elsewhere).toContain('- עודכן: נאמר (1), הטקסט לא מוצג כאן');
    expect(elsewhere).not.toContain('- חדש: נאמר');
    expect(elsewhere).not.toContain('בעיניו');
    const own = renderDelta(at(2), at(2, {}, fixed), { pack });
    expect(own).toContain('- עודכן (ניסוח) · stage2.wound: נאמר, הטקסט לא מוצג כאן');
    expect(own).not.toContain('בעיניו');
    // a new one and a corrected one are two lines, each with its own count
    const both = mergeStances(fixed, [{ id: 's9', slot: 'stage2.wound', type: 'reading', actor: 'self', text: 'אני תמיד הורס הכול', source: 'stated' }]);
    const text = renderDelta(before, at(4, {}, both), { pack });
    expect(text).toContain('- חדש: נאמר (1), הטקסט לא מוצג כאן');
    expect(text).toContain('- עודכן: נאמר (1), הטקסט לא מוצג כאן');
  });

  it('an entry whose slot does not parse is hidden too, not printed (the guard fails closed)', () => {
    // mergeStances refuses a slot the pack does not have, so the entry is put in
    // by hand: a file from another version, or a store written around the merge.
    const s = at(4);
    const odd = {
      ...s,
      eventRecord: {
        ...s.eventRecord,
        stances: { ...s.eventRecord.stances, x1: { id: 'x1', slot: 'stage99.nowhere', type: 'reading', actor: 'self', text: 'טקסט בלי בית', source: 'stated', told: 99 } },
      },
    };
    const text = renderDelta(s, odd, { pack });
    expect(text).not.toContain('טקסט בלי בית');
    expect(text).toContain('- חדש: נאמר (1), הטקסט לא מוצג כאן');
  });

  it('a pack that was never validated still gets nothing of it under another topic', () => {
    // validatePack refuses a barred slot in `also`; the picture does not rely on it.
    const loose = {
      ...pack,
      stages: pack.stages.map((st, i) =>
        i === 2 ? { ...st, slots: st.slots.map((sl) => (sl.id === 'emotion' ? { ...sl, also: ['stage2.wound', 'stage3.intensity'] } : sl)) } : st
      ),
    };
    expect(validatePack(loose).ok).toBe(false);
    const s = at(3);
    const rows = stagePicture(s, { stage: 3, pack: loose, full: true });
    expect(rows.find((row) => row.slot === 'emotion').fed.map((f) => f.from)).not.toContain('stage2.wound');
    for (const full of [true, false]) {
      const text = renderStagePicture(s, { stage: 3, pack: loose, full });
      expect(text).not.toContain(WOUND);
      expect(text).not.toContain('stage2.wound');
    }
  });

  it('pack.js keeps a barred slot out of every `also`, in both directions, and refuses a step on one', () => {
    const withSlot = (stageIndex, slotId, patch) => ({
      ...pack,
      stages: pack.stages.map((st, i) =>
        i === stageIndex ? { ...st, slots: st.slots.map((sl) => (sl.id === slotId ? { ...sl, ...patch } : sl)) } : st
      ),
    });
    expect(validatePack(withSlot(2, 'emotion', { also: ['stage2.wound'] })).errors.join(' ')).toContain('is barred and is shown under no topic');
    expect(validatePack(withSlot(1, 'wound', { also: ['stage1.trigger'] })).errors.join(' ')).toContain('reads no other slot');
    expect(validatePack(withSlot(1, 'wound', { step: true })).errors.join(' ')).toContain('step has no effect');
  });
});

describe('the pack’s two notes on a slot are checked', () => {
  const withSlot = (stageIndex, slotId, patch) => ({
    ...pack,
    stages: pack.stages.map((st, i) =>
      i === stageIndex ? { ...st, slots: st.slots.map((sl) => (sl.id === slotId ? { ...sl, ...patch } : sl)) } : st
    ),
  });
  const errorsOf = (p) => validatePack(p).errors.join(' | ');

  it('the shipped packs pass', () => {
    expect(validatePack(pack)).toEqual({ ok: true, errors: [], limits: [] });
    expect(validatePack(four).ok).toBe(true);
  });

  it('`also` names real slots of this pack, other than itself, once each', () => {
    expect(errorsOf(withSlot(3, 'auto_reaction', { also: ['stage1.reaction'] }))).toContain('is not a slot of this pack');
    expect(errorsOf(withSlot(3, 'auto_reaction', { also: ['stage9.auto_reaction'] }))).toContain('is not a slot of this pack');
    expect(errorsOf(withSlot(3, 'auto_reaction', { also: ['stage4.auto_reaction'] }))).toContain('names the slot itself');
    expect(errorsOf(withSlot(3, 'auto_reaction', { also: ['stage1.auto_reaction', 'stage1.auto_reaction'] }))).toContain('twice');
    expect(errorsOf(withSlot(3, 'auto_reaction', { also: [] }))).toContain('must list at least one slot');
    expect(errorsOf(withSlot(3, 'auto_reaction', { also: 'stage1.auto_reaction' }))).toContain('must list at least one slot');
  });

  it('`step` is true or false, and a misspelt note is an unknown field', () => {
    expect(errorsOf(withSlot(4, 're_emotion', { step: 'yes' }))).toContain('step must be true or false');
    expect(errorsOf(withSlot(4, 're_emotion', { steps: true }))).toContain('unknown field "steps"');
    expect(errorsOf(withSlot(4, 're_emotion', { allso: ['stage3.emotion'] }))).toContain('unknown field "allso"');
  });

  it('a slot the code writes carries neither', () => {
    expect(errorsOf(withSlot(6, 'board_presented', { step: true }))).toContain('is the code’s to write'.replace('’', "'"));
    expect(errorsOf(withSlot(6, 'board_presented', { also: ['stage6.alternatives'] }))).toContain('is the code’s to write'.replace('’', "'"));
  });

  it('the slot the code scores from the cast carries no step: the note would say something the code does not do', () => {
    expect(errorsOf(withSlot(0, 'actors', { step: true }))).toContain('is scored by the code from the cast');
    // under any name, on whichever stage the pack gates the cast
    const fourWith = { ...four, stages: four.stages.map((st, i) => (i === 1 ? { ...st, slots: st.slots.map((sl) => (sl.id === 'people' ? { ...sl, step: true } : sl)) } : st)) };
    expect(errorsOf(fourWith)).toContain('is scored by the code from the cast');
  });

  it('the same slot name may read different things in different stages', () => {
    const one = pack.stages[0].slots.find((s) => s.id === 'auto_reaction');
    const four_ = pack.stages[3].slots.find((s) => s.id === 'auto_reaction');
    expect(one.also).toEqual(['stage4.auto_reaction']);
    expect(four_.also).toEqual(['stage1.auto_reaction']);
  });
});

describe('the slots the interviewer scores from the record, named apart from the ones it still has to ask', () => {
  it('a slot at 0 that the record already holds something under is named, and leaves the untouched line', () => {
    const s = at(4, { planned_reaction: 1 });
    expect(recordedUnscored(s, pack)).toEqual(['auto_reaction']);
    const text = probe(s);
    expect(text).toContain('\nrecorded_not_scored_this_stage: auto_reaction');
    expect(text).not.toContain('\nuntouched_this_stage:');
  });

  it('is named at the very start of a stage too, when every slot is still at 0', () => {
    const text = probe(at(4));
    expect(text).toContain('\nrecorded_not_scored_this_stage: auto_reaction · planned_reaction');
    expect(text).not.toContain('\nuntouched_this_stage:');
  });

  // router-guard, 22.12.2026 (N7): the "score it from the record" line lasts the
  // stage's first two questions. When the scores were never written, the slots
  // went back to "untouched" — but that line printed only once SOME slot was
  // touched, so a stage in which nothing was scored named them nowhere.
  it('after the stage’s first two questions, slots still at 0 are named as not yet asked — also when every slot is', () => {
    const asked = (n) => {
      const s = at(4);
      return { ...s, meta: { ...s.meta, questionCount: n } };
    };
    for (const n of [0, 1]) {
      const text = probe(asked(n));
      expect(text).toContain('\nrecorded_not_scored_this_stage: auto_reaction · planned_reaction');
      expect(text).not.toContain('\nuntouched_this_stage:');
    }
    for (const n of [2, 5]) {
      const text = probe(asked(n));
      expect(text).not.toContain('\nrecorded_not_scored_this_stage:');
      expect(text).toContain('\nuntouched_this_stage: auto_reaction · planned_reaction');
    }
  });

  it('a stage with nothing recorded and nothing scored says nothing at its start, and names its slots after two questions', () => {
    const empty = (n) => {
      const s = at(4, {}, createEventRecord());
      return { ...s, meta: { ...s.meta, questionCount: n } };
    };
    expect(probe(empty(0))).not.toContain('\nuntouched_this_stage:');
    expect(probe(empty(1))).not.toContain('\nuntouched_this_stage:');
    expect(probe(empty(2))).toContain('\nuntouched_this_stage: auto_reaction · planned_reaction');
    // never the barred slots, and never in the stage that decides
    const two = { ...at(2, {}, createEventRecord()), meta: { ...at(2).meta, questionCount: 3 } };
    expect(probe(two)).toMatch(/\nuntouched_this_stage: /);
    expect(probe(two)).not.toMatch(/untouched_this_stage:.*wound/);
    expect(probe(two)).not.toMatch(/untouched_this_stage:.*adhd_pattern/);
    const seven = { ...at(7, {}, createEventRecord()), meta: { ...at(7).meta, questionCount: 3 } };
    expect(probe(seven)).not.toContain('\nuntouched_this_stage:');
  });

  it('one slot is never on both lines, and a slot nothing was filed under stays untouched', () => {
    const text = probe(at(1, { trigger: 2 }));
    expect(text).toContain('\nuntouched_this_stage: timeline');
    expect(text).toContain('\nrecorded_not_scored_this_stage: status · auto_reaction');
  });

  it('a slot already scored is not named, whatever the record holds', () => {
    expect(recordedUnscored(at(4, { auto_reaction: 1, planned_reaction: 2 }), pack)).toEqual([]);
    expect(recordedUnscored(at(4, { auto_reaction: 'U' }), pack)).toEqual(['planned_reaction']);
  });

  it('not the cast’s slot, which the code scores from the cast, and nothing in the stage that decides', () => {
    expect(recordedUnscored(at(1), pack)).not.toContain('actors');
    const goal = mergeStances(told(), [{ id: 'g1', slot: 'stage7.goal', type: 'goal', actor: 'self', text: 'שיתנצל', source: 'stated' }]);
    expect(recordedUnscored(at(7, {}, goal), pack)).toEqual([]);
    expect(probe(at(7, {}, goal))).not.toContain('\nrecorded_not_scored_this_stage:');
    // the picture itself is still there, with the goal as a step
    expect(probe(at(7, {}, goal))).toContain('- goal [צעד]: שיתנצל');
  });

  it('nothing in the stage that decides, in a pack whose deciding stage marks no step', () => {
    // The four-stage pack puts no note on any slot, so here it is the stage test
    // alone that keeps a goal said earlier from being scored as the goal.
    const base = createState(four);
    const r = mergeStances(createEventRecord(), [{ id: 'g1', slot: 'stage4.goal', type: 'goal', actor: 'self', text: 'שיתנצל', source: 'stated' }], four);
    const inFour = { ...base, eventRecord: r, meta: { ...base.meta, currentStage: 4 } };
    expect(stagePicture(inFour, { stage: 4, pack: four }).map((row) => [row.slot, row.score, row.owned])).toEqual([['goal', 0, true]]);
    expect(recordedUnscored(inFour, four)).toEqual([]);
    // the same entry under a topic of a stage that does not decide is named
    const r1 = mergeBeats(createEventRecord(), [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'צעקת עליה', camera: true }], four);
    expect(recordedUnscored({ ...base, eventRecord: r1 }, four)).toEqual(['event']);
  });
});

describe('whose it is: what is not the person’s own is printed with a mark and counts for nothing (router-guard, 22.12.2026)', () => {
  // The interviewer's own offer, and a claim nobody owns. `unknown` is also what
  // an entry reads as when the registrar gave no source (eventRecord.js).
  const offered = () => {
    let r = createEventRecord();
    r = mergeStances(r, [
      { id: 'o1', slot: 'stage4.planned_reaction', type: 'want', actor: 'self', text: 'אולי לדבר איתו בארבע עיניים', source: 'inferred' },
      { id: 'o2', slot: 'stage2.causal', type: 'reading', actor: 'self', text: 'הוא עשה את זה בכוונה' },
      { id: 'o3', slot: 'stage2.wound', type: 'reading', actor: 'self', text: 'אתה מרגיש לא שווה', source: 'inferred' },
    ]);
    r = mergeEmotions(r, [
      { id: 'o4', slot: 'stage3.emotion', actor: 'self', name: 'בושה', intensity: 7, source: 'inferred' },
      { id: 'o5', slot: 'stage3.past_echo', actor: 'self', name: 'פחד ישן' },
    ]);
    return r;
  };

  it('each carries its mark — a feeling as a reading does', () => {
    expect(renderStagePicture(at(4, {}, offered()), { stage: 4, pack })).toContain(
      '- planned_reaction: אולי לדבר איתו בארבע עיניים (הצעת המראיין — טרם אומצה)'
    );
    expect(renderStagePicture(at(2, {}, offered()), { stage: 2, pack })).toContain('- causal: הוא עשה את זה בכוונה (לא ברור מי אמר)');
    const three = renderStagePicture(at(3, {}, offered()), { stage: 3, pack });
    expect(three).toContain('- emotion: בושה (7/10) (הצעת המראיין — טרם אומצה)');
    expect(three).toContain('- past_echo: פחד ישן (לא ברור מי אמר)');
  });

  it('a slot that holds nothing but these is not put to the interviewer as one to score from the record', () => {
    for (const n of [2, 3, 4]) {
      const s = at(n, {}, offered());
      expect(stagePicture(s, { stage: n, pack }).filter((row) => !row.barred).every((row) => row.owned === false)).toBe(true);
      expect(recordedUnscored(s, pack)).toEqual([]);
      expect(probe(s)).not.toContain('\nrecorded_not_scored_this_stage:');
    }
    // ...and stays with the slots that are asked, once the stage is under way
    expect(probe(at(4, { auto_reaction: 1 }, offered()))).toMatch(/\nuntouched_this_stage: planned_reaction/);
  });

  it('one thing of the person’s own is enough — its own, or what feeds it', () => {
    const mixed = mergeStances(offered(), [{ id: 'm1', slot: 'stage4.planned_reaction', type: 'want', actor: 'self', text: 'להתפטר', source: 'stated' }]);
    expect(recordedUnscored(at(4, {}, mixed), pack)).toEqual(['planned_reaction']);
    // fed only: the reaction told in stage 1 is a beat, and a beat has no claimant
    const fed = mergeBeats(offered(), [{ id: 'm2', slot: 'stage1.auto_reaction', actor: 'self', text: 'יצאת מהחדר', camera: true }]);
    expect(rowOf(at(4, {}, fed), 4, 'auto_reaction').owned).toBe(true);
    expect(recordedUnscored(at(4, {}, fed), pack)).toEqual(['auto_reaction']);
    // what the person attributes to another is theirs to say, and counts
    const attributed = mergeStances(createEventRecord(), [
      { id: 'm3', slot: 'stage5.intention', type: 'want', actor: 'boss', text: 'רצה להשפיל אותך', source: 'attributed' },
    ]);
    expect(recordedUnscored(at(5, {}, attributed), pack)).toEqual(['intention']);
  });

  it('a barred slot’s count is of what the person said: the interviewer’s own offer is not "נאמר"', () => {
    const s = at(2, {}, offered());
    expect(rowOf(s, 2, 'wound', { full: true })).toBeUndefined();
    expect(renderStagePicture(s, { stage: 2, pack, full: true })).not.toContain('- wound:');
    const both = mergeStances(offered(), [{ id: 'w1', slot: 'stage2.wound', type: 'reading', actor: 'self', text: WOUND, source: 'stated' }]);
    expect(rowOf(at(2, {}, both), 2, 'wound', { full: true })).toEqual({ slot: 'wound', barred: true, count: 1 });
  });

  it('and it has no line under what the last answer added, in its own stage or in any other', () => {
    for (const n of [2, 4]) {
      const text = renderDelta(createState(), at(n, {}, offered()), { pack });
      expect(text).not.toContain('הטקסט לא מוצג כאן');
      expect(text).not.toContain('אתה מרגיש לא שווה');
    }
  });

  it('when that is all the pass wrote, the block does not claim the record gained nothing (router-guard, 22.12.2026)', () => {
    const only = mergeStances(createEventRecord(), [
      { id: 'w0', slot: 'stage2.wound', type: 'reading', actor: 'self', text: 'אתה מרגיש לא שווה', source: 'inferred' },
    ]);
    const before = at(4, {}, createEventRecord());
    for (const n of [2, 4]) {
      const text = renderDelta({ ...before, meta: { ...before.meta, currentStage: n } }, at(n, {}, only), { pack });
      expect(text).toBe(`${DELTA} (hidden from user)\nלא נוסף לרשומה דבר משל המרואיין.`);
    }
    // …and a pass that wrote nothing at all still says so in the old words
    expect(renderDelta(before, before, { pack })).toBe(`${DELTA} (hidden from user)\nלא נוסף דבר לרשומה.`);
  });

  it('the drawing and the picture read ownership off one set', async () => {
    const { OWNED_SOURCES, SOURCES } = await import('../../src/core/vocabulary.js');
    expect([...OWNED_SOURCES]).toEqual(['stated', 'attributed']);
    expect([...SOURCES].filter((x) => !OWNED_SOURCES.has(x))).toEqual(['inferred', 'unknown']);
  });
});

describe('the way back to asking: a slot scored from the record is named only in the stage’s first questions (router-guard, 22.12.2026)', () => {
  const asked = (state, n) => ({ ...state, meta: { ...state.meta, questionCount: n } });

  it('the first questions of the stage name it as one to score; after them it is back with the untouched', () => {
    expect(RECORDED_UNSCORED_TURNS).toBe(2);
    const s = at(4, { planned_reaction: 1 });
    for (let n = 0; n < RECORDED_UNSCORED_TURNS; n++) {
      expect(recordedUnscored(asked(s, n), pack)).toEqual(['auto_reaction']);
      expect(probe(asked(s, n))).toContain('\nrecorded_not_scored_this_stage: auto_reaction');
      expect(probe(asked(s, n))).not.toContain('\nuntouched_this_stage:');
    }
    for (const n of [RECORDED_UNSCORED_TURNS, RECORDED_UNSCORED_TURNS + 1, 9]) {
      expect(recordedUnscored(asked(s, n), pack)).toEqual([]);
      const text = probe(asked(s, n));
      expect(text).not.toContain('\nrecorded_not_scored_this_stage:');
      // a model that never wrote the score is told to ask — the slot does not sit
      // at 0, off both lines, until the load guard
      expect(text).toContain('\nuntouched_this_stage: auto_reaction');
      // and the picture still shows what is known, for the question to rest on
      expect(text).toContain('- auto_reaction: גם תחת stage1.auto_reaction: יצאת מהחדר בלי מילה');
    }
  });

  it('a slot is never on both lines, on any question of the stage', () => {
    for (let n = 0; n < 6; n++) {
      const text = probe(asked(at(1, { trigger: 2 }), n));
      const untouched = (/\nuntouched_this_stage: (.*)/.exec(text)?.[1] ?? '').split(' · ').filter(Boolean);
      const unscored = (/\nrecorded_not_scored_this_stage: (.*)/.exec(text)?.[1] ?? '').split(' · ').filter(Boolean);
      expect(untouched.filter((k) => unscored.includes(k))).toEqual([]);
      // every slot at 0 is on exactly one of them (`actors` is at 0 here because
      // this state was put together by hand: in a turn the code derives it)
      expect([...untouched, ...unscored].sort()).toEqual(['actors', 'auto_reaction', 'status', 'timeline'].sort());
    }
  });

  it('the count is the stage’s own: a new stage starts over', () => {
    expect(recordedUnscored(asked(at(4), 0), pack)).toEqual(['auto_reaction', 'planned_reaction']);
  });
});

describe('the parents’ interview: every slot is a step until its structure is approved', () => {
  const parents = thinkTwiceParents;
  const filedEverywhere = () => {
    let r = createEventRecord();
    r = mergeBeats(
      r,
      parents.stages.flatMap((st) =>
        st.slots.filter((sl) => !sl.barred && sl.id !== 'board_presented').map((sl) => ({
          id: `${st.key}_${sl.id}`, slot: `${st.key}.${sl.id}`, actor: 'self', text: `נאמר על ${sl.id}`, camera: true,
        }))
      ),
      parents
    );
    return r;
  };
  const inStage = (n) => {
    const s = createState(parents);
    return { ...s, eventRecord: filedEverywhere(), meta: { ...s.meta, currentStage: n } };
  };

  it('nothing is scored from what was said before its stage, in any stage — the practice stage cannot close on its first turn', () => {
    for (let n = 1; n <= parents.stages.length; n++) {
      const s = inStage(n);
      expect(recordedUnscored(s, parents)).toEqual([]);
      const rows = stagePicture(s, { stage: n, pack: parents });
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.step === true)).toBe(true);
      expect(renderStagePicture(s, { stage: n, pack: parents })).toContain(' [צעד]: ');
      // the Router is where it was: nothing is covered, so nothing moves
      expect(route(s, parents)).toEqual({ decision: Decision.STAY });
    }
  });

  it('what was said is still shown, as the background of the question', () => {
    expect(renderStagePicture(inStage(8), { stage: 8, pack: parents })).toContain('- prevention_step [צעד]: נאמר על prevention_step');
  });
});

describe('the Router decides the same with a full record and with none, at every coverage that routes', () => {
  const bare = (s) => ({ ...s, eventRecord: createEventRecord() });
  const withMeta = (s, meta) => ({ ...s, meta: { ...s.meta, ...meta } });
  // A record with something under every slot of every stage, the barred ones too.
  const everything = () => {
    let r = told();
    r = mergeBeats(
      r,
      pack.stages.flatMap((st) => st.slots.filter((sl) => sl.id !== 'board_presented').map((sl) => ({
        id: `x_${st.key}_${sl.id}`, slot: `${st.key}.${sl.id}`, actor: 'self', text: `נאמר על ${sl.id}`, camera: true,
      })))
    );
    return r;
  };
  const full = (n) => Object.fromEntries(pack.stages[n - 1].slots.map((sl) => [sl.id, 2]));
  const same = (s, expected) => {
    expect(route(s, pack)).toEqual(expected);
    expect(route(bare(s), pack)).toEqual(expected);
  };

  it('full coverage moves on', () => {
    same(at(1, full(1), everything()), { decision: Decision.REQUEST_CONFIRMATION, nextStage: 2, reason: 'full_coverage' });
    same(at(3, full(3), everything()), { decision: Decision.REQUEST_CONFIRMATION, nextStage: 4, reason: 'full_coverage' });
  });

  it('most at 2, the rest at 1, and two turns with nothing new', () => {
    const s = withMeta(at(1, { ...full(1), status: 1 }, everything()), { saturationCount: 2 });
    same(s, { decision: Decision.REQUEST_CONFIRMATION, nextStage: 2, reason: 'exhausted' });
    // without the saturation it stays — a record full of material does not stand in for it
    same(withMeta(s, { saturationCount: 1 }), { decision: Decision.STAY });
  });

  it('a slot nobody scored holds the stage, whatever the record holds under it', () => {
    const s = withMeta(at(1, { ...full(1), status: 0 }, everything()), { saturationCount: 2 });
    same(s, { decision: Decision.STAY });
  });

  it('the load guards, the pack’s and the stage’s own', () => {
    same(withMeta(at(1, {}, everything()), { questionCount: 20 }), { decision: Decision.REQUEST_CONFIRMATION, nextStage: 2, reason: 'load_guard' });
    same(withMeta(at(1, {}, everything()), { questionCount: 19 }), { decision: Decision.STAY });
    same(withMeta(at(5, {}, everything()), { questionCount: 15 }), { decision: Decision.REQUEST_CONFIRMATION, nextStage: 6, reason: 'load_guard' });
    same(withMeta(at(5, {}, everything()), { questionCount: 14 }), { decision: Decision.STAY });
  });

  it('stage 5 waits for stage 2, whatever the record holds under stage 2', () => {
    same(at(4, full(4), everything()), { decision: Decision.STAY, reason: 'dependency_not_met' });
  });

  it('a muddled cast holds stage 1', () => {
    const s = { ...at(1, full(1), everything()), actorMap: { them: { label: 'הם', clear: false } } };
    same(s, { decision: Decision.STAY, reason: 'actors_unclear' });
  });

  it('the stage that decides: the board, the decision, the merge', () => {
    same(at(7, { goal: 1 }, everything()), { decision: Decision.SHOW_BOARD });
    same(at(7, { goal: 0 }, everything()), { decision: Decision.STAY });
    same(at(7, { goal: 2, board_presented: 2, sharp_decision: 2, package_test: 2 }, everything()), { decision: Decision.SESSION_COMPLETE });
    same(at(7, { goal: 2, board_presented: 2, sharp_decision: 2, package_test: 1 }, everything()), { decision: Decision.STAY });
    same(withMeta(at(7, { goal: 2, board_presented: 2 }, everything()), { mergeAttempt: 'real' }), {
      decision: Decision.REOPEN, targetStage: 6, reason: 'merge',
    });
  });
});

describe('where the picture goes, and where it never does', () => {
  it('the interviewer’s turn: after the whole story, before the bookkeeping, in the uncached half', () => {
    const parts = buildSystemPromptParts({ stage: 4, state: at(4) });
    expect(parts.stable).not.toContain(PICTURE);
    const text = parts.volatile;
    expect(text.indexOf('## המאורע כפי שנאסף עד כה')).toBeLessThan(text.indexOf(PICTURE));
    expect(text.indexOf(PICTURE)).toBeLessThan(text.indexOf('## STATE SUMMARY'));
  });

  it('the opener of a stage reads the picture of the stage it opens, redacted, and none of the scoring lines', () => {
    const opener = buildOpenerPrompt({ stage: 4, state: at(4) });
    expect(opener).toContain(PICTURE);
    expect(opener).toContain('- auto_reaction: גם תחת stage1.auto_reaction: יצאת מהחדר בלי מילה');
    expect(opener).not.toContain('\nrecorded_not_scored_this_stage:');
    expect(opener).not.toContain(DELTA);
    const two = buildOpenerPrompt({ stage: 2, state: at(2) });
    expect(two).not.toContain('- wound: נאמר');
    expect(two).not.toContain('הטקסט לא מוצג כאן');
    expect(two).not.toContain(WOUND);
  });

  it('the summary, the board and the registrar get neither block and neither line', () => {
    const s = at(4);
    for (const text of [buildSummaryPrompt({ state: s }), buildBoardPrompt({ state: s }), buildRegistrarPrompt({ state: s }).volatile]) {
      expect(text).not.toContain(PICTURE);
      expect(text).not.toContain(DELTA);
      expect(text).not.toContain('\nrecorded_not_scored_this_stage:');
    }
  });

  it('the stable half of the prompt does not move with the record', () => {
    expect(buildSystemPromptParts({ stage: 4, state: at(4) }).stable).toBe(
      buildSystemPromptParts({ stage: 4, state: { ...createState(), meta: { ...createState().meta, currentStage: 4 } } }).stable
    );
  });
});

describe('what the last answer added to the record', () => {
  const before = at(1);
  const grown = () => {
    let r = mergeBeats(told(), [
      { id: 'b4', slot: 'stage1.timeline', actor: 'self', text: 'חזרת לשולחן אחרי שעה', camera: true, phase: 'after' },
      { id: 'b2', slot: 'stage1.auto_reaction', actor: 'self', text: 'יצאת מהחדר וטרקת את הדלת' },
    ]);
    r = mergeEmotions(r, [{ id: 'e1', intensity: 9 }]);
    r = mergeSetting(r, { precedent: 'זה קרה גם בישיבה הקודמת', conditions: ['עומס לפני הגשה'] });
    return r;
  };
  const after = () => {
    let s = { ...before, eventRecord: grown() };
    s = { ...s, actorMap: { ...s.actorMap, dana: { label: 'דנה', relation: 'עמיתה', clear: true } } };
    s = mergeEdges(s, [{ from: 'beat:b1', to: 'beat:b2', kind: 'because', confirmed: true }], pack);
    s = mergeOpenForks(s, [{ id: 'f1', question: 'האם הוא התכוון לזה', options: ['כן', 'לא'] }]);
    return s;
  };

  it('names what is new and what was corrected, each with the slot it was filed under', () => {
    const d = recordDelta(before, after(), { pack });
    expect(d.changed.map((c) => [c.change, c.e.id])).toEqual([['updated', 'b2'], ['updated', 'e1'], ['new', 'b4']]);
    const text = renderDelta(before, after(), { pack });
    expect(text).toContain('- חדש · stage1.timeline: חזרת לשולחן אחרי שעה');
    expect(text).toContain('- עודכן (ניסוח) · stage1.auto_reaction: יצאת מהחדר וטרקת את הדלת');
    expect(text).toContain('- עודכן (עוצמה) · stage3.emotion: עלבון (9/10)');
  });

  it('a beat moved in time or aimed at someone else is a correction, and the line says which (router-guard, 22.12.2026)', () => {
    // The registrar setting the story straight — when it happened, toward whom —
    // is news even when not a word of the beat changed.
    const moved = { ...before, eventRecord: mergeBeats(told(), [{ id: 'b2', slot: 'stage1.auto_reaction', actor: 'self', text: 'יצאת מהחדר בלי מילה', phase: 'after' }]) };
    expect(recordDelta(before, moved, { pack }).changed.map((c) => [c.change, c.e.id, c.fields])).toEqual([['updated', 'b2', ['מתי']]]);
    expect(renderDelta(before, moved, { pack })).toContain('- עודכן (מתי) · stage1.auto_reaction: יצאת מהחדר בלי מילה');
    const aimed = { ...before, eventRecord: mergeBeats(told(), [{ id: 'b1', slot: 'stage1.trigger', actor: 'boss', text: 'אמר מול כולם שהדוח לא שווה', phase: 'during', toward: 'self' }]) };
    expect(renderDelta(before, aimed, { pack })).toContain('- עודכן (אל מי) · stage1.trigger:');
  });

  it('a reading that changed hands or kind is a correction too', () => {
    const adopted = { ...before, eventRecord: mergeStances(told(), [{ id: 's3', source: 'stated' }]) };
    expect(renderDelta(before, adopted, { pack })).toContain('- עודכן (של מי) · stage5.perspective: המנהל: היה לחוץ מהלקוח');
    const retyped = { ...before, eventRecord: mergeStances(told(), [{ id: 's1', type: 'goal' }]) };
    expect(renderDelta(before, retyped, { pack })).toContain('- עודכן (סוג) · stage4.planned_reaction: חלק ממך רוצה להתפטר');
    // and an entry reported again exactly as it stands is not news
    const same = { ...before, eventRecord: mergeStances(told(), [{ id: 's1', text: 'חלק ממך רוצה להתפטר' }]) };
    expect(renderDelta(before, same, { pack })).toBe(`${DELTA} (hidden from user)\nלא נוסף דבר לרשומה.`);
  });

  it('who joined the cast, what the setting gained, what the person related and what the story left open', () => {
    const text = renderDelta(before, after(), { pack });
    expect(text).toContain('- דמות חדשה: דנה (עמיתה)');
    expect(text).toContain('- תקדים: זה קרה גם בישיבה הקודמת');
    expect(text).toContain('- ברקע: עומס לפני הגשה');
    expect(text).toContain('- קשר שנאמר: ');
    expect(text).toContain('- נשאר פתוח בסיפור: האם הוא התכוון לזה');
    // the setting that was already there is not news
    expect(text).not.toContain('- מקום:');
  });

  it('a character that became clear is said; one that was always clear is not', () => {
    const was = { ...before, actorMap: { them: { label: 'הם', clear: false } } };
    const now = { ...before, actorMap: { them: { label: 'שני העמיתים', clear: true } } };
    expect(renderDelta(was, now, { pack })).toContain('- דמות שהתבהרה: שני העמיתים');
    expect(renderDelta(before, before, { pack })).not.toContain('דמות');
  });

  it('a relation that touches a barred slot has no line', () => {
    const s = mergeEdges(before, [{ from: 'stance:s2', to: 'beat:b1', kind: 'because', confirmed: true }], pack);
    expect(renderDelta(before, s, { pack })).not.toContain(WOUND);
    expect(recordDelta(before, s, { pack }).relations).toEqual([]);
  });

  it('reads the interview’s own pack when none is handed to it', () => {
    // The default is Think Twice: the barred slot is hidden without being told which.
    expect(renderDelta(before, after())).toBe(renderDelta(before, after(), { pack }));
    const text = renderDelta(createState(), at(4));
    expect(text).toContain('- חדש: נאמר (1), הטקסט לא מוצג כאן');
    expect(text).not.toContain(WOUND);
  });

  it('nothing new is said as nothing new', () => {
    expect(renderDelta(before, before, { pack })).toBe(`${DELTA} (hidden from user)\nלא נוסף דבר לרשומה.`);
  });

  it('an answer the registrar failed on is said to be missing from the story, not shown as nothing new', () => {
    const text = renderDelta(before, before, { pack, recorded: false });
    expect(text).toContain('התשובה האחרונה לא נרשמה');
    expect(text).not.toContain('לא נוסף דבר');
    // No promise that it will be: an answer the registrar could not fit into one
    // report is given up for good (session.js, `dropped`).
    expect(text).not.toContain('עוד לא');
    expect(text).not.toContain('עדיין');
  });

  it('a pass that caught up on earlier answers says the list holds more than the last one added', () => {
    const late = renderDelta(before, after(), { pack, caughtUp: 2 });
    expect(late.split('\n')[1]).toBe('הרשימה כוללת גם דברים מתשובות קודמות, שנרשמו רק עכשיו.');
    expect(late).toContain('- חדש · stage1.timeline: חזרת לשולחן אחרי שעה');
    expect(renderDelta(before, after(), { pack })).not.toContain('מתשובות קודמות');
    // nothing was added: nothing to qualify
    expect(renderDelta(before, before, { pack, caughtUp: 2 })).toBe(`${DELTA} (hidden from user)\nלא נוסף דבר לרשומה.`);
  });

  it('only the interviewer’s turn carries it, only when the turn says what it opened with, right after the story', () => {
    const state = after();
    expect(probe(state)).not.toContain(DELTA);
    const text = probe(state, { since: { state: before, recorded: true } });
    expect(text).toContain(DELTA);
    expect(text.indexOf('## המאורע כפי שנאסף עד כה')).toBeLessThan(text.indexOf(DELTA));
    expect(text.indexOf(DELTA)).toBeLessThan(text.indexOf(PICTURE));
    expect(probe(state, { since: { state: before, recorded: false } })).toContain('התשובה האחרונה לא נרשמה');
    expect(probe(state, { since: { state: before, recorded: true, caughtUp: 1 } })).toContain('מתשובות קודמות');
  });
});

describe('none of it is read by the Router, and none of it writes (limit 1)', () => {
  const frozen = (o) => {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) {
      Object.freeze(o);
      Object.values(o).forEach(frozen);
    }
    return o;
  };

  it('every renderer leaves the state as it found it', () => {
    const s = frozen(at(4, { planned_reaction: 1 }));
    expect(() => {
      stagePicture(s, { stage: 4, pack, full: true });
      renderStagePicture(s, { stage: 4, pack });
      recordedUnscored(s, pack);
      renderDelta(frozen(at(1)), s, { pack });
      buildSystemPrompt({ stage: 4, state: s, since: { state: at(1), recorded: true } });
      buildOpenerPrompt({ stage: 4, state: s });
    }).not.toThrow();
  });

  it('a stage whose every topic is already on record still waits for the interviewer’s scores', () => {
    // Stage 4, both slots at 0, both with material on record: the Router does not
    // move. The record is content; the score is the interviewer's (Ran, 22.12.2026).
    const s = at(4);
    expect(recordedUnscored(s, pack)).toEqual(['auto_reaction', 'planned_reaction']);
    expect(route(s, pack)).toEqual({ decision: Decision.STAY });
    const bare = { ...s, eventRecord: createEventRecord(), actorMap: {} };
    expect(route(bare, pack)).toEqual({ decision: Decision.STAY });
  });

  it('the same coverage routes the same with and without a record, in every stage', () => {
    for (let n = 1; n <= pack.stages.length; n++) {
      const s = at(n);
      const bare = { ...s, eventRecord: createEventRecord(), actorMap: s.actorMap };
      expect(route(s, pack)).toEqual(route(bare, pack));
    }
  });
});

describe('the turn loop hands the interviewer what its registrar just wrote', () => {
  const texts = { ...fourPrompts, stages: Object.fromEntries(four.stages.map((st) => [st.key, `[${st.key}]`])) };
  function scripted({ registrar = [{}], registrarFails = false } = {}) {
    const seen = [];
    let r = 0;
    const complete = async (req) => {
      seen.push(req);
      if (req.mode === 'registrar') {
        if (registrarFails) return { ok: true, raw: 'אני לא בטוח מה לרשום כאן.', message: null, evaluation: null, usage: null };
        return { ok: true, raw: JSON.stringify(registrar[Math.min(r++, registrar.length - 1)]), message: null, evaluation: null, usage: null };
      }
      if (req.mode === 'continuation') return { ok: true, raw: '{"continuation": false}', message: null, evaluation: null, usage: null };
      if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
      if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת?', evaluation: null, usage: null };
      return { ...parseResponse(JSON.stringify({ message: 'ומה קרה אחר כך?', evaluation: { new_info: true, slots: { event: 1 } } })), usage: null };
    };
    const e = createEngine({ pack: four, prompts: texts, complete });
    const turnPrompts = () =>
      seen.filter((q) => (q.mode ?? 'turn') === 'turn').map((q) => (typeof q.systemPrompt === 'string' ? q.systemPrompt : q.systemPrompt.volatile));
    return { e, seen, turnPrompts };
  }
  const BEAT = { id: 'b1', slot: 'stage1.event', actor: 'self', text: 'צעקת עליה במסדרון', camera: true, phase: 'during' };

  it('what the registrar recorded from this answer is in this turn’s prompt, as new and under its topic', async () => {
    const { e, turnPrompts } = scripted({ registrar: [{ beats: [BEAT] }, {}] });
    const r1 = await e.runTurn(e.createState(), [], 'צעקתי עליה במסדרון');
    const first = turnPrompts()[0];
    expect(first).toContain(DELTA);
    expect(first).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
    expect(first).toContain(`${PICTURE} (hidden from user)\n- event: צעקת עליה במסדרון`);

    // The next answer adds nothing: the story still holds the beat, and the delta says so.
    const history = [{ role: 'user', content: 'צעקתי עליה במסדרון' }, { role: 'assistant', content: r1.reply }];
    await e.runTurn(r1.nextState, history, 'זהו');
    const second = turnPrompts()[1];
    expect(second).toContain('לא נוסף דבר לרשומה.');
    expect(second).not.toContain('- חדש');
    expect(second).toContain('- event: צעקת עליה במסדרון');
  });

  it('a registrar that failed on the answer is said, so an empty story is not read as an empty answer', async () => {
    const { e, turnPrompts } = scripted({ registrarFails: true });
    const r = await e.runTurn(e.createState(), [], 'צעקתי עליה במסדרון');
    expect(r.registrar.error).toBeTruthy();
    expect(turnPrompts()[0]).toContain('התשובה האחרונה לא נרשמה');
  });

  it('an interview with no registrar gets neither block', async () => {
    const seen = [];
    const complete = async (req) => {
      seen.push(req);
      return { ...parseResponse(JSON.stringify({ message: 'ומה קרה אחר כך?', evaluation: { new_info: true } })), usage: null };
    };
    const { registrarAsk, ...rest } = texts;
    const e = createEngine({ pack: { ...four, map: { ...four.map, source: 'reported' } }, prompts: { ...rest, registrar: null }, complete });
    await e.runTurn(e.createState(), [], 'צעקתי עליה במסדרון');
    const text = seen[0].systemPrompt.volatile;
    expect(text).not.toContain(DELTA);
    expect(text).not.toContain(PICTURE);
  });

  // ── What the list is compared with (router-guard, 22.12.2026) ──
  // A scripted engine whose interviewer call can fail, and whose registrar can
  // answer in prose (a failed pass) on chosen calls.
  function outage({ registrar = [{}], turnFails = [] } = {}) {
    const seen = [];
    let r = 0;
    let t = 0;
    const complete = async (req) => {
      seen.push(req);
      if (req.mode === 'registrar') {
        const report = registrar[Math.min(r++, registrar.length - 1)];
        if (report === 'prose') return { ok: true, raw: 'אני לא בטוח מה לרשום כאן.', message: null, evaluation: null, usage: null };
        // A reply cut at its ceiling: what it was handed is given up (session.js).
        if (report === 'cut') return { ok: false, error: 'truncated', message: null, evaluation: null, usage: null, failure: { kind: 'truncated', status: 200 } };
        return { ok: true, raw: JSON.stringify(report), message: null, evaluation: null, usage: null };
      }
      if (req.mode === 'continuation') return { ok: true, raw: '{"continuation": false}', message: null, evaluation: null, usage: null };
      if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
      if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת?', evaluation: null, usage: null };
      if (turnFails.includes(t++)) {
        return { ok: false, error: 'x', message: 'שגיאה בחיבור למודל. נסה שוב.', evaluation: null, usage: null, failure: { kind: 'http', status: 529 } };
      }
      return { ...parseResponse(JSON.stringify({ message: 'ומה קרה אחר כך?', evaluation: { new_info: true, slots: { event: 1 } } })), usage: null };
    };
    const e = createEngine({ pack: four, prompts: texts, complete });
    const turnPrompts = () =>
      seen.filter((q) => (q.mode ?? 'turn') === 'turn').map((q) => (typeof q.systemPrompt === 'string' ? q.systemPrompt : q.systemPrompt.volatile));
    const registrarCalls = () => seen.filter((q) => q.mode === 'registrar').length;
    return { e, turnPrompts, registrarCalls };
  }
  const SECOND = { id: 'b2', slot: 'stage1.when', actor: 'self', text: 'זה היה אתמול בבוקר', camera: true, phase: 'during' };
  const SAID = 'צעקתי עליה במסדרון';

  it('the same words sent again after a lost turn: the list is what that answer added, not "nothing new"', async () => {
    const { e, turnPrompts, registrarCalls } = outage({ registrar: [{ beats: [BEAT] }], turnFails: [0] });
    const opened = e.createState();
    const lost = await e.runTurn(opened, [], SAID);
    expect(lost.lost).toBe(true);
    expect(lost.nextState.meta.lostTurn).toBe(1);
    // the turn tells the shell what it compared with, so guide mode shows the same
    expect(lost.since.state).toBe(opened);

    // what the shell keeps of it (lostTurn.js) is what the turn returned
    expect(lost.since).toEqual({ state: opened, recorded: true, caughtUp: 0 });

    // "נסה שוב": the same words, the same history — and what the lost turn returned
    const again = await e.runTurn(lost.nextState, [], SAID, { baseline: lost.since });
    expect(again.lost).toBeFalsy();
    expect(registrarCalls()).toBe(1); // not read twice
    const prompt = turnPrompts().at(-1);
    expect(prompt).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
    expect(prompt).not.toContain('לא נוסף דבר לרשומה.');
    expect(again.since).toEqual({ state: opened, recorded: true, caughtUp: 0 });
    expect(again.nextState.meta.lostTurn).toBeNull();
  });

  it('without that state — a file opened on a lost turn — the retry gets no list, rather than a wrong one', async () => {
    const { e, turnPrompts } = outage({ registrar: [{ beats: [BEAT] }], turnFails: [0] });
    const lost = await e.runTurn(e.createState(), [], SAID);
    const again = await e.runTurn(lost.nextState, [], SAID);
    expect(again.since).toBeNull();
    const prompt = turnPrompts().at(-1);
    expect(prompt).not.toContain(DELTA);
    // what is known under the stage's topics is still there
    expect(prompt).toContain('- event: צעקת עליה במסדרון');
  });

  it('new words typed after a lost turn: the list holds what both answers added', async () => {
    const { e, turnPrompts, registrarCalls } = outage({ registrar: [{ beats: [BEAT] }, { beats: [SECOND] }], turnFails: [0] });
    const opened = e.createState();
    const lost = await e.runTurn(opened, [], SAID);
    const history = [{ role: 'user', content: SAID }, { role: 'notice', content: lost.reply }];
    const next = await e.runTurn(lost.nextState, history, 'זה היה אתמול בבוקר', { baseline: lost.since });
    expect(registrarCalls()).toBe(2);
    const prompt = turnPrompts().at(-1);
    expect(prompt).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
    expect(prompt).toContain('- חדש · stage1.when: זה היה אתמול בבוקר');
    expect(next.since.state).toBe(opened);
  });

  // ── What the lost turn knew is what the retry says (router-guard, 22.12.2026) ──
  it('a lost turn whose pass was cut: the retry still says the answer was not recorded', async () => {
    const { e, turnPrompts, registrarCalls } = outage({ registrar: ['cut'], turnFails: [0] });
    const opened = e.createState();
    const lost = await e.runTurn(opened, [], SAID);
    expect(lost.lost).toBe(true);
    expect(lost.since).toMatchObject({ recorded: false });
    // the cut pass gave the lone turn up, so the record counts it as read and the
    // same words are not read again
    const again = await e.runTurn(lost.nextState, [], SAID, { baseline: lost.since });
    expect(registrarCalls()).toBe(1);
    const prompt = turnPrompts().at(-1);
    expect(prompt).toContain('התשובה האחרונה לא נרשמה');
    expect(prompt).not.toContain('לא נוסף דבר לרשומה.');
    expect(again.since).toMatchObject({ state: opened, recorded: false });
  });

  it('a lost turn whose pass caught up on an earlier answer: the retry keeps the line that says so', async () => {
    // turn 1: the registrar fails; turn 2: it records both answers, and the
    // interviewer's call fails
    const { e, turnPrompts, registrarCalls } = outage({ registrar: ['prose', 'prose', { beats: [BEAT, SECOND] }], turnFails: [1] });
    const r1 = await e.runTurn(e.createState(), [], SAID);
    const history = [{ role: 'user', content: SAID }, { role: 'assistant', content: r1.reply }];
    const lost = await e.runTurn(r1.nextState, history, 'זה היה אתמול בבוקר');
    expect(lost.lost).toBe(true);
    expect(lost.since).toMatchObject({ recorded: true, caughtUp: 1 });
    const calls = registrarCalls();
    const again = await e.runTurn(lost.nextState, history, 'זה היה אתמול בבוקר', { baseline: lost.since });
    expect(again.lost).toBeFalsy();
    expect(registrarCalls()).toBe(calls); // not read twice
    const prompt = turnPrompts().at(-1);
    expect(prompt).toContain('הרשימה כוללת גם דברים מתשובות קודמות, שנרשמו רק עכשיו.');
    expect(prompt).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
    expect(prompt).toContain('- חדש · stage1.when: זה היה אתמול בבוקר');
  });

  it('a retry that is lost again hands on what the first lost turn knew', async () => {
    const { e, turnPrompts } = outage({ registrar: [{ beats: [BEAT] }], turnFails: [0, 1] });
    const opened = e.createState();
    const first = await e.runTurn(opened, [], SAID);
    const second = await e.runTurn(first.nextState, [], SAID, { baseline: first.since });
    expect(second.lost).toBe(true);
    // the shell keeps the latest it was handed: it is the first one, carried on
    expect(second.since).toEqual(first.since);
    const third = await e.runTurn(second.nextState, [], SAID, { baseline: second.since });
    expect(third.lost).toBeFalsy();
    expect(turnPrompts().at(-1)).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
  });

  it('a file opened on a lost turn, and its retry lost again: still no list, never "nothing was added"', async () => {
    const { e, turnPrompts } = outage({ registrar: [{ beats: [BEAT] }], turnFails: [0, 1] });
    const lost = await e.runTurn(e.createState(), [], SAID);
    // the file is opened: nothing was kept. The retry is lost too, and returns no list to keep
    const again = await e.runTurn(lost.nextState, [], SAID);
    expect(again.lost).toBe(true);
    expect(again.since).toBeNull();
    // a shell that kept the opened state itself (as the shell did until 22.12.2026) is not believed
    for (const stale of [lost.nextState, { state: lost.nextState, recorded: true, caughtUp: 0 }]) {
      const third = await e.runTurn(again.nextState, [], SAID, { baseline: stale });
      expect(third.since).toBeNull();
      expect(turnPrompts().at(-1)).not.toContain(DELTA);
      expect(turnPrompts().at(-1)).not.toContain('לא נוסף דבר לרשומה.');
    }
  });

  it('a state kept from a lost turn is used only while a lost turn stands', async () => {
    const { e, turnPrompts } = outage({ registrar: [{ beats: [BEAT] }, { beats: [SECOND] }] });
    const opened = e.createState();
    const r1 = await e.runTurn(opened, [], SAID);
    const history = [{ role: 'user', content: SAID }, { role: 'assistant', content: r1.reply }];
    // a stale one handed in by mistake: no lost turn stands, so it is ignored
    const r2 = await e.runTurn(r1.nextState, history, 'זה היה אתמול בבוקר', { baseline: { state: opened, recorded: true, caughtUp: 0 } });
    const prompt = turnPrompts().at(-1);
    expect(prompt).toContain('- חדש · stage1.when: זה היה אתמול בבוקר');
    expect(prompt).not.toContain('- חדש · stage1.event:');
    expect(r2.since.state).toBe(r1.nextState);
  });

  it('a pass that failed and the one that caught up: the first says the answer is not in the story, the second that the list holds earlier answers too', async () => {
    const { e, turnPrompts } = outage({ registrar: ['prose', 'prose', { beats: [BEAT, SECOND] }] });
    const r1 = await e.runTurn(e.createState(), [], SAID);
    expect(r1.since).toMatchObject({ recorded: false, caughtUp: 0 });
    expect(turnPrompts()[0]).toContain('התשובה האחרונה לא נרשמה');
    const history = [{ role: 'user', content: SAID }, { role: 'assistant', content: r1.reply }];
    const r2 = await e.runTurn(r1.nextState, history, 'זה היה אתמול בבוקר');
    expect(r2.since).toMatchObject({ recorded: true, caughtUp: 1 });
    const prompt = turnPrompts()[1];
    expect(prompt).toContain('הרשימה כוללת גם דברים מתשובות קודמות, שנרשמו רק עכשיו.');
    expect(prompt).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
    expect(prompt).toContain('- חדש · stage1.when: זה היה אתמול בבוקר');
    // an ordinary turn after it has no such line
    const h3 = [...history, { role: 'user', content: 'זה היה אתמול בבוקר' }, { role: 'assistant', content: r2.reply }];
    await e.runTurn(r2.nextState, h3, 'זהו');
    expect(turnPrompts()[2]).not.toContain('מתשובות קודמות');
  });

  it('the turn’s decision is the same with a registrar that recorded and one that recorded nothing', async () => {
    const a = scripted({ registrar: [{ beats: [BEAT] }] });
    const b = scripted({ registrar: [{}] });
    const ra = await a.e.runTurn(a.e.createState(), [], 'צעקתי עליה במסדרון');
    const rb = await b.e.runTurn(b.e.createState(), [], 'צעקתי עליה במסדרון');
    expect(ra.decision).toBe(rb.decision);
    expect(ra.nextState.coverage).toEqual(rb.nextState.coverage);
    expect(ra.nextState.meta.saturationCount).toBe(rb.nextState.meta.saturationCount);
    expect(ra.nextState.meta.questionCount).toBe(rb.nextState.meta.questionCount);
    expect(ra.nextState.meta.currentStage).toBe(rb.nextState.meta.currentStage);
  });
});
