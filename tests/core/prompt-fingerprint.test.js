// Prompt fingerprints — the guard for the engine/pack split.
//
// docs/interview-platform-plan.md, phase 1: Think Twice's configuration moves out
// of the core and into a pack, and the exit condition is that THE ASSEMBLED
// PROMPTS DO NOT CHANGE BY ONE BYTE. Routing is covered by the transition matrix;
// this covers the other half of what the model sees. A reordered block, a lost
// separator or a stage prompt wired to the wrong stage all change a hash here,
// while every behavioural test can stay green.
//
// Hashes, not the texts: the probe prompt alone is ~100KB per stage. When one of
// these fails, the change is real — diff the assembled prompt before and after
// rather than updating the snapshot. Updating it is correct only when a prompt
// was changed on purpose (prompt-editor, then golden scripts + judge).

import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { OPENER_NUDGE } from '../../src/core/promptBuilder.js';
import { prompts as adultPrompts } from '../helpers/engine.js';
// Composed the way the app composes them: the pack's texts, injected.
import {
  buildSystemPromptParts,
  buildRegistrarPrompt,
  buildSummaryPrompt,
  buildOpenerPrompt,
  buildBoardPrompt,
} from '../helpers/engine.js';
import {
  createState,
  mergeActorMap,
  mergeNodes,
  mergeEdges,
  mergeGroups,
  mergeOpenForks,
  addFindings,
} from '../../src/core/state.js';
import { mergeBeats, mergeStances, mergeEmotions, mergeSetting } from '../../src/core/eventRecord.js';
import { signpostForStage } from '../../src/content/signposting.js';

const fp = (text) =>
  typeof text === 'string'
    ? `${text.length}:${createHash('sha256').update(text).digest('hex').slice(0, 16)}`
    : `<${typeof text}>`;

const parts = (p) => (typeof p === 'string' ? fp(p) : { stable: fp(p.stable), volatile: fp(p.volatile) });

// Every branch summarizeState and renderEvent can take: cast, forks, nodes, edges,
// groups, saved threads, findings, and a ledger that holds a wound — so the
// redacted and the full account differ, and both are pinned.
function richState() {
  let s = createState();
  s = mergeActorMap(s, [
    { id: 'supplier', label: 'הספק', role: 'מביא את הבשר', relation: 'ספק', clear: true },
    { id: 'chef', label: 'הסו-שף', role: 'עד', relation: 'עמית', clear: false },
  ]);
  s = mergeOpenForks(s, [{ id: 'f1', question: 'האם יחזור למשמרת?', options: ['כן', 'לא'] }]);
  s = mergeNodes(s, [
    { id: 'meat_bad', label: 'בשר לא איכותי', slot: 'stage1.trigger', scale: 'episode' },
    { id: 'kitchen', label: 'המטבח בלחץ', slot: 'stage2.causal', scale: 'ongoing' },
  ]);
  s = mergeEdges(s, [{ from: 'meat_bad', to: 'stage1.auto_reaction', kind: 'because', confirmed: true }]);
  s = mergeGroups(s, [
    { id: 'work', label: 'העבודה', kind: 'community', members: ['actor:supplier', 'actor:chef'] },
  ]);
  s = addFindings(s, 'stage1', 'trigger', ['הבשר הגיע לא באיכות שסוכמה']);
  let r = s.eventRecord;
  r = mergeSetting(r, { place: 'במטבח', time: 'באמצע המשמרת', conditions: ['לחץ קבוע'] });
  r = mergeBeats(r, [
    { id: 'b1', slot: 'stage1.trigger', actor: 'supplier', text: 'הביא בשר', camera: true, phase: 'during' },
    { id: 'b2', slot: 'stage1.auto_reaction', actor: 'self', text: 'עזב את המטבח', camera: true, phase: 'during' },
  ]);
  r = mergeStances(r, [
    { id: 's1', slot: 'stage2.causal', type: 'reading', actor: 'supplier', text: 'חשב שלא אשים לב', source: 'stated' },
    { id: 's2', slot: 'stage2.wound', type: 'reading', actor: 'self', text: 'אני לא מספיק טוב', source: 'stated' },
  ]);
  r = mergeEmotions(r, [
    { id: 'e1', slot: 'stage3.emotion', actor: 'self', name: 'עלבון', granular: true, intensity: 8 },
  ]);
  return {
    ...s,
    eventRecord: r,
    basket: [{ text: 'לדבר עם הספק מחר' }, { text: 'לחזור למשמרת' }],
    coverage: { ...s.coverage, stage1: { ...s.coverage.stage1, trigger: 2, timeline: 1, status: 'U' } },
    meta: {
      ...s.meta,
      questionCount: 4,
      saturationCount: 1,
      resistanceFlag: 'flight',
      questionAperture: 'closed',
      savedThreads: [{ topic: 'הבוס הקודם', stage: 1 }],
    },
  };
}

