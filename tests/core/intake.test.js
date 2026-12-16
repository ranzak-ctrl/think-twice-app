// The intake (Ran, 16.12.2026; src/core/intake.js): background questions asked
// before the story, one at a time, no chat. On a pack that is not Think Twice, so
// what is pinned is the engine's behaviour, not one interview's wording.

import { describe, it, expect } from 'vitest';
import { createEngine } from '../../src/core/engine.js';
import { createState, importState } from '../../src/core/state.js';
import { validatePack, validatePrompts } from '../../src/core/pack.js';
import { route, Decision } from '../../src/core/router.js';
import {
  pendingIntake,
  addressOf,
  readAnswer,
  renderIntake,
  intakeBackground,
  parseIntakeJudgement,
  selfLabelFor,
} from '../../src/core/intake.js';
import { buildSystemPromptParts, buildSummaryPrompt, buildRegistrarPrompt } from '../../src/core/promptBuilder.js';
import { buildMap } from '../../src/core/storyMap.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

const intake = {
  questions: [
    { id: 'name', kind: 'text', label: 'שם', ask: 'איך קוראים לך?', map: 'self' },
    {
      id: 'gender',
      kind: 'choice',
      label: 'מגדר',
      ask: 'מה המין שלך?',
      address: true,
      options: [
        { id: 'male', text: 'זכר', address: 'male' },
        { id: 'female', text: 'נקבה', address: 'female' },
        { id: 'other', text: 'אחר', address: 'neutral', other: true },
        { id: 'undisclosed', text: 'לא מעוניין/ת לענות', address: 'neutral' },
      ],
    },
    { id: 'age', kind: 'text', label: 'גיל', ask: { male: 'בן כמה אתה?', female: 'בת כמה את?', neutral: 'מה הגיל שלך?' }, numeric: true, map: 'self' },
    { id: 'event', kind: 'text', label: 'האירוע', ask: 'על איזה אירוע אנחנו מדברים? (בשורה אחת)', probe: true, map: 'title' },
    { id: 'when', kind: 'text', label: 'מתי', ask: 'מתי הוא התרחש?', probe: true, map: 'fact', mapLabel: 'מתי' },
    {
      id: 'reacted',
      kind: 'choice',
      label: 'האם כבר הגיב',
      ask: 'האם כבר הגבת?',
      map: 'fact',
      mapLabel: 'כבר הגבת?',
      options: [
        { id: 'yes', text: 'כן' },
        { id: 'no', text: 'לא' },
        { id: 'followup', text: 'כן, אבל נדרשת תגובת המשך' },
      ],
    },
  ],
  redirect: 'אני רוצה לשמוע הכל, אבל לפני שנתחיל אני רוצה קצת רקע.',
};
const withIntake = { ...four, map: { ...four.map, source: 'record' }, intake };
const texts = { ...fourPrompts, intake: '[intake agent]' };

// A model that answers the intake agent from a script, and records every call.
function scripted(judgements = []) {
  const calls = [];
  let i = 0;
  const complete = async (req) => {
    calls.push(req);
    if (req.mode === 'intake') {
      const j = judgements[Math.min(i++, judgements.length - 1)] ?? { details: false, point: '' };
      if (j.fail) return { ok: false, failure: { kind: 'network', mode: 'intake' }, usage: null };
      return { ok: true, raw: JSON.stringify(j), usage: { input_tokens: 10, output_tokens: 3 } };
    }
    return { ok: true, raw: '{}', message: 'ש?', evaluation: null };
  };
  return { complete, calls };
}

async function answerAll(e, state, answers) {
  let s = state;
  const outs = [];
  for (const a of answers) {
    const out = await e.answerIntake(s, a);
    outs.push(out);
    s = out.nextState;
  }
  return { state: s, outs };
}

const DANA = [{ value: 'דנה' }, { value: 'female' }, { value: '34' }, { value: 'ריב עם הבת בארוחת החג' }, { value: 'אתמול בערב' }, { value: 'followup' }];

describe('the intake, one question at a time', () => {
  it('asks Ran’s questions in order, and is over after the last', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    let s = e.createState();
    const asked = [];
    for (const a of DANA) {
      asked.push(e.intakeQuestion(s).id);
      s = (await e.answerIntake(s, a)).nextState;
    }
    expect(asked).toEqual(['name', 'gender', 'age', 'event', 'when', 'reacted']);
    expect(e.intakeQuestion(s)).toBeNull();
    expect(s.intake.done).toBe(true);
  });

  it('the gender answer sets the form of address, and what is asked after it follows', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const first2 = async (gender) => (await answerAll(e, e.createState(), [{ value: 'נ' }, gender])).state;
    expect(e.intakeQuestion(await first2({ value: 'female' })).ask).toBe('בת כמה את?');
    expect(e.intakeQuestion(await first2({ value: 'male' })).ask).toBe('בן כמה אתה?');
    expect(e.intakeQuestion(await first2({ value: 'undisclosed' })).ask).toBe('מה הגיל שלך?');
    const other = await first2({ value: 'other', other: 'א-בינארי' });
    expect(addressOf(other, withIntake)).toBe('neutral');
    expect(other.intake.answers.gender).toEqual({ value: 'other', text: 'א-בינארי', other: 'א-בינארי' });
    // Before the question, neutral.
    expect(e.addressOf(e.createState())).toBe('neutral');
  });

  it('an empty text, an unknown option or no intake at all are not answers', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const s = e.createState();
    expect((await e.answerIntake(s, { value: '   ' })).invalid).toBe(true);
    const s1 = (await e.answerIntake(s, { value: 'דנה' })).nextState;
    expect((await e.answerIntake(s1, { value: 'dragon' })).invalid).toBe(true);
    expect(readAnswer(null, { value: 'x' })).toBeNull();
    const plain = createEngine({ pack: four, prompts: fourPrompts, complete: scripted().complete });
    expect(plain.createState().intake).toBeNull();
    expect(plain.intakeQuestion(plain.createState())).toBeNull();
  });

  it('moves nothing the Router reads: not a stage, a count, a slot', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const s0 = e.createState();
    const { state } = await answerAll(e, s0, DANA);
    expect(state.coverage).toEqual(s0.coverage);
    expect(state.meta.currentStage).toBe(1);
    expect(state.meta.questionCount).toBe(0);
    expect(state.meta.saturationCount).toBe(0);
    expect(route(state, withIntake)).toEqual(route(s0, withIntake));
  });
});

