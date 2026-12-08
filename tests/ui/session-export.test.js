// The session export opens with which interview model and which app version
// (Ran, 9.10.2026) — the first lines of the file, before anything else.

import { describe, it, expect } from 'vitest';
import { buildSessionExport, buildInterviewFile, interviewHeader } from '../../src/ui/sessionExport.js';
import { thinkTwiceAdult } from '../../src/packs/think-twice-adult/pack.js';
import { APP_VERSION } from '../../src/adapters/appVersion.js';

const build = () =>
  buildSessionExport({
    pack: thinkTwiceAdult,
    appVersion: APP_VERSION,
    bundle: 'index-abc123.js',
    exportedAt: '2026-10-09T10:00:00.000Z',
    history: [],
    state: {},
    revisions: [],
    map: null,
    mapSvg: null,
  });

describe('session export', () => {
  it('opens with the interview, then the app version', () => {
    const json = JSON.stringify(build(), null, 2);
    const keys = Object.keys(build());
    expect(keys.slice(0, 2)).toEqual(['interview', 'app']);
    // As a person sees it: the first lines of the file.
    const head = json.split('\n').slice(0, 8).join('\n');
    expect(head).toContain('"id": "think-twice-adult"');
    expect(head).toContain(`"name": "${thinkTwiceAdult.name}"`);
    expect(head).toContain(`"version": ${thinkTwiceAdult.version}`);
    expect(head).toContain(`"version": "${APP_VERSION}"`);
  });

  it('carries the app version the build burned in, never an unknown one', () => {
    // vite.config.js defines it from package.json; vitest runs on the same config.
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('names the interview the export came from', () => {
    expect(build().interview.id).toBe('think-twice-adult');
    expect(interviewHeader(thinkTwiceAdult)).toEqual({
      id: 'think-twice-adult',
      name: thinkTwiceAdult.name,
      version: thinkTwiceAdult.version,
    });
  });

  // An export from before the header is refused on import — tests/ui/import-guard.test.js.
});

// Fix plan א7 and ו1.4 (8.12.2026). On 23.11.2026 the registrar failed 23 times
// and the export could say neither which model had answered nor what it had said
// instead of a report.
describe('the readable export carries what a failed run needs', () => {
  const FAILED = [{ mode: 'registrar', stage: 2, turn: 7, attempt: 1, error: 'no_json', raw: 'ואיך הוא הגיב כשאמרת לו את זה?', at: '2026-12-08T10:00:00.000Z' }];
  const FAILURES = [{ kind: 'registrar_parse', mode: 'registrar', stage: 2, attempt: 2, detail: 'registrar reply: no_json (after 2 attempts)' }];
  const args = {
    pack: thinkTwiceAdult,
    appVersion: APP_VERSION,
    bundle: 'index-abc123.js',
    exportedAt: '2026-12-08T10:00:00.000Z',
    history: [],
    state: {},
    revisions: [],
    map: null,
    mapSvg: null,
  };

  it('the model the build asks for and every model that answered, right under the header', () => {
    const out = buildSessionExport({ ...args, model: { configured: 'claude-haiku-5-5', served: ['claude-haiku-5-5'] } });
    expect(Object.keys(out).slice(0, 3)).toEqual(['interview', 'app', 'model']);
    expect(out.model).toEqual({ configured: 'claude-haiku-5-5', served: ['claude-haiku-5-5'] });
  });

  it('the error report entries and the replies that could not be used', () => {
    const NOTICES = [{ at: '2026-12-08T10:00:00.000Z', folded: ['stance_updates'], other: 1 }];
    const out = buildSessionExport({ ...args, failures: FAILURES, failedReplies: FAILED, notices: NOTICES });
    expect(out.failures).toEqual(FAILURES);
    expect(out.failedReplies).toEqual(FAILED);
    expect(out.notices).toEqual(NOTICES);
  });

  it('and says so plainly when there was nothing: empty, never missing', () => {
    const out = buildSessionExport(args);
    expect(out.model).toEqual({ configured: null, served: [] });
    expect(out.failures).toEqual([]);
    expect(out.failedReplies).toEqual([]);
    expect(out.notices).toEqual([]);
  });

  it('a person’s own file never carries them — they are a tester’s, by hand, in guide mode', () => {
    const file = buildInterviewFile({ ...args, savedAt: args.exportedAt, model: { configured: 'x', served: ['x'] }, failures: FAILURES, failedReplies: FAILED });
    expect(Object.keys(file)).toEqual(['interview', 'app', 'format', 'exportedAt', 'history', 'state', 'revisions']);
    expect(JSON.stringify(file)).not.toContain('הגיב');
  });
});
