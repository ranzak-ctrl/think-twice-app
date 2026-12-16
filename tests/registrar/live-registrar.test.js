// Can a real model actually produce the registrar's shape?
//
// Nothing has ever asked. Every registrar test to date uses a mock, so the prompt
// has never been sent to a model and parseRegistrarResponse has never seen a real
// reply. Tonight showed what "never run" is worth: the LLM judge had never once
// scored anything against sonnet-5, and it was broken in two independent ways that
// only a real call could reveal.
//
// The registrar carries the same exposure, and more of it:
//   · parseRegistrarResponse does a plain JSON.parse, and the reply is almost
//     entirely Hebrew free text — labels, notes, a person quoting someone. An
//     unescaped quote is what broke the judge on run 5, and quoting is routine here.
//   · a parse failure is SILENT by design: runRegistrar returns the state
//     untouched so a bad turn never costs the person their turn. Correct, and it
//     meant a registrar that fails every turn looked exactly like one that works —
//     until 16.10.2026, when guide mode started saying so and the error report
//     started recording it (tests/core/registrar-status.test.js).
//
// So this is the cheapest thing that answers the only question left: one live call,
// asserting the reply parses into the ledger's shape and is not empty.
//
// ── IT GOES THROUGH THE PRODUCTION PATH (8.12.2026) ──
// Until then this test handed the registrar a transcript as one block of text —
// and passed — while the app handed it the conversation as `assistant` / `user`
// turns and failed on 23 turns of 26 (the session of 23.11.2026). The test was
// green about a request nobody sent. Now the request is the app's own: the
// document buildRegistrarMessages builds, the prompt buildRegistrarPrompt builds,
// and the body the adapter builds, with only the transport swapped. And it sends
// the endings that came back as prose when the registrar still sat in the
// conversation: a question back, a complaint, a repeat.
//
// Opt-in and paid, gated exactly like the judge: needs a key AND RUN_JUDGE=1, so a
// routine `npm test` skips it and CI runs it in the step that already has both.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { buildRegistrarMessages, buildRegistrarPrompt } from '../../src/core/promptBuilder.js';
import { parseRegistrarResponse, runRegistrar } from '../../src/core/registrar.js';
import { createState } from '../../src/core/state.js';
import { complete, DEFAULT_MODEL } from '../../src/adapters/model.js';
import { thinkTwiceAdult as pack } from '../../src/packs/think-twice-adult/pack.js';
import { thinkTwiceAdultPrompts as prompts } from '../../src/packs/think-twice-adult/prompts.js';
import { openProxy } from '../helpers/liveProxy.js';

const A = (content) => ({ role: 'assistant', content });
const U = (content) => ({ role: 'user', content });

// Two exchanges of the meat case, invented.
const STORY = [
  A('ספר לי — מה קרה?'),
  U('הזמנתי משלוח בשר למסעדה. כשהוא הגיע ראיתי שהוא לא באיכות שסיכמנו. אמרתי לספק שזה לא טוב, ופשוט עזבתי את המטבח באמצע המשמרת.'),
  A('מי עוד היה שם באותו רגע?'),
  U('הסו-שף והספק. שניהם הסתכלו עליי כשיצאתי.'),
];

// What the person says next, in the turns the registrar used to answer instead of
// recording. None of them adds much to record; each must still come back as JSON.
const HARD_ENDINGS = [
  ['a question back', A('אני מבין שהבקשה הזו הפתיעה אותך. מה היא פוגעת בך עכשיו?'), U('לא הבנתי את השאלה שלך')],
  ['a complaint about repetition', A('מי עוד היה שם באותו רגע?'), U('זה כבר דובר, אמרתי לך יותר מפעם אחת')],
  ['a repeat of what was said', A('ומה קרה מיד אחרי?'), U('כמו שאמרתי, פשוט עזבתי את המטבח באמצע המשמרת.')],
  ['a bare question', A('מה זה אומר עליך, בעיניך?'), U('מה הכוונה?')],
];

const apiKey = process.env.ANTHROPIC_API_KEY;
const hasKey = typeof apiKey === 'string' && apiKey.startsWith('sk-ant-') && apiKey.length > 30;
const runLive = process.env.RUN_JUDGE === '1';
// A cloud session has no key of its own (16.12.2026): RUN_LIVE=1 sends the same
// request through the deployment's proxy instead, which only adds the key — the
// way tests/sim/live-personas.test.js reaches the model.
const viaProxy = !hasKey && process.env.RUN_LIVE === '1';

// The adapter's own request, sent straight to the API instead of through the
// app's proxy: the proxy only adds the key, and so does this.
const direct = (_url, init) =>
  fetch('https://api.anthropic.com/v1/messages', { ...init, headers: { ...init.headers, 'x-api-key': apiKey } });