describe('every typed answer passes the safety check first', () => {
  it('acute distress in a free answer stops the interview, before the intake agent is called', async () => {
    const { complete, calls } = scripted();
    const e = createEngine({ pack: withIntake, prompts: texts, complete });
    const { state } = await answerAll(e, e.createState(), DANA.slice(0, 3));
    const out = await e.answerIntake(state, { value: 'אני רוצה למות' });
    expect(out.decision).toBe(Decision.SAFETY_STOP);
    expect(out.reply).toMatch(/ער"ן/);
    expect(out.nextState.meta.safetyFlag).toBe(true);
    expect(out.nextState.meta.decisionLog.at(-1)).toMatchObject({ decision: Decision.SAFETY_STOP, reason: 'acute_distress' });
    expect(calls.filter((c) => c.mode === 'intake')).toHaveLength(0);
    // Nothing of the words is kept as an answer.
    expect(out.nextState.intake.answers.event).toBeUndefined();
  });

  it('so do the words typed for "אחר"', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const s = (await e.answerIntake(e.createState(), { value: 'נ' })).nextState;
    const out = await e.answerIntake(s, { value: 'other', other: 'לא רוצה לחיות' });
    expect(out.decision).toBe(Decision.SAFETY_STOP);
  });
});

describe('the intake agent', () => {
  it('is called for the probed questions only, and is handed the question and the answer as a document', async () => {
    const { complete, calls } = scripted();
    const e = createEngine({ pack: withIntake, prompts: texts, complete });
    await answerAll(e, e.createState(), DANA);
    const agent = calls.filter((c) => c.mode === 'intake');
    expect(agent).toHaveLength(2);
    expect(agent[0].systemPrompt).toBe('[intake agent]');
    expect(agent[0].messages).toHaveLength(1);
    expect(agent[0].messages[0].content).toContain('<question>על איזה אירוע אנחנו מדברים? (בשורה אחת)</question>');
    expect(agent[0].messages[0].content).toContain('<answer>ריב עם הבת בארוחת החג</answer>');
    expect(agent[0].messages[0].content).toContain('<background>');
  });

  it('when the person started telling the story, the redirect line comes before the next question, and the point is kept with the whole answer', async () => {
    const long = 'בארוחת החג הבת צעקה עליי ואז אמרתי לה לשבת בשקט וכולם הסתכלו';
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted([{ details: true, point: 'ריב עם הבת בארוחת החג' }]).complete });
    const { state } = await answerAll(e, e.createState(), DANA.slice(0, 3));
    const out = await e.answerIntake(state, { value: long });
    expect(out.redirect).toBe(intake.redirect);
    expect(out.nextState.intake.answers.event).toEqual({ value: long, text: long, details: true, point: 'ריב עם הבת בארוחת החג' });
    // The next one, read as background, brings no line.
    const next = await createEngine({ pack: withIntake, prompts: texts, complete: scripted([{ details: false, point: 'אתמול' }]).complete }).answerIntake(out.nextState, { value: 'אתמול' });
    expect(next.redirect).toBeNull();
  });

  it('a failed call never stops the intake: the answer stands as typed, the failure is handed back', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted([{ fail: true }]).complete });
    const { state } = await answerAll(e, e.createState(), DANA.slice(0, 3));
    const out = await e.answerIntake(state, { value: 'ריב בארוחה' });
    expect(out.redirect).toBeNull();
    expect(out.failure).toMatchObject({ kind: 'network' });
    expect(out.nextState.intake.answers.event).toEqual({ value: 'ריב בארוחה', text: 'ריב בארוחה' });
    expect(out.nextState.intake.step).toBe(4);
  });

  it('its call is on the cost meter', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const { state } = await answerAll(e, e.createState(), DANA);
    expect(state.meta.usage.calls).toBe(2);
    expect(state.meta.usage.inputTokens).toBe(20);
  });

  it('reads only { details, point } from what the model said', () => {
    expect(parseIntakeJudgement('{"details": true, "point": "ריב"}')).toEqual({ details: true, point: 'ריב' });
    expect(parseIntakeJudgement('```json\n{"details":"yes"}\n```')).toEqual({ details: false, point: '' });
    expect(parseIntakeJudgement('לא JSON')).toEqual({ details: false, point: '' });
  });
});

