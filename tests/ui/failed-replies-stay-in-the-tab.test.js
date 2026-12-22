// What the model said instead of a usable reply is kept for a tester — and it is
// interview content (fix plan א7, 8.12.2026).
//
// The model was reading the person's own words when it wrote it. So the text is
// held in the tab's memory like the transcript, and leaves in exactly one way: the
// readable export a tester takes by hand in guide mode. Not the error report (a
// file and a line in the server's Runtime Log), not the person's own file, not
// any storage. Principle 6, and CLAUDE.md's "no interview content outside the
// browser — and not inside it either".
//
// App.jsx cannot be mounted here (it composes the whole interview), so the wiring
// is held in its source; what the pieces do with the text is tested where they
// live (tests/core/registrar-document.test.js, tests/ui/session-export.test.js).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import StoryMap from '../../src/ui/StoryMap.jsx';
import { interview } from '../../src/ui/interview.js';
import { applyRegistrar, parseRegistrarResponse } from '../../src/core/registrar.js';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const app = read('src/ui/App.jsx');

// The body of a `const name = …` handler, up to the next top-level handler.
const handler = (name) => {
  const start = app.indexOf(`const ${name} = `);
  expect(start).toBeGreaterThan(-1);
  const rest = app.slice(start + 1);
  const next = rest.search(/\n  const [A-Za-z]+ = /);
  return rest.slice(0, next === -1 ? undefined : next);
};

describe('a reply the model could not be used for', () => {
  it('goes into the readable export of guide mode', () => {
    const body = handler('handleExportPlain');
    expect(body).toContain('buildSessionExport({');
    // With the intake's name withheld from them (16.12.2026; intake-screen.test.js).
    expect(body).toMatch(/\bfailedReplies: unnamed\(failedReplies\),/);
    expect(body).toContain("model: { configured: chooseModel(), support: chooseModel({ mode: 'registrar' }), served: servedModels }");
  });

  it('never into the error report or the line sent to the server log', () => {
    expect(handler('handleErrorReport')).not.toMatch(/failedReplies|unusable|\braw\b/);
    expect(handler('recordFailure')).not.toMatch(/failedReplies|unusable|\braw\b/);
    // The sender takes what it is handed and nothing else.
    expect(read('src/adapters/errorReport.js')).not.toMatch(/failedReplies|rawReplies|\braw\b/);
  });

  it('never into the person’s own file', () => {
    expect(handler('sealCurrent')).not.toMatch(/failedReplies|servedModels/);
  });

  it('never into any storage, and it is bounded', () => {
    expect(app).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    expect(app).toMatch(/const FAILED_REPLIES_KEPT = \d+;/);
    expect(app).toMatch(/const FAILED_REPLY_CHARS = \d+;/);
    expect(app).toContain('.slice(-FAILED_REPLIES_KEPT)');
    expect(app).toContain('.slice(0, FAILED_REPLY_CHARS)');
  });

  it('is dropped when another interview replaces the one on screen', () => {
    const body = handler('applyOpened');
    expect(body).toContain('setFailedReplies([]);');
    expect(body).toContain('setServedModels([]);');
  });
});

// A report that was read and carried keys the record does not have is not a
// failure (router-guard, 8.12.2026). It used to ride the failure path, which put
// a model-written key name in the error report and the server log, and made the
// "דוח תקלה" button — the one thing here the person sees — appear on a turn where
// nothing had failed.
describe('a note about the registrar’s report is not a failure', () => {
  // The turn's bookkeeping lives in `converse` (one turn of the core loop, for a
  // message just written and for the same message sent again after a lost turn);
  // handleUserMessage and handleRetry only hand it the history and the words.
  const turn = handler('converse');

  it('only a failure is recorded as one', () => {
    // The registrar's, the check for a continued answer's (16.12.2026), the turn's.
    expect(turn.match(/recordFailure\(/g)).toHaveLength(3);
    expect(turn).toContain('if (registrarFailure) recordFailure(registrarFailure, nextState);');
    expect(turn).toContain('if (continuationFailure) recordFailure(continuationFailure, nextState);');
    expect(turn).toContain('if (failure) recordFailure(failure, nextState);');
    expect(turn).not.toMatch(/recordFailure\([^)]*(notice|keys)/i);
    // And the core hands the failure path the failure alone.
    expect(read('src/core/session.js')).toContain('registrarFailure: registrar.failure ?? null,');
  });

  it('it is kept beside the turn, bounded, and leaves only in the readable export', () => {
    expect(turn).toContain('if (registrar?.keys) {');
    expect(turn).toContain('setRegistrarNotices((kept) => [...kept, { at, ...registrar.keys }].slice(-FAILED_REPLIES_KEPT));');
    expect(handler('handleExportPlain')).toContain('notices: registrarNotices,');
    expect(handler('handleErrorReport')).not.toMatch(/registrarNotices|notices/);
    expect(handler('sealCurrent')).not.toMatch(/registrarNotices|notices/);
    expect(handler('applyOpened')).toContain('setRegistrarNotices([]);');
  });

  it('the error report’s button still appears only once something has failed', () => {
    expect(app).toMatch(/failures\.length > 0 && \(/);
  });
});

// Fix plan ב3: the drawing says when it is behind the conversation — to a tester.
describe('the drawing, when the registrar is behind', () => {
  // One beat of an invented story, on a slot the interview has covered — the
  // least the map needs before it draws anything.
  const fresh = interview.createState();
  const state = applyRegistrar(
    { ...fresh, coverage: { ...fresh.coverage, stage1: { ...fresh.coverage.stage1, trigger: 2 } } },
    parseRegistrarResponse(
      JSON.stringify({
        actors: [{ id: 'self', label: 'אתה', role: 'טבח', relation: '', clear: true }],
        beats: [{ id: 'left', slot: 'stage1.trigger', actor: 'self', text: 'עזבת באמצע המשמרת', label: 'עזבת', camera: true, phase: 'during', scale: 'episode' }],
      })
    ).deltas,
    1,
    interview.pack
  );
  const map = interview.buildMap(state);
  const draw = (props) => renderToString(createElement(StoryMap, { map, ...props })).replace(/<!-- -->/g, '');

  it('has something to draw in this test', () => {
    expect(map.isEmpty).toBe(false);
  });

  it('says how many turns it is missing', () => {
    expect(draw({ stale: 3 })).toContain('האיור לא מעודכן: 3 תורות לא נרשמו');
    expect(draw({ stale: 1 })).toContain('האיור לא מעודכן: התור האחרון לא נרשם');
  });

  it('says nothing when it is up to date, and nothing at all by default', () => {
    expect(draw({ stale: 0 })).not.toContain('לא מעודכן');
    expect(draw({})).not.toContain('לא מעודכן');
  });

  it('is told only in guide mode — the person never reads it', () => {
    expect(app).toContain('stale={guideOpen ? (lastRegistrar?.behind ?? 0) : 0}');
  });
});
