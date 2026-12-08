import { describe, it, expect, vi, afterEach } from 'vitest';
import handler from '../../api/door.js';

// The door, asked directly (Ran, 8.12.2026): the password gate asks it before it
// lets anyone in, so a wrong password is refused at the entrance and not after
// the person's first answer. It is the check every other function makes, with
// nothing behind it. What must hold: the verdict is right, nothing is read from
// the body, and the password that was tried never reaches a log or a response.

const TRIED = 'the-password-someone-TRIED';

function fakeRes() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  };
}

const ask = (headers = {}, extra = {}) => {
  const res = fakeRes();
  handler({ method: 'POST', headers, ...extra }, res);
  return res;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('api/door — the verdict', () => {
  it('opens to the right password', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one');
    const res = ask({ 'x-app-password': 'right-one' });
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('refuses a wrong password, and no password at all', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const headers of [{ 'x-app-password': TRIED }, { 'x-app-password': '' }, {}]) {
      const res = ask(headers);
      expect(res.statusCode).toBe(401);
      expect(res.body.ok).toBeUndefined();
    }
  });

  it('is exact: a password that only starts right, or differs in case, is refused', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const tried of ['right-on', 'right-one ', 'Right-One', 'right-one2']) {
      expect(ask({ 'x-app-password': tried }).statusCode).toBe(401);
    }
  });

  it('is open where no password is set, as every other function is', () => {
    vi.stubEnv('APP_PASSWORD', '');
    expect(ask({}).statusCode).toBe(200);
    expect(ask({ 'x-app-password': TRIED }).body.ok).toBe(true);
  });

  it('answers POST only', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one');
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT']) {
      const res = fakeRes();
      handler({ method, headers: { 'x-app-password': 'right-one' } }, res);
      expect(res.statusCode).toBe(405);
      expect(res.body.ok).toBeUndefined();
    }
  });

  it('may never be replayed from a cache', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one');
    expect(ask({ 'x-app-password': 'right-one' }).headers['cache-control']).toBe('no-store');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(ask({ 'x-app-password': TRIED }).headers['cache-control']).toBe('no-store');
  });
});

describe('api/door — what it keeps', () => {
  it('never logs or echoes the password that was tried, nor the right one', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one-SENTINEL');
    const logged = [];
    vi.spyOn(console, 'log').mockImplementation((line) => logged.push(String(line)));
    const refused = ask({ 'x-app-password': TRIED });
    const opened = ask({ 'x-app-password': 'right-one-SENTINEL' });
    const everything = logged.join('\n') + JSON.stringify(refused.body) + JSON.stringify(opened.body) + JSON.stringify(refused.headers) + JSON.stringify(opened.headers);
    expect(everything).not.toContain(TRIED);
    expect(everything).not.toContain('right-one-SENTINEL');
  });

  it('logs a refusal as the proxy logs its own, and an entry not at all', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one');
    const logged = [];
    vi.spyOn(console, 'log').mockImplementation((line) => logged.push(String(line)));
    ask({ 'x-app-password': 'right-one' });
    // Who came in, and when, is activity; activity is kept nowhere.
    expect(logged).toEqual([]);
    const res = ask({ 'x-app-password': TRIED });
    expect(logged).toHaveLength(1);
    const line = JSON.parse(logged[0]);
    expect(line).toEqual({ rid: res.headers['x-request-id'], event: 'rejected', status: 401, reason: 'bad_app_password', at: 'door' });
  });

  it('reads nothing from the body', () => {
    vi.stubEnv('APP_PASSWORD', 'right-one');
    const logged = [];
    vi.spyOn(console, 'log').mockImplementation((line) => logged.push(String(line)));
    // A getter that throws: the handler must not touch it.
    const req = { method: 'POST', headers: { 'x-app-password': TRIED } };
    Object.defineProperty(req, 'body', {
      get() {
        throw new Error('the door read a body');
      },
    });
    const res = fakeRes();
    expect(() => handler(req, res)).not.toThrow();
    expect(res.statusCode).toBe(401);
  });
});
