// A lost turn on screen (lostTurn.js, Chat.jsx): the person's words stay, a notice
// stands under them with "נסה שוב", and the retry sends the same words with the
// same history. Rendered to a string — the notice has no behaviour these checks
// need beyond what the pure helpers decide.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Chat from '../../src/ui/Chat.jsx';
import { isNotice, withoutTrailingNotice, retryTarget, keptAfter } from '../../src/ui/lostTurn.js';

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

// What the shell keeps of a lost turn for the turn after it (router-guard,
// 22.12.2026): the engine works "what the last answer added" from it, so what the
// registrar wrote on the lost turn is still on the list the interviewer finally
// reads. One rule, shared by App.jsx and the test harness (tests/sim/harness.js).
describe('keptAfter: the comparison point across a lost turn', () => {
  const since = { state: { meta: {} }, recorded: true, caughtUp: 0 };
  const earlier = { state: { meta: {} }, recorded: false, caughtUp: 0 };

  it('a lost turn keeps what it returned', () => {
    expect(keptAfter(null, { lost: true, since })).toBe(since);
    // a second lost turn in a row replaces the first's
    expect(keptAfter(earlier, { lost: true, since })).toBe(since);
  });

  it('a lost turn that returned none keeps what was kept before it', () => {
    expect(keptAfter(earlier, { lost: true, since: null })).toBe(earlier);
    expect(keptAfter(earlier, { lost: true })).toBe(earlier);
    expect(keptAfter(null, { lost: true })).toBeNull();
    expect(keptAfter(undefined, { lost: true })).toBeNull();
  });

  it('a locked door changes nothing: the turn never ran', () => {
    expect(keptAfter(earlier, { unauthorized: true, since })).toBe(earlier);
    expect(keptAfter(null, { unauthorized: true, since })).toBeNull();
  });

  it('a turn that went through keeps nothing, whatever it returned', () => {
    expect(keptAfter(earlier, { since })).toBeNull();
    expect(keptAfter(earlier, {})).toBeNull();
    expect(keptAfter(earlier)).toBeNull();
  });

  it('lost wins over a locked door when a turn reports both', () => {
    expect(keptAfter(earlier, { lost: true, unauthorized: true, since })).toBe(since);
  });
});

// The helper decides; these pin where the shell asks it (router-guard, 22.12.2026:
// the two lines were unpinned — dropping either one changes what the turn after a
// lost one tells the interviewer, with every test above still green).
describe('the shell keeps the comparison point where the helper says', () => {
  const app = readFileSync(new URL('../../src/ui/App.jsx', import.meta.url), 'utf8');

  it('after every turn, from what the turn returned', () => {
    expect(app).toMatch(/lostFrom\.current = keptAfter\(lostFrom\.current, \{ lost, unauthorized, since \}\);/);
  });

  it('hands it to the engine as the next turn’s baseline', () => {
    expect(app).toMatch(/interview\.runTurn\(state, base, text, \{ signal, baseline: lostFrom\.current \}\)/);
  });

  it('and drops it when another interview is opened in its place', () => {
    const opened = app.slice(app.indexOf('const applyOpened = '));
    expect(opened.slice(0, opened.indexOf('\n  };'))).toMatch(/lostFrom\.current = null;/);
  });
});
