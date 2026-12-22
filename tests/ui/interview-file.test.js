// A person's interview file — backward compatible, always (Ran, 10.10.2026).
//
// The encrypted file a person downloads is the thread between sessions on the
// same event, and only they keep it, so it must open in every later version of
// the app (docs/interview-platform-plan.md 2ב, stage 4.7). Three things hold that:
//
//   1. upgradeSession runs the steps from the file's version up to this one,
//      refuses what it cannot understand, and says why;
//   2. no shipped version is left without a step — for every pack and for the
//      file format itself;
//   3. a frozen file from every shipped version still loads
//      (tests/fixtures/interview-files).
//
// And the browser side of sealing (src/adapters/interviewFile.js), with the
// function stubbed.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import {
  upgradeSession,
  buildInterviewFile,
  interviewHeader,
  SESSION_FORMAT,
  FORMAT_MIGRATIONS,
} from '../../src/ui/sessionExport.js';
import { importState, createState } from '../../src/core/state.js';
import { buildRegistrarMessages } from '../../src/core/promptBuilder.js';
import { thinkTwiceAdult as pack } from '../../src/packs/think-twice-adult/pack.js';
import { interview, interviewMigrations } from '../../src/ui/interview.js';
import {
  sealInterview,
  openInterviewFile,
  isSealedFile,
  interviewFileName,
  FILE_FORMAT,
  FILE_EXTENSION,
} from '../../src/adapters/interviewFile.js';
import { FILE_FORMAT as SERVER_FILE_FORMAT } from '../../server/interviewFile.js';

const fileAt = (version, extra = {}) => ({
  interview: { id: pack.id, name: pack.name, version },
  app: { version: '1.0.0', bundle: null },
  format: SESSION_FORMAT,
  exportedAt: '2026-10-10T12:00:00.000Z',
  history: [{ role: 'assistant', content: 'אז ספר לי — מה קרה?' }],
  state: createState(),
  revisions: [],
  ...extra,
});

describe('upgradeSession — refuses what it cannot understand', () => {
  it('loads a file of this interview at this version untouched', () => {
    const f = fileAt(pack.version);
    expect(upgradeSession(f, pack, interviewMigrations)).toEqual({ ok: true, session: f, upgraded: false });
  });

  it('refuses a file with no header, or no format', () => {
    expect(upgradeSession({ history: [] }, pack).reason).toBe('no-header');
    const { format: _gone, ...noFormat } = fileAt(pack.version);
    expect(upgradeSession(noFormat, pack).reason).toBe('no-header');
    expect(upgradeSession(fileAt(0), pack).reason).toBe('no-header');
  });

  it('refuses another interview model, and names it', () => {
    const f = fileAt(1, { interview: { id: 'think-twice-parent', name: 'Think Twice · הורים', version: 1 } });
    expect(upgradeSession(f, pack)).toEqual({ ok: false, reason: 'other-interview', name: 'Think Twice · הורים' });
  });

  it('refuses a file from a newer app — a later format or a later version of the interview', () => {
    expect(upgradeSession(fileAt(pack.version, { format: SESSION_FORMAT + 1 }), pack).reason).toBe('newer-file');
    expect(upgradeSession(fileAt(pack.version + 1), pack)).toEqual({
      ok: false,
      reason: 'newer-version',
      from: pack.version + 1,
      current: pack.version,
    });
  });

  it('refuses a version it has no step from, rather than loading it half-understood', () => {
    const at3 = { ...pack, version: 3 };
    expect(upgradeSession(fileAt(1), at3, { 1: (s) => s })).toEqual({
      ok: false,
      reason: 'no-migration',
      what: 'interview',
      from: 2,
    });
  });
});

