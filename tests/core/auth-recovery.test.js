import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { complete } from '../../src/adapters/model.js';
import { setAppPassword, getAppPassword, canTravel, tidyPassword, askDoor, enterWith } from '../../src/adapters/appAuth.js';
import { sealInterview } from '../../src/adapters/interviewFile.js';
import { mailAvailable } from '../../src/adapters/interviewMail.js';
import { createState } from '../../src/core/state.js';
import { runTurn } from '../helpers/engine.js';

// A 401 from the proxy is a LOCKED DOOR, not a failed model call.
//
// This is the failure that broke a live preview and was invisible from outside:
// VITE_REQUIRE_PASSWORD was stored as a Vercel secret, secrets are not exposed to
// the build, so Vite inlined nothing, the gate never rendered, no password was
// stored, no `x-app-password` was sent, and the proxy — which DID hold
// APP_PASSWORD — answered 401 on every turn. The person saw "model error" over a
// door that was merely locked. These tests hold the recovery in place.

const live = () => {
  vi.stubEnv('VITE_USE_MOCK', 'false');
  vi.stubEnv('VITE_REQUIRE_PASSWORD', ''); // the flag missing is the whole point
};

beforeEach(() => {
  // sessionStorage is not in the node test env; appAuth already swallows that,
  // so a stub keeps the round trip observable.
  const store = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  });
});
afterEach(() => vi.unstubAllEnvs() || vi.unstubAllGlobals());

describe('a 401 is a locked door, not a model failure', () => {
  it('reports `unauthorized` instead of a generic model error', async () => {
    live();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => 'Unauthorized' }));
    const r = await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(r.unauthorized).toBe(true);
    expect(r.message).not.toContain('שגיאה בחיבור למודל');
  });

  it('clears the stored password, so the next attempt asks for it again', async () => {
    live();
    setAppPassword('wrong-one');
    expect(getAppPassword()).toBe('wrong-one');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }));
    await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(getAppPassword()).toBe('');
  });

  it('sends the password once it is stored', async () => {
    live();
    setAppPassword('right-one');
    const f = vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' });
    vi.stubGlobal('fetch', f);
    await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(f.mock.calls[0][1].headers['x-app-password']).toBe('right-one');
  });

  it('does not advance the interview by so much as a counter', async () => {
    // A locked door consumed no turn. If state moved, the person would come back
    // through the gate into an interview that had silently progressed without them.
    live();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }));
    const before = createState();
    const { nextState, unauthorized } = await runTurn(before, [], 'הסיפור שלי');
    expect(unauthorized).toBe(true);
    expect(nextState.meta.questionCount).toBe(before.meta.questionCount);
    expect(nextState.meta.saturationCount).toBe(before.meta.saturationCount);
    expect(nextState.coverage).toEqual(before.coverage);
  });

  it('still fails loudly on a real model error', async () => {
    live();
    setAppPassword('pw');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' }));
    const r = await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(r.unauthorized).toBeUndefined();
    expect(r.message).toContain('שגיאה בחיבור למודל');
  });
});

// A PASSWORD THAT CANNOT TRAVEL (Ran, on QA v1.5.1, 8.12.2026).
//
// He typed the password with the keyboard on Hebrew. The door stored it and let
// him in. He wrote his first answer, and got "בעיית תקשורת. בדוק חיבור לאינטרנט."
// over a connection that was fine. The error report named it: "Failed to execute
// 'fetch' on 'Window': Failed to read the 'headers' property from 'RequestInit':
// String contains non ISO-8859-1 code point." A header value is bytes, the
// browser refused to build the request, nothing reached the proxy, so no 401
// came back to reopen the door — and the password stayed in the tab through
// every refresh.
//
// The fetch below refuses as a browser does (checked against Chromium: NUL, LF,
// CR and everything from U+0100 up, and nothing else).
const REFUSAL =
  "Failed to execute 'fetch' on 'Window': Failed to read the 'headers' property from 'RequestInit': String contains non ISO-8859-1 code point.";
const browserFetch = (respond) =>
  vi.fn(async (url, init) => {
    for (const v of Object.values(init?.headers ?? {})) {
      if (/[^\x01-\x09\x0b\x0c\x0e-\xff]/.test(v)) throw new TypeError(REFUSAL);
    }
    return respond(init);
  });
// The proxy with a password set: no header, or a wrong one, is a 401.
const lockedProxy = (right) => (init) =>
  init.headers?.['x-app-password'] === right
    ? { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: [{ text: '{"message":"m","evaluation":{}}' }], usage: {} }) }
    : { ok: false, status: 401, headers: { get: () => null }, text: async () => 'Unauthorized', json: async () => ({ error: 'Unauthorized' }) };