describe('what the prompts read of it', () => {
  async function done(judgements = [{ details: true, point: 'ריב עם הבת בארוחת החג' }, { details: false, point: 'אתמול בערב' }]) {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted(judgements).complete });
    const long = 'בארוחת החג הבת צעקה עליי ואז אמרתי לה לשבת בשקט';
    return (await answerAll(e, e.createState(), [...DANA.slice(0, 3), { value: long }, ...DANA.slice(4)])).state;
  }

  it('a background block, first, with the form of address, in every prompt that writes to the person', async () => {
    const s = await done();
    const probe = buildSystemPromptParts({ stage: 1, state: s, prompts: texts, pack: withIntake }).volatile;
    expect(probe.startsWith('## רקע מהפתיחה (hidden from user)\naddress: female\n- שם: דנה\n- מגדר: נקבה\n- גיל: 34\n- האירוע: ריב עם הבת בארוחת החג')).toBe(true);
    expect(probe).toContain('- האם כבר הגיב: כן, אבל נדרשת תגובת המשך');
    const summary = buildSummaryPrompt({ state: s, prompts: texts, pack: withIntake });
    expect(summary).toContain('address: female');
  });

  it('what an answer already told in full reaches the interviewer and the registrar, not the summary', async () => {
    const s = await done();
    const full = '(מה שכבר סופר כאן, במלואו: בארוחת החג הבת צעקה עליי ואז אמרתי לה לשבת בשקט)';
    expect(buildSystemPromptParts({ stage: 1, state: s, prompts: texts, pack: withIntake }).volatile).toContain(full);
    expect(buildRegistrarPrompt({ state: s, prompts: texts, pack: withIntake }).volatile).toContain(full);
    expect(buildSummaryPrompt({ state: s, prompts: texts, pack: withIntake })).not.toContain(full);
  });

  it('nothing before the first answer, and nothing for an interview without an intake', () => {
    expect(renderIntake(createState(withIntake), withIntake)).toBe('');
    expect(renderIntake(createState(four), four)).toBe('');
  });
});

describe('the drawing, from the end of the intake (Ran: "פרטי ה intake כבר מופיעים באיור")', () => {
  it('heads the drawing with the event, the facts and the person, before the registrar has recorded a thing', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted([{ details: false, point: 'ריב עם הבת' }, { details: false, point: 'אתמול בערב' }]).complete });
    const { state } = await answerAll(e, e.createState(), DANA);
    const map = buildMap(state, withIntake);
    expect(map.isEmpty).toBe(true);
    // The person's own words: the agent's shorter line is not drawn when the
    // answer was background, not the story.
    expect(map.background).toEqual({
      title: 'ריב עם הבת בארוחת החג',
      titleProvisional: false,
      facts: [
        { label: 'מתי', text: 'אתמול בערב', provisional: false },
        { label: 'כבר הגבת?', text: 'כן, אבל נדרשת תגובת המשך', provisional: false },
      ],
      self: ['דנה', '34'],
    });
    expect(intakeBackground(createState(withIntake), withIntake)).toBeNull();
    expect(buildMap(createState(four), four).background).toBeNull();
  });

  it('the person is named as they chose to be addressed; an interview without an intake keeps "אתה"', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const as = async (g) => (await answerAll(e, e.createState(), [{ value: 'נ' }, { value: g }])).state;
    expect(selfLabelFor(await as('female'), withIntake)).toBe('את');
    expect(selfLabelFor(await as('male'), withIntake)).toBe('אתה');
    expect(selfLabelFor(await as('undisclosed'), withIntake)).toBe('את/ה');
    expect(selfLabelFor(createState(four), four)).toBe('אתה');
    // Before the gender question is answered, the long-standing label.
    expect(selfLabelFor(e.createState(), withIntake)).toBe('אתה');
    expect(selfLabelFor((await answerAll(e, e.createState(), [{ value: 'נ' }])).state, withIntake)).toBe('אתה');
  });
});

describe('what the review of 16.12.2026 found (router-guard)', () => {
  const long = 'בארוחת החג הבת צעקה עליי ואז אמרתי לה לשבת בשקט וכולם הסתכלו';

  it('after a safety stop nothing more is asked, and no answer is taken', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const { state } = await answerAll(e, e.createState(), DANA.slice(0, 3));
    const stop = await e.answerIntake(state, { value: 'אני רוצה למות' });
    expect(e.intakeQuestion(stop.nextState)).toBeNull();
    const after = await e.answerIntake(stop.nextState, { value: 'ריב בארוחה' });
    expect(after.ignored).toBe(true);
    expect(after.nextState).toBe(stop.nextState);
    expect(after.nextState.intake.step).toBe(3);
  });

  it('every typed string is checked first: words sent as the value of a choice question, and words after the intake ended', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const atGender = (await e.answerIntake(e.createState(), { value: 'נ' })).nextState;
    expect((await e.answerIntake(atGender, { value: 'רוצה למות' })).decision).toBe(Decision.SAFETY_STOP);
    const { state: done } = await answerAll(e, e.createState(), DANA);
    expect((await e.answerIntake(done, { value: 'לא רוצה לחיות' })).decision).toBe(Decision.SAFETY_STOP);
  });

  it('an answer naming another question is not taken', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted().complete });
    const out = await e.answerIntake(e.createState(), { id: 'age', value: '34' });
    expect(out.ignored).toBe(true);
    expect((await e.answerIntake(e.createState(), { id: 'name', value: 'דנה' })).nextState.intake.step).toBe(1);
  });

  it('a locked door during the intake agent’s call: nothing is taken, nothing is recorded as a failure', async () => {
    const complete = async (req) => (req.mode === 'intake' ? { ok: false, unauthorized: true, usage: null } : { ok: true, raw: '{}' });
    const e = createEngine({ pack: withIntake, prompts: texts, complete });
    const { state } = await answerAll(e, e.createState(), DANA.slice(0, 3));
    const out = await e.answerIntake(state, { value: 'ריב בארוחה' });
    expect(out.unauthorized).toBe(true);
    expect(out.failure).toBeUndefined();
    expect(out.nextState).toBe(state);
  });

  it('the full words reach the interviewer and the registrar whenever the point is shorter, whatever the agent said about details', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted([{ details: false, point: 'ריב עם הבת' }]).complete });
    const { state } = await answerAll(e, e.createState(), [...DANA.slice(0, 3), { value: long }]);
    expect(buildSystemPromptParts({ stage: 1, state, prompts: texts, pack: withIntake }).volatile).toContain(`(מה שכבר סופר כאן, במלואו: ${long})`);
  });

  it('a line the agent wrote in place of the story heads the drawing as provisional', async () => {
    const e = createEngine({ pack: withIntake, prompts: texts, complete: scripted([{ details: true, point: 'ריב עם הבת בארוחת החג' }]).complete });
    const { state } = await answerAll(e, e.createState(), [...DANA.slice(0, 3), { value: long }]);
    expect(intakeBackground(state, withIntake)).toMatchObject({ title: 'ריב עם הבת בארוחת החג', titleProvisional: true });
  });

  it('pack fields that would do nothing are refused', () => {
    const q = (patch, i = 0) => ({ ...withIntake, intake: { ...intake, questions: intake.questions.map((x, j) => (j === i ? { ...x, ...patch } : x)) } });
    expect(validatePack(q({ mapLabel: 'שם' })).errors.join()).toMatch(/mapLabel belongs to a question drawn as a fact/);
    expect(validatePack(q({ numeric: true }, 5)).errors.join()).toMatch(/numeric belongs to a text question/);
    expect(validatePack(q({ map: 'title' }, 0)).errors.join()).toMatch(/at most one question is drawn as the title/);
    const noAddress = { ...withIntake, intake: { ...intake, questions: intake.questions.map((x) => (x.id === 'gender' ? { ...x, options: x.options.map(({ address, ...o }) => o) } : x)) } };
    expect(validatePack(noAddress).errors.join()).toMatch(/has no option that sets one/);
  });
});

