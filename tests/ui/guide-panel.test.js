// The guide panel shows whichever interview is running.
//
// Until 10.10.2026 it carried its own copy of Think Twice: the seven stage names,
// a loop over 1–7, the cast on stage1.actors and the intensity rows for stages 3
// and 5. One shell runs several interviews (plan §2א), so it reads all of that from
// the pack now. Rendered to a string — the panel has no behaviour these checks need.

import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import GuidePanel, { clarificationKindText, knownToInterviewer, STRATEGY_TEXT } from '../../src/ui/GuidePanel.jsx';
import { createEventRecord, mergeBeats, mergeStances } from '../../src/core/eventRecord.js';
import { interview } from '../../src/ui/interview.js';
import { createEngine } from '../../src/core/engine.js';
import { mergeActorMap } from '../../src/core/state.js';
import { four, prompts } from '../helpers/four-stage.js';

const render = (engine, patch = {}, props = {}) => {
  const s = engine.createState();
  const state = { ...s, ...patch, meta: { ...s.meta, ...(patch.meta ?? {}) } };
  // renderToString separates adjacent text with empty comments; drop them so the
  // checks read the text the way the panel shows it.
  return renderToString(
    createElement(GuidePanel, { state, pack: engine.pack, account: engine.renderEvent, onClose: () => {}, ...props })
  ).replace(/<!-- -->/g, '');
};

describe('the guide panel', () => {
  it('shows Think Twice as it always did', () => {
    const html = render(interview, {
      meta: { currentStage: 3, kpi: { ...interview.createState().meta.kpi, emotionIntensityStage3: 8, emotionIntensityStage5: 5 } },
    });
    expect(html).toContain('שלב 3 — רגש');
    for (const name of ['עובדות', 'פרשנות', 'רגש', 'תגובה', 'פרשנות חלופית', 'חלופות', 'הכרעה']) expect(html).toContain(name);
    expect(html).toContain('רגש שלב 3');
    expect(html).toContain('רגש שלב 5');
    // The delta, baseline minus re-measure.
    expect(html).toMatch(/דלתא[\s\S]{0,200}?>3</);
  });

  it('shows a four-stage interview as four stages, with its own cast and measures', () => {
    const engine = createEngine({ pack: four, prompts, complete: async () => ({ ok: true }) });
    const s = mergeActorMap(engine.createState(), [{ id: 'boss', label: 'המנהל', clear: false }]);
    const html = render(engine, { actorMap: s.actorMap, meta: { currentStage: 2 } });
    expect(html).toContain('שלב 2 — משמעות');
    expect(html).toContain('4. בחירה');
    expect(html).not.toContain('5. ');
    expect(html).not.toContain('פרשנות חלופית');
    // The cast is listed under the pack's cast slot, not under Think Twice's.
    expect(html).toContain('המנהל');
    expect(html).toContain('רגש שלב 2');
    expect(html).not.toContain('רגש שלב 5');
  });
});

