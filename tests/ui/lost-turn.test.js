// A lost turn on screen (lostTurn.js, Chat.jsx): the person's words stay, a notice
// stands under them with "נסה שוב", and the retry sends the same words with the
// same history. Rendered to a string — the notice has no behaviour these checks
// need beyond what the pure helpers decide.

import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Chat from '../../src/ui/Chat.jsx';
import { isNotice, withoutTrailingNotice, retryTarget } from '../../src/ui/lostTurn.js';

const A = (content) => ({ role: 'assistant', content, at: 1 });
const U = (content) => ({ role: 'user', content, at: 2 });
const N = (content) => ({ role: 'notice', content, kind: 'network', at: 3 });

const render = (history, props = {}) =>
  renderToString(
    createElement(Chat, {
      history,
      loading: false,
      board: [],
      sessionComplete: false,
      feedbackEnabled: false,
      onFeedback: () => {},
      onRewrite: () => {},
      onSend: () => {},
      onRetry: () => {},
      ...props,
    })
  ).replace(/<!-- -->/g, '');

describe('the notice of a lost turn', () => {
  it('renders as a notice, not as an interviewer card, with "נסה שוב" on it', () => {
    const html = render([A('מה קרה?'), U('קרה משהו'), N('בעיית תקשורת. בדוק חיבור לאינטרנט.')]);
    expect(html).toContain('notice-card');
    expect(html).toContain('בעיית תקשורת. בדוק חיבור לאינטרנט.');
    expect(html).toContain('נסה שוב');
    // The notice is not a bubble of either voice: two bubbles for the two things
    // said, and no third.
    expect(html.match(/class="bubble"/g)).toHaveLength(2);
    expect(html.match(/msg assistant/g)).toHaveLength(1);
  });

  it('offers the retry on the last notice only, and not while a call is running or in a file opened for reading', () => {
    const notLast = render([A('מה קרה?'), U('קרה משהו'), N('שגיאה'), U('בסדר, שוב'), A('ומתי?')]);
    expect(notLast).toContain('notice-card');
    expect(notLast).not.toContain('נסה שוב');

    const loading = render([A('מה קרה?'), U('קרה משהו'), N('שגיאה')], { loading: true });
    expect(loading).toMatch(/נסה שוב/);
    expect(loading).toMatch(/<button[^>]*retry[^>]*disabled/);

    const viewing = render([A('מה קרה?'), U('קרה משהו'), N('שגיאה')], { viewing: { complete: false } });
    expect(viewing).toMatch(/<button[^>]*retry[^>]*disabled/);
  });

  it('is never a thing a tester can annotate', () => {
    const html = render([A('מה קרה?'), U('קרה משהו'), N('שגיאה')], { feedbackEnabled: true });
    // One note button: the interviewer's question. The notice gets none.
    expect(html.match(/note-btn/g)).toHaveLength(1);
  });
});

describe('the pure helpers', () => {
  it('isNotice', () => {
    expect(isNotice(N('x'))).toBe(true);
    expect(isNotice(A('x'))).toBe(false);
    expect(isNotice(undefined)).toBe(false);
  });

  it('withoutTrailingNotice drops the notice(s) at the end and nothing else', () => {
    const h = [A('a'), U('b'), N('c')];
    expect(withoutTrailingNotice(h)).toEqual([A('a'), U('b')]);
    expect(withoutTrailingNotice([A('a'), U('b'), N('c'), N('d')])).toEqual([A('a'), U('b')]);
    expect(withoutTrailingNotice([A('a'), N('n'), U('b')])).toEqual([A('a'), N('n'), U('b')]);
    const clean = [A('a'), U('b')];
    expect(withoutTrailingNotice(clean)).toBe(clean);
    expect(withoutTrailingNotice([])).toEqual([]);
  });

  it('retryTarget: the person’s last words and the history before them, only while a notice is last', () => {
    expect(retryTarget([A('מה קרה?'), U('קרה משהו'), A('ומתי?'), U('אתמול'), N('שגיאה')])).toEqual({
      before: [A('מה קרה?'), U('קרה משהו'), A('ומתי?')],
      text: 'אתמול',
    });
    expect(retryTarget([A('מה קרה?'), U('קרה משהו'), A('ומתי?')])).toBeNull();
    expect(retryTarget([A('מה קרה?'), U('קרה משהו'), N('שגיאה'), U('שוב')])).toBeNull();
    expect(retryTarget([A('מה קרה?'), N('שגיאה')])).toBeNull();
    expect(retryTarget([])).toBeNull();
  });
});