const HEBREW = 'דגכעיחלך'; // what a Latin password becomes on a Hebrew keyboard
// api/door.js as the browser meets it: the verdict, and nothing else.
const door = (right) => (init) =>
  init.headers?.['x-app-password'] === right
    ? { ok: true, status: 200, json: async () => ({ ok: true, rid: 'r' }) }
    : { ok: false, status: 401, json: async () => ({ error: 'Unauthorized', rid: 'r' }) };

describe('a password that cannot travel in a header', () => {
  it('is what a browser refuses to send, and nothing else', () => {
    expect(canTravel('right-one')).toBe(true);
    expect(canTravel('Pässwörd ÿ ~!@#$%^&*()')).toBe(true); // Latin-1 travels
    expect(canTravel('\u00ff')).toBe(true);
    expect(canTravel('\u0100')).toBe(false);
    expect(canTravel(HEBREW)).toBe(false);
    expect(canTravel('abc\u200f')).toBe(false);
    expect(canTravel('a\nb')).toBe(false);
    expect(canTravel('a\rb')).toBe(false);
    expect(canTravel('a\u0000b')).toBe(false);
    expect(canTravel(undefined)).toBe(false);
  });

  it('is refused at the door without asking the server, and never stored', async () => {
    const f = browserFetch(door('right-one'));
    expect(await enterWith(HEBREW, { fetchImpl: f })).toBe('unsendable');
    expect(f).not.toHaveBeenCalled();
    expect(getAppPassword()).toBe('');
    expect(sessionStorage.getItem('tt_app_pw')).toBeNull();
    expect(setAppPassword(HEBREW)).toBe(false);
    expect(getAppPassword()).toBe('');
    // …and the one before it is not disturbed by the refusal.
    expect(await enterWith('  right-one ', { fetchImpl: f })).toBe('entered');
    expect(await enterWith(HEBREW, { fetchImpl: f })).toBe('unsendable');
    expect(getAppPassword()).toBe('right-one');
    expect(await enterWith('   ', { fetchImpl: f })).toBe('empty');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('loses the marks nobody sees when it is pasted out of a Hebrew message, and no letter', async () => {
    // Direction marks, isolates, a zero-width space and a byte-order mark.
    expect(tidyPassword('\u200f\u2066right-one\u2069\u200e ')).toBe('right-one');
    expect(tidyPassword('right\u200b-one\ufeff')).toBe('right-one');
    expect(await enterWith('\u200fright-one\u200f', { fetchImpl: browserFetch(door('right-one')) })).toBe('entered');
    expect(getAppPassword()).toBe('right-one');
    // Letters stay as typed: the wrong keyboard is refused, not edited.
    expect(tidyPassword(` ${HEBREW} `)).toBe(HEBREW);
    expect(tidyPassword('abc' + HEBREW)).toBe('abc' + HEBREW);
    // A soft hyphen can travel, so it is not ours to drop.
    expect(tidyPassword('a\u00adb')).toBe('a\u00adb');
    expect(tidyPassword(null)).toBe('');
  });

  it('never reaches a caller from a tab that already holds one: the turn is a locked door, not a network failure', async () => {
    live();
    sessionStorage.setItem('tt_app_pw', HEBREW); // the tab as v1.5.1 left it
    const f = browserFetch(lockedProxy('right-one'));
    vi.stubGlobal('fetch', f);
    const r = await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(r.unauthorized).toBe(true);
    expect(r.failure.kind).toBe('unauthorized');
    expect(r.message).not.toContain('בעיית תקשורת');
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][1].headers['x-app-password']).toBeUndefined();
    // The refusal clears it, so the door asks again — also after a refresh.
    expect(sessionStorage.getItem('tt_app_pw')).toBeNull();
  });

  it('costs the person no turn, and the right password then goes through', async () => {
    live();
    sessionStorage.setItem('tt_app_pw', HEBREW);
    vi.stubGlobal('fetch', browserFetch(lockedProxy('right-one')));
    const before = createState();
    const refused = await runTurn(before, [], 'הסיפור שלי');
    expect(refused.unauthorized).toBe(true);
    expect(refused.nextState.meta.questionCount).toBe(before.meta.questionCount);
    expect(await enterWith('right-one', { fetchImpl: browserFetch(door('right-one')) })).toBe('entered');
    const r = await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(r.unauthorized).toBeUndefined();
    expect(r.message).toBe('m');
  });

  it('is simply not sent where the server asks for no password', async () => {
    live();
    sessionStorage.setItem('tt_app_pw', HEBREW);
    const open = browserFetch(() => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: [{ text: '{"message":"m","evaluation":{}}' }], usage: {} }) }));
    vi.stubGlobal('fetch', open);
    const r = await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(r.message).toBe('m');
    expect(open.mock.calls[0][1].headers['x-app-password']).toBeUndefined();
  });

  it('goes the same way for the interview file and the mail', async () => {
    sessionStorage.setItem('tt_app_pw', HEBREW);
    const f = browserFetch(lockedProxy('right-one'));
    expect(await sealInterview({ a: 1 }, { fetchImpl: f })).toEqual({ ok: false, error: 'unauthorized', unauthorized: true });
    expect(f.mock.calls[0][1].headers['x-app-password']).toBeUndefined();
    sessionStorage.setItem('tt_app_pw', HEBREW);
    const g = browserFetch(() => ({ ok: true, status: 200, json: async () => ({ available: true }) }));
    expect(await mailAvailable({ fetchImpl: g })).toBe(true);
    expect(g.mock.calls[0][1].headers['x-app-password']).toBeUndefined();
  });
});

