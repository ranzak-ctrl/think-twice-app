// An answer that comes in more than one message — the shell's two layers (Natali,
// 23.11.2026, fix plan ה3; Ran approved, 16.12.2026). The engine's layer, the
// check for a message that continues the answer after the next question, is
// tests/core/continuation.test.js.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { GATHER_MS, gatherDelay, pendingTurn, createGatherer } from '../../src/ui/gather.js';

const Q = { role: 'assistant', content: 'מה הרגשת?' };
const user = (content) => ({ role: 'user', content });

describe('the pause and the waiting messages', () => {
  it('about three seconds after the last send or keystroke, never less than nothing', () => {
    expect(GATHER_MS).toBe(3000);
    expect(gatherDelay(1000, 1000)).toBe(3000);
    expect(gatherDelay(1000, 2500)).toBe(1500);
    expect(gatherDelay(1000, 9000)).toBe(0);
    expect(gatherDelay(Number.NaN, 500)).toBe(3000);
  });

  it('the turn for the messages at the end: everything before the last, and its words', () => {
    expect(pendingTurn([Q, user('כעס'), user('ועצב')])).toEqual({ before: [Q, user('כעס')], text: 'ועצב' });
    expect(pendingTurn([Q])).toBeNull();
    expect(pendingTurn([Q, user('כעס'), { role: 'notice', content: 'x' }])).toBeNull();
    expect(pendingTurn([])).toBeNull();
    expect(pendingTurn(null)).toBeNull();
  });
});

describe('the gatherer', () => {
  let history;
  let runs;
  let calledOff;
  let ended;
  const make = () =>
    createGatherer({
      pending: () => pendingTurn(history),
      run: (turn, opts) => runs.push({ turn, ...opts }),
      onCallOff: () => calledOff++,
      ended: () => ended,
    });
  const send = (g, text, urgent = false) => {
    const before = history;
    history = [...history, user(text)];
    g.sent({ urgent: urgent ? { before, text } : null });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    history = [Q];
    runs = [];
    calledOff = 0;
    ended = false;
  });
  afterEach(() => vi.useRealTimers());

  it('one message goes after the pause, not before', () => {
    const g = make();
    send(g, 'כעס');
    expect(g.waiting).toBe(true);
    vi.advanceTimersByTime(GATHER_MS - 1);
    expect(runs).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(runs).toHaveLength(1);
    expect(runs[0].turn).toEqual({ before: [Q], text: 'כעס' });
    expect(g.waiting).toBe(false);
    expect(g.busy).toBe(true);
  });

  it('two messages inside the pause go as one turn', () => {
    const g = make();
    send(g, 'כעס');
    vi.advanceTimersByTime(2000);
    send(g, 'ועצב');
    vi.advanceTimersByTime(GATHER_MS);
    expect(runs).toHaveLength(1);
    expect(runs[0].turn).toEqual({ before: [Q, user('כעס')], text: 'ועצב' });
  });

  it('typing holds the waiting messages, and typing alone sends nothing', () => {
    const g = make();
    g.typed();
    vi.advanceTimersByTime(GATHER_MS * 3);
    expect(runs).toHaveLength(0);
    send(g, 'כעס');
    vi.advanceTimersByTime(2500);
    g.typed();
    vi.advanceTimersByTime(2500);
    expect(runs).toHaveLength(0);
    vi.advanceTimersByTime(500);
    expect(runs).toHaveLength(1);
  });

  it('a message sent while the model works calls that turn off, and goes with the one before', () => {
    const g = make();
    send(g, 'כעס');
    vi.advanceTimersByTime(GATHER_MS);
    const first = runs[0];
    expect(first.signal.aborted).toBe(false);
    expect(g.isCurrent(first.seq)).toBe(true);

    send(g, 'ועצב');
    expect(first.signal.aborted).toBe(true);
    expect(g.isCurrent(first.seq)).toBe(false);
    expect(calledOff).toBe(1);
    expect(g.busy).toBe(false);

    vi.advanceTimersByTime(GATHER_MS);
    expect(runs).toHaveLength(2);
    expect(runs[1].turn).toEqual({ before: [Q, user('כעס')], text: 'ועצב' });
    expect(g.isCurrent(runs[1].seq)).toBe(true);
  });

  it('typing while the model works calls nothing off', () => {
    const g = make();
    send(g, 'כעס');
    vi.advanceTimersByTime(GATHER_MS);
    g.typed();
    vi.advanceTimersByTime(GATHER_MS * 2);
    expect(runs[0].signal.aborted).toBe(false);
    expect(runs).toHaveLength(1);
    expect(calledOff).toBe(0);
  });

  it('a turn that came back settles; a message after it is the next turn', () => {
    const g = make();
    send(g, 'כעס');
    vi.advanceTimersByTime(GATHER_MS);
    g.settled(runs[0].seq);
    expect(g.busy).toBe(false);
    history = [...history, { role: 'assistant', content: 'מה עורר את הכעס?' }];
    send(g, 'ועצב');
    expect(runs[0].signal.aborted).toBe(false);
    expect(calledOff).toBe(0);
    vi.advanceTimersByTime(GATHER_MS);
    expect(runs[1].turn.text).toBe('ועצב');
  });

  it('a message in acute distress is not held: it goes at once', () => {
    const g = make();
    send(g, 'כעס');
    send(g, 'אני רוצה למות', true);
    expect(runs).toHaveLength(1);
    expect(runs[0].turn).toEqual({ before: [Q, user('כעס')], text: 'אני רוצה למות' });
    expect(g.waiting).toBe(false);
    vi.advanceTimersByTime(GATHER_MS * 2);
    expect(runs).toHaveLength(1);
  });

  it('a retry goes at once', () => {
    const g = make();
    const seq = g.retry({ before: [Q], text: 'כעס' });
    expect(runs).toHaveLength(1);
    expect(g.isCurrent(seq)).toBe(true);
  });

  it('waiting messages go on after something held them — and nothing goes when nothing waits', () => {
    const g = make();
    send(g, 'כעס');
    g.cancel();
    vi.advanceTimersByTime(GATHER_MS * 2);
    expect(runs).toHaveLength(0);
    g.resume();
    vi.advanceTimersByTime(GATHER_MS);
    expect(runs).toHaveLength(1);
    expect(runs[0].turn.text).toBe('כעס');
    // A turn out, or nothing waiting: resume does nothing.
    g.resume();
    vi.advanceTimersByTime(GATHER_MS * 2);
    expect(runs).toHaveLength(1);
    history = [Q];
    const h = make();
    h.resume();
    vi.advanceTimersByTime(GATHER_MS * 2);
    expect(runs).toHaveLength(1);
  });

  it('a turn that throws is named without its content, and a called-off one says nothing', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const g = createGatherer({ pending: () => pendingTurn(history), run: () => { throw new Error('דנה'); } });
    g.retry({ before: [Q], text: 'כעס' });
    expect(errors).toHaveBeenCalledWith('turn failed:', 'Error');
    expect(JSON.stringify(errors.mock.calls)).not.toContain('דנה');
    errors.mockRestore();
  });

  it('nothing goes once the interview is over, or after the waiting is cancelled', () => {
    const g = make();
    send(g, 'כעס');
    g.cancel();
    vi.advanceTimersByTime(GATHER_MS * 2);
    expect(runs).toHaveLength(0);
    send(g, 'ועצב');
    ended = true;
    vi.advanceTimersByTime(GATHER_MS);
    expect(runs).toHaveLength(0);
  });
});

