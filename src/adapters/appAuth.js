// Shared-password gate (client side). The password is NOT a secret key — it
// only gates access to the deployed proxy so a leaked URL can't burn credits.
// Stored per-tab in sessionStorage; sent as `x-app-password` on each API call.

const KEY = 'tt_app_pw';

export const requiresPassword = () => import.meta.env.VITE_REQUIRE_PASSWORD === '1';

// WHAT CAN TRAVEL. The password rides in an HTTP header, and a header value is a
// string of bytes: `fetch` refuses to build a request whose header holds a code
// point above 0xFF, or a NUL, CR or LF. It refuses before anything is sent.
//
// A password typed with the keyboard on Hebrew is exactly that, and until
// 8.12.2026 it locked the tab in (Ran met it on QA, v1.5.1). The door only
// stores, so it let the person through. Every call then threw before leaving,
// and the adapters read the throw as a network failure: "בעיית תקשורת. בדוק
// חיבור לאינטרנט." over a connection that was fine. No request reached the
// proxy, so no 401 came back to reopen the door, and the password stayed in the
// tab through every refresh.
//
// Such a password cannot be the right one: the proxy compares the header it
// received, and this one can never be received. So it is never stored and never
// handed to a caller. A tab that already holds one sends no password, and the
// server answers as it does to any wrong one — the door the adapters already
// know how to reopen.
export const canTravel = (v) => typeof v === 'string' && !/[^\x01-\x09\x0b\x0c\x0e-\xff]/.test(v);

// What the person typed, as the door reads it. A password copied out of a Hebrew
// message can carry characters nobody sees: direction marks, zero-width joiners.
// They are format characters that could not travel in any case, so no working
// password holds one, and dropping them can only turn a paste that could never
// work into the password that was meant. Letters are never dropped: a password
// typed in the wrong keyboard language is refused, with the reason, not edited.
export const tidyPassword = (typed) =>
  String(typed ?? '')
    .replace(/\p{Cf}/gu, (c) => (c.codePointAt(0) > 0xff ? '' : c))
    .trim();

export const getAppPassword = () => {
  try {
    const v = sessionStorage.getItem(KEY) || '';
    return canTravel(v) ? v : '';
  } catch { return ''; }
};

// False when the password is one that cannot travel: nothing is stored.
export const setAppPassword = (v) => {
  if (!canTravel(v)) return false;
  try { sessionStorage.setItem(KEY, v); } catch { /* ignore */ }
  return true;
};

export const clearAppPassword = () => {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
};

// ASKING THE DOOR (Ran, 8.12.2026). Until then the gate stored whatever was typed
// and let the person in, and a wrong password surfaced only after they had
// written their first answer. Now the gate asks the server first (api/door.js).
//
//   'accepted'    the server said yes
//   'refused'     the server said no
//   'unreachable' no answer at all: no network, or none within the time
//   'unknown'     an answer that is not a verdict. This environment has no such
//                 function (a static preview answers with the page itself), or
//                 the function failed.
const DOOR_URL = '/api/door';
// A cold function start takes a second or two. Past this the door stops waiting.
const DOOR_TIMEOUT_MS = 10000;

export async function askDoor(password, { fetchImpl = fetch, apiUrl = DOOR_URL, timeoutMs = DOOR_TIMEOUT_MS } = {}) {
  // What cannot be sent cannot be right, and asking would throw.
  if (!password || !canTravel(password)) return 'refused';
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(apiUrl, {
      method: 'POST',
      headers: { 'x-app-password': password },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (res.status === 401) return 'refused';
    if (!res.ok) return 'unknown';
    let json = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (controller?.signal.aborted) return 'unreachable';
    return json?.ok === true ? 'accepted' : 'unknown';
  } catch {
    return 'unreachable';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// What the door does with what was typed.
//
//   'empty'       nothing was typed, so nothing happens
//   'unsendable'  it cannot travel: refused here, with the reason, and the
//                 server is never asked
//   'refused'     the server said no
//   'unreachable' the server could not be asked. Nobody is let in to write an
//                 answer that could not be sent either
//   'entered'     the password is kept for the calls
//
// 'entered' is the server's yes, and also the case where the door gave no
// verdict ('unknown'). Then it is as it was before the door asked: the password
// is kept, and the first real call decides. A door that cannot be asked must
// never be a door that cannot be passed.
export async function enterWith(typed, opts) {
  const v = tidyPassword(typed);
  if (!v) return 'empty';
  if (!canTravel(v)) return 'unsendable';
  const answer = await askDoor(v, opts);
  if (answer === 'refused' || answer === 'unreachable') return answer;
  setAppPassword(v);
  return 'entered';
}
