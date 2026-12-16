// What the interviewer's turn prompt gained on 16.12.2026, both from the live run
// of 8.12.2026 (docs/test-plan.md §ו):
//   · `untouched_this_stage` — the slots of this stage still at 0, once the stage
//     is under way: five personas of six stayed in stage 1 because one slot nobody
//     asked about held it;
//   · the questions it asked before the messages it reads (fix plan 23.11.2026,
//     א1): a question answered ten turns ago could be asked again as new.
// Both are the interviewer's alone — never the summary's, the opener's, the
// board's or the registrar's — and neither is ever read by the Router.

import { describe, it, expect } from 'vitest';
import { createState } from '../../src/core/state.js';
import {
  buildSystemPromptParts,
  buildSummaryPrompt,
  buildOpenerPrompt,
  buildRegistrarPrompt,
  earlierQuestions,
  questionSentence,
  formatHistory,
  EARLIER_QUESTIONS_MAX,
} from '../../src/core/promptBuilder.js';
import { route } from '../../src/core/router.js';
import { four, prompts } from '../helpers/four-stage.js';

const at = (stage, cov) => {
  const s = createState(four);
  return { ...s, meta: { ...s.meta, currentStage: stage }, coverage: { ...s.coverage, [`stage${stage}`]: { ...s.coverage[`stage${stage}`], ...cov } } };
};
const probe = (state, history) => buildSystemPromptParts({ stage: state.meta.currentStage, state, prompts, pack: four, history }).volatile;

describe('untouched_this_stage', () => {
  it('names the slots still at 0 once some slot of the stage is touched', () => {
    expect(probe(at(1, { event: 2 }))).toContain('\nuntouched_this_stage: when');
  });

  it('says nothing at the start of a stage, when every slot is untouched, or when none is', () => {
    expect(probe(at(1, {}))).not.toContain('untouched_this_stage');
    expect(probe(at(1, { event: 2, when: 1 }))).not.toContain('untouched_this_stage');
  });

  it('an Unknown is a final value, not an untouched slot', () => {
    expect(probe(at(1, { event: 2, when: 'U' }))).not.toContain('untouched_this_stage');
  });

  it('never names a barred slot', () => {
    const text = probe(at(2, { people: 2 }));
    expect(text).toContain('untouched_this_stage: reading');
    expect(text).not.toMatch(/untouched_this_stage:.*hidden_hurt/);
  });

  it('never in the stage that decides, whose slots the code owns', () => {
    expect(probe(at(4, { goal: 2 }))).not.toContain('untouched_this_stage');
  });

  it('only in the interviewer’s turn prompt', () => {
    const s = at(1, { event: 2 });
    expect(buildSummaryPrompt({ state: s, prompts, pack: four })).not.toContain('untouched_this_stage');
    expect(buildOpenerPrompt({ stage: 1, state: s, prompts, pack: four })).not.toContain('untouched_this_stage');
    expect(buildRegistrarPrompt({ state: s, prompts, pack: four }).volatile).not.toContain('untouched_this_stage');
  });

  it('the Router decides the same with or without it: it reads the coverage, never the line', () => {
    const s = at(1, { event: 2 });
    probe(s);
    expect(route(s, four)).toEqual(route(at(1, { event: 2 }), four));
  });
});

describe('the questions the interviewer asked before what it can see', () => {
  const conversation = (n) =>
    Array.from({ length: n }, (_, i) => [
      { role: 'assistant', content: `הבנתי. שאלה מספר ${i + 1}?` },
      { role: 'user', content: `תשובה ${i + 1}` },
    ]).flat();

  it('questionSentence takes the sentence that carries the last question', () => {
    expect(questionSentence('הבנתי. ומה קרה אז?')).toBe('ומה קרה אז?');
    expect(questionSentence('אני שומע.\nמי היה שם?')).toBe('מי היה שם?');
    expect(questionSentence('כשאמרה "מה אתה רוצה?" — מה ענית?')).toBe('כשאמרה "מה אתה רוצה?" — מה ענית?');
    expect(questionSentence('אין כאן שאלה.')).toBe('');
  });

  it('are the ones older than the messages it reads, newest last', () => {
    const history = conversation(6);
    const inView = formatHistory(history).filter((m) => m.role === 'assistant').map((m) => questionSentence(m.content));
    const earlier = earlierQuestions(history);
    expect(earlier).toEqual(['שאלה מספר 1?', 'שאלה מספר 2?', 'שאלה מספר 3?', 'שאלה מספר 4?']);
    for (const q of earlier) expect(inView).not.toContain(q);
    // The opening question is never in what it reads (formatHistory starts at the
    // person's first turn), so it is listed even in a short conversation.
    expect(earlierQuestions(conversation(2))).toEqual(['שאלה מספר 1?']);
    expect(earlierQuestions(null)).toEqual([]);
  });

  it('together with what it reads, cover every question it asked — none falls between the two', () => {
    // router-guard, 16.12.2026: the window starts at the person's first turn in
    // the last six, so the interviewer line just before it was in neither list.
    for (const n of [3, 4, 5, 6, 7, 9]) {
      const history = conversation(n);
      const inView = formatHistory(history).filter((m) => m.role === 'assistant').map((m) => questionSentence(m.content));
      const all = history.filter((m) => m.role === 'assistant').map((m) => questionSentence(m.content));
      expect([...earlierQuestions(history), ...inView]).toEqual(all);
    }
  });

  it('are bounded, and a question asked twice in a row is listed once', () => {
    expect(earlierQuestions(conversation(30))).toHaveLength(EARLIER_QUESTIONS_MAX);
    const twice = [
      { role: 'assistant', content: 'מי היה שם?' },
      { role: 'user', content: 'לא יודע' },
      { role: 'assistant', content: 'מי היה שם?' },
      ...conversation(4),
    ];
    expect(earlierQuestions(twice)).toEqual(['מי היה שם?', 'שאלה מספר 1?', 'שאלה מספר 2?']);
  });

  it('a notice of a lost turn is not a question of the interviewer’s', () => {
    const withNotice = [{ role: 'notice', content: 'משהו השתבש?' }, ...conversation(5)];
    expect(earlierQuestions(withNotice)).not.toContain('משהו השתבש?');
  });

  it('reach the interviewer’s turn prompt, and nobody else’s', () => {
    const history = conversation(6);
    const s = at(1, {});
    expect(probe(s, history)).toContain('## שאלות ששאלת קודם בשיחה (hidden from user)\n- שאלה מספר 1?');
    expect(probe(s, null)).not.toContain('שאלות ששאלת קודם');
    expect(buildSummaryPrompt({ state: s, prompts, pack: four })).not.toContain('שאלות ששאלת קודם');
    expect(buildRegistrarPrompt({ state: s, prompts, pack: four }).volatile).not.toContain('שאלות ששאלת קודם');
  });

  it('are rebuilt from the history every turn and never kept in the state', () => {
    const s = at(1, {});
    probe(s, conversation(8));
    expect(JSON.stringify(s)).not.toContain('שאלה מספר');
  });
});