// App.jsx composes the whole interview and cannot be mounted here, so these hold
// its wiring in its source. The behaviour in a browser — two quick messages going
// as one turn, a message sent while the model works replacing the turn — was
// checked in Chromium against a slow mock build (VITE_MOCK_DELAY_MS).
describe('the shell is wired to it', () => {
  const app = readFileSync(new URL('../../src/ui/App.jsx', import.meta.url), 'utf8');
  const chat = readFileSync(new URL('../../src/ui/Chat.jsx', import.meta.url), 'utf8');

  it('a message is sent through the gatherer, urgent when the safety layer says so', () => {
    // The whole run is read: a phrase split across two messages is not held either.
    expect(app).toContain("gatherer.sent({ urgent: interview.acuteDistress(run.join('\\n')) ? { before, text } : null });");
    expect(app).toContain('pending: () => pendingTurn(historyRef.current),');
    expect(app).toContain('run: (turn, opts) => converseRef.current(turn.before, turn.text, opts),');
    expect(app).toContain('onCallOff: () => setLoading(false),');
  });

  it('a turn that was called off answers into nothing', () => {
    expect(app).toContain('const current = () => seq === undefined || gatherer.isCurrent(seq);');
    expect(app).toMatch(/await interview\.runTurn\(state, base, text, \{ signal, baseline: lostFrom\.current \}\);\s*if \(!current\(\)\) return;/);
    expect(app).toContain('if (current()) setLoading(false);');
  });

  it('the retry, an opened file and the end screen go through it too', () => {
    expect(app).toContain('gatherer.retry(target);');
    // Closing the end screen sends on what was waiting; a file that ends on unsent
    // messages opens with the lost turn's notice over them, never sending by itself.
    expect(app).toMatch(/const closeEnd = \(\) => \{[\s\S]{0,400}gatherer\.resume\(\);/);
    expect(app).toContain("const unsent = !viewOnly && pendingTurn(opened) && !session.state?.meta?.sessionComplete && !session.state?.meta?.safetyFlag;");
    expect(app).toContain("{ role: 'notice', content: UNSENT_NOTICE, kind: 'unsent', at: Date.now() }");
    expect(app).toMatch(/const applyOpened = \(\{ session, viewOnly \}\) => \{[\s\S]{0,200}gatherer\.cancel\(\);/);
    expect(app).toMatch(/if \(end\) gatherer\.cancel\(\);/);
  });

  it('the composer sends while the model works, and says when the person is typing; the retry still waits', () => {
    expect(chat).toContain('const canSend = !sessionComplete && input.trim().length > 0;');
    expect(chat).toContain('onTyping?.();');
    expect(chat).toContain('canRetry={!blocked && !viewing}');
    expect(chat).toContain('const blocked = loading || sessionComplete;');
    expect(app).toContain('onTyping={handleTyping}');
  });
});