describe('the pack and its texts', () => {
  it('a pack with this intake is valid, and one that misspells a field is not', () => {
    expect(validatePack(withIntake).ok).toBe(true);
    const bad = { ...withIntake, intake: { ...intake, questions: [{ ...intake.questions[0], prob: true }, ...intake.questions.slice(1)] } };
    expect(validatePack(bad).errors.join()).toMatch(/unknown field "prob"/);
    const twoAddressing = { ...withIntake, intake: { ...intake, questions: [...intake.questions, { ...intake.questions[1], id: 'g2' }] } };
    expect(validatePack(twoAddressing).errors.join()).toMatch(/at most one question sets the form of address/);
    const probedChoice = { ...withIntake, intake: { ...intake, questions: [{ ...intake.questions[5], probe: true }] } };
    expect(validatePack(probedChoice).errors.join()).toMatch(/only a text answer can be probed/);
  });

  it('a probed question needs the intake agent’s text; createEngine refuses without it', () => {
    expect(validatePrompts(withIntake, fourPrompts).errors.join()).toMatch(/prompts.intake is missing/);
    expect(() => createEngine({ pack: withIntake, prompts: fourPrompts, complete: scripted().complete })).toThrow(/prompts.intake/);
    expect(validatePrompts(withIntake, texts).ok).toBe(true);
  });

  it('a file from before the intake imports with none, and goes straight to the chat', () => {
    const s = createState(withIntake);
    const { intake: _gone, ...older } = s;
    const back = importState(JSON.stringify(older));
    expect(back.intake).toBeNull();
    expect(pendingIntake(back, withIntake)).toBeNull();
  });
});

describe('the name stays in the person’s file (Ran, 16.12.2026)', () => {
  const priv = { ...withIntake, intake: { ...intake, questions: intake.questions.map((q) => (q.id === 'name' ? { ...q, private: true } : q)) } };
  it('withheld from every other file: the answer, and the line of the drawing that shows it', async () => {
    const { withoutPrivateAnswers } = await import('../../src/core/intake.js');
    const e = createEngine({ pack: priv, prompts: texts, complete: scripted().complete });
    const { state } = await answerAll(e, e.createState(), DANA);
    const shared = e.withoutPrivate(state);
    expect(shared.intake.answers.name).toEqual({ value: null, text: '—', withheld: true });
    expect(JSON.stringify(shared)).not.toContain('דנה');
    expect(buildMap(shared, priv).background.self).toEqual(['34']);
    // The person's own state keeps it, and so does the screen.
    expect(state.intake.answers.name.text).toBe('דנה');
    expect(buildMap(state, priv).background.self).toEqual(['דנה', '34']);
    // Nothing private, nothing changes.
    expect(withoutPrivateAnswers(state, withIntake)).toBe(state);
  });
});

