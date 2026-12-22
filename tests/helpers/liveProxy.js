// The deployment's own proxy — the transport the opt-in live tests share. A cloud
// session has no key of its own: the proxy injects it (api/anthropic/v1/messages.js),
// and the file endpoint seals and opens with the deployment's keys
// (api/interview-file.js). The request bodies are the app's own; only the
// transport is swapped.
//
// Plain HTTP requests, the way the app's own page calls these functions. Until
// 22.12.2026 they were carried by a headless browser page on the deployment;
// Vercel's firewall began answering that browser with its security checkpoint
// (a page, with status 403), and a test has no business arguing with a firewall.
// A plain request is not challenged. If one ever is, the run stops and says so
// (`challenged()`), rather than reading the checkpoint as a model that failed.
//
// Behind an HTTPS proxy — a cloud session — Node's fetch uses the proxy only when
// the process was started with NODE_USE_ENV_PROXY=1 (Node 22.21+). Without it
// every request fails to connect, so `openProxy` says so before the first one.
//
// Opt-in and paid. Nothing that goes through here may be a real person's words.

import { readFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url).pathname;

export const LIVE_BASE =
  process.env.LIVE_BASE || 'https://think-twice-git-claude-youthful-hamilton-40ef4m-think-twice1.vercel.app';

// The shared password is read from the one file that holds it, never written here.
export const sharedPassword = () =>
  readFileSync(`${ROOT}src/ui/aboutPrototype.js`, 'utf8').match(/SHOWN_PASSWORD = '([^']+)'/)[1];

const behindProxy = () => Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);

export async function openProxy(base = LIVE_BASE) {
  if (behindProxy() && process.env.NODE_USE_ENV_PROXY !== '1') {
    throw new Error(
      'live tests behind an HTTPS proxy: start the run with NODE_USE_ENV_PROXY=1 (Node 22.21+), so that fetch goes through it'
    );
  }
  // How many answers were the firewall's checkpoint and not the function's.
  let challenges = 0;
  const seen = (res) => {
    if (res.headers.get('x-vercel-mitigated')) challenges += 1;
    return res;
  };
  const post = async (path, init) =>
    seen(
      await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-app-password': sharedPassword() },
        body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
        ...(init.signal ? { signal: init.signal } : {}),
      })
    );

  // The deployment answers before anything is spent on it.
  const ping = seen(await fetch(`${base}/api/ping`));
  if (challenges) throw new Error(`the deployment answered with the firewall's checkpoint (status ${ping.status}); nothing was run`);
  if (!ping.ok) throw new Error(`the deployment did not answer /api/ping (status ${ping.status}); nothing was run`);

  return {
    // The adapter's fetch: whatever URL it names, the request goes to the proxy.
    fetchModel: (_url, init) => post('/api/anthropic/v1/messages', init),
    // The interview file's fetch (src/adapters/interviewFile.js).
    fetchFile: (_url, init) => post('/api/interview-file', init),
    // True once any answer was the checkpoint: what came back then is not a result.
    challenged: () => challenges > 0,
    close: async () => {},
  };
}