// THE DOOR ASKS BEFORE IT LETS ANYONE IN (Ran, 8.12.2026).
//
// It used to store whatever was typed and open. A wrong password then surfaced
// only on the first real call, after the person had written a whole answer.
describe('the door asks the server before it lets anyone in', () => {
  it('asks once, with the password in the header and nothing else, and no cache', async () => {
    const f = browserFetch(door('right-one'));
    expect(await askDoor('right-one', { fetchImpl: f })).toBe('accepted');
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('/api/door');
    expect(init.method).toBe('POST');
    expect(init.cache).toBe('no-store');
    expect(init.headers).toEqual({ 'x-app-password': 'right-one' });
    expect(init.body).toBeUndefined();
  });

  it('keeps the password the server accepted', async () => {
    expect(await enterWith('right-one', { fetchImpl: browserFetch(door('right-one')) })).toBe('entered');
    expect(getAppPassword()).toBe('right-one');
  });

  it('refuses a wrong password at the door, and keeps nothing', async () => {
    const f = browserFetch(door('right-one'));
    expect(await enterWith('wrong-one', { fetchImpl: f })).toBe('refused');
    expect(getAppPassword()).toBe('');
    expect(sessionStorage.getItem('tt_app_pw')).toBeNull();
    // A refusal does not throw out the one already in the tab either.
    setAppPassword('right-one');
    expect(await enterWith('wrong-one', { fetchImpl: f })).toBe('refused');
    expect(getAppPassword()).toBe('right-one');
  });

  it('lets nobody in while the server cannot be reached, and keeps nothing', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await askDoor('right-one', { fetchImpl: down })).toBe('unreachable');
    expect(await enterWith('right-one', { fetchImpl: down })).toBe('unreachable');
    expect(getAppPassword()).toBe('');
  });

  it('stops waiting for an answer that does not come', async () => {
    // A fetch that never answers, and gives up when it is told to.
    const hanging = vi.fn(
      (url, init) =>
        new Promise((resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        })
    );
    expect(await askDoor('right-one', { fetchImpl: hanging, timeoutMs: 20 })).toBe('unreachable');
    expect(await enterWith('right-one', { fetchImpl: hanging, timeoutMs: 20 })).toBe('unreachable');
    expect(getAppPassword()).toBe('');
  });

  // A door that cannot be asked must never be a door that cannot be passed: the
  // first real call still decides, as it did before the door asked.
  it('opens as it always did where the door gives no verdict', async () => {
    const answers = {
      'no such function (Vercel)': { ok: false, status: 404, json: async () => ({ error: 'NOT_FOUND' }) },
      'the function failed': { ok: false, status: 500, json: async () => ({}) },
      // A static preview answers every path with the page itself.
      'the page, not the function': {
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      },
      'a 200 that says nothing': { ok: true, status: 200, json: async () => ({}) },
      'a 200 that says no': { ok: true, status: 200, json: async () => ({ ok: false }) },
    };
    for (const [name, res] of Object.entries(answers)) {
      sessionStorage.removeItem('tt_app_pw');
      const f = vi.fn(async () => res);
      expect(await askDoor('some-password', { fetchImpl: f }), name).toBe('unknown');
      expect(await enterWith('some-password', { fetchImpl: f }), name).toBe('entered');
      expect(getAppPassword(), name).toBe('some-password');
    }
  });

  it('never asks about a password that cannot travel, or about none', async () => {
    const f = vi.fn();
    expect(await askDoor(HEBREW, { fetchImpl: f })).toBe('refused');
    expect(await askDoor('', { fetchImpl: f })).toBe('refused');
    expect(f).not.toHaveBeenCalled();
  });

  it('still recovers when a password the door accepted is refused later', async () => {
    // The password changed on the server while the tab was open.
    live();
    expect(await enterWith('old-one', { fetchImpl: browserFetch(door('old-one')) })).toBe('entered');
    vi.stubGlobal('fetch', browserFetch(lockedProxy('new-one')));
    const r = await complete({ stage: 1, systemPrompt: 'x', messages: [{ role: 'user', content: 'y' }] });
    expect(r.unauthorized).toBe(true);
    expect(getAppPassword()).toBe('');
  });
});
