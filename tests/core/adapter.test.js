import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { complete, chooseModel, DEFAULT_MODEL, QA_INTERVIEWER_MODEL, isInterviewerCall, preambleSentences } from '../../src/adapters/model.js';

// JSON-stability retry (dev-plan §148). These tests force the real (network) path
// with VITE_USE_MOCK=false and a stubbed fetch, then verify the adapter retries a
// malformed response, sums usage, and fails gracefully when retries are exhausted.

// Build a fetch stub that returns one scripted assistant `text` per call.
function makeFetch(rawTexts) {
  let i = 0;
  return vi.fn(async () => {
    const text = rawTexts[Math.min(i, rawTexts.length - 1)];
    i++;
    return {
      ok: true,
      json: async () => ({
        content: [{ type: 'text', text }],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
      text: async () => '',
    };
  });
}

const VALID = JSON.stringify({ message: 'שלום', evaluation: { slots: { trigger: 1 } } });
const ARGS = { stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'hi' }] };

describe('adapter complete() — JSON retry', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('returns the parse on the first try when JSON is valid (one call)', async () => {
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    const result = await complete(ARGS);

    expect(result.ok).toBe(true);
    expect(result.message).toBe('שלום');
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  // Regression: models that think (sonnet-5 runs adaptive thinking by default)
  // lead with a `thinking` block. Reading content[0].text there returned '' and
  // the turn failed with no_json even though the API call succeeded.
  it('reads the text block when a thinking block comes first', async () => {
    const fetchStub = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          { type: 'text', text: VALID },
        ],
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
      text: async () => '',
    }));
    vi.stubGlobal('fetch', fetchStub);

    const result = await complete(ARGS);

    expect(result.ok).toBe(true);
    expect(result.message).toBe('שלום');
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it('retries on malformed JSON and succeeds, summing usage across attempts', async () => {
    const fetchStub = makeFetch(['this is not json', VALID]);
    vi.stubGlobal('fetch', fetchStub);

    const result = await complete(ARGS);

    expect(result.ok).toBe(true);
    expect(result.message).toBe('שלום');
    expect(fetchStub).toHaveBeenCalledTimes(2);
    // Usage summed over both calls (10+10 in, 5+5 out). The cache buckets are
    // absent from the stubbed response and must therefore tally as 0, not
    // undefined — the meter multiplies them by a rate.
    expect(result.usage).toEqual({
      input_tokens: 20,
      output_tokens: 10,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      // …and the model the calls were sent to, for the meter to price them by
      // (22.12.2026: one interview's calls may go to more than one model).
      model: chooseModel(),
    });
  });

  // Prompt caching reports two extra token buckets, billed at different rates
  // (write 1.25x, read 0.1x). They must survive the merge: `input_tokens` is
  // only the UNCACHED remainder, so dropping them under-reports cost and hides
  // whether caching is working at all.
  it('sums the cache token buckets alongside input/output', async () => {
    const withCache = (rawTexts) => {
      let i = 0;
      return vi.fn(async () => {
        const text = rawTexts[Math.min(i, rawTexts.length - 1)];
        i++;
        return {
          ok: true,
          json: async () => ({
            content: [{ type: 'text', text }],
            usage: {
              input_tokens: 10,
              output_tokens: 5,
              cache_creation_input_tokens: 800,
              cache_read_input_tokens: 7000,
            },
          }),
          text: async () => '',
        };
      });
    };
    vi.stubGlobal('fetch', withCache(['not json', VALID]));

    const result = await complete(ARGS);

    expect(result.ok).toBe(true);
    expect(result.usage).toEqual({
      input_tokens: 20,
      output_tokens: 10,
      cache_creation_input_tokens: 1600,
      cache_read_input_tokens: 14000,
      model: chooseModel(),
    });
  });

  it('feeds a repair nudge back into the messages on retry', async () => {
    const fetchStub = makeFetch(['broken', VALID]);
    vi.stubGlobal('fetch', fetchStub);

    await complete(ARGS);

    const retryBody = JSON.parse(fetchStub.mock.calls[1][1].body);
    // Original user turn + broken assistant turn + repair user turn.
    expect(retryBody.messages.length).toBe(3);
    expect(retryBody.messages.some((m) => m.content.includes('JSON'))).toBe(true);
  });

  it('gives up gracefully after MAX_ATTEMPTS when JSON never parses', async () => {
    const fetchStub = makeFetch(['nope', 'still nope', 'argh']);
    vi.stubGlobal('fetch', fetchStub);

    const result = await complete(ARGS);

    expect(result.ok).toBe(false);
    expect(fetchStub).toHaveBeenCalledTimes(3); // MAX_ATTEMPTS
    expect(result.message).toBeTruthy(); // user still sees a (fallback) reply
    expect(result.evaluation).toBeNull();
    // Usage from all three failed attempts is still reported.
    expect(result.usage).toEqual({
      input_tokens: 30,
      output_tokens: 15,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
      model: chooseModel(),
    });
  });

  it('does not retry on an HTTP error (fail fast)', async () => {
    const fetchStub = vi.fn(async () => ({ ok: false, text: async () => 'overloaded' }));
    vi.stubGlobal('fetch', fetchStub);

    const result = await complete(ARGS);

    expect(result.ok).toBe(false);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(result.message).toBeTruthy();
  });

  // Summary mode is plain text — the model returns prose, which must NOT be forced
  // through JSON parsing (live bug: no_json on every summary). (test-plan §א.5)
  // The summary asks nothing since Ran's ruling of 24.10.2026 (no confirmation at
  // the end of a stage); one that does is written once more (adapter-hand-over-
  // shape.test.js).
  it('summary mode takes the raw text as the message — no JSON, no retry', async () => {
    const prose = 'אז הבנתי שקרה כך וכך, ושאחר כך יצאת מהחדר.';
    const fetchStub = makeFetch([prose]);
    vi.stubGlobal('fetch', fetchStub);

    const result = await complete({ ...ARGS, mode: 'summary' });

    expect(result.ok).toBe(true);
    expect(result.message).toBe(prose);
    expect(result.evaluation).toBeNull();
    expect(fetchStub).toHaveBeenCalledTimes(1); // no JSON-repair retry
  });

  it('summary mode fails on an empty response', async () => {
    const fetchStub = makeFetch(['   ']);
    vi.stubGlobal('fetch', fetchStub);

    const result = await complete({ ...ARGS, mode: 'summary' });

    expect(result.ok).toBe(false);
  });
});

