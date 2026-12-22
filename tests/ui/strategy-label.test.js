// Guide mode names, beside each question, which of the two strategies stood
// behind it (Ran, 22.12.2026: מיצוי · הרחבה). The name is instrumentation for
// testers: it is kept beside the transcript and never in it, because `history` is
// what the person's own file and the readable export hold — and the person never
// hears the names.
//
// App.jsx cannot be mounted here (it composes the whole interview), so its wiring
// is held in its source, as in failed-replies-stay-in-the-tab.test.js.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Chat from '../../src/ui/Chat.jsx';
import { STRATEGY_NAME, STRATEGY_TEXT, strategyName } from '../../src/ui/strategyText.js';
import { STRATEGIES } from '../../src/core/responseParser.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const app = read('src/ui/App.jsx');

const A = (content, at) => ({ role: 'assistant', content, at });
const U = (content, at) => ({ role: 'user', content, at });

const render = (history, props = {}) =>
  renderToString(
    createElement(Chat, {
      history,
      loading: false,
      board: [],
      sessionComplete: false,
      feedbackEnabled: true,
      onFeedback: () => {},
      onRewrite: () => {},
      onSend: () => {},
      onRetry: () => {},
      ...props,
    })
  ).replace(/<!-- -->/g, '');

const talk = [A('מה קרה שם?', 10), U('הוא צעק עליי', 11), A('מה הוא אמר בדיוק?', 12), U('שאני לא מקשיב', 13), A('ומי עוד היה שם?', 14)];

describe('the names of the two strategies', () => {
  it('has a name and a row text for every strategy the parser accepts, and for nothing else', () => {
    expect(Object.keys(STRATEGY_NAME).sort()).toEqual([...STRATEGIES].sort());
    expect(Object.keys(STRATEGY_TEXT).sort()).toEqual([...STRATEGIES].sort());
    expect(STRATEGY_NAME).toEqual({ deepen: 'מיצוי', broaden: 'הרחבה' });
    // The panel's row opens with the same name the chat shows.
    for (const key of STRATEGIES) expect(STRATEGY_TEXT[key].startsWith(STRATEGY_NAME[key])).toBe(true);
  });

  it('names nothing outside the list', () => {
    expect(strategyName('deepen')).toBe('מיצוי');
    expect(strategyName('broaden')).toBe('הרחבה');
    for (const other of [null, undefined, '', 'toString', 'constructor', 'DEEPEN', 'both', 0, {}]) {
      expect(strategyName(other)).toBe(null);
    }
  });
});

describe('the strategy beside a question, in guide mode', () => {
  it('is named under the question it stood behind, and only there', () => {
    const html = render(talk, { strategies: { 12: 'deepen', 14: 'broaden' } });
    expect(html.match(/class="stamp strategy"/g)).toHaveLength(2);
    expect(html).toContain('אסטרטגיה: מיצוי');
    expect(html).toContain('אסטרטגיה: הרחבה');
    // In the order of the questions: the second question deepened, the third broadened.
    expect(html.indexOf('מה הוא אמר בדיוק?')).toBeLessThan(html.indexOf('אסטרטגיה: מיצוי'));
    expect(html.indexOf('אסטרטגיה: מיצוי')).toBeLessThan(html.indexOf('ומי עוד היה שם?'));
    expect(html.indexOf('ומי עוד היה שם?')).toBeLessThan(html.indexOf('אסטרטגיה: הרחבה'));
  });

  it('is not shown for a question that was set for the interviewer', () => {
    // The first question has no entry: an opener, the registrar's question, a
    // return to a question — nothing was chosen.
    const html = render(talk, { strategies: { 12: 'deepen' } });
    expect(html.match(/class="stamp strategy"/g)).toHaveLength(1);
  });

  it('is never shown under the person’s own words, whatever the map holds', () => {
    const html = render(talk, { strategies: { 11: 'deepen', 13: 'broaden' } });
    expect(html).not.toContain('stamp strategy');
    expect(html).not.toContain('אסטרטגיה');
  });

  it('shows nothing for a word outside the list', () => {
    const html = render(talk, { strategies: { 12: 'toString', 14: 'sideways' } });
    expect(html).not.toContain('stamp strategy');
  });

  it('shows nothing when the map is not handed over — outside guide mode', () => {
    expect(render(talk, { feedbackEnabled: false })).not.toContain('אסטרטגיה');
    expect(render(talk, { feedbackEnabled: false, strategies: null })).not.toContain('אסטרטגיה');
  });
});

describe('where the choice is kept', () => {
  it('is handed to the chat only while guide mode is open', () => {
    expect(app).toContain('strategies={guideOpen ? strategies : null}');
  });

  it('is kept beside the transcript, never on a message', () => {
    // The interviewer's message is its role, its words and its time. Nothing else
    // rides on it into the person's file or the readable export.
    const pushed = app.match(/\{ role: 'assistant', content: reply, at[^}]*\}/g);
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).toBe("{ role: 'assistant', content: reply, at }");
    expect(app).toContain('if (strategy) setStrategies((seen) => ({ ...seen, [at]: strategy }));');
  });

  it('is cleared when another interview is opened in its place', () => {
    const start = app.indexOf('const applyOpened = ');
    expect(start).toBeGreaterThan(-1);
    const body = app.slice(start, app.indexOf('\n  };', start));
    expect(body).toContain('setStrategies({})');
  });

  it('never reaches the person’s file, the readable export, the error report or any storage', () => {
    // The only readers of the map: the state itself and the chat's prop.
    const uses = app.split('\n').filter((line) => /\bstrategies\b/.test(line) && !line.trim().startsWith('//'));
    expect(uses).toHaveLength(2);
    expect(uses.some((line) => line.includes('useState({})'))).toBe(true);
    expect(uses.some((line) => line.includes('strategies={guideOpen ? strategies : null}'))).toBe(true);
    expect(read('src/ui/sessionExport.js')).not.toMatch(/strateg/i);
    expect(read('src/adapters/errorReport.js')).not.toMatch(/strateg/i);
    expect(app).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
  });
});
