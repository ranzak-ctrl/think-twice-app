// The entry animation beside the password gate (Ran, 8.12.2026): the canvas's
// version E, "ה · אנימציה: הצ'אט והתמונה". Its timings were tuned with Ran on
// 21.11.2026; these hold them, and the rules the door keeps around it. How it
// looks and moves was checked in Chromium against a build.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { SCHEDULE, CYCLE, STILL_T, PACE, OPENING, EXCHANGES, NODES, frameAt } from '../../src/ui/gateDemo.js';
import GateDemo from '../../src/ui/GateDemo.jsx';
import PasswordGate from '../../src/ui/PasswordGate.jsx';

const IDENTITY = /^translate\(0\.00 0\.00\) rotate\(0\.00 /;

describe('the entry animation’s clock', () => {
  it('opens mid-conversation and types the four answers in order, each after the last', () => {
    expect(OPENING.map((m) => m.kind)).toEqual(['q', 'a', 'q', 'a', 'q']);
    expect(EXCHANGES).toHaveLength(4);
    expect(EXCHANGES[0].question).toBeNull();
    const sent = SCHEDULE.ex.map((e) => e.a);
    for (let i = 1; i < sent.length; i++) expect(sent[i]).toBeGreaterThan(sent[i - 1]);
    // The third answer is typed at once: its question is already on screen.
    expect(SCHEDULE.ex[0].typeFrom).toBe(PACE.lead);
  });

  it('lands the picture two seconds after the fourth answer goes out — 1.5 s longer, half a second later', () => {
    expect(SCHEDULE.waves.C.e).toBeCloseTo(SCHEDULE.ex[1].a + PACE.stretch + PACE.delay, 6);
    for (const w of Object.values(SCHEDULE.waves)) expect(w.s).toBeGreaterThanOrEqual(PACE.delay + 300);
  });

  it('stops the chat 1.5 s after the picture lands, then holds and fades before the loop starts again', () => {
    expect(SCHEDULE.stopAt).toBeCloseTo(SCHEDULE.waves.C.e + PACE.chatAfter, 6);
    expect(SCHEDULE.hideAt).toBeGreaterThan(SCHEDULE.stopAt);
    expect(CYCLE).toBe(SCHEDULE.hideAt + PACE.fadeOut);
    const at = frameAt(SCHEDULE.stopAt + 1);
    const later = frameAt(SCHEDULE.stopAt + 900);
    expect(later.typed).toBe(at.typed);
    expect(later.exchanges).toEqual(at.exchanges);
  });
});

describe('what a frame draws', () => {
  it('starts with the thoughts scattered and the typing under way', () => {
    const f = frameAt(0);
    for (const n of NODES) {
      expect(f.picture.nodes[n.key].tf).not.toMatch(IDENTITY);
      expect(f.picture.nodes[n.key].old).toBe('1.00');
      expect(f.picture.nodes[n.key].pill).toBe('0.00');
    }
    expect(f.scene).toBe(false); // it fades in
    const typing = frameAt(1000);
    expect(typing.scene).toBe(true);
    expect(typing.typing).toBe(true);
    expect(EXCHANGES[0].answer.startsWith(typing.typed)).toBe(true);
    expect(typing.typed.length).toBeGreaterThan(0);
  });

  it('moves something from the first second — the pieces do not wait for the chat', () => {
    const before = frameAt(PACE.delay + 300);
    const soon = frameAt(PACE.delay + 1300);
    expect(soon.picture.nodes.mikre.tf).not.toBe(before.picture.nodes.mikre.tf);
  });

  it('ends with every thought in place under its name, and the decision lit', () => {
    const f = frameAt(STILL_T);
    for (const n of NODES) {
      expect(f.picture.nodes[n.key].tf).toMatch(IDENTITY);
      expect(f.picture.nodes[n.key].old).toBe('0.00');
      expect(f.picture.nodes[n.key].to).toBe('1.00');
      expect(f.picture.nodes[n.key].pill).toBe('1.00');
    }
    expect(f.picture.edges.e5.stroke).toBe('rgb(255,138,0)');
    expect(f.picture.edges.e6.stroke).toBe('rgb(255,138,0)');
    expect(f.picture.caption.after).toBe('1.00');
    expect(f.picture.noise.w1.op).toBe('0.00');
  });

  it('never draws a broken number on any frame of the loop', () => {
    for (let t = 0; t < CYCLE; t += 50) {
      const json = JSON.stringify(frameAt(t));
      expect(json).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it('is a still picture of the end when motion is reduced', () => {
    const f = frameAt(0, { still: true });
    expect(f.scene).toBe(true);
    expect(f.picture.nodes.nachon.tf).toMatch(IDENTITY);
  });
});

describe('the component', () => {
  const html = () => renderToString(createElement(GateDemo, { still: true })).replace(/<!-- -->/g, '');

  it('draws the conversation and the picture, with one label for assistive technology', () => {
    const out = html();
    expect(out).toContain('אז ספר לי — מה קרה?');
    expect(out).toContain('מה נכון לי');
    expect(out).toContain('אותו מאורע, בתמונה ברורה');
    expect(out).toContain('role="img"');
    expect(out).toContain('aria-hidden="true"');
    expect(out).not.toMatch(/NaN|undefined/);
  });
});

describe('the door it stands beside', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('shows it beside the form on the first door, after the form so the password comes first', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '1');
    const out = renderToString(createElement(PasswordGate, { aside: createElement('div', { id: 'aside-here' }) }, 'the app'));
    expect(out).toContain('has-aside');
    expect(out).toContain('id="aside-here"');
    expect(out.indexOf('type="password"')).toBeLessThan(out.indexOf('id="aside-here"'));
    expect(out).not.toContain('the app');
  });

  it('never shows it over a live interview the server just refused', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '');
    const out = renderToString(createElement(PasswordGate, { locked: true, aside: createElement('div', { id: 'aside-here' }) }, 'the app'));
    expect(out).toContain('is-over');
    expect(out).toContain('the app');
    expect(out).not.toContain('aside-here');
    expect(out).not.toContain('has-aside');
  });
});
