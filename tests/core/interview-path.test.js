// The interview's path in words, for the interviewer's own turn (Ran, 16.12.2026):
// asked "ומה עכשיו?" about the interview, it says where we are and what is next,
// and on request the whole process — what we did, where we are, what is ahead.
// The line is built from the pack's stage labels, so it is the interview being run.

import { describe, it, expect } from 'vitest';
import { interviewPath, buildSystemPromptParts, buildSummaryPrompt, buildOpenerPrompt, buildBoardPrompt, buildRegistrarPrompt } from '../../src/core/promptBuilder.js';
import { thinkTwiceAdult as adult } from '../../src/packs/think-twice-adult/pack.js';
import { thinkTwiceAdultPrompts as prompts } from '../../src/packs/think-twice-adult/prompts.js';
import { createState } from '../../src/core/state.js';

describe('interview_path', () => {
  it('says what we did, where we are and what is ahead, in the pack\'s own words', () => {
    expect(interviewPath(adult, 1)).toBe('עכשיו — מה קרה | אחר כך — איך הבנת את זה · מה הרגשת · איך הגבת · זווית אחרת · מה אפשר לעשות · מה תבחר');
    expect(interviewPath(adult, 3)).toBe('עברנו — מה קרה · איך הבנת את זה | עכשיו — מה הרגשת | אחר כך — איך הגבת · זווית אחרת · מה אפשר לעשות · מה תבחר');
    expect(interviewPath(adult, 7)).toBe('עברנו — מה קרה · איך הבנת את זה · מה הרגשת · איך הגבת · זווית אחרת · מה אפשר לעשות | עכשיו — מה תבחר');
  });

  // Every prompt but the interviewer's turn, in both interviews and every stage
  // (router-guard, 16.12.2026). The guidelines name the line; only the turn
  // prompt carries it.
  it('is in the interviewer\'s turn prompt only', async () => {
    const { thinkTwiceParents: parents } = await import('../../src/packs/think-twice-parents/pack.js');
    const { thinkTwiceParentsPrompts: parentPrompts } = await import('../../src/packs/think-twice-parents/prompts.js');
    const flat = (p) => (typeof p === 'string' ? p : `${p?.stable ?? ''}\n${p?.volatile ?? ''}`);
    for (const [pack, texts] of [[adult, prompts], [parents, parentPrompts]]) {
      for (let stage = 1; stage <= pack.stages.length; stage++) {
        const state = { ...createState(pack), meta: { ...createState(pack).meta, currentStage: stage } };
        const line = `\ninterview_path: ${interviewPath(pack, stage)}`;
        expect(flat(buildSystemPromptParts({ stage, state, prompts: texts, pack }))).toContain(line);
        for (const other of [
          buildSummaryPrompt({ state, prompts: texts, pack }),
          buildOpenerPrompt({ stage, state, prompts: texts, pack }),
          buildOpenerPrompt({ stage, state, situation: 'reopen', prompts: texts, pack }),
          buildBoardPrompt({ state, prompts: texts, pack }),
          ...(texts.registrar ? [buildRegistrarPrompt({ state, prompts: texts, pack })] : []),
        ]) expect(flat(other)).not.toContain('\ninterview_path:');
      }
    }
  });
});