describe('upgradeSession — runs every step, in order', () => {
  it('walks a version-1 file up to version 3, one step at a time, and advances the header', () => {
    const at3 = { ...pack, name: 'השם בגרסה 3', version: 3 };
    const seen = [];
    const steps = {
      1: (s) => (seen.push(s.interview.version), { ...s, state: { ...s.state, renamed: 'by-1' } }),
      2: (s) => (seen.push(s.interview.version), { ...s, state: { ...s.state, after: s.state.renamed } }),
    };
    const out = upgradeSession(fileAt(1), at3, steps);
    expect(out.ok).toBe(true);
    expect(out.upgraded).toBe(true);
    expect(seen).toEqual([1, 2]);
    expect(out.session.state.after).toBe('by-1');
    expect(out.session.interview).toEqual(interviewHeader(at3));
  });

  it('upgrades the file format first, then the interview — each with its own chain', () => {
    const order = [];
    const formatMigrations = {
      1: (s) => (order.push('format 1→2'), { ...s, history: s.history.map((m) => ({ ...m, kind: 'turn' })) }),
    };
    const at2 = { ...pack, version: 2 };
    const steps = { 1: (s) => (order.push('interview 1→2'), s) };
    const out = upgradeSession(fileAt(1, { format: 1 }), at2, steps, { format: 2, formatMigrations });
    expect(out.ok).toBe(true);
    expect(order).toEqual(['format 1→2', 'interview 1→2']);
    expect(out.session.format).toBe(2);
    expect(out.session.history[0].kind).toBe('turn');
  });

  it('refuses a format it has no step from', () => {
    expect(upgradeSession(fileAt(1, { format: 1 }), pack, {}, { format: 2, formatMigrations: {} })).toEqual({
      ok: false,
      reason: 'no-migration',
      what: 'format',
      from: 1,
    });
  });

  it('never changes the file it was given', () => {
    const f = fileAt(1);
    const before = JSON.stringify(f);
    upgradeSession(f, { ...pack, version: 2 }, { 1: (s) => ({ ...s, state: { ...s.state, x: 1 } }) });
    expect(JSON.stringify(f)).toBe(before);
  });
});

// ── No shipped version without a step ──
//
// Every bump of a pack's `version`, and of SESSION_FORMAT, must ship its step. A
// missing one would refuse every person's file from that version — a bug that
// must not reach them. So the test reads every pack in src/packs.

const packsDir = new URL('../../src/packs/', import.meta.url);
const packDirs = readdirSync(packsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name);

// The one export that is a pack (has id and version), and the one that is its
// migrations (an object of steps) — whatever each pack names them.
const pickPack = (mod) => Object.values(mod).find((v) => v && typeof v.id === 'string' && Number.isInteger(v.version));
const pickSteps = (mod) => Object.values(mod).find((v) => v && typeof v === 'object' && !Array.isArray(v));

describe('every shipped version has its step', () => {
  it('finds the packs', () => {
    expect(packDirs).toContain('think-twice-adult');
  });

  for (const dir of packDirs) {
    it(`${dir}: a step from every version below the current one`, async () => {
      const p = pickPack(await import(new URL(`${dir}/pack.js`, packsDir).href));
      expect(existsSync(new URL(`${dir}/migrations.js`, packsDir)), `${dir}/migrations.js`).toBe(true);
      const steps = pickSteps(await import(new URL(`${dir}/migrations.js`, packsDir).href));
      expect(steps, `${dir}/migrations.js exports its steps`).toBeTruthy();
      for (let v = 1; v < p.version; v++) {
        expect(typeof steps[v], `${dir}: no step from version ${v}`).toBe('function');
      }
      // And nothing for a version that never shipped.
      for (const k of Object.keys(steps)) expect(Number(k)).toBeLessThan(p.version);
    });
  }

  it('the file format: a step from every format below the current one', () => {
    for (let f = 1; f < SESSION_FORMAT; f++) expect(typeof FORMAT_MIGRATIONS[f], `no step from format ${f}`).toBe('function');
    for (const k of Object.keys(FORMAT_MIGRATIONS)) expect(Number(k)).toBeLessThan(SESSION_FORMAT);
  });

  it('the shell runs the migrations of the interview it runs', () => {
    expect(interviewMigrations).toBe(pickSteps({ m: interviewMigrations }));
    expect(interview.pack.id).toBe(pack.id);
  });
});

// ── A frozen file from every shipped version still loads ──