// Injectable transport (principle 4). The live request path hardcoded a relative
// URL, which has no origin outside a browser — so no test could drive it and the
// live contract went unverified for a month (DEPLOY-STATUS, "פער אימות חי").
// These cover the seam itself; the test that actually calls the model lives in
// tests/live/ and is opt-in.
describe('adapter complete() — injectable transport', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('calls the deployed proxy path by default', async () => {
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    await complete(ARGS);

    expect(fetchStub.mock.calls[0][0]).toBe('/api/anthropic/v1/messages');
  });

  it('uses an injected fetch and absolute url instead of the global', async () => {
    const globalStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', globalStub);
    const injected = makeFetch([VALID]);

    const result = await complete({
      ...ARGS,
      fetchImpl: injected,
      apiUrl: 'https://api.anthropic.com/v1/messages',
    });

    expect(result.ok).toBe(true);
    expect(injected).toHaveBeenCalledTimes(1);
    expect(injected.mock.calls[0][0]).toBe('https://api.anthropic.com/v1/messages');
    expect(globalStub).not.toHaveBeenCalled();
  });

  // Guards 96ec371: the client must never carry a key, in any environment. The
  // proxy injects it. An apiKey argument here would reopen the leak, so passing
  // one must change nothing.
  it('never sends an x-api-key header, even if handed a key', async () => {
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    await complete({ ...ARGS, apiKey: 'sk-ant-must-be-ignored' });

    const sent = Object.keys(fetchStub.mock.calls[0][1].headers).map((h) => h.toLowerCase());
    expect(sent).not.toContain('x-api-key');
  });
});

// The error report's whole licence to exist is that it carries no interview
// content (principle 6: "אסור לאחסן תוכן משתמש מחוץ לדפדפן"). The adapter builds
// the metadata, so the guarantee is enforced here. If a future change starts
// passing the upstream body or the prompt through, these fail.
describe('adapter complete() — failure metadata carries no interview content', () => {
  const SECRET_PROMPT = 'SYSTEM_PROMPT_SENTINEL_דמות_גלובלית';
  const SECRET_USER = 'USER_TEXT_SENTINEL_קניתי_בשר_לא_איכותי';
  const LOADED = {
    stage: 2,
    systemPrompt: SECRET_PROMPT,
    messages: [{ role: 'user', content: SECRET_USER }],
  };

  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  // An upstream error body that echoes the request — the realistic worst case,
  // and the reason the body is reduced to `error.type` rather than passed along.
  const echoingError = JSON.stringify({
    type: 'error',
    error: { type: 'invalid_request_error', message: `bad input near: ${SECRET_USER}` },
  });

  it('reduces an upstream error body to its type and keeps the request id', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 400,
        headers: { get: (h) => (h === 'x-request-id' ? 'abc12345' : null) },
        text: async () => echoingError,
        json: async () => JSON.parse(echoingError),
      }))
    );

    const res = await complete(LOADED);

    expect(res.ok).toBe(false);
    expect(res.failure.kind).toBe('http');
    expect(res.failure.status).toBe(400);
    expect(res.failure.requestId).toBe('abc12345');
    expect(res.failure.detail).toBe('invalid_request_error');
    expect(JSON.stringify(res.failure)).not.toContain(SECRET_USER);
    expect(JSON.stringify(res.failure)).not.toContain(SECRET_PROMPT);
  });

  it('reports a network failure without the prompt or the message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('getaddrinfo ENOTFOUND');
      })
    );

    const res = await complete(LOADED);

    expect(res.failure.kind).toBe('network');
    expect(res.failure.stage).toBe(2);
    expect(JSON.stringify(res.failure)).not.toContain(SECRET_USER);
    expect(JSON.stringify(res.failure)).not.toContain(SECRET_PROMPT);
  });

  it('reports an exhausted JSON retry and still names the logged request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: (h) => (h === 'x-request-id' ? 'req98765' : null) },
        json: async () => ({
          content: [{ type: 'text', text: `prose, not json — ${SECRET_USER}` }],
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        text: async () => '',
      }))
    );

    const res = await complete(LOADED);

    expect(res.failure.kind).toBe('parse_failed');
    expect(res.failure.requestId).toBe('req98765');
    expect(JSON.stringify(res.failure)).not.toContain(SECRET_USER);
    expect(JSON.stringify(res.failure)).not.toContain(SECRET_PROMPT);
  });

  it('adds no failure object to a successful turn', async () => {
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    const res = await complete(ARGS);

    expect(res.ok).toBe(true);
    expect(res.failure ?? null).toBeNull();
  });
});


