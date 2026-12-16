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