const fixturesDir = new URL('../fixtures/interview-files/', import.meta.url);
const fixtures = readdirSync(fixturesDir).filter((f) => f.endsWith('.json'));

describe('frozen files from shipped versions', () => {
  it('holds one for every version and format of this interview that has shipped', () => {
    for (let v = 1; v <= pack.version; v++) {
      for (let f = 1; f <= SESSION_FORMAT; f++) {
        expect(fixtures, `missing ${pack.id}.v${v}.format${f}.json`).toContain(`${pack.id}.v${v}.format${f}.json`);
      }
    }
  });

  for (const name of fixtures) {
    it(`${name} opens in this version, state and transcript intact`, () => {
      const saved = JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));
      const out = upgradeSession(saved, pack, interviewMigrations);
      expect(out.ok, JSON.stringify(out)).toBe(true);
      const state = importState(JSON.stringify(out.session));
      expect(state.meta.currentStage).toBeGreaterThanOrEqual(1);
      // Every slot the file scored is one this version knows — a renamed slot
      // would otherwise read as 0, and what the person said would look missing.
      for (const [stage, slots] of Object.entries(saved.state.coverage)) {
        for (const slot of Object.keys(slots)) {
          expect(state.coverage[stage], `${name}: ${stage}`).toHaveProperty(slot);
        }
      }
      expect(out.session.history.length).toBe(saved.history.length);
      // And the interview can be drawn and run from it.
      expect(() => interview.buildMap(state)).not.toThrow();
    });
  }
});

// ── Adult step 4 → 5 (8.12.2026): how many turns the registrar's record holds ──
//
// Version 5 counts the person's turns the record holds, so a turn the registrar
// failed on is handed to it again. A version-4 file has no count and no way to
// say which turns were missed, so it is read as that app treated it: the record
// holds every answer in the file.
describe('adult step 4 → 5: a saved interview is read as fully recorded', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));
  const v4 = read('think-twice-adult.v4.format1.json');
  const step = interviewMigrations[4];

  it('the frozen version-4 file has no count, and gets one: its three answers', () => {
    expect(v4.state.meta).not.toHaveProperty('recordedThroughTurn');
    expect(step(v4).state.meta.recordedThroughTurn).toBe(3);
  });

  it('moves nothing else — not a slot, not a score, not a word of the transcript', () => {
    const after = step(v4);
    const { recordedThroughTurn: _count, ...meta } = after.state.meta;
    expect({ ...after.state, meta }).toEqual(v4.state);
    expect(after.history).toEqual(v4.history);
    expect(after.revisions).toEqual(v4.revisions);
  });

  it('makes the file what version 5 itself writes for the same interview', () => {
    expect(step(v4).state).toEqual(read('think-twice-adult.v5.format1.json').state);
  });

  it('so the first pass after opening is handed the new turn alone, as before', () => {
    const opened = upgradeSession(v4, pack, interviewMigrations).session;
    const history = [...opened.history, { role: 'user', content: 'ואז הלכתי לחדר.' }];
    const reading = buildRegistrarMessages(history, opened.state.meta.recordedThroughTurn);
    expect(reading).toMatchObject({ turn: 4, behind: 1, skipped: 0 });
    expect(reading.messages[0].content).toContain('<new>\n<interviewer>ומה קרה מיד אחרי?</interviewer>\n<person>ואז הלכתי לחדר.</person>\n</new>');
  });

  it('a file with no answers yet counts none, and a file with no state or transcript does not throw', () => {
    expect(step({ ...v4, history: [v4.history[0]] }).state.meta.recordedThroughTurn).toBe(0);
    expect(step({ interview: v4.interview, format: 1 }).state.meta.recordedThroughTurn).toBe(0);
  });

  it('a version-1 file runs every step and ends with the count', () => {
    const v1 = read('think-twice-adult.v1.format1.json');
    const out = upgradeSession(v1, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    expect(out.session.state.meta.recordedThroughTurn).toBe(v1.history.filter((m) => m.role === 'user').length);
  });
});