// The registrar's reply is a whole graph delta in Hebrew, not a three-sentence
// turn. Before 19.9.2026 it shared the interviewer's max_tokens (1024 then; 4096
// since Haiku 5.5's tokenizer, 24.10.2026), which
// would have truncated it mid-JSON on any rich turn — and truncation there is
// invisible twice over: parseRegistrarResponse returns invalid_json and
// runRegistrar deliberately returns the state untouched, so the graph stops
// growing exactly as the interview gets richer (silently, until guide mode and the
// error report learned to say so on 16.10.2026).
// What a call leaves behind for the one who debugs it (fix plan א7, 8.12.2026):
// the model id the API named, and the text of each reply that could not be used.
// The second is interview content, so it rides beside `failure`, never inside it.
describe('adapter complete() — the answering model, and the replies that could not be used', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const reply = (text, extra = {}) => ({
    ok: true,
    status: 200,
    headers: { get: () => 'req_77' },
    json: async () => ({ model: 'claude-haiku-5-5', content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 }, ...extra }),
    text: async () => '',
  });
  const scripted = (...replies) => {
    let i = 0;
    return vi.fn(async () => replies[Math.min(i++, replies.length - 1)]);
  };

  it('a good turn names the model that answered and carries no raw reply', async () => {
    vi.stubGlobal('fetch', scripted(reply(VALID)));
    const result = await complete(ARGS);
    expect(result.ok).toBe(true);
    expect(result.model).toBe('claude-haiku-5-5');
    expect(result).not.toHaveProperty('rawReplies');
  });

  it('a turn repaired on the second try keeps what the first one said', async () => {
    vi.stubGlobal('fetch', scripted(reply('אני מבין. ספר לי עוד'), reply(VALID)));
    const result = await complete(ARGS);
    expect(result.ok).toBe(true);
    expect(result.rawReplies).toEqual([{ attempt: 1, error: 'no_json', raw: 'אני מבין. ספר לי עוד' }]);
    expect(result).not.toHaveProperty('failure');
  });

  it('a turn that never parses keeps every reply — beside the failure, never in it', async () => {
    vi.stubGlobal('fetch', scripted(reply('תשובה ראשונה בלי מעטפת'), reply('תשובה שנייה בלי מעטפת')));
    const result = await complete(ARGS);
    expect(result.ok).toBe(false);
    expect(result.rawReplies.length).toBeGreaterThanOrEqual(2);
    expect(result.rawReplies[0]).toEqual({ attempt: 1, error: 'no_json', raw: 'תשובה ראשונה בלי מעטפת' });
    expect(result.failure.kind).toBe('parse_failed');
    expect(JSON.stringify(result.failure)).not.toContain('מעטפת');
  });

  it('a reply cut at its ceiling is kept as far as it got, for the turn and for the registrar', async () => {
    for (const mode of [undefined, 'registrar']) {
      vi.stubGlobal('fetch', scripted(reply('{"beats": [{"text": "עברת בסל', { stop_reason: 'max_tokens' })));
      const result = await complete({ ...ARGS, mode });
      expect(result.failure.kind).toBe('truncated');
      expect(result.rawReplies).toEqual([{ attempt: 1, error: 'truncated', raw: '{"beats": [{"text": "עברת בסל' }]);
      expect(JSON.stringify(result.failure)).not.toContain('עברת');
    }
  });

  it('a registrar reply is handed back whole, with the model that wrote it', async () => {
    vi.stubGlobal('fetch', scripted(reply('ואיך הוא הגיב?')));
    const result = await complete({ ...ARGS, mode: 'registrar' });
    // The adapter does not parse a registrar reply, so it cannot call it failed;
    // registrar.js does, and keeps the text there.
    expect(result).toMatchObject({ ok: true, raw: 'ואיך הוא הגיב?', model: 'claude-haiku-5-5' });
    expect(result).not.toHaveProperty('rawReplies');
  });

  it('the mock names no model and keeps nothing', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true');
    const result = await complete(ARGS);
    expect(result).not.toHaveProperty('model');
    expect(result).not.toHaveProperty('rawReplies');
  });
});

describe('registrar mode — headroom and truncation', () => {
  const body = async (fetchImpl) => {
    await complete({ stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'x' }], mode: 'registrar', fetchImpl });
    return JSON.parse(fetchImpl.mock.calls[0][1].body);
  };

  it('asks for far more room than an interviewer turn', async () => {
    const reg = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: [{ text: '{}' }], usage: {} }) }));
    const turn = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ content: [{ text: '{"message":"m","evaluation":{}}' }], usage: {} }) }));

    expect((await body(reg)).max_tokens).toBe(8192);
    await complete({ stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'x' }], fetchImpl: turn });
    expect(JSON.parse(turn.mock.calls[0][1].body).max_tokens).toBe(4096);
  });

  // The first live run on Haiku 5.5 (Ran, 24.10.2026): a third turn came back as
  // "שגיאה בעיבוד התשובה" — the envelope was cut at 1024, and the two repairs were
  // cut at the same ceiling. A cut turn is named, once, and not fed back.
  it('names a truncated turn too, and does not ask for it again under the same ceiling', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ stop_reason: 'max_tokens', content: [{ text: '{"evaluation":{"slot_findings":{"trigger":["x' }], usage: {} }),
    }));
    const res = await complete({ stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'x' }], fetchImpl });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('turn_truncated');
    expect(res.failure.kind).toBe('truncated');
    expect(res.message).toBe('שגיאה בעיבוד התשובה. נסה שוב.');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('names a truncated reply instead of letting it surface as invalid JSON', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ stop_reason: 'max_tokens', content: [{ text: '{"beats":[{"id":"b1","lab' }], usage: {} }),
    }));
    const res = await complete({ stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'x' }], mode: 'registrar', fetchImpl });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('registrar_truncated');
  });

  it('still returns the text when the reply ended normally', async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ stop_reason: 'end_turn', content: [{ text: '{"beats":[]}' }], usage: {} }),
    }));
    const res = await complete({ stage: 1, systemPrompt: 'sys', messages: [{ role: 'user', content: 'x' }], mode: 'registrar', fetchImpl });
    expect(res.ok).toBe(true);
    expect(res.raw).toBe('{"beats":[]}');
  });
});

