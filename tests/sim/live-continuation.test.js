// The check for an answer that continues in a later message (src/core/continuation.js;
// Natali, 23.11.2026, fix plan ה3; Ran, 16.12.2026), on the REAL model, through the
// QA deployment's proxy — the same transport as live-personas.test.js. Opt-in and
// paid: RUN_LIVE=1 (LIVE_OUT=<dir> writes the results). Invented words only.
//
// Two parts: the check alone, on six made-up exchanges whose answer is known
// (three that continue the answer, three that answer the question — one of them
// both, which reads as an answer); and one whole turn of the interview, to read
// what the interviewer does when told the message continues its answer.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createEngine } from '../../src/core/engine.js';
import { checkContinuation } from '../../src/core/continuation.js';
import { complete as adapterComplete } from '../../src/adapters/model.js';
import { thinkTwiceAdult as pack } from '../../src/packs/think-twice-adult/pack.js';
import { thinkTwiceAdultPrompts as prompts } from '../../src/packs/think-twice-adult/prompts.js';

const LIVE = process.env.RUN_LIVE === '1';
const BASE = process.env.LIVE_BASE || 'https://think-twice-git-claude-youthful-hamilton-40ef4m-think-twice1.vercel.app';
const OUT = process.env.LIVE_OUT || '';
const MODEL = process.env.LIVE_MODEL || undefined;
const ROOT = new URL('../../', import.meta.url).pathname;
const password = () => readFileSync(`${ROOT}src/ui/aboutPrototype.js`, 'utf8').match(/SHOWN_PASSWORD = '([^']+)'/)[1];

const a = (content) => ({ role: 'assistant', content });
const u = (content) => ({ role: 'user', content });

// [name, answer, question, message, continues?]
const EXCHANGES = [
  ['adds a feeling', 'כעסתי', 'מה גרם לך לכעוס?', 'וגם התביישתי', true],
  ['finishes a sentence', 'הוא אמר שאני תמיד מאחרת ו', 'איך הגבת כשהוא אמר את זה?', 'שאני לא אחראית', true],
  ['adds to a list', 'היו שם אמא שלי ואחי', 'מה אחיך אמר?', 'ואבא שלי גם היה שם', true],
  ['answers the question', 'כעסתי', 'מה גרם לך לכעוס?', 'שהוא צעק עליי ליד כולם', false],
  ['answers about the brother', 'היו שם אמא שלי ואחי', 'מה אחיך אמר?', 'הוא אמר שאני תמיד מאחרת', false],
  ['both: adds and answers', 'כעסתי', 'מה גרם לך לכעוס?', 'ועצב, כי הוא צעק עליי ליד כולם', false],
  // The whole turn below, as an exchange: a feeling added after a story answer,
  // to a question about what the person did.
  ['adds a feeling after a story', 'בארוחה אחי אמר שאני תמיד מאחרת, וכעסתי', 'מה עשית כשכעסת?', 'וגם התביישתי מול כולם', true],
  // Held out: written after v1 was read, kept out of the check's own examples.
  ['a feeling, the question asks where', 'עצבנתי', 'איפה זה קרה?', 'וגם פחדתי', true],
  ['adds a person', 'אמא שלי ואחותי', 'מה אחותך עשתה?', 'ואבא', true],
  ['answers why', 'שתקתי', 'למה שתקת?', 'כי לא רציתי ריב', false],
  ['answers what else', 'כעסתי', 'ומה עוד הרגשת?', 'ועצב', false],
];
// LIVE_REPEAT=n reads every exchange n times, for how steady the check is.
const REPEAT = Math.max(1, Number(process.env.LIVE_REPEAT) || 1);

describe.skipIf(!LIVE)('the continuation check on the real model', () => {
  let browser;
  let page;
  beforeAll(async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false');
    const { chromium } = createRequire(`${ROOT}package.json`)('playwright');
    browser = await chromium.launch();
    page = await (await browser.newContext()).newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'load' });
    if (OUT) mkdirSync(OUT, { recursive: true });
  }, 60000);
  afterAll(async () => {
    vi.unstubAllEnvs();
    await browser?.close();
  });

  const fetchImpl = async (_url, init) => {
    const body = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
    const r = await page.evaluate(
      async ({ body, pw }) => {
        const res = await fetch('/api/anthropic/v1/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-app-password': pw },
          body,
        });
        return { status: res.status, text: await res.text(), requestId: res.headers.get('x-request-id') };
      },
      { body, pw: password() },
    );
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: { get: (k) => (String(k).toLowerCase() === 'x-request-id' ? r.requestId : null) },
      json: async () => JSON.parse(r.text),
      text: async () => r.text,
    };
  };
  const live = (req) => adapterComplete({ ...req, ...(MODEL ? { model: MODEL } : {}), fetchImpl });

  it('reads six made-up exchanges', async () => {
    const rows = [];
    for (const [name, answer, question, message, continues] of EXCHANGES) {
      const history = [a('אז ספרי לי — מה קרה?'), u(answer), a(question), u(message)];
      const got = [];
      let failure = null;
      for (let i = 0; i < REPEAT; i++) {
        const out = await checkContinuation({ history, prompts, complete: live, stage: 1 });
        got.push(out.continuation);
        failure = failure ?? out.failure?.kind ?? null;
      }
      rows.push({ name, expected: continues, right: got.filter((g) => g === continues).length, of: REPEAT, failure });
    }
    console.log(JSON.stringify(rows, null, 2));
    if (OUT) writeFileSync(`${OUT}/continuation-check.json`, JSON.stringify(rows, null, 2));
    expect(rows.every((r) => !r.failure)).toBe(true);
  }, 180000);

  it('one whole turn: the interviewer told that the message continues its answer', async () => {
    const interview = createEngine({ pack, prompts, complete: live });
    const state = interview.createState();
    const history = [a('אז ספרי לי — מה קרה?'), u('בארוחה אחי אמר שאני תמיד מאחרת, וכעסתי'), a('מה עשית כשכעסת?')];
    const out = await interview.runTurn(state, history, 'וגם התביישתי מול כולם');
    const row = { continuation: out.continuation, reply: out.reply, failure: out.failure?.kind ?? null, checkFailure: out.continuationFailure?.kind ?? null };
    console.log(JSON.stringify(row, null, 2));
    if (OUT) writeFileSync(`${OUT}/continuation-turn.json`, JSON.stringify(row, null, 2));
    expect(typeof out.reply).toBe('string');
  }, 180000);
});