// ── Adult step 5 → 6 (8.12.2026): the registrar takes command ──
//
// Version 6 holds what the registrar could not settle (`clarifications`), the
// question it ordered this turn and its streak. A version-5 file has none: its app
// never asked in the registrar's name, so all three start empty.
describe('adult step 5 → 6: a saved interview opens with no registrar question pending', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));
  const v5 = read('think-twice-adult.v5.format1.json');
  const step = interviewMigrations[5];

  it('the frozen version-5 file has none of the three, and gets them empty', () => {
    expect(v5.state).not.toHaveProperty('clarifications');
    expect(v5.state.meta).not.toHaveProperty('registrarAsk');
    expect(v5.state.meta).not.toHaveProperty('registrarAskStreak');
    const after = step(v5);
    expect(after.state.clarifications).toEqual({});
    expect(after.state.meta.registrarAsk).toBeNull();
    expect(after.state.meta.registrarAskStreak).toBe(0);
  });

  it('moves nothing else — not a slot, not a score, not a word of the transcript', () => {
    const after = step(v5);
    const { clarifications: _c, ...state } = after.state;
    const { registrarAsk: _a, registrarAskStreak: _s, ...meta } = state.meta;
    expect({ ...state, meta }).toEqual(v5.state);
    expect(after.history).toEqual(v5.history);
    expect(after.revisions).toEqual(v5.revisions);
  });

  it('makes the file what version 6 itself writes for the same interview', () => {
    expect(step(v5).state).toEqual(read('think-twice-adult.v6.format1.json').state);
  });

  it('keeps what a file already has, and does not throw on a file with no state', () => {
    const kept = { id: 'q', question: 'מתי?', about: 'order', settled: false, askedTurn: null, seq: 1 };
    const withOne = { ...v5, state: { ...v5.state, clarifications: { q: kept } } };
    expect(step(withOne).state.clarifications).toEqual({ q: kept });
    expect(step({ interview: v5.interview, format: 1 }).state.clarifications).toEqual({});
  });

  it('a version-1 file runs every step and opens with the registrar asking nothing', () => {
    const v1 = read('think-twice-adult.v1.format1.json');
    const out = upgradeSession(v1, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    expect(out.session.interview.version).toBe(pack.version);
    expect(out.session.state.clarifications).toEqual({});
    expect(out.session.state.meta.registrarAsk).toBeNull();
    const opened = importState(JSON.stringify(out.session));
    expect(opened.clarifications).toEqual({});
  });
});

describe('the file the app seals', () => {
  it('is the interview and nothing more, opening with its header', () => {
    const f = buildInterviewFile({
      pack,
      appVersion: '1.2.3',
      bundle: 'index-x.js',
      savedAt: '2026-10-10T12:00:00.000Z',
      history: [],
      state: createState(),
    });
    expect(Object.keys(f)).toEqual(['interview', 'app', 'format', 'exportedAt', 'history', 'state', 'revisions']);
    expect(f.interview).toEqual(interviewHeader(pack));
    expect(f.format).toBe(SESSION_FORMAT);
    expect(upgradeSession(f, pack, interviewMigrations).ok).toBe(true);
  });
});

// ── The browser side ──

function stubFetch(status, body) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fetchImpl, calls };
}