// The two model families take OPPOSITE defaults for thinking, so the opt-out has
// to be written per family — and sending the wrong shape is a 400 on a person's
// turn. Sonnet 5 and the 4.6+ families think unless told not to, so they need the
// explicit `disabled` — Haiku 5.5, the model since 24.10.2026, among them. Haiku 4.5
// does not think unless asked with `{type:'enabled', budget_tokens}`, so for it the
// field's ABSENCE is the opt-out.
//
// Either way the intent is one thing: this flow wants a compact JSON envelope and
// never reasoning tokens, which cost money and eat max_tokens.
describe('adapter complete() — thinking is opted out per model family', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const bodyOf = (fetchStub) => JSON.parse(fetchStub.mock.calls[0][1].body);

  it('omits the field on Haiku, where sending a thinking config is the way to turn it ON', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-haiku-4-5');
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    await complete(ARGS);

    const body = bodyOf(fetchStub);
    expect(body.model).toBe('claude-haiku-4-5');
    expect(body).not.toHaveProperty('thinking');
  });

  it('still sends the explicit opt-out on a model that thinks by default', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-sonnet-5');
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    await complete(ARGS);

    expect(bodyOf(fetchStub).thinking).toEqual({ type: 'disabled' });
  });

  // The registrar's reply is a whole Hebrew JSON graph and truncation there is the
  // worst failure in the system — silent twice over. Reasoning tokens would be
  // charged against the same ceiling.
  it('keeps the registrar headroom free of reasoning tokens', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-haiku-5-5');
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    await complete({ ...ARGS, mode: 'registrar' });

    const body = bodyOf(fetchStub);
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.max_tokens).toBe(8192);
    expect(body.thinking).toEqual({ type: 'disabled' });
  });
});

