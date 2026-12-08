// The popup in front of the first door (Ran, 8.12.2026): what this prototype is,
// the password, and what to do, for the visitors his portfolio sends. Held here:
// the messages Ran asked for, the password it shows, and where it does and does
// not stand. How it looks, closes and keeps the password in view was checked in
// Chromium against a build, at phone, tablet, laptop and desktop sizes.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { ABOUT, ABOUT_PARAM, GUIDE_LABEL, SHOWN_PASSWORD, aboutAsked } from '../../src/ui/aboutPrototype.js';
import { choiceHref } from '../../src/ui/interview.js';
import AboutPrototype from '../../src/ui/AboutPrototype.jsx';
import PasswordGate from '../../src/ui/PasswordGate.jsx';
import { canTravel, tidyPassword } from '../../src/adapters/appAuth.js';

const css = readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');
const main = readFileSync(new URL('../../src/main.jsx', import.meta.url), 'utf8');
const everyWord = () => JSON.stringify(ABOUT);
const render = (el) => renderToString(el).replace(/<!-- -->/g, '');

describe('what the popup says', () => {
  it('has the form of the popup it follows: a label, a title, numbered points, a box of what to do, a note', () => {
    expect(ABOUT.eyebrow).toBe('Alpha version');
    expect(ABOUT.title).toBe('What you are looking at');
    expect(ABOUT.points).toHaveLength(4);
    expect(ABOUT.howTo.steps.length).toBeGreaterThan(0);
    expect(ABOUT.note).toBe('The interface is in Hebrew.');
    expect(ABOUT.dismiss).toBe('Got it');
  });

  // Ran's messages, each by the words that carry it.
  it('says it works like an interviewer: goals and an agent for every part, nothing scripted, semi-structured', () => {
    const words = everyWord();
    expect(words).toContain('works like an interviewer');
    expect(words).toContain('each part of the interview has defined goals');
    expect(words).toContain('a dedicated agent steers the conversation and assesses how fully those goals are covered');
    expect(words).toContain('Nothing is scripted in advance');
    expect(words).toContain('semi-structured interview');
  });

  // Ran, 8.12.2026: the third item is the human-like interview. The system is
  // trained to listen, to start from what the interviewee said, and to ask a
  // question that builds trust and has a clear informational goal.
  it('says the interview is human-like: it listens, builds on the person’s words, and asks with trust and a goal', () => {
    const items = ABOUT.points[1].items;
    expect(items.map((i) => i.lead)).toEqual(['Goals for every part', 'An agent for every part', 'A human-like interview']);
    const human = items[2].text;
    expect(human).toMatch(/trained to listen/);
    expect(human).toMatch(/build on the interviewee’s own words/);
    expect(human).toMatch(/a question that builds trust/);
    expect(human).toMatch(/a clear informational goal/);
    // One question, as the interview itself asks: never "questions".
    expect(human).not.toMatch(/questions/);
    expect(everyWord()).not.toContain('A live interview');
  });

  it('says the goals follow a clinical model for impulsivity in ADHD', () => {
    expect(everyWord()).toMatch(/follow a clinical model .* The model is built for coping with impulsivity, which characterizes most people with ADHD/);
  });

  // Ran, 8.12.2026: the model is not something he made up. It was defined by
  // the partners in the venture who are therapists in the field, and the point
  // says so before it says what the model is for.
  it('says whose clinical model it is: defined by partners in the venture who are therapists in the field', () => {
    const model = ABOUT.points[2].text;
    expect(model).toMatch(/a clinical model defined by partners in the venture who are therapists in the ADHD field/);
    expect(model.indexOf('defined by partners')).toBeLessThan(model.indexOf('impulsivity'));
    expect(model).toMatch(/coping with impulsivity, which characterizes most people with ADHD/);
    // Nobody is named, and nothing is claimed of them beyond that.
    expect(model).not.toMatch(/Natali|Dr\.|psycholog|psychiatr|licensed|certified/i);
  });

  // The point about the Registrar and the knowledge graph was in v1.7.0. Ran
  // took it out the same day: not needed in front of the door.
  it('no longer speaks of the Registrar or the graph', () => {
    expect(everyWord()).not.toMatch(/Registrar|knowledge graph|as a graph/i);
    expect(ABOUT.points.map((p) => p.text.slice(0, 16))).toEqual(['Think Twice is a', 'It works like an', 'The agents’ goal', 'Where it stands:']);
  });

  it('says how to use it: share an event, and the system does the rest', () => {
    expect(ABOUT.howTo.steps.join(' ')).toMatch(/Share an event that stirred you up recently\. The system does the rest\./);
  });

  // Ran, 8.12.2026: the third thing to do. The password is the first, the
  // event the second.
  it('says the guide button shows the system behind the scenes, and names the button as the interview draws it', () => {
    expect(ABOUT.howTo.steps).toHaveLength(3);
    const step = ABOUT.howTo.steps[1];
    expect(step).toMatch(/behind the scenes/);
    expect(step).toMatch(/press the Guide button/);
    expect(step).toContain(`(${GUIDE_LABEL})`);
    // The label the popup names is the one on the button itself.
    const app = readFileSync(new URL('../../src/ui/App.jsx', import.meta.url), 'utf8');
    expect(app).toContain(`<span className="btn-label">${GUIDE_LABEL}</span>`);
    // On a phone the header hides that label, so the step says where to look.
    expect(step).toMatch(/at the top of the screen/);
    // Drawn third in the box, after the password and the event.
    const drawn = render(createElement(AboutPrototype, {}));
    const box = drawn.slice(drawn.indexOf('about-how-title'));
    expect(box.indexOf('about-pw')).toBeLessThan(box.indexOf('Share an event'));
    expect(box.indexOf('Share an event')).toBeLessThan(box.indexOf('behind the scenes'));
  });

  // Ran, 8.12.2026: the fourth. It may say no more than the app does: the end
  // screen tells the person the interview is erased from the browser and that
  // nothing of it is kept with us.
  it('says the person can feel at ease: at the end everything is erased and nothing is kept', () => {
    const step = ABOUT.howTo.steps[2];
    expect(step).toMatch(/^Feel at ease: /);
    expect(step).toMatch(/when the session ends, everything you shared is erased/);
    expect(step).toMatch(/We keep none of it\./);
    const end = readFileSync(new URL('../../src/ui/EndScreen.jsx', import.meta.url), 'utf8');
    expect(end).toContain('כל מה שנאמר כאן יימחק מהדפדפן. אצלנו לא נשמר ממנו דבר.');
    // It speaks for the app alone: no promise about encryption, anonymity or
    // what anyone else does with the words.
    expect(step).not.toMatch(/encrypt|anonym|never leaves|no one|nobody|secure|private/i);
    const drawn = render(createElement(AboutPrototype, {}));
    const box = drawn.slice(drawn.indexOf('about-how-title'));
    expect(box.indexOf('behind the scenes')).toBeLessThan(box.indexOf('Feel at ease'));
  });

  it('says where it stands: in clinical validation, and the UX not finished', () => {
    const words = everyWord();
    expect(words).toContain('being validated by professionals who treat ADHD');
    expect(words).toMatch(/UX.*not finished.*only after the clinical flow is validated and designed in full/);
  });

  // The interview never says a clinical word to the person it interviews. This
  // is not the interview, and it promises no one a diagnosis or a treatment.
  it('promises no diagnosis, treatment or cure', () => {
    expect(everyWord()).not.toMatch(/diagnos|treats you|therapy|cure|medical advice/i);
  });

  // Ran, 8.12.2026: "Think Twice is an alpha version that went up to
  // production. It is not a prototype."
  it('calls it an alpha version, live in production, and nowhere a prototype', () => {
    expect(ABOUT.eyebrow).toMatch(/alpha/i);
    expect(ABOUT.points[0].text).toMatch(/alpha version/);
    expect(ABOUT.points[0].text).toMatch(/live in production/);
    expect(everyWord()).not.toMatch(/prototype/i);
    // What is drawn says the same: the words file is the only source.
    const drawn = render(createElement(AboutPrototype, {}));
    expect(drawn).not.toMatch(/prototype/i);
    expect(drawn).toContain('Alpha version');
    expect(ABOUT.reopen).toBe('About Think Twice');
  });
});