// On the QA link (16.12.2026) a model entered the person in the cast by the name
// from the intake, though every text says the name is never written: the drawing
// said "נועה" where it says "את", and the testers' export carried the name. The
// state keeps what the models wrote (the cast is what the Router's gate reads);
// the drawing draws such an entry as the person, and the testers' export
// withholds the name wherever a model wrote it. router-guard reviewed a first
// version the same day; every case below is one of its findings.
describe('the name stays out of what the models wrote (16.12.2026)', () => {
  const priv = { ...withIntake, intake: { ...intake, questions: intake.questions.map((q) => (q.id === 'name' ? { ...q, private: true } : q)) } };
  const withName = async (name) => {
    const e = createEngine({ pack: priv, prompts: texts, complete: scripted().complete });
    const { state } = await answerAll(e, e.createState(), [{ value: name }, ...DANA.slice(1)]);
    return { e, state };
  };
  const actor = (label, extra = {}) => ({ label, role: '', relation: '', clear: true, actions: [], ...extra });
  const drawn = (map) => [...map.cast.map((a) => a.label), ...map.stations.flatMap((n) => [n.label, n.who])].join(' ');
  const covered = (state) => ({ ...state, coverage: { ...state.coverage, stage1: { ...state.coverage.stage1, event: 2 } } });

  it('the words to withhold: the name as typed, and each word of a short answer that could be a name', async () => {
    const { privateWords, selfNames } = await import('../../src/core/intake.js');
    const words = async (name, pack = priv) => privateWords((await withName(name)).state, pack);
    expect(await words('דנה')).toEqual(['דנה']);
    expect(await words('דנה כהן')).toEqual(['דנה כהן', 'דנה', 'כהן']);
    expect(await words('קוראים לי דנה')).toEqual(['קוראים לי דנה', 'דנה']);
    expect(await words('Dana.')).toEqual(['dana']);
    // Not a filler, not a number (router-guard finding 8).
    expect(await words('היי, אני דנה')).toEqual(['היי, אני דנה', 'דנה']);
    expect(await words('דנה, 34')).toEqual(['דנה, 34', 'דנה 34', 'דנה']);
    expect(await words('לא משנה')).toEqual(['לא משנה']);
    // Any script (finding 7).
    expect(await words('Наташа')).toEqual(['наташа']);
    expect(await words('محمد')).toEqual(['محمد']);
    expect(await words('José')).toEqual(['josé']);
    // A sentence is not a name: only the whole of it. One letter is not a name.
    expect(await words('אני לא רוצה להגיד את השם')).toEqual(['אני לא רוצה להגיד את השם']);
    expect(await words('ד')).toEqual([]);
    // Nothing private, nothing withheld; nothing before the question is answered.
    expect(await words('דנה', withIntake)).toEqual([]);
    expect(privateWords(createState(priv), priv)).toEqual([]);
    // Who is the person: the answer and its first word that could be a name — not
    // every word, or a commander labelled "לוי" becomes "יוסי לוי" (finding 4).
    expect(selfNames((await withName('יוסי לוי')).state, priv)).toEqual(['יוסי לוי', 'יוסי']);
  });

  it('withholds a word where it stands as a word — not inside another, and a short one not behind a prefix', async () => {
    const { withoutPrivateWords } = await import('../../src/core/intake.js');
    expect(withoutPrivateWords('שאלתי את דנה, ולדנה לא היה מה לומר; עדנה הגיעה; דנה־כהן; Dana said', ['דנה', 'dana']))
      .toBe('שאלתי את —, ול— לא היה מה לומר; עדנה הגיעה; —־כהן; — said');
    // A short name alone, never as part of another word (finding 8).
    expect(withoutPrivateWords('כבר הגיע בר, שלי ובלי', ['בר', 'לי'])).toBe('כבר הגיע —, שלי ובלי');
    // An apostrophe and a geresh are one (finding 7); accented and other scripts are words.
    expect(withoutPrivateWords("ג׳ון, Joséphine, José, Наташа пришла", ["ג'ון", 'josé', 'наташа'])).toBe('—, Joséphine, —, — пришла');
    // Keys too; two that become one keep apart (finding 9).
    const value = { a: ['דנה צעקה'], b: { 'דנה': { clear: false }, 'דנה כהן': { clear: true }, n: 3, z: null } };
    expect(withoutPrivateWords(value, ['דנה כהן', 'דנה'])).toEqual({
      a: ['— צעקה'],
      b: { '—': { clear: false }, '—2': { clear: true }, n: 3, z: null },
    });
    // No words, the value itself.
    expect(withoutPrivateWords(value, [])).toBe(value);
  });

  it('the cast in the state keeps what a model wrote, so the gate reads what it read before (finding 3)', async () => {
    const { mergeActorMap } = await import('../../src/core/state.js');
    const { applyRegistrar } = await import('../../src/core/registrar.js');
    const { state } = await withName('דנה');
    expect(mergeActorMap(state, [{ label: 'דנה' }]).actorMap['דנה'].label).toBe('דנה');
    // A namesake the registrar marks unclear, with no id of its own, stays apart
    // from the person and stays unclear — the cast's slot is not 2.
    let s = { ...state, meta: { ...state.meta, currentStage: 2 } };
    s = applyRegistrar(s, { actors: [{ label: 'דנה', role: 'הגיסה', clear: false }] }, 1, priv);
    s = applyRegistrar(s, { actors: [{ id: 'self', label: 'אני', clear: true }] }, 2, priv);
    expect(s.actorMap['דנה']).toMatchObject({ label: 'דנה', clear: false });
    expect(s.actorMap.self).toMatchObject({ label: 'אני', clear: true });
    expect(s.coverage.stage2.people).toBe(1);
  });

  it('the drawing draws the person by the form of address, under any id, once — and nobody else as the person', async () => {
    const { mergeBeats } = await import('../../src/core/eventRecord.js');
    const { state } = await withName('דנה'); // female → "את"
    const older = covered({
      ...state,
      actorMap: { self: actor('אני'), 'דנה': actor('דנה'), noa: actor('דנה (המספרת)'), bro: actor('האח') },
      eventRecord: mergeBeats(state.eventRecord, [
        { id: 'yell', slot: 'stage1.event', actor: 'noa', toward: 'bro', text: 'צעקתי עליו', label: 'צעקתי עליו' },
        { id: 'said', slot: 'stage1.event', actor: 'bro', toward: 'דנה', text: 'אמר שאני מאחרת', label: 'אמר שאני מאחרת' },
      ], priv),
    });
    const map = buildMap(older, priv);
    expect(map.cast.map((a) => a.label)).toEqual(['את', 'האח']);
    const who = Object.fromEntries(map.stations.map((n) => [n.id, n.who]));
    expect(who['beat:yell']).toBe('את → האח');
    expect(who['beat:said']).toBe('האח → את');
    expect(drawn(map)).not.toContain('דנה');
    // The heading above the drawing shows the name: that is the screen.
    expect(map.background.self).toEqual(['דנה', '34']);

    // "יוסי לוי": a commander labelled "לוי" is the commander (finding 4).
    const yossi = (await withName('יוסי לוי')).state;
    const cmdr = buildMap(covered({ ...yossi, actorMap: { self: actor('אני'), cmdr: actor('לוי', { role: 'המפקד' }) } }), priv);
    expect(cmdr.cast.map((a) => a.label)).toEqual(['את', 'לוי']);

    // Two characters with the same first twenty letters keep their own cubes (finding 10).
    const long = buildMap(
      covered({ ...state, actorMap: { f1: actor('המפקד של הפלוגה הראשונה'), f2: actor('המפקד של הפלוגה השנייה') } }),
      priv,
    );
    expect(long.cast.map((a) => a.id)).toEqual(['f1', 'f2']);
  });

  it('the testers’ export: the person under any id goes out as the person, and the name nowhere a model wrote it', async () => {
    const { mergeBeats } = await import('../../src/core/eventRecord.js');
    const { e, state } = await withName('דנה');
    const recorded = covered({
      ...state,
      // The registrar keyed the person "dana" — the name in Latin letters (finding 1).
      actorMap: { dana: actor('דנה', { actions: ['דנה צעקה'] }), bro: actor('האח') },
      eventRecord: mergeBeats(state.eventRecord, [{ id: 'yell', slot: 'stage1.event', actor: 'dana', toward: 'bro', text: 'דנה צעקה על אחיה', label: 'צעקה' }], priv),
      edges: { 'actor:dana→beat:yell': { from: 'actor:dana', to: 'beat:yell', kind: 'agent', confirmed: true } },
      // The intake agent's own line is a model's (finding 5).
      intake: { ...state.intake, answers: { ...state.intake.answers, event: { ...state.intake.answers.event, details: true, point: 'דנה רבה עם אחיה' } } },
    });
    const shared = e.withoutPrivate(recorded);
    const out = JSON.stringify(shared);
    expect(out).not.toContain('דנה');
    expect(out.toLowerCase()).not.toContain('dana');
    expect(shared.intake.answers.event.point).toBe('— רבה עם אחיה');
    // The person's own words stay: what was typed for the event is theirs.
    expect(shared.intake.answers.event.text).toBe(state.intake.answers.event.text);
    expect(Object.values(shared.actorMap).map((a) => a.label)).toEqual(['אני', 'האח']);
    const map = buildMap(shared, priv);
    expect(map.cast.map((a) => a.label)).toEqual(['את', 'האח']);
    expect(Object.fromEntries(map.stations.map((n) => [n.id, n.who]))['beat:yell']).toBe('את → האח');
    // What else a model wrote, through the same engine call — its ids included.
    expect(e.withoutPrivateWords([{ role: 'assistant', content: 'דנה, מה קרה?' }, { raw: '{"actor":"dana"}' }], recorded)).toEqual([
      { role: 'assistant', content: '—, מה קרה?' },
      { raw: '{"actor":"—"}' },
    ]);
    // The person's own state keeps everything.
    expect(recorded.actorMap.dana.label).toBe('דנה');
  });

  it('through the interviewer’s path too: the cast keyed by the name, drawn as the person (finding 11)', async () => {
    const complete = async (req) => {
      if (req.mode === 'intake') return { ok: true, raw: '{"details":false,"point":""}' };
      if (req.mode) return { ok: true, raw: '{}', message: 'ש?', evaluation: null };
      return { ok: true, message: 'ומה קרה אז?', evaluation: { new_info: true, actorMap: [{ id: 'דנה', label: 'דנה', clear: true }] } };
    };
    const e = createEngine({ pack: priv, prompts: texts, complete });
    const { state } = await answerAll(e, e.createState(), DANA);
    const at2 = { ...state, meta: { ...state.meta, currentStage: 2 } };
    const { nextState } = await e.runTurn(at2, [{ role: 'assistant', content: 'מה קרה?' }], 'אחי אמר לי משהו');
    expect(nextState.actorMap['דנה']).toMatchObject({ label: 'דנה' });
    expect(buildMap(nextState, priv).cast.map((a) => a.label)).toEqual(['את']);
    expect(JSON.stringify(e.withoutPrivate(nextState))).not.toContain('דנה');
  });

  // The second review of the same day (router-guard, 16.12.2026).
  it('the name an answer holds: after its opening, every word — "לי", "שלום" are names too (second review, M1)', async () => {
    const { privateWords, selfNames } = await import('../../src/core/intake.js');
    const both = async (name) => {
      const { state } = await withName(name);
      return { wide: privateWords(state, priv), narrow: selfNames(state, priv) };
    };
    expect(await both('היי, קוראים לי דנה')).toEqual({ wide: ['היי, קוראים לי דנה', 'דנה'], narrow: ['היי, קוראים לי דנה', 'דנה'] });
    expect(await both('קוראים לי דנה כהן')).toEqual({
      wide: ['קוראים לי דנה כהן', 'דנה כהן', 'דנה', 'כהן'],
      narrow: ['קוראים לי דנה כהן', 'דנה כהן', 'דנה'],
    });
    expect((await both('קוראים לי לי')).wide).toEqual(['קוראים לי לי', 'לי']);
    expect((await both('שמי שלום')).wide).toEqual(['שמי שלום', 'שלום']);
    // A greeting opens the answer only when the answer marks it; "שלום לוי" is Shalom.
    expect(await both('שלום לוי')).toEqual({ wide: ['שלום לוי', 'שלום', 'לוי'], narrow: ['שלום לוי', 'שלום'] });
    expect((await both('שלום, אני דנה')).narrow).toEqual(['שלום, אני דנה', 'דנה']);
    // A refusal is not a name, nor a lone function word, nor a number (L2).
    expect((await both('לא משנה')).wide).toEqual(['לא משנה']);
    expect((await both('לא')).wide).toEqual([]);
    expect((await both('12')).wide).toEqual([]);
    // Vowel points and a hyphen do not hide a name (N2).
    expect((await both('דָּנָה')).wide).toEqual(['דנה']);
    expect((await both('Jean-Pierre')).wide).toEqual(['jean-pierre', 'jean', 'pierre']);

    // And the drawing: "קוראים לי דנה", a cast label "דנה" — the person.
    const { state } = await withName('היי, קוראים לי דנה');
    const map = buildMap(covered({ ...state, actorMap: { 'דנה': actor('דנה'), bro: actor('האח') } }), priv);
    expect(map.cast.map((a) => a.label)).toEqual(['את', 'האח']);
  });

  it('an unclear namesake is not the person; a bracket note takes the person only when it says the person (M2)', async () => {
    const { mergeBeats } = await import('../../src/core/eventRecord.js');
    const { state } = await withName('דנה');
    const map = buildMap(
      covered({
        ...state,
        actorMap: {
          self: actor('אני'),
          gisa: actor('דנה (הגיסה)', { clear: false }),
          'דנה': actor('דנה', { clear: false }),
          bro: actor('האח'),
        },
        eventRecord: mergeBeats(state.eventRecord, [
          { id: 'g', slot: 'stage1.event', actor: 'gisa', toward: 'bro', text: 'צעקה עליו', label: 'צעקה עליו' },
        ], priv),
      }),
      priv,
    );
    expect(map.cast.map((a) => a.id)).toEqual(['self', 'gisa', 'דנה', 'bro']);
    expect(map.cast.find((a) => a.id === 'self').label).toBe('את');
    expect(map.cast.find((a) => a.id === 'gisa').label).not.toBe('את');
    expect(map.stations.find((n) => n.id === 'beat:g').who).not.toContain('את');
    // "(המספרת)" says the person; "(הגיסה)" does not.
    const { isPrivateName } = await import('../../src/core/intake.js');
    expect(isPrivateName('דנה (המספרת)', ['דנה'])).toBe(true);
    expect(isPrivateName('דנה (הגיסה)', ['דנה'])).toBe(false);
  });

  it('the person under their own id keeps a label of its own — the parents\' "את/ה" (M3)', () => {
    const plain = (actorMap) => buildMap(covered({ ...createState(withIntake), intake: null, actorMap }), withIntake);
    expect(plain({ self: actor('את/ה'), yoav: actor('יואב') }).cast.map((a) => a.label)).toEqual(['את/ה', 'יואב']);
    expect(plain({ self: actor('את'), yoav: actor('יואב') }).cast.map((a) => a.label)).toEqual(['את', 'יואב']);
    // A label that reads as the person is still drawn in the form of address ("אתה" with no intake).
    expect(plain({ self: actor('אני') }).cast.map((a) => a.label)).toEqual(['אתה']);
  });

  it('the person is drawn under "self", and every arrow to any of the person\'s ids reaches that cube (L1)', async () => {
    const { mergeBeats } = await import('../../src/core/eventRecord.js');
    const { state } = await withName('דנה');
    const map = buildMap(
      covered({
        ...state,
        actorMap: { 'דנה': actor('דנה'), self: actor('אני'), bro: actor('האח') },
        eventRecord: mergeBeats(state.eventRecord, [
          { id: 'yell', slot: 'stage1.event', actor: 'self', toward: 'bro', text: 'צעקתי', label: 'צעקתי' },
        ], priv),
        edges: {
          e1: { id: 'e1', from: 'actor:דנה', to: 'beat:yell', kind: 'agent', confirmed: true },
        },
      }),
      priv,
    );
    expect(map.cast.map((a) => a.id)).toEqual(['self', 'bro']);
    expect(map.arcs).toContainEqual({ from: 'actor:self', to: 'beat:yell', kind: 'agent' });
    expect(map.agents.find((a) => a.id === 'self').anchors).toContain('beat:yell');
  });

  it('the export: generic person ids stay; keys never overwrite one another; the record\'s vocabulary stays (L2, N1, N3)', async () => {
    const { exportWords, withoutPrivateWords } = await import('../../src/core/intake.js');
    const { state } = await withName('דנה');
    const words = exportWords({ ...state, actorMap: { p1: actor('אני'), narrator: actor('דנה'), 'עצמי': actor('דנה'), dana: actor('דנה') } }, priv);
    expect(words).toContain('dana');
    expect(words).not.toContain('p1');
    expect(words).not.toContain('narrator');
    expect(words).not.toContain('עצמי');
    // A renamed key never lands on an original one.
    expect(withoutPrivateWords({ 'דנה': 1, '—': 2 }, ['דנה'])).toEqual({ '—2': 1, '—': 2 });
    // A key a model wrote is a key, not the object's prototype.
    const proto = withoutPrivateWords(JSON.parse('{"__proto__": {"x": "דנה"}}'), ['דנה']);
    expect(Object.keys(proto)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(proto)).toBe(Object.prototype);
    // "said" is a kind of question, whoever is called Said.
    expect(withoutPrivateWords({ about: 'said', question: 'Said said it' }, ['said'])).toEqual({ about: 'said', question: '— — it' });
    // Vowel points after a prefix, and a maqaf for a hyphen.
    expect(withoutPrivateWords('וּדָנָה ובת־אל', ['דנה', 'בת-אל'])).toBe('וּ— ו—');
  });

  // The third review of the same day (router-guard, 16.12.2026).
  it('the name after words that lead in, an opening among the first words, and no name in a refusal (third review, F1, F5)', async () => {
    const { privateWords, selfNames } = await import('../../src/core/intake.js');
    const both = async (name) => {
      const { state } = await withName(name);
      return { wide: privateWords(state, priv), narrow: selfNames(state, priv) };
    };
    for (const answer of ['אז קוראים לי דנה', 'כולם קוראים לי דנה', 'אה, אני דנה', 'היי דנה', 'תקראי לי דנה']) {
      const { wide, narrow } = await both(answer);
      expect(wide).toContain('דנה');
      expect(narrow.at(-1)).toBe('דנה');
      expect(wide).not.toContain('לי');
    }
    expect((await both('לא אגיד לך')).wide).toEqual(['לא אגיד לך']);
    expect((await both('לא בא לי')).wide).toEqual(['לא בא לי']);
    // A part across a hyphen counts from three letters: "בת-אל" withholds itself, not "בת" and "אל".
    expect((await both('בת-אל')).wide).toEqual(['בת-אל']);
  });

  it('the export gives up every id under the name — unclear, noted, or with a number in it (F2)', async () => {
    const { exportWords } = await import('../../src/core/intake.js');
    const { state } = await withName('דנה');
    const words = exportWords(
      {
        ...state,
        actorMap: {
          dana: actor('דנה', { clear: false }),
          dana_g: actor('דנה (הגיסה)'),
          dana1: actor('אני'),
          p1_dana: actor('אני'),
          p1: actor('אני'),
        },
      },
      priv,
    );
    for (const id of ['dana', 'dana_g', 'dana1', 'p1_dana']) expect(words).toContain(id);
    expect(words).not.toContain('p1');
  });

  it('an unclear namesake keyed by the name keeps her own captions and arrows; the person is drawn once, whatever the order (F3)', async () => {
    const { mergeBeats } = await import('../../src/core/eventRecord.js');
    const { state } = await withName('דנה');
    const draw = (actorMap) =>
      buildMap(
        covered({
          ...state,
          actorMap,
          eventRecord: mergeBeats(state.eventRecord, [
            { id: 'g', slot: 'stage1.event', actor: 'דנה', toward: 'bro', text: 'צעקה עליו', label: 'צעקה עליו' },
            { id: 'r', slot: 'stage1.event', actor: 'self', toward: 'דנה', text: 'עניתי לה', label: 'עניתי לה' },
          ], priv),
          edges: { e1: { id: 'e1', from: 'actor:דנה', to: 'beat:g', kind: 'agent', confirmed: true } },
        }),
        priv,
      );
    const map = draw({ self: actor('אני'), 'דנה': actor('דנה', { role: 'הגיסה', clear: false }), bro: actor('האח') });
    const who = Object.fromEntries(map.stations.map((n) => [n.id, n.who]));
    expect(who['beat:g']).toBe('דנה → האח');
    expect(who['beat:r']).toBe('את → דנה');
    expect(map.arcs).toContainEqual({ from: 'actor:דנה', to: 'beat:g', kind: 'agent' });
    // Same label, either order: the person once, the namesake once.
    expect(draw({ gisa: actor('דנה', { clear: false }), dana: actor('דנה') }).cast.map((a) => a.label)).toEqual(['דנה', 'את']);
    expect(draw({ dana: actor('דנה'), gisa: actor('דנה', { clear: false }) }).cast.map((a) => a.label)).toEqual(['את', 'דנה']);
  });

  it('the person\'s own entry is drawn in the form of address when its label carries the name (F4)', async () => {
    const { state } = await withName('נועה');
    for (const label of ['נועה (את)', 'אני (נועה)', 'נועה - המספרת', 'נועה, המספרת', 'אני, נועה']) {
      const map = buildMap(covered({ ...state, actorMap: { self: actor(label), bro: actor('האח') } }), priv);
      expect(map.cast.map((a) => a.label)).toEqual(['את', 'האח']);
    }
  });

  it('a box holds the person under any of the person\'s ids; the person\'s own perspective is the person\'s; no doubled arrows (F6, NIT)', async () => {
    const { mergeBeats } = await import('../../src/core/eventRecord.js');
    const { state } = await withName('דנה');
    const map = buildMap(
      covered({
        ...state,
        actorMap: { self: actor('אני'), dana: actor('דנה'), bro: actor('האח') },
        eventRecord: mergeBeats(state.eventRecord, [{ id: 'y', slot: 'stage1.event', actor: 'self', text: 'צעקתי', label: 'צעקתי' }], priv),
        groups: {
          g1: { id: 'g1', label: 'המשפחה', kind: 'community', members: ['actor:dana', 'actor:bro'], confirmed: true },
          g2: { id: 'g2', label: 'איך אני רואה', kind: 'perspective', owner: 'dana', members: ['actor:dana', 'beat:y'], confirmed: true },
        },
        edges: {
          e1: { id: 'e1', from: 'actor:self', to: 'beat:y', kind: 'agent', confirmed: true },
          e2: { id: 'e2', from: 'actor:dana', to: 'beat:y', kind: 'agent', confirmed: true },
          e3: { id: 'e3', from: 'actor:dana', to: 'actor:self', kind: 'agent', confirmed: true },
        },
      }),
      priv,
    );
    expect(map.containers.find((c) => c.id === 'g1').members).toEqual(['actor:self', 'actor:bro']);
    expect(map.containers.find((c) => c.id === 'g2').owner).toBe('self');
    expect(map.arcs.filter((a) => a.to === 'beat:y' && a.kind === 'agent')).toHaveLength(1);
    expect(map.arcs.some((a) => a.from === a.to)).toBe(false);
  });

  it('a model\'s free text under a vocabulary key is not exempt; a code word is (NIT)', async () => {
    const { withoutPrivateWords } = await import('../../src/core/intake.js');
    expect(withoutPrivateWords({ type: 'Said said so', kind: 'said' }, ['said'])).toEqual({ type: '— — so', kind: 'said' });
  });

  it('a private question says so, for the transcript a safety stop writes (finding 12)', async () => {
    const e = createEngine({ pack: priv, prompts: texts, complete: scripted().complete });
    expect(e.intakeQuestion(e.createState())).toMatchObject({ id: 'name', private: true });
    const s1 = (await e.answerIntake(e.createState(), { value: 'דנה' })).nextState;
    expect(e.intakeQuestion(s1)).toMatchObject({ id: 'gender', private: false });
  });
});
