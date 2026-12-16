// ── AN ANSWER THAT COMES IN MORE THAN ONE MESSAGE: THE SHELL'S TWO LAYERS ──
// Natali, 23.11.2026 (fix plan ה3): "לפעמים מרואיין יענה על אותה שאלה בשני
// פרומפטים שונים שמתייחסים לאותה שאלה. אתה חייב לזהות את זה." Ran approved three
// layers on 16.12.2026 ("כן, גם תשובה בכמה הודעות"). Two are the shell's:
//
//   1. The call waits for a pause: GATHER_MS after the person's last send, or
//      last keystroke in the composer. Every message sent in between goes with
//      it, as one answer — the interviewer reads a run of the person's messages
//      as one (formatHistory), the registrar reads each of them.
//   2. A message sent while the model is working calls that turn off (an
//      AbortSignal rides on every call of it — engine.js) and goes with the
//      messages before it: the pause starts again, and the turn is asked again
//      with all of them. Whatever the called-off turn would have returned is
//      dropped; nothing of it is kept.
//
// The third layer, a message that continues the answer after the next question
// was already asked, is the engine's (src/core/continuation.js).
//
// A message in acute distress is never held back: it goes at once, and the turn's
// own safety check — which reads every message of the run (session.js) — stops
// the interview.
//
// Pure: the timers and the refs are App.jsx's.

// About three seconds, as approved. One number, so it can be tuned with Ran.
export const GATHER_MS = 3000;

// How long until the waiting messages go: GATHER_MS after the last thing the
// person did in the composer, and never less than nothing.
export function gatherDelay(lastActivityAt, now) {
  const last = Number.isFinite(lastActivityAt) ? lastActivityAt : now;
  return Math.max(0, last + GATHER_MS - now);
}

// The turn for the messages waiting at the end of the history: everything before
// the last of them, and its words — the engine's runTurn(state, before, text)
// rebuilds the run from both. Null when the history does not end on the person's
// own message: nothing is waiting (a lost turn's notice is the person's to retry).
export function pendingTurn(history) {
  const list = Array.isArray(history) ? history : [];
  const last = list[list.length - 1];
  if (!last || last.role !== 'user' || typeof last.content !== 'string') return null;
  return { before: list.slice(0, -1), text: last.content };
}

// ── THE GATHERER ──
// The two layers as one small object, so the timing can be tested without a
// browser (tests/ui/gather.test.js) and the shell keeps only its wiring:
//   pending()     the turn for the messages waiting now (pendingTurn of the newest
//                 history), or null;
//   run(turn, o)  runs one turn, with { signal, seq } — the shell's converse;
//   onCallOff()   a turn that was out has been called off (the shell stops showing
//                 that the model is writing);
//   ended()       the interview is over — nothing more goes.
// A turn answers into nothing unless `isCurrent(seq)` still holds when it is
// back; the shell then calls `settled(seq)`.
export function createGatherer({
  pending,
  run,
  onCallOff = () => {},
  ended = () => false,
  clock = () => Date.now(),
  timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
}) {
  let timer = null;
  let lastActivity = Number.NaN;
  let inFlight = null; // { controller, seq } of the turn out now
  let seq = 0;

  const cancel = () => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };
  // The turn out now, if there is one, answers into nothing.
  const callOff = () => {
    if (!inFlight) return false;
    inFlight.controller.abort();
    inFlight = null;
    seq += 1;
    onCallOff();
    return true;
  };
  const start = (turn) => {
    cancel();
    if (!turn || ended()) return null;
    const controller = new AbortController();
    seq += 1;
    inFlight = { controller, seq };
    // The turn's own failures are the shell's to show; one that escapes it is
    // named here without its content, and a called-off one is expected.
    const failed = (err) => {
      if (!controller.signal.aborted) console.error('turn failed:', err?.name ?? 'Error');
    };
    try {
      Promise.resolve(run(turn, { signal: controller.signal, seq })).catch(failed);
    } catch (err) {
      failed(err);
    }
    return seq;
  };
  const schedule = () => {
    cancel();
    timer = timers.set(() => {
      timer = null;
      start(pending());
    }, gatherDelay(lastActivity, clock()));
  };

  return {
    // The person sent a message (it is already in the history). A turn out now is
    // called off, and the waiting messages go after the pause — or at once, as
    // `urgent`, when one of them may not wait (acute distress).
    sent({ urgent = null } = {}) {
      lastActivity = clock();
      callOff();
      if (urgent) start(urgent);
      else schedule();
    },
    // A keystroke in the composer: the waiting messages wait on. Typing alone never
    // calls a turn off — only sending does.
    typed() {
      lastActivity = clock();
      if (timer !== null) schedule();
    },
    // Messages still waiting after something held them (the end screen was closed
    // over them): the pause starts again, and they go.
    resume() {
      if (timer !== null || inFlight || !pending()) return;
      lastActivity = clock();
      schedule();
    },
    // The same words sent again after a lost turn ("נסה שוב"): at once.
    retry(turn) {
      callOff();
      return start(turn);
    },
    // Nothing waits past the interview it was written in: a file opened in its
    // place, its end screen.
    cancel,
    isCurrent: (s) => s === seq,
    settled(s) {
      if (inFlight && inFlight.seq === s) inFlight = null;
    },
    get waiting() {
      return timer !== null;
    },
    get busy() {
      return inFlight !== null;
    },
  };
}