describe('the password it shows', () => {
  it('is one the door can send, exactly as it is written', () => {
    expect(SHOWN_PASSWORD.length).toBeGreaterThan(0);
    expect(canTravel(SHOWN_PASSWORD)).toBe(true);
    // What a visitor copies is what the door reads: nothing is trimmed or dropped.
    expect(tidyPassword(SHOWN_PASSWORD)).toBe(SHOWN_PASSWORD);
  });

  it('is written once, in the words file, and drawn from there', () => {
    const component = readFileSync(new URL('../../src/ui/AboutPrototype.jsx', import.meta.url), 'utf8');
    expect(component).not.toContain(SHOWN_PASSWORD);
    expect(render(createElement(AboutPrototype, {})).split(SHOWN_PASSWORD)).toHaveLength(2);
  });

  // The API key is another matter, and stays where it was: on the server.
  it('is not a key: nothing here looks like one', () => {
    expect(SHOWN_PASSWORD).not.toMatch(/^sk-|[A-Za-z0-9+/_-]{24,}/);
  });
});

describe('the popup itself', () => {
  const out = () => render(createElement(AboutPrototype, {}));

  it('is a dialog, in English and left to right, named by its title', () => {
    const html = out();
    expect(html).toMatch(/<dialog[^>]*class="about"/);
    expect(html).toMatch(/<dialog[^>]*dir="ltr"/);
    expect(html).toMatch(/<dialog[^>]*lang="en"/);
    expect(html).toMatch(/<dialog[^>]*aria-labelledby="about-title"/);
    expect(html).toMatch(/<h2 id="about-title"[^>]*>What you are looking at<\/h2>/);
  });

  it('draws every point, the password with a way to copy it, the note and the way out', () => {
    const html = out();
    for (const point of ABOUT.points) expect(html).toContain(point.text);
    expect(html).toMatch(/<code class="about-pw">John2024!<\/code>/);
    expect(html).toContain('>Copy</button>');
    expect(html).toContain('The interface is in Hebrew.');
    expect(html).toContain('>Got it</button>');
    expect(html).not.toMatch(/undefined|NaN/);
  });

  // The points are long. The box with the password stays at the bottom of the
  // scrolling part, in view, except on a screen too short for both.
  it('keeps the box of what to do in view while the points scroll', () => {
    const html = out();
    const scroll = html.indexOf('class="about-scroll"');
    const how = html.indexOf('class="about-how-wrap"');
    const foot = html.indexOf('class="about-foot"');
    expect(scroll).toBeGreaterThan(-1);
    expect(how).toBeGreaterThan(scroll);
    expect(foot).toBeGreaterThan(how);
    expect(css).toMatch(/\.about-how-wrap \{\s*position: sticky;\s*bottom: 0;/);
    // Pinned only where it leaves room to read the points above it: with four
    // lines the box is too tall for a short window, and for any phone but a
    // tall one (measured in Chromium: at 360x640 it left 112px, at 320x568 none).
    expect(css).toMatch(
      /@media \(max-height: 599px\), \(max-width: 560px\) and \(max-height: 779px\) \{\s*\.about-how-wrap \{\s*position: static;/
    );
  });

  it('stays hidden while it is closed, whatever its layout when open', () => {
    expect(css).toMatch(/\.about\[open\] \{\s*display: flex;/);
    expect(css).not.toMatch(/\.about \{[^}]*display:/);
  });
});

// Ran, 8.12.2026: two links to the one app. The plain link never shows the
// popup; the same link with `?about` shows it at every entry. Nothing is
// remembered, so the address is the whole of the difference.
describe('the two links', () => {
  it('the plain link does not ask for it', () => {
    expect(aboutAsked('')).toBe(false);
    expect(aboutAsked(undefined)).toBe(false);
    expect(aboutAsked(null)).toBe(false);
    expect(aboutAsked('?')).toBe(false);
    expect(aboutAsked('?interview=adult')).toBe(false);
    expect(aboutAsked('?interview=parents&share=abc')).toBe(false);
  });

  it('the link with ?about asks for it, however it is written', () => {
    expect(ABOUT_PARAM).toBe('about');
    expect(aboutAsked('?about')).toBe(true);
    expect(aboutAsked('?about=')).toBe(true);
    expect(aboutAsked('?about=1')).toBe(true);
    expect(aboutAsked('?about=true')).toBe(true);
    expect(aboutAsked('about')).toBe(true);
    expect(aboutAsked('?interview=adult&about')).toBe(true);
    expect(aboutAsked('?about&interview=adult')).toBe(true);
  });

  it('reads a plain no as the plain link', () => {
    for (const no of ['0', 'false', 'no', 'off', 'FALSE', ' 0 ']) {
      expect(aboutAsked(`?about=${encodeURIComponent(no)}`), no).toBe(false);
    }
  });

  it('is asked by that name only: a name that merely resembles it does not count', () => {
    expect(aboutAsked('?About')).toBe(false);
    expect(aboutAsked('?aboutus')).toBe(false);
    expect(aboutAsked('?x=about')).toBe(false);
    expect(aboutAsked('#about')).toBe(false);
  });

  it('remembers nothing: the address decides at every entry', () => {
    const src = readFileSync(new URL('../../src/ui/aboutPrototype.js', import.meta.url), 'utf8');
    const drawn = readFileSync(new URL('../../src/ui/AboutPrototype.jsx', import.meta.url), 'utf8');
    const gate = readFileSync(new URL('../../src/ui/PasswordGate.jsx', import.meta.url), 'utf8');
    for (const text of [src, drawn, main]) expect(text).not.toMatch(/localStorage|sessionStorage|document\.cookie|indexedDB/);
    // The gate keeps the popup open or closed in the page's memory alone.
    expect(gate).toMatch(/const \[introOpen, setIntroOpen\] = useState\(true\);/);
  });

  // On the QA link the door comes before the choice of interview, and the
  // choice keeps the rest of the address.
  it('survives the QA choice of interview', () => {
    expect(aboutAsked(choiceHref('?about', 'adult'))).toBe(true);
    expect(aboutAsked(choiceHref('', 'adult'))).toBe(false);
  });

  it('without it the door has no popup and no link that brings one back', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '1');
    const out = render(createElement(PasswordGate, { intro: null }, 'the app'));
    expect(out).not.toContain('gate-about');
    expect(out).not.toContain('<dialog');
    expect(out).toMatch(/^<div class="gate" dir="rtl"><form/);
    vi.unstubAllEnvs();
  });
});

describe('where it stands', () => {
  afterEach(() => vi.unstubAllEnvs());
  const intro = ({ close }) => createElement('div', { id: 'intro-here', 'data-close': typeof close });
  const aside = ({ waiting }) => createElement('div', { id: 'aside-here', 'data-waiting': String(waiting) });

  it('stands in front of the first door, beside the gate and not inside it', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '1');
    const out = render(createElement(PasswordGate, { intro }, 'the app'));
    expect(out).toContain('id="intro-here"');
    expect(out).toContain('data-close="function"');
    expect(out).toContain('type="password"');
    expect(out).not.toContain('the app');
    // After the gate, so the gate's own rules for a paragraph do not reach it.
    expect(out.indexOf('id="intro-here"')).toBeGreaterThan(out.lastIndexOf('</form>'));
    expect(out).toMatch(/<\/div><div id="intro-here"/);
  });

  it('tells the animation beside the door to wait while it is up', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '1');
    expect(render(createElement(PasswordGate, { intro, aside }, 'the app'))).toContain('data-waiting="true"');
    // No introduction, nothing to wait for.
    expect(render(createElement(PasswordGate, { aside }, 'the app'))).toContain('data-waiting="false"');
  });

  it('offers no link back while it is up: the link is for after it was closed', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '1');
    expect(render(createElement(PasswordGate, { intro }, 'the app'))).not.toContain('gate-about');
  });

  it('never stands over a live interview the server just refused', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '');
    const out = render(createElement(PasswordGate, { locked: true, intro }, 'the app'));
    expect(out).toContain('is-over');
    expect(out).toContain('the app');
    expect(out).not.toContain('intro-here');
    expect(out).not.toContain('gate-about');
  });

  it('is not there where there is no door, or once the tab is through', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '');
    const out = render(createElement(PasswordGate, { intro }, 'the app'));
    expect(out).toBe('the app');
  });

  it('leaves a door with no introduction exactly as it was', () => {
    vi.stubEnv('VITE_REQUIRE_PASSWORD', '1');
    const out = render(createElement(PasswordGate, {}, 'the app'));
    expect(out).not.toContain('intro-here');
    expect(out).not.toContain('gate-about');
    expect(out).toMatch(/^<div class="gate" dir="rtl"><form/);
  });

  // It describes the personal interview, like the animation beside the door.
  it('is the personal interview’s only: the parents’ door opens without it', () => {
    expect(main).toMatch(/const personal = interview\.pack\.id === thinkTwiceAdult\.id;/);
    expect(main).toMatch(/const introduced = personal && aboutAsked\(window\.location\.search\);/);
    expect(main).toMatch(/const gateIntro = introduced \? \(\{ close \}\) => <AboutPrototype onClose=\{close\} \/> : null;/);
    // The animation is on both links.
    expect(main).toMatch(/const gateAside = personal \? \(\{ waiting \}\) => <GateDemo paused=\{waiting\} \/> : null;/);
  });

  // The link lives inside the gate's own bottom padding, so it cannot sit on
  // the form on a short screen.
  it('keeps the link back inside the gate’s bottom padding', () => {
    const gate = css.match(/\n\.gate \{[^}]*\}/)[0];
    expect(gate).toMatch(/position: relative;/);
    expect(gate).toMatch(/padding: 20px;/);
    const link = css.match(/\n\.gate-about \{[^}]*\}/)[0];
    expect(link).toMatch(/position: absolute;/);
    expect(link).toMatch(/inset-block-end: 0;/);
    // 3px + 14px + 3px.
    expect(link).toMatch(/padding: 3px 12px;/);
    expect(link).toMatch(/line-height: 14px;/);
  });
});