// Ran, 16.10.2026 and 24.10.2026: both interviews run on Haiku 5.5 everywhere (the
// parents' interview ran on Sonnet 5.5 on the QA build for a week). Sonnet 5.5 rejects `disabled`
// thinking (its thinking-off setting is `between_tools`), and its refusals are not
// broken JSON. One question per turn: a reply with two is repaired once, then kept
// with the fact on record.
describe('adapter complete() — the model per interview, and one question per turn', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const bodyOf = (fetchStub, call = 0) => JSON.parse(fetchStub.mock.calls[call][1].body);
  const TWO = JSON.stringify({ message: 'מה קרה אז? ומה עשית אחר כך?', evaluation: { slots: { trigger: 1 } } });
  const ONE = JSON.stringify({ message: 'מה קרה אז?', evaluation: { slots: { trigger: 1 } } });

  it('names Haiku 5.5 for every interview, on every build (Ran, 24.10.2026)', () => {
    expect(DEFAULT_MODEL).toBe('claude-haiku-5-5');
    expect(chooseModel({ env: {} })).toBe('claude-haiku-5-5');
  });

  // The Haiku 5.5 request shape: thinking on by default there, so the opt-out is
  // explicit; sampling parameters and an assistant prefill are a 400; and the
  // repair nudge keeps the conversation ending on a user turn.
  it('sends Haiku 5.5 a request it accepts: thinking off, no sampling, no prefill', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-haiku-5-5'); // the test env names another model
    const fetchStub = makeFetch([TWO, ONE]);
    vi.stubGlobal('fetch', fetchStub);

    await complete(ARGS);

    for (const call of [0, 1]) {
      const body = bodyOf(fetchStub, call);
      expect(body.model).toBe('claude-haiku-5-5');
      expect(body.thinking).toEqual({ type: 'disabled' });
      for (const k of ['temperature', 'top_p', 'top_k', 'output_config', 'fallbacks']) expect(body).not.toHaveProperty(k);
      expect(body.messages.at(-1).role).toBe('user');
    }
  });

  it('lets VITE_MODEL win', () => {
    expect(chooseModel({ env: { VITE_MODEL: 'claude-sonnet-5' } })).toBe('claude-sonnet-5');
  });

  // Ran, 22.12.2026: on the QA link the interviewer's calls go to Sonnet 5.5 and
  // the rest stay on Haiku 5.5; production is every call on Haiku 5.5.
  describe('one model for the interviewer, another for the rest — on the QA link only', () => {
    const INTERVIEWER = [undefined, 'turn', 'summary', 'opener', 'board'];
    const SUPPORT = ['registrar', 'continuation', 'intake'];

    it('off the QA link every kind of call is Haiku 5.5', () => {
      for (const mode of [...INTERVIEWER, ...SUPPORT]) {
        expect(chooseModel({ env: {}, mode, qa: false }), String(mode)).toBe('claude-haiku-5-5');
        // …and that is what this test run is: not a Preview build
        expect(chooseModel({ env: {}, mode }), String(mode)).toBe('claude-haiku-5-5');
      }
    });

    it('on it, what the person reads comes from Sonnet 5.5, and the rest from Haiku 5.5', () => {
      expect(QA_INTERVIEWER_MODEL).toBe('claude-sonnet-5-5');
      for (const mode of INTERVIEWER) expect(chooseModel({ env: {}, mode, qa: true }), String(mode)).toBe('claude-sonnet-5-5');
      for (const mode of SUPPORT) expect(chooseModel({ env: {}, mode, qa: true }), String(mode)).toBe('claude-haiku-5-5');
      expect(INTERVIEWER.every(isInterviewerCall)).toBe(true);
      expect(SUPPORT.some(isInterviewerCall)).toBe(false);
    });

    it('a kind of call the adapter does not know is not the interviewer’s', () => {
      expect(chooseModel({ env: {}, mode: 'judge', qa: true })).toBe('claude-haiku-5-5');
    });

    it('VITE_MODEL still wins for every call, on the QA link too', () => {
      for (const mode of [...INTERVIEWER, ...SUPPORT]) {
        expect(chooseModel({ env: { VITE_MODEL: 'claude-opus-5-5' }, mode, qa: true })).toBe('claude-opus-5-5');
      }
    });
  });

  it('calls the model the shell passed, when it passes one', async () => {
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);
    await complete({ ...ARGS, model: 'claude-sonnet-5-5' });
    expect(bodyOf(fetchStub).model).toBe('claude-sonnet-5-5');
    expect(bodyOf(fetchStub).thinking).toEqual({ type: 'between_tools' });
  });

  it('turns thinking off with between_tools, alone in the field, on Sonnet 5.5', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-sonnet-5-5');
    const fetchStub = makeFetch([VALID]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    const body = bodyOf(fetchStub);
    expect(r.ok).toBe(true);
    expect(body.thinking).toEqual({ type: 'between_tools' });
    expect(body).not.toHaveProperty('output_config');
    expect(body).not.toHaveProperty('temperature');
  });

  it('a declined turn ends at once, named as a refusal, with no interview content', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-sonnet-5-5');
    const fetchStub = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'rid123' },
      json: async () => ({
        content: [],
        stop_reason: 'refusal',
        stop_details: { type: 'refusal', category: 'general_harms', explanation: 'x' },
        usage: { input_tokens: 10, output_tokens: 0 },
      }),
      text: async () => '',
    }));
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: false, error: 'refusal' });
    expect(r.failure).toMatchObject({ kind: 'refusal', detail: 'model declined (general_harms)' });
    expect(JSON.stringify(r.failure)).not.toContain('hi');
  });

  it('a declined registrar call costs the person nothing: no message', async () => {
    vi.stubEnv('VITE_MODEL', 'claude-sonnet-5-5');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ content: [], stop_reason: 'refusal', stop_details: null, usage: {} }),
      text: async () => '',
    })));

    const r = await complete({ ...ARGS, mode: 'registrar' });

    expect(r).toMatchObject({ ok: false, error: 'refusal', message: null });
    expect(r.failure.detail).toBe('model declined (no category)');
  });

  it('a turn with two questions is asked once more, for one', async () => {
    const fetchStub = makeFetch([TWO, ONE]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: 'מה קרה אז?' });
    expect(r.failure).toBeUndefined();
    const second = bodyOf(fetchStub, 1).messages;
    expect(second.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('שאלה אחת בלבד') });
  });

  it('a turn still asking two after the one repair is kept, with the fact on record', async () => {
    const fetchStub = makeFetch([TWO, TWO, TWO]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(2); // one repair, not a loop
    expect(r.ok).toBe(true);
    expect(r.message).toBe('מה קרה אז? ומה עשית אחר כך?');
    expect(r.failure).toMatchObject({ kind: 'two_questions', mode: 'turn' });
  });

  // Ran, 31.10.2026: a live run on Haiku 5.5 still opened with three lines, with
  // the rule in the text. So the shape is enforced like the second question: three
  // or more sentences before the question are sent back once, for a shorter reply.
  const LONG = JSON.stringify({ message: 'שמעתי אותך. זה נשמע קשה. ברור שזה נגע בך. מה קרה אז?', evaluation: { slots: { trigger: 1 } } });
  const SHORT = JSON.stringify({ message: 'זה נשמע קשה. מה קרה אז?', evaluation: { slots: { trigger: 1 } } });
  const TWO_SENTENCES = JSON.stringify({ message: 'שמעתי אותך. זה נשמע קשה. מה קרה אז?', evaluation: { slots: { trigger: 1 } } });

  it('a turn with three sentences before the question is asked once more, for a shorter one', async () => {
    const fetchStub = makeFetch([LONG, SHORT]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: 'זה נשמע קשה. מה קרה אז?' });
    expect(r.failure).toBeUndefined();
    expect(bodyOf(fetchStub, 1).messages.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('הקדמה ארוכה') });
  });

  it('a turn still long after the one repair is kept, with the fact on record', async () => {
    const fetchStub = makeFetch([LONG, LONG, LONG]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(2); // one repair, not a loop
    expect(r.ok).toBe(true);
    expect(r.message).toBe('שמעתי אותך. זה נשמע קשה. ברור שזה נגע בך. מה קרה אז?');
    expect(r.failure).toMatchObject({ kind: 'long_preamble', mode: 'turn' });
  });

  it('a repair call that fails (HTTP 529) costs nothing: the long reply is the turn, on record', async () => {
    let i = 0;
    const fetchStub = vi.fn(async () => {
      i++;
      if (i === 1) return { ok: true, headers: { get: () => null }, json: async () => ({ content: [{ type: 'text', text: LONG }], usage: { input_tokens: 10, output_tokens: 5 } }), text: async () => '' };
      return { ok: false, status: 529, headers: { get: () => null }, json: async () => ({}), text: async () => '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}' };
    });
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(r.ok).toBe(true);
    expect(r.message).toBe('שמעתי אותך. זה נשמע קשה. ברור שזה נגע בך. מה קרה אז?');
    expect(r.failure).toMatchObject({ kind: 'long_preamble', status: 529, mode: 'turn' });
    expect(r.failure.detail).toContain('the repair call failed');
  });

  it('a repair call that is cut at max_tokens keeps the reply in hand too', async () => {
    let i = 0;
    const fetchStub = vi.fn(async () => {
      i++;
      const text = i === 1 ? LONG : '{"message": "זה';
      return { ok: true, headers: { get: () => null }, json: async () => ({ content: [{ type: 'text', text }], stop_reason: i === 1 ? 'end_turn' : 'max_tokens', usage: { input_tokens: 10, output_tokens: 5 } }), text: async () => '' };
    });
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: 'שמעתי אותך. זה נשמע קשה. ברור שזה נגע בך. מה קרה אז?' });
    expect(r.failure).toMatchObject({ kind: 'long_preamble' });
  });

  it('two sentences before the question — the exception Ran allowed — pass as they are', async () => {
    const fetchStub = makeFetch([TWO_SENTENCES]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(r.failure).toBeUndefined();
  });

  it('counts the sentences before the question, never the question’s own', () => {
    expect(preambleSentences('מה קרה אז?')).toBe(0);
    expect(preambleSentences('הבנו את התגובה — מה עשית באותו רגע?')).toBe(0);
    expect(preambleSentences('זה נשמע קשה. מה קרה אז?')).toBe(1);
    expect(preambleSentences('שמעתי.\nזה נשמע קשה…\nברור! מה קרה אז?')).toBe(3);
    expect(preambleSentences('כשהיא אמרה "מה אתה רוצה?" — מה הרגשת?')).toBe(0);
    expect(preambleSentences('אין כאן שאלה.')).toBe(0);
    expect(preambleSentences('')).toBe(0);
  });

  it('a question mark inside the person’s quoted words is not a question of ours', async () => {
    const QUOTED = JSON.stringify({ message: 'כשהיא אמרה "מה אתה רוצה ממני?" — מה הרגשת?', evaluation: { slots: { trigger: 1 } } });
    const fetchStub = makeFetch([QUOTED]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete(ARGS);

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(true);
    expect(r.failure).toBeUndefined();
  });

  // Not turns: no JSON, no evaluation, none of the turn's repairs. Their own shape
  // is held since 16.12.2026 — a summary asks nothing, an opener asks once, a board
  // asks once at its end — each in its own form (adapter-hand-over-shape.test.js).
  it('summaries, openers and boards are not turns: a summary in its shape is one call, with no JSON asked for', async () => {
    const SUMMARY = 'אז הבנתי שהספק הבטיח, שלא בדקת את האישור, ושזרקת את הארגזים מול כולם.';
    const fetchStub = makeFetch([SUMMARY]);
    vi.stubGlobal('fetch', fetchStub);

    const r = await complete({ ...ARGS, mode: 'summary' });

    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, message: SUMMARY, evaluation: null });
    expect(r.failure).toBeUndefined();
  });
});

