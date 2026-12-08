// The guide panel shows whichever interview is running.
//
// Until 10.10.2026 it carried its own copy of Think Twice: the seven stage names,
// a loop over 1–7, the cast on stage1.actors and the intensity rows for stages 3
// and 5. One shell runs several interviews (plan §2א), so it reads all of that from
// the pack now. Rendered to a string — the panel has no behaviour these checks need.

import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import GuidePanel, { clarificationKindText } from '../../src/ui/GuidePanel.jsx';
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