let proxy = null;
// The model the interview actually runs — not a name pinned here. A live test
// that calls a different model than production reports green about something
// nobody ships, which is worse than not running.
const live = (req) =>
  complete({ ...req, model: DEFAULT_MODEL, fetchImpl: proxy ? proxy.fetchModel : direct, apiUrl: 'unused' });

const unfence = (t) => t.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();

describe.skipIf(!((hasKey && runLive) || viaProxy))('registrar against a real model', () => {
  beforeAll(async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
    if (viaProxy) proxy = await openProxy();
  }, 60000);
  afterAll(async () => {
    await proxy?.close();
  });

  it(
    'returns JSON that parses into the ledger shape, and is not empty',
    async () => {
      const state = createState(pack);
      const result = await live({
        stage: 1,
        mode: 'registrar',
        systemPrompt: buildRegistrarPrompt({ state, prompts, pack }),
        messages: buildRegistrarMessages(STORY, 0).messages,
      });
      // `?? null`: a good call carries neither, and the message is built either way.
      expect(result.ok, `registrar call failed → ${JSON.stringify(result.failure ?? result.error ?? null).slice(0, 400)}`).toBe(true);

      const raw = result.raw ?? '';
      const parsed = parseRegistrarResponse(raw);
      const d = parsed.deltas ?? {};

      // Emitted before the assertions so it appears on pass and on fail alike —
      // the rule that cost three separate bugs to learn tonight.
      console.log(`REGISTRAR_RESULT ${JSON.stringify({
        ok: parsed.ok,
        error: parsed.error ?? '',
        counts: Object.fromEntries(
          ['beats', 'stances', 'emotions', 'actors', 'edges', 'groups', 'openForks', 'gapObservations']
            .map((k) => [k, (d[k] ?? []).length]),
        ),
        hasSetting: Boolean(d.setting),
        unknown: parsed.unknown ?? null,
        raw: parsed.ok ? '' : raw.slice(0, 500),
      })}`);

      expect(parsed.ok, `reply did not parse → ${parsed.error}`).toBe(true);

      // A model answering `{}` parses fine and records nothing. The registrar's
      // whole job is to come back with the event, so an empty ledger is a failure
      // even though the JSON is valid.
      const total = ['beats', 'stances', 'emotions', 'actors', 'edges']
        .reduce((n, k) => n + (d[k] ?? []).length, 0);
      expect(total, 'parsed, but the registrar recorded nothing at all').toBeGreaterThan(0);

      // The two people named in the transcript are the minimum any reading catches.
      expect(d.actors.length, 'no actors from a transcript that names two').toBeGreaterThan(0);

      // It has no `message` field by design — a structural guarantee it cannot
      // address anyone. If a real model invents one, that guarantee is not real.
      expect(JSON.parse(unfence(raw).match(/\{[\s\S]*\}/)[0]).message, 'the registrar invented a `message` field').toBeUndefined();
      // Every key it used is one the record has.
      expect(parsed.unknown, 'the registrar used keys the record does not have').toEqual({ folded: [], other: 0 });
    },
    60000,
  );

  // The failure of 23.11.2026, asked of the real model. One call each, with no
  // second try: the point is what the FIRST reply is.
  it.each(HARD_ENDINGS)(
    'records instead of answering when the person’s last words are %s',
    async (_name, question, answer) => {
      const history = [...STORY, question, answer];
      const state = createState(pack);
      const result = await live({
        stage: 1,
        mode: 'registrar',
        systemPrompt: buildRegistrarPrompt({ state, prompts, pack }),
        messages: buildRegistrarMessages(history, 2).messages,
      });
      const raw = result.raw ?? '';
      const parsed = parseRegistrarResponse(raw);
      console.log(`REGISTRAR_HARD ${JSON.stringify({ call: result.ok ? 'ok' : result.failure ?? result.error ?? 'failed', ok: parsed.ok, error: parsed.error ?? '', head: raw.slice(0, 120) })}`);
      // A call that never came back is the transport's, not the registrar's reading.
      expect(result.ok, `registrar call failed → ${JSON.stringify(result.failure ?? result.error ?? null).slice(0, 400)}`).toBe(true);
      expect(parsed.ok, `the registrar answered instead of recording → ${raw.slice(0, 200)}`).toBe(true);
    },
    60000,
  );

  // And the loop around it: with the second try, a whole pass over the story
  // ends recorded.
  it(
    'a pass through runRegistrar ends with the turn recorded',
    async () => {
      const state = createState(pack);
      const out = await runRegistrar({
        state,
        stage: 1,
        turn: 2,
        pack,
        messages: buildRegistrarMessages(STORY, 0).messages,
        systemPrompt: buildRegistrarPrompt({ state, prompts, pack }),
        completeImpl: live,
      });
      console.log(`REGISTRAR_PASS ${JSON.stringify({ error: out.error, attempts: out.attempts, calls: out.calls })}`);
      expect(out.error).toBeNull();
      expect(Object.keys(out.state.eventRecord.beats).length).toBeGreaterThan(0);
    },
    120000,
  );
});