// 16.12.2026: told to return to its question in new words after a continued answer,
// the interviewer on Haiku 5.5 copied it word for word on 9 of 13 live returns. The
// loop hands the adapter that question (`notSameAs`), and the same words are sent
// back once, like a second question.
describe('adapter complete() — the question returned to, in new words', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const bodyOf = (stub, i) => JSON.parse(stub.mock.calls[i][1].body);
  const ASKED = 'ברבע השעה הזו במכונית, מה עבר לך בראש?\n\nמה קרה מיד אחרי שחזרת לשולחן, ועד סוף הערב?';
  const SAME = JSON.stringify({ message: 'אני רושם את זה. ומה קרה מיד אחרי שחזרת לשולחן — ועד סוף הערב?', evaluation: { slots: {} } });
  const NEW = JSON.stringify({ message: 'ואחרי שחזרת לשולחן, איך נמשך הערב?', evaluation: { slots: {} } });

  it('reads the last question of a message as words', async () => {
    const { lastQuestionWords } = await import('../../src/adapters/model.js');
    expect(lastQuestionWords(ASKED)).toBe('מה קרה מיד אחרי שחזרת לשולחן ועד סוף הערב');
    expect(lastQuestionWords('אני רושם את זה. ומה קרה מיד אחרי שחזרת לשולחן — ועד סוף הערב?')).toBe('מה קרה מיד אחרי שחזרת לשולחן ועד סוף הערב');
    expect(lastQuestionWords('אין כאן שאלה.')).toBe('');
    // An ellipsis ends a sentence, as it does for the preamble count.
    expect(lastQuestionWords('הבנתי… ומה עשית אז?')).toBe('מה עשית אז');
  });

  it('a reply that asks it in the same words is asked once more, for new ones', async () => {
    const fetchStub = makeFetch([SAME, NEW]);
    vi.stubGlobal('fetch', fetchStub);
    const r = await complete({ ...ARGS, notSameAs: ASKED });
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: 'ואחרי שחזרת לשולחן, איך נמשך הערב?' });
    expect(r.failure).toBeUndefined();
    expect(bodyOf(fetchStub, 1).messages.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('בניסוח חדש') });
  });

  it('the same words after the one repair are kept, with the fact on record; and new words, or no such question, go through', async () => {
    const twice = makeFetch([SAME, SAME, SAME]);
    vi.stubGlobal('fetch', twice);
    const r = await complete({ ...ARGS, notSameAs: ASKED });
    expect(twice).toHaveBeenCalledTimes(2);
    expect(r.failure).toMatchObject({ kind: 'same_question', mode: 'turn' });

    const fresh = makeFetch([NEW]);
    vi.stubGlobal('fetch', fresh);
    expect((await complete({ ...ARGS, notSameAs: ASKED })).failure).toBeUndefined();
    expect(fresh).toHaveBeenCalledTimes(1);

    const none = makeFetch([SAME]);
    vi.stubGlobal('fetch', none);
    expect((await complete(ARGS)).failure).toBeUndefined();
    expect(none).toHaveBeenCalledTimes(1);
  });
});