const atStage = (state, n) => ({ ...state, meta: { ...state.meta, currentStage: n } });
const STAGES = [1, 2, 3, 4, 5, 6, 7];

// Everything the model can read in this interview, by name — fresh and rich where
// the state reaches the prompt.
function everyPrompt() {
  const fresh = createState();
  const rich = richState();
  const out = {};
  for (const n of STAGES) {
    for (const [kind, state] of [['fresh', fresh], ['rich', rich]]) {
      const p = buildSystemPromptParts({ stage: n, state: atStage(state, n) });
      out[`probe.stage${n}.${kind}`] = `${p.stable}\n${p.volatile}`;
    }
    out[`opener.stage${n}`] = buildOpenerPrompt({ stage: n, state: atStage(rich, n) });
    out[`opener.stage${n}.reopen`] = buildOpenerPrompt({ stage: n, state: atStage(rich, n), situation: 'חזרה לשלב' });
  }
  for (const [kind, state] of [['fresh', fresh], ['rich', rich]]) {
    const r = buildRegistrarPrompt({ state });
    out[`registrar.${kind}`] = `${r.stable}\n${r.volatile}`;
  }
  out.summary = buildSummaryPrompt({ state: rich });
  out.board = buildBoardPrompt({ state: atStage(rich, 7) });
  return out;
}