describe('src/adapters/interviewFile.js', () => {
  afterEach(() => vi.unstubAllGlobals());

  const withPassword = (pw) => {
    const store = new Map(pw ? [['tt_app_pw', pw]] : []);
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    });
    return store;
  };

  const envelope = { format: FILE_FORMAT, v: 1, kid: 'k1', iv: 'a', tag: 'b', data: 'c' };

  it('names the same format the server writes', () => {
    expect(FILE_FORMAT).toBe(SERVER_FILE_FORMAT);
  });

  it('seals through the function, with the door and no cache', async () => {
    withPassword('door');
    const { fetchImpl, calls } = stubFetch(200, { file: envelope, rid: 'r' });
    const out = await sealInterview({ a: 1 }, { fetchImpl });
    expect(out).toEqual({ ok: true, file: envelope });
    expect(calls[0].url).toBe('/api/interview-file');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.cache).toBe('no-store');
    expect(calls[0].init.headers['x-app-password']).toBe('door');
    expect(JSON.parse(calls[0].init.body)).toEqual({ action: 'seal', payload: { a: 1 } });
  });

  it('opens through the function', async () => {
    withPassword('');
    const { fetchImpl, calls } = stubFetch(200, { payload: { x: 1 } });
    expect(await openInterviewFile(envelope, { fetchImpl })).toEqual({ ok: true, payload: { x: 1 } });
    expect(calls[0].init.headers['x-app-password']).toBeUndefined();
    expect(JSON.parse(calls[0].init.body)).toEqual({ action: 'open', file: envelope });
  });

  it('says why it failed, and never throws', async () => {
    withPassword('');
    expect(await openInterviewFile(envelope, stubFetch(400, { error: 'tampered' }))).toEqual({ ok: false, error: 'tampered' });
    expect(await sealInterview({}, stubFetch(500, { error: 'not-configured' }))).toEqual({ ok: false, error: 'not-configured' });
    expect(await sealInterview({}, stubFetch(500, { error: 'not-configured', reason: 'no-keys' }))).toEqual({
      ok: false,
      error: 'not-configured',
      reason: 'no-keys',
    });
    expect(await sealInterview({}, stubFetch(502, null))).toEqual({ ok: false, error: 'http-502' });
    const down = { fetchImpl: async () => { throw new Error('offline'); } };
    expect(await sealInterview({}, down)).toEqual({ ok: false, error: 'network' });
    expect(await sealInterview({}, stubFetch(200, { file: { format: 'other' } }))).toEqual({ ok: false, error: 'internal' });
  });

  it('a locked door forgets the password, as the model proxy does', async () => {
    const store = withPassword('stale');
    expect(await sealInterview({}, stubFetch(401, { error: 'unauthorized' }))).toEqual({
      ok: false,
      error: 'unauthorized',
      unauthorized: true,
    });
    expect(store.has('tt_app_pw')).toBe(false);
  });

  it('tells a sealed file from a readable export by its marker alone', () => {
    expect(isSealedFile(envelope)).toBe(true);
    expect(isSealedFile(fileAt(1))).toBe(false);
    expect(isSealedFile(null)).toBe(false);
  });

  it('names the file by its date and time, and nothing else', () => {
    const name = interviewFileName(new Date(2026, 9, 10, 14, 32));
    expect(name).toBe(`think-twice-2026-10-10-1432${FILE_EXTENSION}`);
  });
});

// ── Adult step 6 → 7 (16.12.2026): the stage a registrar question was asked in ──
//
// Version 7 bounds the registrar to three questions of one kind per stage, and
// counts them by `askedStage`. A version-6 file never recorded it: null, so an old
// question is not counted (the lenient side), and its `askedTurn` still keeps it
// from being asked twice.
describe('adult step 6 → 7: saved clarifications gain the stage they were asked in', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));
  const v6 = read('think-twice-adult.v6.format1.json');
  const step = interviewMigrations[6];

  it('adds askedStage: null to each, and keeps everything else', () => {
    const asked = { id: 'q', question: 'מתי?', about: 'order', settled: false, askedTurn: 3, seq: 1 };
    const withOne = { ...v6, state: { ...v6.state, clarifications: { q: asked } } };
    const after = step(withOne);
    expect(after.state.clarifications.q).toEqual({ ...asked, askedStage: null });
    const { lostTurn: _mark, ...meta } = after.state.meta;
    expect({ ...after.state, clarifications: {}, meta }).toEqual({ ...withOne.state, clarifications: {} });
    expect(after.history).toEqual(v6.history);
  });

  it('makes the file what version 7 itself writes for the same interview', () => {
    expect(step(v6).state).toEqual(read('think-twice-adult.v7.format1.json').state);
  });

  it('does not throw on a file with no state', () => {
    expect(step({ interview: v6.interview, format: 1 }).state.clarifications).toEqual({});
  });

  it('a version-6 file from before v1.12.0 gains the lost-turn mark, null; one that has it keeps it', () => {
    const { lostTurn: _gone, ...older } = v6.state.meta;
    expect(step({ ...v6, state: { ...v6.state, meta: older } }).state.meta.lostTurn).toBeNull();
    expect(step({ ...v6, state: { ...v6.state, meta: { ...v6.state.meta, lostTurn: 4 } } }).state.meta.lostTurn).toBe(4);
  });

  // router-guard, 16.12.2026: the behaviour, not only the shape.
  it('an asked question from a version-6 file is never asked again, and not counted toward the bound', async () => {
    const { nextClarification } = await import('../../src/core/state.js');
    const q = (id, about, askedTurn) => ({ id, question: `שאלה ${id}?`, about, settled: false, askedTurn, seq: Number(id.slice(1)) });
    const clarifications = { c1: q('c1', 'order', 2), c2: q('c2', 'order', 3), c3: q('c3', 'order', 4), c4: q('c4', 'order', null) };
    const out = upgradeSession({ ...v6, state: { ...v6.state, clarifications } }, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    const state = importState(JSON.stringify(out.session));
    // Three "order" asked in v6 carry no stage, so the open fourth is still asked…
    expect(nextClarification(state, { stage: 1, maxPerKind: 3 }).id).toBe('c4');
    // …and none of the asked three ever is.
    const done = { ...state, clarifications: { ...state.clarifications, c4: { ...state.clarifications.c4, askedTurn: 5, askedStage: 1 } } };
    expect(nextClarification(done, { stage: 1, maxPerKind: 3 })).toBeNull();
  });

  it('passes a malformed entry through unchanged', () => {
    expect(step({ ...v6, state: { ...v6.state, clarifications: { x: null } } }).state.clarifications).toEqual({ x: null });
  });
});