// 16.12.2026: a whole live interview asked four questions again in exactly the
// words of three and four turns before, each after the person repeated an answer.
// The loop hands the adapter every question asked so far (`askedBefore`); a reply
// whose question is one of them, word for word, is sent back once.
describe('adapter complete() — a question already asked, word for word', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const bodyOf = (stub, i) => JSON.parse(stub.mock.calls[i][1].body);
  const EARLIER = [
    'אז ספר לי — מה קרה?',
    'אני שומע שזה כבד מאוד לשמוע על עצמך. כשאתה אומר "אי אפשר לסמוך עליי", איפה אתה מרגיש את זה עכשיו, בגוף או במחשבה?',
    'כשאתה נזכר באבא שלך ובאותם רגעים, מה הדבר הראשון שעולה לך מאז?',
  ];
  const AGAIN = JSON.stringify({ message: 'כשאתה אומר "אי אפשר לסמוך עליי", איפה אתה מרגיש את זה עכשיו, בגוף או במחשבה?', evaluation: { slots: {} } });
  const NEXT = JSON.stringify({ message: 'ומה עשית מיד אחרי שניתקת?', evaluation: { slots: {} } });

  it('a reply that asks an earlier question in its very words is asked once more — new words, or the next thing', async () => {
    const fetchStub = makeFetch([AGAIN, NEXT]);
    vi.stubGlobal('fetch', fetchStub);
    const r = await complete({ ...ARGS, askedBefore: EARLIER });
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(r).toMatchObject({ ok: true, message: 'ומה עשית מיד אחרי שניתקת?' });
    expect(r.failure).toBeUndefined();
    const nudge = bodyOf(fetchStub, 1).messages.at(-1);
    expect(nudge).toEqual({ role: 'user', content: expect.stringContaining('זהה מילה במילה לשאלה ששאלת קודם בראיון') });
    expect(nudge.content).toContain('בניסוח חדש');
  });

  it('the same words after the one repair are kept, with the fact on record; a new question goes through untouched', async () => {
    const twice = makeFetch([AGAIN, AGAIN, AGAIN]);
    vi.stubGlobal('fetch', twice);
    const r = await complete({ ...ARGS, askedBefore: EARLIER });
    expect(twice).toHaveBeenCalledTimes(2);
    expect(r.failure).toMatchObject({ kind: 'asked_before', mode: 'turn' });

    const fresh = makeFetch([NEXT]);
    vi.stubGlobal('fetch', fresh);
    expect((await complete({ ...ARGS, askedBefore: EARLIER })).failure).toBeUndefined();
    expect(fresh).toHaveBeenCalledTimes(1);

    // Close is not the same: other words around the same question go through.
    const near = makeFetch([JSON.stringify({ message: 'איפה בגוף אתה מרגיש את זה עכשיו?', evaluation: { slots: {} } })]);
    vi.stubGlobal('fetch', near);
    expect((await complete({ ...ARGS, askedBefore: EARLIER })).failure).toBeUndefined();
    expect(near).toHaveBeenCalledTimes(1);
  });

  // router-guard, 16.12.2026: the repair for the words never makes the turn worse,
  // and never stands between the person and an answer to their question.
  const R1 = JSON.stringify({ message: 'מה עשית אחרי שניתקת?', evaluation: { slots: { trigger: 1 } } });
  const TWO = JSON.stringify({ message: 'מתי זה היה, ומי היה שם?', evaluation: { slots: { trigger: 2 } } });
  const NONE = JSON.stringify({ message: 'אני מבין.', evaluation: { slots: { trigger: 2 } } });
  const ANSWERED_AGAIN = JSON.stringify({ message: 'אנחנו עדיין בשלב של מה שקרה. מה עשית אחרי שניתקת?', evaluation: { slots: {} } });
  const BARE_NEW = JSON.stringify({ message: 'איך הגבת באותו רגע?', evaluation: { slots: {} } });

  it('a repair for the words that comes back with two questions, or none, leaves the first reply as the turn — its evaluation too', async () => {
    for (const worse of [TWO, NONE]) {
      vi.stubGlobal('fetch', makeFetch([R1, worse]));
      const r = await complete({ ...ARGS, requireQuestion: true, askedBefore: ['מה עשית אחרי שניתקת?'] });
      expect(r.message).toBe('מה עשית אחרי שניתקת?');
      expect(r.evaluation.slots).toEqual({ trigger: 1 });
      expect(r.failure).toMatchObject({ kind: 'asked_before', detail: expect.stringContaining('the first reply was kept') });
    }
  });

  it('when the person asked something, a bare repeat is sent back for the answer first — and for new words in the same note', async () => {
    const f = makeFetch([R1, ANSWERED_AGAIN]);
    vi.stubGlobal('fetch', f);
    const r = await complete({ ...ARGS, askedBefore: ['מה עשית אחרי שניתקת?'], answerFirst: true });
    const nudge = bodyOf(f, 1).messages.at(-1).content;
    expect(nudge).toContain('קודם משפט אחד שעונה על השאלה שלו');
    expect(nudge).toContain('לא במילים של שאלה שכבר שאלת');
    // The repair answered; that it asked in the old words again does not send it back.
    expect(r.message).toBe('אנחנו עדיין בשלב של מה שקרה. מה עשית אחרי שניתקת?');
    expect(r.failure).toMatchObject({ kind: 'asked_before' });
  });

  it('an answer-first repair that answers is the turn, even when its question was asked before', async () => {
    const f = makeFetch([BARE_NEW, ANSWERED_AGAIN]);
    vi.stubGlobal('fetch', f);
    const r = await complete({ ...ARGS, askedBefore: ['מה עשית אחרי שניתקת?'], answerFirst: true });
    expect(bodyOf(f, 1).messages.at(-1).content).toContain('קודם משפט אחד שעונה על השאלה שלו');
    expect(r.message).toBe('אנחנו עדיין בשלב של מה שקרה. מה עשית אחרי שניתקת?');
  });

  // router-guard, 16.12.2026: the kept repair's own slots were empty, so the turn's
  // progress was lost and the saturation count moved. The reading is the first's.
  it('a repair for the words, or for the answer, keeps the first reply\'s reading — only the message and its aim are new', async () => {
    const first = JSON.stringify({ message: 'מה עשית אחרי שניתקת?', evaluation: { slots: { trigger: 1, timeline: 2 }, new_info: true, asks: 'stage1.timeline' } });
    const repair = JSON.stringify({ message: 'ומה קרה מיד אחרי שהטלפון נסגר?', evaluation: { slots: {}, new_info: false, asks: 'stage1.auto_reaction' } });
    vi.stubGlobal('fetch', makeFetch([first, repair]));
    const r = await complete({ ...ARGS, askedBefore: ['מה עשית אחרי שניתקת?'] });
    expect(r.message).toBe('ומה קרה מיד אחרי שהטלפון נסגר?');
    expect(r.evaluation.slots).toEqual({ trigger: 1, timeline: 2 });
    expect(r.evaluation.asks).toBe('stage1.auto_reaction');
  });

  it('the question returned to keeps its own note: new words for it, not "the next thing"', async () => {
    const fetchStub = makeFetch([AGAIN, NEXT]);
    vi.stubGlobal('fetch', fetchStub);
    await complete({ ...ARGS, notSameAs: EARLIER[1], askedBefore: EARLIER });
    expect(bodyOf(fetchStub, 1).messages.at(-1).content).toContain('השאלה בתשובה הקודמת זהה מילה במילה לשאלה ששאלת קודם, והמרואיין כבר שמע אותה');
  });
});