describe('prompt fingerprints (engine/pack split must not move a byte)', () => {
  // Every text opens with a header the model must never read — its version line
  // and history (evaluator.md's runs to 57 lines). The pack's mapping strips it
  // (src/packs/text.js); until 24.10.2026 the adult mapping did not, and the
  // headers of evaluator, registrar, summary, opener and board reached the model.
  // The parents' test has had this assertion since 16.10.2026.
  it('no author note or any other comment reaches the model', () => {
    const all = everyPrompt();
    expect(Object.keys(all).length).toBe(STAGES.length * 4 + 4);
    for (const [name, text] of Object.entries(all)) {
      expect(text.includes('<!--'), `${name} carries a comment the model would read`).toBe(false);
    }
  });

  // A fingerprint of a state that never reaches the prompt pins nothing, so the
  // fixture proves it exercises the account and both sides of the redaction.
  it('the rich fixture reaches the account, redacted and full', () => {
    const rich = atStage(richState(), 2);
    const probe = buildSystemPromptParts({ stage: 2, state: rich }).volatile;
    expect(probe).toContain('במטבח');
    expect(probe).toContain('אני לא מספיק טוב');
    expect(buildSummaryPrompt({ state: rich })).not.toContain('אני לא מספיק טוב');
  });

  it('the probe prompt, every stage, empty and rich', () => {
    const out = {};
    for (const n of STAGES) {
      out[`stage${n}.fresh`] = parts(buildSystemPromptParts({ stage: n, state: atStage(createState(), n) }));
      out[`stage${n}.rich`] = parts(buildSystemPromptParts({ stage: n, state: atStage(richState(), n) }));
    }
    expect(out).toMatchSnapshot();
  });

  it('the registrar, summary, opener and board prompts', () => {
    const rich = richState();
    const out = {
      registrar: parts(buildRegistrarPrompt({ state: rich })),
      summary: fp(buildSummaryPrompt({ state: rich })),
      board: fp(buildBoardPrompt({ state: atStage(rich, 7) })),
    };
    for (const n of STAGES) {
      out[`opener.stage${n}`] = fp(buildOpenerPrompt({ stage: n, state: atStage(rich, n) }));
      out[`opener.stage${n}.reopen`] = fp(
        buildOpenerPrompt({ stage: n, state: atStage(rich, n), situation: 'חזרה לשלב' })
      );
    }
    expect(out).toMatchSnapshot();
  });

  it('the fixed texts: nudges and static signposts', () => {
    // The summary nudge is the pack's own text since 24.10.2026 (summary-nudge.md).
    // The registrar ask (registrar-ask.md, 8.12.2026) is printed by the code under
    // its heading on the one turn a clarification is handed to the interviewer; the
    // fixtures above carry none, so it is pinned here as the text it is.
    const out = {
      summaryNudge: fp(adultPrompts.summaryNudge),
      openerNudge: fp(OPENER_NUDGE),
      registrarAsk: fp(adultPrompts.registrarAsk),
      // The intake agent's text (16.12.2026): its call carries nothing else, so no
      // prompt above pins it.
      intake: fp(adultPrompts.intake),
      // An answer that continues in a second message (fix plan ה3; 16.12.2026):
      // the check's text, whose call carries nothing else, and the note the code
      // prints on a turn the check said yes to — the fixtures above carry no such
      // turn, so both are pinned as the texts they are.
      continuation: fp(adultPrompts.continuation),
      continuationNote: fp(adultPrompts.continuationNote),
    };
    for (const n of [...STAGES, 8]) out[`signpost.${n}`] = fp(signpostForStage(n));
    expect(adultPrompts.registrarAsk.includes('<!--')).toBe(false);
    expect(adultPrompts.intake.includes('<!--')).toBe(false);
    expect(adultPrompts.continuation.includes('<!--')).toBe(false);
    expect(adultPrompts.continuationNote.includes('<!--')).toBe(false);
    expect(out).toMatchSnapshot();
  });

  // The intake's background block (intake.js, renderIntake), for each form of
  // address and with an answer that went into the story: the fixtures above have
  // no intake answers, so nothing else pins what every prompt now opens with.
  it('the background block from the intake, each form of address, full and points only', () => {
    const answered = (gender, eventAnswer) => {
      const s = createState();
      return {
        ...s,
        intake: {
          step: 6,
          done: true,
          answers: {
            name: { value: 'נועה', text: 'נועה' },
            gender: { value: gender, text: gender === 'female' ? 'נקבה' : gender === 'male' ? 'זכר' : 'לא מעוניין/ת לענות' },
            age: { value: '33', text: '33' },
            event: eventAnswer,
            when: { value: 'אתמול בערב', text: 'אתמול בערב', point: 'אתמול בערב' },
            reacted: { value: 'followup', text: 'כן, אבל נדרשת תגובת המשך' },
          },
        },
      };
    };
    const told = { value: 'בארוחת החג אחי צעק עליי ואז יצאתי', text: 'בארוחת החג אחי צעק עליי ואז יצאתי', details: true, point: 'ריב עם אחי בארוחת החג' };
    const plain = { value: 'ריב עם אחי', text: 'ריב עם אחי' };
    const out = {};
    for (const g of ['male', 'female', 'undisclosed']) {
      out[`probe.${g}`] = parts(buildSystemPromptParts({ stage: 1, state: answered(g, told) }));
      out[`summary.${g}`] = fp(buildSummaryPrompt({ state: answered(g, plain) }));
    }
    expect(out).toMatchSnapshot();
  });

  it('the shape of a fresh StateDocument (key order reaches the prompt)', () => {
    expect(fp(JSON.stringify(createState()))).toMatchSnapshot();
  });
});
