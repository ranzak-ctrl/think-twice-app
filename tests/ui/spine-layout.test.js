// The time spine (Ran, 16.12.2026): where everything on the story map goes.
// "שיהיה ברור שזה ציר זמן · ככל שמתרבים האירועים הם יוצגו יותר בקטן · ...
// שטח האיור הוא מרובע ולא מלבן רוחבי". The geometry is pure (spineLayout.js), so
// it is held here without a browser; StoryMap.jsx only draws it.

import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { layoutSpine, scaleFor, SIZE, PER_ROW, wrap } from '../../src/ui/spineLayout.js';
import StoryMap from '../../src/ui/StoryMap.jsx';

const ev = (i, extra = {}) => ({ id: `beat:b${i}`, kind: 'action', label: `אירוע ${i}`, phase: 'during', who: '', ...extra });
const map = (events, extra = {}) => ({ form: 'journey', stations: events, ground: [], agents: [], arcs: [], forks: [], isEmpty: false, ...extra });
const boxes = (L) => [
  ...L.hubs.map((h) => ({ id: h.id, x: h.x - h.d / 2, y: h.y - h.d / 2, w: h.d, h: h.d })),
  ...L.chips.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h })),
];
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('a time axis, unmistakably', () => {
  it('the events in the map\'s order, earlier on the right, numbered', () => {
    const L = layoutSpine(map([ev(1), ev(2), ev(3), ev(4)]));
    expect(L.hubs.map((h) => h.n)).toEqual([1, 2, 3, 4]);
    const xs = L.hubs.map((h) => h.x);
    expect([...xs].sort((a, b) => b - a)).toEqual(xs);
    expect(L.axes).toHaveLength(1);
    expect(L.axes[0].arrow).toBe(true);
    expect(L.start.x).toBeGreaterThan(L.end.x);
  });

  it('is square, and nothing leaves it', () => {
    for (const n of [1, 2, 4, 8, 12, 20]) {
      const people = { id: 'bro', label: 'אחי', anchors: Array.from({ length: n }, (_, i) => `beat:b${i + 1}`) };
      const events = Array.from({ length: n }, (_, i) => ev(i + 1, { who: 'אתה → אחי' }));
      const L = layoutSpine(map(events, { agents: [people], stations: [...events, { id: 'em:e1', kind: 'feeling', label: 'כעס גדול מאוד שלא עובר' }] }));
      expect(L.size).toBe(SIZE);
      for (const b of boxes(L)) {
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(SIZE);
        expect(b.y + b.h).toBeLessThanOrEqual(SIZE);
      }
    }
  });

  it('nothing is drawn on top of anything else', () => {
    for (const n of [2, 4, 8, 12]) {
      const events = Array.from({ length: n }, (_, i) => ev(i + 1, { who: 'אחי → אתה' }));
      const inner = events.flatMap((e, i) => [{ id: `em:f${i}`, kind: 'feeling', label: 'בושה' }, { id: `st:t${i}`, kind: 'thought', label: 'הוא חושב שאני לא אחראית' }]);
      const stations = events.flatMap((e, i) => [e, inner[2 * i], inner[2 * i + 1]]);
      const all = boxes(layoutSpine(map(events, { stations, agents: [{ id: 'mom', label: 'אמא', anchors: events.map((e) => e.id) }] })));
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(overlap(all[i], all[j]), `${all[i].id} × ${all[j].id}`).toBe(false);
    }
  });
});

