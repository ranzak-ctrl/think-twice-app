// The deployment's own proxy, reached from a page on it — the transport the
// opt-in live tests share. A cloud session has no key of its own: the proxy
// injects it (api/anthropic/v1/messages.js), and the file endpoint seals and opens
// with the deployment's keys (api/interview-file.js). The request bodies are the
// app's own; only the transport is swapped.
//
// Opt-in and paid. Nothing that goes through here may be a real person's words.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const ROOT = new URL('../../', import.meta.url).pathname;

export const LIVE_BASE =
  process.env.LIVE_BASE || 'https://think-twice-git-claude-youthful-hamilton-40ef4m-think-twice1.vercel.app';

// The shared password is read from the one file that holds it, never written here.
export const sharedPassword = () =>
  readFileSync(`${ROOT}src/ui/aboutPrototype.js`, 'utf8').match(/SHOWN_PASSWORD = '([^']+)'/)[1];

export async function openProxy(base = LIVE_BASE) {
  const { chromium } = createRequire(`${ROOT}package.json`)('playwright');
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${base}/`, { waitUntil: 'load' });

  const post = async (path, body) => {
    const r = await page.evaluate(
      async ({ path, body, pw }) => {
        const res = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-app-password': pw },
          body,
        });
        return { status: res.status, text: await res.text(), requestId: res.headers.get('x-request-id') };
      },
      { path, body, pw: sharedPassword() }
    );
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      headers: { get: (k) => (String(k).toLowerCase() === 'x-request-id' ? r.requestId : null) },
      json: async () => JSON.parse(r.text),
      text: async () => r.text,
    };
  };
  const bodyOf = (init) => (typeof init.body === 'string' ? init.body : JSON.stringify(init.body));

  return {
    // The adapter's fetch: whatever URL it names, the request goes to the proxy.
    fetchModel: (_url, init) => post('/api/anthropic/v1/messages', bodyOf(init)),
    // The interview file's fetch (src/adapters/interviewFile.js).
    fetchFile: (_url, init) => post('/api/interview-file', bodyOf(init)),
    close: () => browser.close(),
  };
}
