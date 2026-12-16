// The intake screen (Ran, 16.12.2026; src/ui/Intake.jsx): one question in the grey
// box, the answer under it, no chat. Rendered to a string — the behaviour behind
// the buttons is the engine's, tested in tests/core/intake.test.js.

import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Intake from '../../src/ui/Intake.jsx';
import StoryMap, { Background } from '../../src/ui/StoryMap.jsx';
import { interview, interviewCopy } from '../../src/ui/interview.js';

const draw = (props) => renderToString(createElement(Intake, { onAnswer: () => {}, ...props })).replace(/<!-- -->/g, '');

describe('the intake screen', () => {
  const first = interview.intakeQuestion(interview.createState());

  it('the adult interview opens on its first intake question, with the preamble above it in the same box', () => {
    expect(first).toMatchObject({ id: 'name', kind: 'text', ask: 'איך קוראים לך?', index: 0 });
    const html = draw({ question: first, preamble: interviewCopy.preamble });
    expect(html).toContain('class="intake-card"');
    expect(html).toContain('class="intake-preamble"');
    expect(html).toContain('איך קוראים לך?');
    expect(html).toContain('<input');
    // No chat: no transcript, no message bubbles.
    expect(html).not.toMatch(/class="(msg|bubble|column)/);
  });

  it('the preamble is shown with the first question only', () => {
    const later = { ...first, index: 2 };
    expect(draw({ question: later, preamble: interviewCopy.preamble })).not.toContain('intake-preamble');
  });

  it('a choice is a row of options, and the redirect line sits above the question', () => {
    const choice = {
      id: 'reacted', kind: 'choice', ask: 'האם כבר הגבת?', index: 5, count: 6,
      options: [{ id: 'yes', text: 'כן', other: false }, { id: 'no', text: 'לא', other: false }],
    };
    const html = draw({ question: choice, redirect: 'אני רוצה לשמוע הכל, אבל לפני שנתחיל אני רוצה קצת רקע.' });
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/class="intake-option[ "]/g)).toHaveLength(2);
    expect(html.indexOf('intake-redirect')).toBeLessThan(html.indexOf('intake-ask'));
    expect(html).not.toContain('<input');
  });

  it('nothing at all when there is no question', () => {
    expect(draw({ question: null })).toBe('');
  });
});

describe('the drawing’s heading from the intake', () => {
  const background = { title: 'ריב עם הבת בארוחת החג', facts: [{ label: 'מתי', text: 'אתמול בערב' }], self: ['דנה', '34'] };

  it('shows the event, the facts and the person', () => {
    const html = renderToString(createElement(Background, { background })).replace(/<!-- -->/g, '');
    expect(html).toContain('ריב עם הבת בארוחת החג');
    expect(html).toContain('אתמול בערב');
    expect(html).toContain('דנה · 34');
  });

  it('the drawing appears with the heading alone, before the registrar has recorded anything', () => {
    const map = { isEmpty: true, background, cast: [], stations: [], ground: [] };
    const html = renderToString(createElement(StoryMap, { map })).replace(/<!-- -->/g, '');
    expect(html).toContain('class="story"');
    expect(html).toContain('story-head');
    expect(html).not.toContain('<svg');
    expect(renderToString(createElement(StoryMap, { map: { ...map, background: null } }))).toBe('');
  });
});

// App.jsx cannot be mounted here; its wiring for the intake is held in its source
// (router-guard, 16.12.2026).
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../../src/ui/App.jsx', import.meta.url), 'utf8');

describe('the shell around the intake', () => {
  it('a safety stop during the intake shows the question, the words and the stop message in the chat', () => {
    expect(app).toMatch(/if \(out\.decision\) \{[\s\S]{0,900}setHistory\(\[[\s\S]{0,200}asked\.ask[\s\S]{0,400}typed[\s\S]{0,200}out\.reply/);
    // The answer to a private question (the name) is marked, so the testers'
    // export can withhold it (router-guard, 16.12.2026).
    expect(app).toContain("...(typed ? [{ role: 'user', content: typed, at: now, ...(asked?.private ? { private: true } : {}) }] : []),");
  });

  it('the intake and a stop count as unsaved work, so "סיום" and the leave prompt are there', () => {
    expect(app).toMatch(/history\.length > 1 \|\| Boolean\(state\.meta\.safetyFlag\) \|\| Object\.keys\(state\.intake\?\.answers \?\? \{\}\)\.length > 0/);
  });

  it('no file can be opened while a call is out', () => {
    expect(app).toMatch(/title="פתיחת קובץ ראיון" disabled=\{loading\}/);
  });

  it('a locked door during the intake asks for the password and records no failure', () => {
    expect(app).toMatch(/if \(out\.unauthorized\) \{\s*onUnauthorized\?\.\(\);\s*return;\s*\}\s*if \(out\.invalid \|\| out\.ignored\) return;/);
  });
});

describe('the readable export withholds the name (Ran, 16.12.2026)', () => {
  it('carries the state, and the map built from it, through withoutPrivate', () => {
    expect(app).toContain('const shared = interview.withoutPrivate(state);');
    expect(app).toContain('state: shared,');
    expect(app).toContain('map: shared === state ? map : interview.buildMap(shared),');
  });

  // 16.12.2026: a model wrote the name where the texts say it never does. What
  // the models wrote goes out without it; the person's own words go out as said.
  it('withholds it from what a model wrote — messages, the drawing, raw replies, rewrites — and not from the person’s words', () => {
    expect(app).toContain('const unnamed = (value) => interview.withoutPrivateWords(value, state);');
    // The person's words as said; a private answer a stop put in the chat, withheld.
    expect(app).toContain("const said = (m) => (m.role !== 'user' ? unnamed(m) : m.private ? { ...m, content: WITHHELD } : m);");
    expect(app).toContain('history: history.map(said),');
    expect(app).toContain('revisions: revisions.map((r) => ({ ...unnamed(r), discarded: (r.discarded ?? []).map(said) })),');
    expect(app).toContain('failedReplies: unnamed(failedReplies),');
    // One drawing for both files: the SVG in the JSON and the PNG beside it.
    // Its words only: never a tag, an attribute or a style (router-guard, 16.12.2026).
    expect(app).toContain('const drawing = withTextOf(mapSvg, unnamed);');
    expect(app).toContain('mapSvg: drawing,');
    expect(app).toContain('const png = await rasterize(drawing);');
    expect(app).not.toContain('rasterize(mapSvg)');
  });
});

describe('a file opened while a call is out (router-guard, 16.12.2026)', () => {
  it('waits for confirmation, and the confirmation waits for the call', () => {
    expect(app).toMatch(/if \(isDirty \|\| loading\) setPendingOpen\(opened\);/);
    expect(app).toContain('onClick={() => applyOpened(pendingOpen)} disabled={loading}');
  });
});