describe('the more events, the smaller each', () => {
  it('circles with the words inside while they fit, then numbered dots with the words under them', () => {
    expect(scaleFor(2).mode).toBe('circle');
    expect(scaleFor(4).mode).toBe('circle');
    expect(scaleFor(8).mode).toBe('dot');
    const d = (n) => layoutSpine(map(Array.from({ length: n }, (_, i) => ev(i + 1)))).hubs[0].d;
    expect(d(2)).toBeGreaterThan(d(4));
    expect(d(4)).toBeGreaterThan(d(6));
    expect(d(6)).toBeGreaterThan(d(8));
  });

  it('past nine, a second row, the numbering and the axis carried on', () => {
    const L = layoutSpine(map(Array.from({ length: 12 }, (_, i) => ev(i + 1))));
    expect(L.rows).toBe(2);
    expect(L.axes.map((a) => a.arrow)).toEqual([false, true]);
    expect(L.carries).toHaveLength(1);
    expect(L.hubs.map((h) => h.n)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(new Set(L.hubs.map((h) => h.r))).toEqual(new Set([0, 1]));
    expect(PER_ROW).toBe(9);
  });

  it('what does not fit folds into "+n"', () => {
    const events = Array.from({ length: 8 }, (_, i) => ev(i + 1));
    const stations = [events[0], { id: 'em:a', kind: 'feeling', label: 'כעס' }, { id: 'em:b', kind: 'feeling', label: 'בושה' }, { id: 'em:c', kind: 'feeling', label: 'עלבון' }, ...events.slice(1)];
    const L = layoutSpine(map(events, { stations }));
    expect(L.chips.filter((c) => c.kind === 'feeling').map((c) => c.text)).toEqual(['כעס']);
    expect(L.chips.find((c) => c.kind === 'more').text).toBe('+2');
  });

  it('long words are cut, not spilled', () => {
    expect(wrap('מילה אחת ועוד מילה ועוד הרבה מאוד מילים', 9, 2).length).toBeLessThanOrEqual(2);
    expect(wrap('מילה אחת ועוד מילה ועוד הרבה מאוד מילים', 9, 2).at(-1).endsWith('…')).toBe(true);
    expect(wrap('קצר', 9, 2)).toEqual(['קצר']);
  });
});

describe('around each event', () => {
  it('a feeling or a thought hangs on the event it was related to, else the one before it', () => {
    const events = [ev(1), ev(2)];
    const stations = [events[0], { id: 'em:anger', kind: 'feeling', label: 'כעס' }, events[1], { id: 'st:read', kind: 'thought', label: 'הוא לא מבין' }];
    const tied = layoutSpine(map(events, { stations, arcs: [{ from: 'st:read', to: 'beat:b1', kind: 'because' }] }));
    const x1 = tied.hubs[0].x;
    expect(tied.chips.filter((c) => c.kind !== 'who').every((c) => Math.abs(c.x + c.w / 2 - x1) < 1)).toBe(true);
    const untied = layoutSpine(map(events, { stations }));
    const read = untied.chips.find((c) => c.text === 'הוא לא מבין');
    expect(Math.abs(read.x + read.w / 2 - untied.hubs[1].x)).toBeLessThan(1);
  });

  it('who, above: the who-line first, then others tied to it — never the person as a chip of their own', () => {
    const e = ev(1, { who: 'אחי → אתה' });
    const agents = [
      { id: 'self', label: 'אתה', person: true, anchors: ['beat:b1'] },
      { id: 'bro', label: 'אחי', anchors: ['beat:b1'] },
      { id: 'mom', label: 'אמא', anchors: ['beat:b1'] },
    ];
    const L = layoutSpine(map([e], { agents }));
    const above = L.chips.filter((c) => c.y < L.hubs[0].y).sort((a, b) => b.y - a.y);
    expect(above.map((c) => c.text)).toEqual(['אחי → אתה', 'אמא']);
  });

  it('a who-line that is only the person is left out; on the dots, only the others are named', () => {
    const agents = [{ id: 'self', label: 'את', person: true, anchors: [] }];
    const alone = layoutSpine(map([ev(1, { who: 'את' })], { agents }));
    expect(alone.chips).toEqual([]);
    const dots = layoutSpine(map(Array.from({ length: 8 }, (_, i) => ev(i + 1, { who: i === 0 ? 'אחי → את' : '' })), { agents }));
    expect(dots.chips.filter((c) => c.kind === 'who').map((c) => c.text)).toEqual(['אחי']);
    const circles = layoutSpine(map([ev(1, { who: 'אחי → את' })], { agents }));
    expect(circles.chips.map((c) => c.text)).toEqual(['אחי → את']);
  });

  it('periods behind the events only when there is more than one', () => {
    const one = layoutSpine(map([ev(1), ev(2)]));
    expect(one.bands).toEqual([]);
    const three = layoutSpine(map([ev(1, { phase: 'before' }), ev(2), ev(3), ev(4, { phase: 'after' })]));
    expect(three.bands.map((b) => b.label)).toEqual(['לפני', 'במהלך', 'אחרי']);
    const [before, during] = three.bands;
    expect(before.x).toBeGreaterThan(during.x);
  });

  it('what stands under the whole story, in a strip at the top', () => {
    const L = layoutSpine(map([ev(1)], { ground: [{ id: 'g1', label: 'מתח ישן עם אחי' }, { id: 'g2', label: 'עומס בעבודה' }, { id: 'g3', label: 'א' }, { id: 'g4', label: 'ב' }] }));
    expect(L.ground.label).toBe('ברקע, לאורך זמן');
    expect(L.ground.chips.map((c) => c.text)).toEqual(['מתח ישן עם אחי', 'עומס בעבודה', 'א', '+1']);
  });

  it('an open fork: a dashed "?" after the last event, its options under it', () => {
    const L = layoutSpine(map([ev(1), ev(2)], { forks: [{ id: 'fork:f1', label: 'מה לענות לו', options: ['להתקשר', 'לכתוב'] }] }));
    const fork = L.hubs.find((h) => h.fork);
    expect(fork.x).toBeLessThan(L.hubs[1].x);
    expect(fork.provisional).toBe(true);
    expect(L.chips.filter((c) => c.kind === 'option').map((c) => c.text)).toEqual(['להתקשר', 'לכתוב']);
  });
});

describe('while the order is not settled', () => {
  it('the events are dashed, and the drawing says so once', () => {
    const scene = layoutSpine(map([ev(1), ev(2)], { form: 'scene' }));
    expect(scene.hubs.every((h) => h.provisional)).toBe(true);
    expect(scene.caption).toBe('הסדר עוד לא ברור — הוא יתברר בהמשך');
    const journey = layoutSpine(map([ev(1), ev(2)]));
    expect(journey.hubs.some((h) => h.provisional)).toBe(false);
    expect(journey.caption).toBeNull();
  });
});

describe('the drawing', () => {
  it('is one square svg the export can serialise, with every word in it as text', () => {
    const m = map([ev(1, { label: 'אחי אמר שאני מאחרת', who: 'אחי → אתה' }), ev(2, { label: 'צעקתי עליו' })], {
      stations: [ev(1, { label: 'אחי אמר שאני מאחרת', who: 'אחי → אתה' }), { id: 'em:e', kind: 'feeling', label: 'בושה' }, ev(2, { label: 'צעקתי עליו' })],
    });
    const html = renderToString(createElement(StoryMap, { map: m })).replace(/<!-- -->/g, '');
    expect(html).toContain('<svg class="mp sp" viewBox="0 0 600 600"');
    for (const w of ['צעקתי עליו', 'בושה', 'אחי → אתה', 'קודם', 'אחר כך']) expect(html).toContain(w);
  });

  it('with no events yet, the words said so far stand under the axis', () => {
    const L = layoutSpine(map([], { stations: [{ id: 'em:e', kind: 'feeling', label: 'כעס' }] }));
    expect(L.hubs).toEqual([]);
    expect(L.chips.map((c) => c.text)).toEqual(['כעס']);
  });
});

// 16.12.2026, the round of every test after production: with four to six events
// the first and the last circle touched "קודם" and "אחר כך", and the line about
// the order sat over the bottom of the periods. Boxes, generously: a circle by
// its ring's square, a dot with the words under it, every chip.
describe('the ends of the time and the line about the order stand clear', () => {
  const FS_EM = 0.58;
  const hubBox = (h) => {
    const R = h.d / 2 + (h.mode === 'dot' ? 0 : 3);
    const box = [{ x: h.x - R, y: h.y - R, w: 2 * R, h: 2 * R }];
    if (h.mode === 'dot') {
      const w = Math.max(...h.label.map((l) => l.length)) * h.fs * FS_EM;
      box.push({ x: h.x - w / 2, y: h.y + R + 8 - h.fs, w, h: h.label.length * (h.fs + 2) + 4 });
    }
    return box;
  };
  const endBox = (e) => ({ x: e.x - e.w / 2 - 2, y: e.y - e.fs, w: e.w + 4, h: e.fs + 3 });
  const people = (i) => (i % 3 === 0 ? 'אחי → אתה' : i % 3 === 1 ? 'אתה → אמא של אחי' : '');
  const story = (n, forks = 0) => {
    const events = Array.from({ length: n }, (_, i) =>
      ev(i + 1, { label: 'משפט ארוך שמתאר את מה שקרה באותו רגע בדיוק', who: people(i), phase: i < n / 3 ? 'before' : i < (2 * n) / 3 ? 'during' : 'after' })
    );
    const inner = events.map((e, i) => ({ id: `em:${i}`, kind: i % 2 ? 'feeling' : 'thought', label: 'הרגשתי שאף אחד לא מקשיב לי' }));
    return map(events, {
      stations: [...events, ...inner],
      arcs: inner.map((n, i) => ({ from: n.id, to: events[i].id, kind: 'because' })),
      agents: [{ id: 'mom', label: 'אמא של אחי', anchors: events.map((e) => e.id) }],
      forks: Array.from({ length: forks }, (_, j) => ({ id: `fork:${j}`, label: 'מה לענות לו עכשיו', options: ['להתקשר אליו', 'לכתוב לו'] })),
    });
  };

  for (const forks of [0, 1]) {
    it(`no event, word or chip reaches "קודם" or "אחר כך" — 1 to 20 events, ${forks ? 'with' : 'without'} an open fork`, () => {
      for (let n = 1; n <= 20; n++) {
        for (const form of ['journey', 'scene']) {
          const L = layoutSpine({ ...story(n, forks), form });
          const things = [...L.hubs.flatMap(hubBox), ...L.chips.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h }))];
          for (const e of L.ends) {
            const hit = things.find((t) => overlap(endBox(e), t));
            expect(hit, `${n} events (${form}): "${e.text}" covered`).toBeUndefined();
            expect(e.x - e.w / 2).toBeGreaterThanOrEqual(0);
            expect(e.x + e.w / 2).toBeLessThanOrEqual(SIZE);
          }
        }
      }
    });
  }

  it('"הסדר עוד לא ברור" is under every period, not on one', () => {
    for (let n = 2; n <= 20; n++) {
      const L = layoutSpine({ ...story(n), form: 'scene' });
      expect(L.caption).toBeTruthy();
      expect(L.bands.length).toBeGreaterThan(0);
      for (const b of L.bands) expect(b.y + b.h, `${n} events`).toBeLessThan(L.captionY - 12);
    }
  });
});

