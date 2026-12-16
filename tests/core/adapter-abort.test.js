// A turn the shell calls off (src/ui/gather.js, 16.12.2026): a message sent while
// the model works replaces the turn, and every call of it carries an AbortSignal.
// The adapter answers `aborted: true` — not a failure of the model, not a line in
// the console, never a second attempt — and the check for a continued answer
// gets its own small ceiling and comes back raw, like the intake agent's.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { complete } from '../../src/adapters/model.js';

const ARGS = { stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'קרה משהו' }] };
const reply = (text) => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  json: async () => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }),
  text: async () => '',
});

describe('a call the shell called off', () => {
  beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'false'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('called off before it went out: nothing is sent', async () => {
    const fetchImpl = vi.fn();
    const controller = new AbortController();
    controller.abort();
    const out = await complete({ ...ARGS, signal: controller.signal, fetchImpl });
    expect(out).toMatchObject({ ok: false, aborted: true, failure: { kind: 'aborted' } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('called off on the way: aborted, quietly, and not tried again', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const controller = new AbortController();
    const fetchImpl = vi.fn((url, init) =>
      new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })));
      }),
    );
    const pending = complete({ ...ARGS, signal: controller.signal, fetchImpl });
    controller.abort();
    const out = await pending;
    expect(out).toMatchObject({ ok: false, aborted: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
  });

  it('the signal reaches the network call', async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(async () => reply(JSON.stringify({ message: 'מה קרה?', evaluation: {} })));
    await complete({ ...ARGS, signal: controller.signal, fetchImpl });
    expect(fetchImpl.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it('a network error that is not a call-off is still a network failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    });
    const out = await complete({ ...ARGS, fetchImpl });
    expect(out).toMatchObject({ ok: false, failure: { kind: 'network' } });
    expect(out.aborted).toBeUndefined();
  });
});

describe('the check for a continued answer', () => {
  beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'false'));
  afterEach(() => vi.unstubAllEnvs());

  it('comes back raw, under a small ceiling', async () => {
    const fetchImpl = vi.fn(async () => reply('{"continuation": true}'));
    const out = await complete({ ...ARGS, mode: 'continuation', fetchImpl });
    expect(out).toMatchObject({ ok: true, raw: '{"continuation": true}', message: null });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).max_tokens).toBe(256);
  });

  it('the mock reads every message as an answer', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true');
    const out = await complete({ ...ARGS, mode: 'continuation' });
    expect(JSON.parse(out.raw)).toEqual({ continuation: false });
  });
});

// router-guard, 16.12.2026: a turn the shell called off while its reply was being
// repaired — sent back for the same words — is called off, not kept: the signal
// is read before the kept reply is returned. Nothing held this order before.
describe('a call called off during a repair', () => {
  beforeEach(() => vi.stubEnv('VITE_USE_MOCK', 'false'));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('comes back called off, not as the kept reply', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const controller = new AbortController();
    const asked = 'מה קרה מיד אחרי שחזרת לשולחן?';
    const same = JSON.stringify({ message: `אני שומע. ${asked}`, evaluation: { slots: {} } });
    let n = 0;
    const fetchImpl = vi.fn((url, init) => {
      n += 1;
      if (n === 1) return Promise.resolve(reply(same));
      // The repair: the shell calls the turn off while it is on the way.
      return new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })));
        setTimeout(() => controller.abort(), 0);
      });
    });
    const out = await complete({ ...ARGS, signal: controller.signal, fetchImpl, notSameAs: asked });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(out).toMatchObject({ ok: false, aborted: true });
    expect(out.failure?.kind).not.toBe('same_question');
    expect(errors).not.toHaveBeenCalled();
  });
});