// Fix plan ב3 (8.12.2026). On 23.11.2026 the registrar failed for an hour and a
// half, and the only sign was the counter on the error-report button.
describe('the guide panel says when the registrar is behind', () => {
  const run = (patch) => ({ ran: true, error: null, added: 0, behind: 0, dropped: 0, caughtUp: 0, skipped: 0, attempts: 1, kept: 0, keys: null, ...patch });
  const withRun = (lastRegistrar) => render(interview, {}, { lastRegistrar });

  it('loudly, at the top, with how many turns were not recorded', () => {
    const html = withRun(run({ error: 'no_json', behind: 3, attempts: 2 }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('הרשם לא רשם 3 תורות');
    expect(html).toContain('אחרי 2 ניסיונות');
    expect(html).toContain('בתור הבא הוא יקבל שוב את מה שלא נרשם');
    // Above the stage section, not only inside the account's own box.
    expect(html.indexOf('role="alert"')).toBeLessThan(html.indexOf('פתח שאלה'));
  });

  it('one turn is said as one turn', () => {
    expect(withRun(run({ error: 'no_json', behind: 1, attempts: 2 }))).toContain('הרשם לא רשם את התור האחרון');
  });

  it('nothing is raised on a turn that was recorded', () => {
    const html = withRun(run({ added: 2 }));
    expect(html).not.toContain('role="alert"');
    expect(html).toContain('הרשם רשם בתור האחרון 2 פריטים חדשים');
  });

  it('a turn that caught up says what it caught up on, and that it took a second try', () => {
    const html = withRun(run({ added: 4, caughtUp: 2, attempts: 2 }));
    expect(html).toContain('השלים 2 תורות שלא נרשמו קודם');
    expect(html).toContain('בניסיון השני');
    expect(withRun(run({ caughtUp: 1 }))).toContain('השלים תור אחד שלא נרשם קודם');
  });

  it('turns too old to hand over are said, not hidden', () => {
    expect(withRun(run({ skipped: 3 }))).toContain('3 תורות ישנים מדי לא נמסרו לו');
  });

  it('says the reply is in the export only when one was kept', () => {
    // A call that failed outright (the network, the proxy) left no reply.
    const down = withRun(run({ error: 'http', behind: 1 }));
    expect(down).toContain('בתור הבא הוא יקבל שוב את מה שלא נרשם');
    expect(down).not.toContain('נמצא בייצוא הקריא');
    expect(withRun(run({ error: 'no_json', behind: 1, attempts: 2, kept: 2 }))).toContain('מה שהוא ענה במקום נמצא בייצוא הקריא');
  });

  it('turns given up after a cut reply are said as given up, not promised again', () => {
    const html = withRun(run({ error: 'truncated', behind: 6, dropped: 3, kept: 1 }));
    expect(html).toContain('הרשם לא רשם 6 תורות');
    expect(html).toContain('התשובה שלו נקטעה כי הייתה ארוכה מדי, ולכן 3 תורות לא יימסרו לו שוב');
    expect(html).toContain('את 3 התורות שנשארו הוא יקבל שוב בתור הבא');
    expect(html).not.toContain('יקבל שוב את מה שלא נרשם');
    // A lone turn that did not fit: nothing is left to hand over.
    const lone = withRun(run({ error: 'truncated', behind: 1, dropped: 1, kept: 1 }));
    expect(lone).toContain('תור אחד לא יימסר לו שוב');
    expect(lone).not.toContain('הוא יקבל שוב');
  });

  it('a report under a key that is not the record’s is a note on a turn that went well', () => {
    const html = withRun(run({ added: 1, keys: { folded: ['stance_updates'], other: 2 } }));
    expect(html).not.toContain('role="alert"');
    expect(html).toContain('דיווח תחת stance_updates, וזה צורף למדור הנכון');
    expect(html).toContain('2 מפתחות שהרשומה לא מכירה לא נקראו');
    expect(withRun(run({ keys: { folded: [], other: 1 } }))).toContain('מפתח אחד שהרשומה לא מכירה לא נקרא');
  });

  it('an interview without a registrar raises nothing', () => {
    const html = withRun({ ran: false, error: null, added: 0, behind: 0, dropped: 0, caughtUp: 0, skipped: 0, attempts: 0, kept: 0, keys: null });
    expect(html).not.toContain('role="alert"');
    expect(html).toContain('הרשם כבוי בראיון הזה');
  });
});

// The registrar took command (Ran, 8.12.2026): a tester sees which question was
// the registrar's, and how many of its questions still wait.
describe('the guide panel shows the registrar’s question', () => {
  const asked = { id: 'shout_when', question: 'מתי היא צעקה, לפני או אחרי?', about: 'order', settled: false, askedTurn: 3, seq: 1 };
  const open = { id: 'who_left', question: 'מי יצא קודם?', about: 'actor', settled: false, askedTurn: null, seq: 2 };

  it('names the question and what kind of hole it fills', () => {
    const html = render(interview, { clarifications: { shout_when: asked }, meta: { registrarAsk: { id: asked.id, question: asked.question, about: asked.about } } });
    expect(html).toContain('הרשם שאל');
    expect(html).toContain('מתי היא צעקה, לפני או אחרי? (סדר הדברים)');
    expect(html).toContain('שאלות פתוחות של הרשם');
    expect(html).toContain('>אחת<');
  });

  it('counts the open ones, asked or not, and drops the settled', () => {
    const html = render(interview, { clarifications: { shout_when: { ...asked, settled: true }, who_left: open, third: { ...open, id: 'third', about: 'nonsense' } } });
    expect(html).not.toContain('הרשם שאל');
    expect(html).toContain('>2<');
    expect(clarificationKindText('nonsense')).toBe('אחר');
    expect(clarificationKindText('said')).toBe('מה נאמר');
  });

  it('says nothing when the registrar asked nothing', () => {
    const html = render(interview);
    expect(html).not.toContain('הרשם שאל');
    expect(html).not.toContain('שאלות פתוחות של הרשם');
  });
});

// What the interviewer has beside the whole story (Ran, 22.12.2026): what is on
// record under its own stage's topics, which of them it has not scored, and what
// the last turn added — the same text it reads (core/stagePicture.js).
describe('the guide panel shows which strategy the interviewer chose', () => {
  // Ran, 22.12.2026: every turn the interviewer chooses between מיצוי and הרחבה.
  // The turn hands the choice back (session.js) and the shell passes it here.
  it('names מיצוי for a question that stays on the context at hand', () => {
    const html = render(interview, {}, { lastStrategy: 'deepen' });
    expect(html).toContain('אסטרטגיית השאלה');
    expect(html).toContain(STRATEGY_TEXT.deepen);
    expect(STRATEGY_TEXT.deepen).toMatch(/^מיצוי/);
  });

  it('names הרחבה for a question that turns to a new topic of the stage', () => {
    const html = render(interview, {}, { lastStrategy: 'broaden' });
    expect(html).toContain(STRATEGY_TEXT.broaden);
    expect(STRATEGY_TEXT.broaden).toMatch(/^הרחבה/);
  });

  it('shows no row when the question was set for the interviewer, or the value is not one of the two', () => {
    expect(render(interview)).not.toContain('אסטרטגיית השאלה');
    expect(render(interview, {}, { lastStrategy: null })).not.toContain('אסטרטגיית השאלה');
    expect(render(interview, {}, { lastStrategy: 'toString' })).not.toContain('אסטרטגיית השאלה');
  });
});

describe('the guide panel shows what the interviewer knows in its own area', () => {
  const WOUND = 'אני פשוט לא שווה כלום';
  const record = () => {
    let r = createEventRecord();
    r = mergeBeats(r, [{ id: 'b2', slot: 'stage1.auto_reaction', actor: 'self', text: 'יצאת מהחדר בלי מילה', camera: true }]);
    r = mergeStances(r, [
      { id: 's1', slot: 'stage4.planned_reaction', type: 'want', actor: 'self', text: 'חלק ממך רוצה להתפטר', source: 'stated' },
      { id: 's2', slot: 'stage2.wound', type: 'reading', actor: 'self', text: WOUND, source: 'stated' },
    ]);
    return r;
  };

  it('the stage’s topics as the interviewer reads them, and the ones it has not scored', () => {
    const html = render(interview, { eventRecord: record(), meta: { currentStage: 4 } });
    expect(html).toContain('מה המראיין יודע בתחילת התור');
    expect(html).toContain('- auto_reaction: גם תחת stage1.auto_reaction: יצאת מהחדר בלי מילה');
    expect(html).toContain('רשום ועוד לא נוקד');
    expect(html).toContain('auto_reaction · planned_reaction');
    // The block's own heading is the section's, not printed twice.
    expect(html).not.toContain('hidden from user');
  });

  it('a barred topic is a count there too, never its words', () => {
    const known = knownToInterviewer({ ...interview.createState(), eventRecord: record(), meta: { ...interview.createState().meta, currentStage: 2 } }, interview.pack);
    expect(known.picture).toContain('- wound: נאמר (1), הטקסט לא מוצג כאן');
    expect(known.picture).not.toContain(WOUND);
    expect(known.unscored).toEqual([]);
  });

  it('says so when nothing is on record under the stage’s topics, and shows no new-this-turn block before a turn', () => {
    const html = render(interview);
    expect(html).toContain('טרם נרשם דבר בנושאי השלב');
    expect(html).not.toContain('מה התחדש בתור האחרון');
    expect(html).not.toContain('רשום ועוד לא נוקד');
  });

  it('what the last turn added, from the state the turn opened with', () => {
    const before = interview.createState();
    const html = render(interview, { eventRecord: record(), meta: { currentStage: 1 } }, { since: { state: before, recorded: true } });
    expect(html).toContain('מה התחדש בתור האחרון');
    expect(html).toContain('- חדש · stage1.auto_reaction: יצאת מהחדר בלי מילה');
    // Outside the barred topic's own stage the line names no topic, as the
    // interviewer of that stage reads it; in stage 2 it names it.
    expect(html).toContain('- חדש: נאמר (1), הטקסט לא מוצג כאן');
    expect(html).not.toContain('stage2.wound');
    expect(html).not.toContain(WOUND);
    const inTwo = render(interview, { eventRecord: record(), meta: { currentStage: 2 } }, { since: { state: before, recorded: true } });
    expect(inTwo).toContain('- חדש · stage2.wound: נאמר, הטקסט לא מוצג כאן');
    expect(inTwo).not.toContain(WOUND);
    const failed = render(interview, {}, { since: { state: before, recorded: false } });
    expect(failed).toContain('התשובה האחרונה לא נרשמה');
    // a pass that caught up on earlier answers says so, as the interviewer read it
    const late = render(interview, { eventRecord: record(), meta: { currentStage: 1 } }, { since: { state: before, recorded: true, caughtUp: 2 } });
    expect(late).toContain('הרשימה כוללת גם דברים מתשובות קודמות, שנרשמו רק עכשיו.');
  });

  it('a four-stage interview shows its own topics', () => {
    const engine = createEngine({ pack: four, prompts, complete: async () => ({ ok: true }) });
    const r = mergeBeats(createEventRecord(), [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'צעקת עליה במסדרון', camera: true }]);
    const html = render(engine, { eventRecord: r });
    expect(html).toContain('- event: צעקת עליה במסדרון');
  });

  // router-guard, 22.12.2026 (G2): "what the last turn added" is read with the
  // interview's own pack. With the default one this interview's slots do not
  // parse and every line comes out as "said, not shown"; this case fails when
  // `pack` is dropped from the call in GuidePanel.jsx.
  it('and what its last turn added, under its own topics — the hidden one a count, never its words', () => {
    const engine = createEngine({ pack: four, prompts, complete: async () => ({ ok: true }) });
    const before = engine.createState();
    let r = mergeBeats(createEventRecord(), [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'צעקת עליה במסדרון', camera: true }], four);
    r = mergeStances(r, [{ id: 'h1', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: 'אני לא שווה כלום', source: 'stated' }], four);
    const state = { ...before, eventRecord: r, meta: { ...before.meta, currentStage: 2 } };
    const known = knownToInterviewer(state, four, { state: before, recorded: true });
    expect(known.fresh).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
    expect(known.fresh).toContain('- חדש · stage2.hidden_hurt: נאמר, הטקסט לא מוצג כאן');
    expect(known.fresh).not.toContain('אני לא שווה כלום');
    const html = render(engine, { eventRecord: r, meta: { currentStage: 2 } }, { since: { state: before, recorded: true } });
    expect(html).toContain('- חדש · stage1.event: צעקת עליה במסדרון');
    expect(html).not.toContain('אני לא שווה כלום');
  });
});