describe('inside a circle', () => {
  it('the number sits on the ring, clear of every line of the words — every circle size', () => {
    const long = 'אחי אמר שאני תמיד מאחרת לכל ארוחה משפחתית';
    for (let n = 1; n <= 6; n++) {
      for (const forks of [0, 1]) {
        const events = Array.from({ length: n }, (_, i) => ev(i + 1, { label: long }));
        const L = layoutSpine(map(events, { forks: Array.from({ length: forks }, (_, j) => ({ id: `fork:${j}`, label: 'מה עכשיו', options: [] })) }));
        for (const h of L.hubs.filter((x) => x.mode !== 'dot')) {
          expect(h.lines.length).toBeGreaterThan(0);
          const r = h.badge.d / 2;
          for (const line of h.lines) {
            const w = line.text.length * h.fs * 0.58;
            const box = { x: h.x - w / 2, y: line.y - h.fs * 0.8, w, h: h.fs };
            // The nearest point of the line's box to the badge's centre.
            const nx = Math.max(box.x, Math.min(h.badge.x, box.x + box.w));
            const ny = Math.max(box.y, Math.min(h.badge.y, box.y + box.h));
            expect(Math.hypot(h.badge.x - nx, h.badge.y - ny), `${n} events, d ${h.d}: "${line.text}"`).toBeGreaterThan(r);
          }
        }
      }
    }
  });

  it('the who-line keeps its words at six events', () => {
    const events = Array.from({ length: 6 }, (_, i) => ev(i + 1, { who: i % 2 ? 'את → אחי' : 'אחי → את' }));
    const L = layoutSpine(map(events));
    const who = L.chips.filter((c) => c.kind === 'who').map((c) => c.text);
    expect(who).toEqual(['אחי → את', 'את → אחי', 'אחי → את', 'את → אחי', 'אחי → את', 'את → אחי']);
  });
});

describe('around a circle', () => {
  it('the number stays off the line up to the who-chip, and off the chip', () => {
    for (let n = 1; n <= 6; n++) {
      const events = Array.from({ length: n }, (_, i) => ev(i + 1, { who: 'אחי → את' }));
      const L = layoutSpine(map(events));
      for (const h of L.hubs.filter((x) => x.mode !== 'dot')) {
        const r = h.badge.d / 2;
        expect(h.badge.x - r, `${n} events: the tie at x ${h.x}`).toBeGreaterThan(h.x + 2);
        for (const c of L.chips) {
          const nx = Math.max(c.x, Math.min(h.badge.x, c.x + c.w));
          const ny = Math.max(c.y, Math.min(h.badge.y, c.y + c.h));
          expect(Math.hypot(h.badge.x - nx, h.badge.y - ny), `${n} events: chip "${c.text}"`).toBeGreaterThan(r);
        }
      }
    }
  });
});