// ── Adult step 7 → 8 (16.12.2026, Ran): the intake ──
//
// Version 8 asks a few background questions before the story. A version-7 file
// was saved by an app that never asked them, and may be in the middle of its
// story: it gets `intake: null` and opens straight into the chat, as it was.
describe('adult step 7 → 8: a saved interview opens straight into the chat', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));
  const v7 = read('think-twice-adult.v7.format1.json');
  const step = interviewMigrations[7];

  it('gains intake: null and nothing else', () => {
    const after = step(v7);
    expect(after.state.intake).toBeNull();
    const { intake: _i, ...rest } = after.state;
    expect(rest).toEqual(v7.state);
    expect(after.history).toEqual(v7.history);
  });

  it('makes the file what version 8 writes for an interview from before the intake', () => {
    expect(step(v7).state).toEqual(read('think-twice-adult.v8.format1.json').state);
  });

  it('opens with no intake question, and the person is still addressed as before', () => {
    const out = upgradeSession(v7, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    const state = importState(JSON.stringify(out.session));
    expect(interview.intakeQuestion(state)).toBeNull();
    expect(interview.addressOf(state)).toBe('neutral');
  });

  it('keeps an intake a file already has', () => {
    const intake = { step: 2, answers: { name: { value: 'א', text: 'א' } }, done: false };
    expect(step({ ...v7, state: { ...v7.state, intake } }).state.intake).toEqual(intake);
  });
});

// ── The shape every new version-8 file has: a finished intake ──
describe('a version-8 file with a finished intake (router-guard, 16.12.2026)', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));
  const saved = read('think-twice-adult.v8.format1.intake.json');

  it('opens on the chat, the intake done, the person addressed as they chose', () => {
    const out = upgradeSession(saved, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    const state = importState(JSON.stringify(out.session));
    expect(state.intake.done).toBe(true);
    expect(interview.intakeQuestion(state)).toBeNull();
    expect(interview.addressOf(state)).toBe('neutral');
    expect(state.intake.answers.gender).toEqual({ value: 'other', text: 'א-בינארי', other: 'א-בינארי' });
    expect(state.intake.answers.event).toMatchObject({ details: true, point: 'ריב עם אחי בארוחת שישי' });
    expect(out.session.history[0].content).toBe('אז ספר/י לי — מה קרה?');
  });

  it('heads the drawing with its answers', () => {
    const state = importState(JSON.stringify(upgradeSession(saved, pack, interviewMigrations).session));
    expect(interview.buildMap(state).background).toMatchObject({ title: 'ריב עם אחי בארוחת שישי', titleProvisional: true, self: ['יעל', '29'] });
  });
});