// Ran, 16.12.2026: "אי אפשר להשאיר את המרואיין בלי מענה". With the texts alone the
// interviewer answered 8 of 16 live questions; 7 of the 8 misses were its previous
// question, bare. When the person's last message asked something, a reply with no
// sentence before its question is sent back once.
describe('adapter complete() — a question from the person is answered first', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const bodyOf = (stub, i) => JSON.parse(stub.mock.calls[i][1].body);
  const BARE = JSON.stringify({ message: 'מה קרה מיד אחרי שיצאת מהחדר?', evaluation: { slots: {} } });
  const ANSWERED = JSON.stringify({ message: 'אני שואל כדי להבין את הסדר של מה שקרה. מה קרה מיד אחרי שיצאת מהחדר?', evaluation: { slots: {} } });

  it('a bare question is asked once more, to answer first', async () => {
    const fetchStub = makeFetch([BARE, ANSWERED]);
    vi.stubGlobal('fetch', fetchStub);
    const r = await complete({ ...ARGS, answerFirst: true });
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(r.message).toBe('אני שואל כדי להבין את הסדר של מה שקרה. מה קרה מיד אחרי שיצאת מהחדר?');
    expect(r.failure).toBeUndefined();
    expect(bodyOf(fetchStub, 1).messages.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('המרואיין שאל אותך שאלה') });
  });

  it('still bare after the one repair: kept, with the fact on record; an answer, or no question asked, goes through', async () => {
    const twice = makeFetch([BARE, BARE]);
    vi.stubGlobal('fetch', twice);
    const r = await complete({ ...ARGS, answerFirst: true });
    expect(twice).toHaveBeenCalledTimes(2);
    expect(r.failure).toMatchObject({ kind: 'unanswered_question', mode: 'turn' });

    const answered = makeFetch([ANSWERED]);
    vi.stubGlobal('fetch', answered);
    expect((await complete({ ...ARGS, answerFirst: true })).failure).toBeUndefined();
    expect(answered).toHaveBeenCalledTimes(1);

    const notAsked = makeFetch([BARE]);
    vi.stubGlobal('fetch', notAsked);
    expect((await complete(ARGS)).failure).toBeUndefined();
    expect(notAsked).toHaveBeenCalledTimes(1);
  });

  // router-guard, 16.12.2026: the only repair that fires on a reply that passed
  // every hard check must not trade it for a worse one.
  it('a repair that comes back worse keeps the first reply', async () => {
    const TWO = JSON.stringify({ message: 'אני שואל כדי להבין. מה קרה אז? ומי היה שם?', evaluation: { slots: {} } });
    const worse = makeFetch([BARE, TWO]);
    vi.stubGlobal('fetch', worse);
    const r = await complete({ ...ARGS, answerFirst: true });
    expect(worse).toHaveBeenCalledTimes(2);
    expect(r.message).toBe('מה קרה מיד אחרי שיצאת מהחדר?');
    expect(r.failure).toMatchObject({ kind: 'unanswered_question' });
  });
});
