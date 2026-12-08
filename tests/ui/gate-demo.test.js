// The entry animation beside the password gate (Ran, 8.12.2026): the canvas's
// version E, "ה · אנימציה: הצ'אט והתמונה". Its timings were tuned with Ran on
// the canvas (21.11.2026) and are pinned here as numbers: a change to any of
// them starts on the canvas, and then this file says so. Also held: the rules
// the door keeps around it. How it looks and moves was checked in Chromium
// against a build, at phone, tablet and desktop widths.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { SCHEDULE, CYCLE, STILL_T, PACE, LOOPS, PLAY_MS, HEADLINE, OPENING, EXCHANGES, NODES, frameAt, clockAt } from '../../src/ui/gateDemo.js';
import GateDemo from '../../src/ui/GateDemo.jsx';
import PasswordGate from '../../src/ui/PasswordGate.jsx';

const IDENTITY = /^translate\(0\.00 0\.00\) rotate\(0\.00 /;
const css = readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');

describe('the entry animation’s clock', () => {
  it('keeps the pacing tuned on the canvas, number for number', () => {
    expect(PACE).toEqual({
      lead: 250,
      think: 500,
      beforeTyping: 250,
      perChar: 15,
      beforeSend: 150,
      nextThink: 200,
      settle: 100,
      stretch: 1500,
      delay: 500,
      chatAfter: 1500,
      hold: 1500,
      fadeOut: 800,
    });
  });

  it('opens mid-conversation and types the four answers in order', () => {
    expect(OPENING.map((m) => m.kind)).toEqual(['q', 'a', 'q', 'a', 'q']);
    expect(EXCHANGES).toHaveLength(4);
    // The third answer is typed at once: its question is already on screen.
    expect(EXCHANGES[0].question).toBeNull();
    expect(SCHEDULE.ex[0].typeFrom).toBe(250);
    expect(SCHEDULE.ex.map((e) => e.a)).toEqual([1885, 4650, 6845, 9370]);
  });

  it('starts the picture moving 0.8 s in, and lands it two seconds after the fourth answer goes out', () => {
    // The fourth answer of the conversation is the second one typed in the loop.
    expect(SCHEDULE.waves.A.s).toBe(800);
    expect(SCHEDULE.waves.C.e).toBe(6650);
    expect(SCHEDULE.waves.C.e - SCHEDULE.ex[1].a).toBe(2000);
    // Three waves, each joining after the one before it.
    expect(SCHEDULE.waves.B.s).toBeGreaterThan(SCHEDULE.waves.A.s);
    expect(SCHEDULE.waves.C.s).toBeGreaterThan(SCHEDULE.waves.B.s);
    expect(SCHEDULE.waves.B.e).toBeGreaterThan(SCHEDULE.waves.A.e);
    expect(SCHEDULE.waves.C.e).toBeGreaterThan(SCHEDULE.waves.B.e);
  });

  it('stops the chat 1.5 s after the picture lands, then holds and fades before the loop starts again', () => {
    expect(SCHEDULE.stopAt).toBe(8150);
    expect(SCHEDULE.hideAt).toBe(10250);
    expect(CYCLE).toBe(11050);
    const at = frameAt(SCHEDULE.stopAt + 1);
    const later = frameAt(SCHEDULE.stopAt + 900);
    expect(later.typed).toBe(at.typed);
    expect(later.exchanges).toEqual(at.exchanges);
    // The picture keeps its own clock while the chat stands still.
    expect(later.scene).toBe(true);
    expect(frameAt(SCHEDULE.hideAt).scene).toBe(false);
  });
});

// Ran, 8.12.2026: the animation stops after three times. Until then it looped
// for as long as the door stood open.
describe('three times, and then it stops', () => {
  it('plays three times', () => {
    expect(LOOPS).toBe(3);
    expect(PLAY_MS).toBe(2 * CYCLE + STILL_T);
  });

  it('runs the first two times whole, to the fade, and starts over', () => {
    expect(clockAt(0)).toEqual({ t: 0, done: false });
    expect(clockAt(CYCLE - 1)).toEqual({ t: CYCLE - 1, done: false });
    expect(clockAt(CYCLE)).toEqual({ t: 0, done: false });
    expect(clockAt(CYCLE + 500)).toEqual({ t: 500, done: false });
    expect(clockAt(2 * CYCLE)).toEqual({ t: 0, done: false });
    // The picture really leaves the screen between the times.
    expect(frameAt(clockAt(CYCLE - 1).t).scene).toBe(false);
  });

  it('stops the third time on the finished picture, before the fade, and stays there', () => {
    expect(clockAt(PLAY_MS - 1).done).toBe(false);
    expect(clockAt(PLAY_MS)).toEqual({ t: STILL_T, done: true });
    expect(clockAt(PLAY_MS + 1)).toEqual({ t: STILL_T, done: true });
    expect(clockAt(100 * CYCLE)).toEqual({ t: STILL_T, done: true });
    // Nothing jumps as it stops: the last moving frame is the frame it stays on.
    expect(clockAt(PLAY_MS - 1).t).toBe(STILL_T - 1);
    expect(STILL_T).toBeLessThan(SCHEDULE.hideAt);
  });

  it('stays on the very picture reduced motion shows: everything landed, the decision lit', () => {
    const held = frameAt(clockAt(PLAY_MS).t);
    expect(held).toEqual(frameAt(0, { still: true }));
    expect(held.scene).toBe(true);
    expect(held.picture.caption.after).toBe('1.00');
  });

  it('never hands the frame a time outside the loop', () => {
    for (let played = -50; played <= PLAY_MS + CYCLE; played += 137) {
      const { t } = clockAt(played);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(CYCLE);
    }
  });

  // The count is of animation shown. The popup that introduces the prototype
  // covers the door, and a tab in the background draws nothing.
  it('waits while the door is covered, and does not count time nobody saw', () => {
    const src = readFileSync(new URL('../../src/ui/GateDemo.jsx', import.meta.url), 'utf8');
    expect(src).toMatch(/const running = shown && !still && !paused;/);
    expect(src).toMatch(/Math\.min\(Math\.max\(0, now - prev\), MAX_STEP_MS\)/);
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

  it('moves the first pieces within the second after they start — they do not wait for the chat', () => {
    const before = frameAt(800);
    const soon = frameAt(1800);
    expect(soon.picture.nodes.mikre.tf).not.toBe(before.picture.nodes.mikre.tf);
    // …while the last wave has not left yet.
    expect(soon.picture.nodes.nachon.tf).toBe(before.picture.nodes.nachon.tf);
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
    expect(f.picture.halo).toBe('0.16');
    expect(f.picture.caption.before).toBe('0.00');
    expect(f.picture.caption.after).toBe('1.00');
    expect(f.picture.noise.w1.op).toBe('0.00');
    expect(f.picture.noise.w2.op).toBe('0.00');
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
    expect(f).toEqual(frameAt(STILL_T, { still: true }));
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

// Ran, 8.12.2026: one line in a large font above the picture, which is lower by
// its height. Above the picture only: the chat beside it keeps its whole height.
describe('the line above the picture', () => {
  const html = () => renderToString(createElement(GateDemo, { still: true })).replace(/<!-- -->/g, '');
  const rule = (selector) => css.match(new RegExp(`\\n${selector.replace(/[.]/g, '\\.')} \\{[^}]*\\}`))[0];

  it('says the three words, exactly', () => {
    expect(HEADLINE).toBe('עוצרים. חושבים. ביחד.');
    expect(html()).toContain('<p class="gd-headline">עוצרים. חושבים. ביחד.</p>');
  });

  it('stands in the picture’s column, above the picture, and not over the chat', () => {
    const out = html();
    const chat = out.indexOf('class="gd-chat"');
    const column = out.indexOf('class="gd-pic-col"');
    const line = out.indexOf('class="gd-headline"');
    const picture = out.indexOf('class="gd-pic"');
    expect(chat).toBeGreaterThan(-1);
    // The chat is closed before the column opens: the line is not inside it.
    expect(chat).toBeLessThan(column);
    expect(out.slice(chat, column)).toContain('</section>');
    expect(column).toBeLessThan(line);
    expect(line).toBeLessThan(picture);
    expect(out).toMatch(/<div class="gd-pic-col"><p class="gd-headline">[^<]+<\/p><section class="gd-pic">/);
  });

  it('leaves the chat its whole height, and takes its own from the picture', () => {
    // The scene is a row as tall as the stage; the chat is a direct child of it.
    expect(rule('.gd-scene')).toMatch(/height: 100%;\s*display: flex;/);
    const column = rule('.gd-pic-col');
    expect(column).toMatch(/display: flex;\s*flex-direction: column;/);
    expect(rule('.gate-demo .gd-headline')).toMatch(/flex: 0 0 auto;/);
    // Its own rule, not the one it shares with the chat for the fade.
    const picture = css.match(/\n\n\.gd-pic \{[^}]*\}/)[0];
    expect(picture).toMatch(/flex: 1 1 auto;/);
    expect(picture).toMatch(/min-height: 0;/);
    // Nothing above the animation as a whole: its box is the card's height again.
    expect(rule('.gate-demo')).not.toMatch(/flex-direction/);
  });

  // The stage is drawn at about 56% on the door (764px of stage to the card's
  // 429px), so 53px there is about 30px on screen.
  it('is large', () => {
    const line = rule('.gate-demo .gd-headline');
    const size = Number(line.match(/font-size: (\d+)px;/)[1]);
    expect(size * (429 / 764)).toBeGreaterThanOrEqual(28);
    expect(line).toMatch(/font-weight: 700;/);
    // The gate styles every paragraph inside it small and grey; this rule has to
    // outrank that one.
    expect(css).toMatch(/\n\.gate p \{/);
  });

  it('stays through every loop: the panels fade, the scene around the line does not', () => {
    expect(rule('.gd-scene')).not.toMatch(/opacity/);
    expect(css).toMatch(/\n\.gd-chat,\n\.gd-pic \{\s*opacity: 0;\s*transition: opacity 0\.6s ease;/);
    expect(rule('.gd-scene.is-on .gd-pic')).toMatch(/opacity: 1;/);
    // The chat is at 70% (Ran, 21.11.2026), as before.
    expect(rule('.gd-scene.is-on .gd-chat')).toMatch(/opacity: 0\.7;/);
  });

  it('is said once to a screen reader, in the label of the picture', () => {
    const out = html();
    expect(out).toMatch(/<div class="gate-demo" role="img" aria-label="עוצרים\. חושבים\. ביחד\. הדגמה: [^"]+">/);
    expect(out).toContain('aria-hidden="true"');
  });
});

describe('the door it stands beside', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('shows it beside the form on the first door, one pair, after the form so the password comes first', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '1');
    const out = renderToString(createElement(PasswordGate, { aside: createElement('div', { id: 'aside-here' }) }, 'the app'));
    expect(out).toContain('has-aside');
    expect(out).toContain('id="aside-here"');
    expect(out.indexOf('type="password"')).toBeLessThan(out.indexOf('id="aside-here"'));
    // The form and the aside sit inside the one wrapper that centres them.
    const pair = out.indexOf('class="gate-pair"');
    expect(pair).toBeGreaterThan(-1);
    expect(pair).toBeLessThan(out.indexOf('<form'));
    expect(out).not.toContain('the app');
  });

  it('never shows it over a live interview the server just refused', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '');
    const out = renderToString(createElement(PasswordGate, { locked: true, aside: createElement('div', { id: 'aside-here' }) }, 'the app'));
    expect(out).toContain('is-over');
    expect(out).toContain('the app');
    expect(out).not.toContain('aside-here');
    expect(out).not.toContain('has-aside');
    expect(out).not.toContain('gate-pair');
  });

  // Ran, 8.12.2026: the animation is as tall as the login card (the pair
  // stretches it) and two and a half times as wide.
  it('makes the animation two and a half times as wide as the login card', () => {
    const card = Number(css.match(/\.gate\.has-aside form \{\s*flex: 0 0 (\d+)px;/)[1]);
    const whole = Number(css.match(/\.gate-demo \{\s*flex-basis: (\d+)px;/)[1]);
    expect(card).toBe(340);
    expect(whole).toBe(2.5 * card);
    expect(css).toMatch(/\.gate-pair \{\s*display: flex;\s*align-items: stretch;\s*justify-content: center;/);
  });

  // The gate carries `has-aside` at every width, and the animation is hidden on
  // a phone. A side-by-side rule outside the wide-screen query would reach the
  // phone's form: a fixed 340px that cannot shrink was clipped at 320px (found
  // in review, 8.12.2026). In this file a rule inside a query is indented. On a
  // phone the wrapper around the pair is not a box at all.
  it('keeps every side-by-side rule inside the wide-screen query, so a phone’s form still shrinks', () => {
    const rules = css.split('\n').filter((line) => line.includes('.gate.has-aside') && line.trim().endsWith('{'));
    expect(rules.length).toBeGreaterThan(0);
    for (const line of rules) expect(line.startsWith('  ')).toBe(true);
    const wide = css.slice(css.indexOf('@media (min-width: 920px) {'));
    const inWide = wide.slice(0, wide.indexOf('\n}\n'));
    expect(inWide).toContain('.gate.has-aside form');
    expect(inWide).toContain('.gate-pair');
    expect(css).toMatch(/\n\.gate-pair \{\s*display: contents;\s*\}/);
  });
});