// Version 9 (16.12.2026): an answer may come in more than one message. Only texts
// changed — the check for a continued answer, the instruction after a yes, the
// checklist — so the step is the identity, and the v9 file is what the v9 engine
// wrote for an interview whose first answer came in two messages and whose third
// message continued it after the question.
describe('adult step 8 → 9: a version-8 file is a version-9 file', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));

  it('changes nothing', () => {
    for (const name of ['think-twice-adult.v8.format1.json', 'think-twice-adult.v8.format1.intake.json']) {
      const v8 = read(name);
      expect(interviewMigrations[8](v8)).toEqual(v8);
    }
  });

  it('a version-9 file opens on the chat, with the run of messages as it was saved', () => {
    const saved = read('think-twice-adult.v9.format1.json');
    expect(saved.interview.version).toBe(9);
    const out = upgradeSession(saved, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    const state = importState(JSON.stringify(out.session));
    expect(state.intake.done).toBe(true);
    expect(interview.intakeQuestion(state)).toBeNull();
    expect(interview.addressOf(state)).toBe('female');
    expect(out.session.history.map((m) => m.role)).toEqual(['assistant', 'user', 'user', 'assistant', 'user', 'assistant']);
    expect(state.meta.currentStage).toBe(1);
  });
});

// Version 10 (16.12.2026): the question the interviewer returns to is written under
// its instruction. A text change only: the step is the identity.
describe('adult step 9 → 10: a version-9 file is a version-10 file', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));

  it('changes nothing, and a version-10 file opens on the chat', () => {
    const v9 = read('think-twice-adult.v9.format1.json');
    expect(interviewMigrations[9](v9)).toEqual(v9);
    const saved = read('think-twice-adult.v10.format1.json');
    expect(saved.interview.version).toBe(10);
    const out = upgradeSession(saved, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    const state = importState(JSON.stringify(out.session));
    expect(state.intake.done).toBe(true);
    expect(out.session.history.map((m) => m.role)).toEqual(['assistant', 'user', 'user', 'assistant', 'user', 'assistant']);
  });
});

// Version 11 (16.12.2026, Ran): a question from the person is answered by its kind.
// Texts only: the step is the identity.
describe('adult step 10 → 11: a version-10 file is a version-11 file', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));

  it('changes nothing, and a version-11 file opens on the chat', () => {
    const v10 = read('think-twice-adult.v10.format1.json');
    expect(interviewMigrations[10](v10)).toEqual(v10);
    const saved = read('think-twice-adult.v11.format1.json');
    expect(saved.interview.version).toBe(11);
    const out = upgradeSession(saved, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    expect(importState(JSON.stringify(out.session)).intake.done).toBe(true);
  });
});

// Version 12 (22.12.2026, Ran): the interviewer reads what the record holds under
// its own stage's topics and what the last answer added. Two blocks built from the
// record a saved interview already carries, two notes on the pack's slots, and
// texts: the step is the identity.
describe('adult step 11 → 12: a version-11 file is a version-12 file', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(name, fixturesDir), 'utf8'));

  it('changes nothing, and a version-12 file opens on the chat', () => {
    const v11 = read('think-twice-adult.v11.format1.json');
    expect(interviewMigrations[11](v11)).toEqual(v11);
    const saved = read('think-twice-adult.v12.format1.json');
    expect(saved.interview.version).toBe(12);
    const out = upgradeSession(saved, pack, interviewMigrations);
    expect(out.ok).toBe(true);
    expect(importState(JSON.stringify(out.session)).intake.done).toBe(true);
  });

  it('a file of every earlier version still climbs to the pack on disk', () => {
    expect(pack.version).toBe(12);
    for (let v = 1; v <= 11; v++) {
      const saved = read(`think-twice-adult.v${v}.format1.json`);
      const out = upgradeSession(saved, pack, interviewMigrations);
      expect(out.ok, `v${v}`).toBe(true);
      expect(out.session.interview.version, `v${v}`).toBe(12);
    }
  });
});
