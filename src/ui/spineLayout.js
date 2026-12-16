// The time spine — where everything on the story map goes (Ran, 16.12.2026).
//
// Ran chose the time spine from three directions, drawn like a knowledge graph
// (hubs with what belongs to them around them), and then sharpened it on three
// square sketches: "שיהיה ברור שזה ציר זמן · ככל שמתרבים האירועים הם יוצגו יותר
// בקטן · ... שטח האיור הוא מרובע ולא מלבן רוחבי". So:
//
//   · one axis through every event, earlier on the right (RTL), an arrowhead to
//     "אחר כך" on the left, "קודם" at its start;
//   · each event numbered in the order it happened — the map's order, which the
//     record's time and the person's own then/because edges decide (storyMap.js);
//   · the background cut into periods (before / during / after) when the record
//     places the events in more than one;
//   · around each event: who, above (the who-line — "אתה → הבת" — and any other
//     character tied to it); what was felt and thought, below;
//   · the more events, the smaller each: circles with the words inside while they
//     fit, then a numbered dot with the words under it; what does not fit folds
//     into "+n"; past nine, a second row, the axis carried on.
//
// Pure: a map spec (buildMap) in, positions out, so the geometry is tested
// without a browser (tests/ui/spine-layout.test.js). StoryMap.jsx only draws it.
// Nothing here decides what is on the map — that is storyMap.js — and the Router
// never reads any of it.

export const SIZE = 600;

// The narrative kinds already say what happened against what it means.
const EVENT_KINDS = new Set(['fact', 'action', 'plan']);
const INNER_KIND = { feeling: 'feeling', thought: 'thought', other: 'thought' };
export const PHASE_LABEL = { before: 'לפני', during: 'במהלך', after: 'אחרי' };
const PHASES = ['before', 'during', 'after'];

// The scale, by how many events there are.
export function scaleFor(count) {
  if (count <= 2) return { mode: 'circle', d: 128, fs: 16, chipFs: 13, chipH: 26, people: 2, inner: 3 };
  if (count <= 4) return { mode: 'circle', d: 100, fs: 13.5, chipFs: 12, chipH: 24, people: 2, inner: 2 };
  if (count <= 6) return { mode: 'circle', d: 76, fs: 11.5, chipFs: 11, chipH: 22, people: 1, inner: 1 };
  return { mode: 'dot', d: 30, fs: 12, labelFs: 11, chipFs: 10.5, chipH: 20, people: 1, inner: 1 };
}

export const PER_ROW = 9;
const CHAR_EM = 0.58; // an average Hebrew letter, in ems, measured generously
const TOP = 74; // under the backdrop strip
const BOTTOM = SIZE - 34; // over the legend
const RIGHT = SIZE - 30;
const LEFT = 30;
// The ends of the time ("קודם", "אחר כך") stand at the two ends of the axis, and
// no event may reach them (16.12.2026: with four to six events the first and the
// last circle touched the words). The words sit as far out as the square allows,
// and the slots start this far in from each end — no more, so a who-line that
// fitted its slot before still fits ("את → אחי" at six events).
const START_ROOM = 4;
const END_ROOM = 16;
// The words at the ends: centred on these, a little above the axis.
const ENDS_FS = 12;
const END_WORDS = { start: 'קודם', end: 'אחר כך' };
const ENDS_X = { start: SIZE - 17, end: 24 };
// A circle's number sits on its ring, high on the right — clear of the first line
// of its words (16.12.2026: at 60, 76 and 100 the badge touched "אחי אמר") and of
// the line up to the who-chip above it.
const BADGE_ANGLE = (64 * Math.PI) / 180; // from the axis, up and to the right
const BADGE_OUT = 3; // past the disc, onto the ring
// The line that says the order is not settled sits under the periods, never on
// them: the periods end this much higher while it is shown.
const CAPTION_ROOM = 20;

const charsIn = (width, fs) => Math.max(2, Math.floor(width / (fs * CHAR_EM)));

// Words into at most `max` lines of `per` characters; the last one cut with "…".
export function wrap(text, per, max) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (next.length <= per) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    line = words[i];
    if (out.length === max) {
      line = '';
      break;
    }
  }
  if (line && out.length < max) out.push(line);
  const used = out.join(' ').split(/\s+/).filter(Boolean).length;
  if (used < words.length || out.some((l) => l.length > per)) {
    const last = out.length ? out[out.length - 1] : '';
    out[Math.max(0, out.length - 1)] = `${last.slice(0, Math.max(1, per - 1)).trim()}…`;
  }
  return out.map((l) => (l.length > per ? `${l.slice(0, Math.max(1, per - 1))}…` : l));
}

const fit = (text, width, fs) => wrap(text, charsIn(width, fs), 1)[0] ?? '';

// Which event a feeling or a thought belongs to: one the person related it to,
// else the last event before it in the map's order, else the first one.
function attach(events, stations, arcs) {
  const eventIds = new Set(events.map((e) => e.id));
  const byEvent = new Map(events.map((e) => [e.id, []]));
  let last = null;
  for (const n of stations) {
    if (eventIds.has(n.id)) {
      last = n.id;
      continue;
    }
    const arc = (arcs ?? []).find(
      (a) => (a.from === n.id && eventIds.has(a.to)) || (a.to === n.id && eventIds.has(a.from)),
    );
    const owner = arc ? (arc.from === n.id ? arc.to : arc.from) : last ?? events[0]?.id;
    if (owner) byEvent.get(owner).push(n);
  }
  return byEvent;
}

// Who belongs above an event: its who-line first, then any other character tied
// to it — never the person as a chip of their own. A who-line that is only the
// person ("את") says nothing the event's own words do not, and is left out; on
// the dots, where there is room for a name and no more, it is only the others.
const SELF_WORDS = new Set(['אתה', 'את', 'את/ה']);
function peopleOf(event, agents, dots) {
  const self = (agents ?? []).find((a) => a.person)?.label;
  const isSelf = (w) => w === self || SELF_WORDS.has(w);
  const parts = event.who ? event.who.split(/\s*→\s*/).filter(Boolean) : [];
  const others = parts.filter((w) => !isSelf(w));
  const out = [];
  if (others.length) out.push({ kind: 'who', text: dots ? others.join(' · ') : event.who });
  for (const a of agents ?? []) {
    if (a.person || !(a.anchors ?? []).includes(event.id)) continue;
    if (parts.includes(a.label)) continue;
    out.push({ kind: 'person', text: a.label });
  }
  return out;
}

export function layoutSpine(map, size = SIZE) {
  const stations = map?.stations ?? [];
  const events = stations.filter((n) => EVENT_KINDS.has(n.kind));
  const loose = stations.filter((n) => !EVENT_KINDS.has(n.kind));
  const forks = map?.forks ?? [];
  const S = scaleFor(events.length);
  const order = map?.form !== 'journey'; // the order is not settled yet
  const byEvent = events.length ? attach(events, stations, map?.arcs) : new Map();

  // The backdrop: what stands under the whole story, not on its time.
  const ground = (map?.ground ?? []).length
    ? (() => {
        // Right to left after its label, each chip as wide as its words, three at
        // most and the rest as "+n"; the room left is shared out if it runs short.
        const items = map.ground;
        const shown = items.slice(0, 3);
        const more = items.length - shown.length;
        const room = RIGHT - 108 - LEFT - (more ? 48 : 0);
        const want = shown.map((g) => Math.round(String(g.label).length * 11 * CHAR_EM + 30));
        const total = want.reduce((a, b) => a + b, 0) + 8 * Math.max(0, shown.length - 1);
        const k = total > room ? room / total : 1;
        const chips = [];
        let x = RIGHT - 108;
        shown.forEach((g, i) => {
          const w = Math.max(40, Math.floor(want[i] * k));
          chips.push({ id: g.id, kind: 'ground', text: fit(g.label, w - 26, 11), x: Math.round(x - w), y: 34, w, h: 22, fs: 11 });
          x -= w + 8;
        });
        if (more) chips.push({ id: 'ground:more', kind: 'more', text: `+${more}`, x: Math.round(x - 40), y: 34, w: 40, h: 22, fs: 11 });
        return { label: 'ברקע, לאורך זמן', y: 34, chips };
      })()
    : null;

  // Rows, and the slots along them. Open forks take the last slots: they are
  // what is still open at the end of the story so far.
  const slotsTotal = events.length + forks.length;
  const rows = Math.max(1, Math.ceil(slotsTotal / PER_ROW));
  const perRow = Math.max(1, Math.ceil(slotsTotal / rows));
  const caption = events.length > 1 && order ? 'הסדר עוד לא ברור — הוא יתברר בהמשך' : null;
  const bottom = caption ? BOTTOM - CAPTION_ROOM : BOTTOM;
  const rowH = (bottom - TOP) / rows;
  const axisY = (r) => Math.round(TOP + rowH * r + rowH * (rows > 1 ? 0.42 : 0.4));
  const slotW = (RIGHT - LEFT - START_ROOM - END_ROOM) / Math.max(1, perRow);
  const place = (i) => {
    const r = Math.floor(i / perRow);
    const k = i % perRow;
    return { r, x: Math.round(RIGHT - START_ROOM - slotW * (k + 0.5)), y: axisY(r) };
  };

  const d = S.mode === 'dot' ? S.d : Math.min(S.d, Math.round(slotW - 14), Math.round(rowH * 0.42));
  const R = d / 2;
  const hubs = [];
  const chips = [];
  const lines = [];

  const stack = (x, y0, dir, items, max, kindOf) => {
    const shown = items.slice(0, max);
    const rest = items.length - shown.length;
    const all = rest > 0 ? [...shown, { kind: 'more', text: `+${rest}` }] : shown;
    let edge = y0;
    all.forEach((it, j) => {
      const h = S.chipH;
      const gap = j === 0 ? 16 : 6;
      const top = dir < 0 ? edge - gap - h : edge + gap;
      const kind = it.kind === 'more' ? 'more' : kindOf(it);
      const fsz = S.chipFs;
      const maxW = Math.max(40, slotW - 8);
      const text = it.kind === 'more' ? it.text : fit(it.text, maxW - 26, fsz);
      const w = Math.min(maxW, Math.max(it.kind === 'more' ? 32 : 46, Math.round(text.length * fsz * CHAR_EM + (it.kind === 'more' ? 16 : 30))));
      chips.push({ id: `${kind}:${x}:${top}`, kind, text, x: Math.round(x - w / 2), y: Math.round(top), w, h, fs: fsz });
      const y1 = dir < 0 ? top + h : edge;
      const y2 = dir < 0 ? edge : top;
      lines.push({ kind, x1: x, y1: Math.round(y1), x2: x, y2: Math.round(y2) });
      edge = dir < 0 ? top : top + h;
    });
  };

  events.forEach((e, i) => {
    const { r, x, y } = place(i);
    const provisional = order || Boolean(e.provisional);
    const per = charsIn(S.mode === 'dot' ? slotW - 6 : d * 0.78, S.mode === 'dot' ? S.labelFs : S.fs);
    const label = wrap(e.label, per, S.mode === 'dot' ? 2 : 3);
    const hub = { id: e.id, n: i + 1, x, y, d, r, mode: S.mode, provisional, label, fs: S.mode === 'dot' ? S.labelFs : S.fs, phase: e.phase || 'during' };
    if (S.mode !== 'dot') {
      // The words centred in the circle, line under line; the number on the ring.
      const lineH = S.fs + 3;
      const first = y - ((label.length - 1) * lineH) / 2 + S.fs * 0.36;
      hub.lines = label.map((text, j) => ({ text, y: Math.round((first + j * lineH) * 10) / 10 }));
      const bd = Math.max(18, Math.round(d * 0.22));
      hub.badge = {
        x: Math.round(x + (R + BADGE_OUT) * Math.cos(BADGE_ANGLE)),
        y: Math.round(y - (R + BADGE_OUT) * Math.sin(BADGE_ANGLE)),
        d: bd,
      };
    }
    hubs.push(hub);
    const below = y + R + (S.mode === 'dot' ? 8 + label.length * (S.labelFs + 2) : 0);
    stack(x, y - R, -1, peopleOf(e, map?.agents, S.mode === 'dot'), S.people, (it) => it.kind);
    stack(x, below, 1, (byEvent.get(e.id) ?? []).map((n) => ({ kind: INNER_KIND[n.kind] ?? 'thought', text: n.label })), S.inner, (it) => it.kind);
  });

  // An open fork: a dashed "?" on the axis, its question under it, its options below.
  forks.forEach((f, j) => {
    const { r, x, y } = place(events.length + j);
    const per = charsIn(slotW - 6, S.mode === 'dot' ? S.labelFs : S.chipFs);
    const label = wrap(f.label, per, 2);
    hubs.push({ id: f.id, n: null, fork: true, x, y, d: Math.min(d, 44), r, mode: 'dot', provisional: true, label, fs: S.mode === 'dot' ? S.labelFs : S.chipFs, phase: 'after' });
    const below = y + Math.min(d, 44) / 2 + 8 + label.length * ((S.mode === 'dot' ? S.labelFs : S.chipFs) + 2);
    stack(x, below, 1, (f.options ?? []).map((o) => ({ kind: 'option', text: o })), 2, () => 'option');
  });

  // Loose words with no event to hang on yet: a row under the axis.
  if (!events.length && loose.length) {
    const y = axisY(0);
    const shown = loose.slice(0, 4);
    const span = RIGHT - LEFT - START_ROOM - END_ROOM;
    const w = Math.min(150, span / shown.length - 10);
    shown.forEach((n, k) => {
      const x = Math.round(RIGHT - START_ROOM - (span / shown.length) * (k + 0.5));
      const kind = INNER_KIND[n.kind] ?? 'thought';
      chips.push({ id: n.id, kind, text: fit(n.label, w - 26, 13), x: Math.round(x - w / 2), y: y + 30, w, h: 26, fs: 13 });
      lines.push({ kind, x1: x, y1: y + 4, x2: x, y2: y + 30 });
    });
  }

  // The axes: one per row; a carry from the end of a row to the start of the next.
  const axes = [];
  for (let r = 0; r < rows; r++) {
    const y = axisY(r);
    axes.push({ r, y, x1: RIGHT + 14, x2: LEFT - 6, arrow: r === rows - 1 });
  }
  const carries = [];
  for (let r = 0; r < rows - 1; r++) {
    const y1 = axisY(r);
    const y2 = axisY(r + 1);
    carries.push({ x1: LEFT - 6, y1, x2: RIGHT + 14, y2, mid: Math.round((y1 + y2) / 2) });
  }

  // Periods, when the record places the events in more than one.
  const bands = [];
  const phases = new Set(hubs.filter((h) => !h.fork).map((h) => h.phase));
  if (phases.size > 1) {
    for (let r = 0; r < rows; r++) {
      const inRow = hubs.filter((h) => !h.fork && h.r === r);
      let run = null;
      for (const h of inRow) {
        if (run && run.phase === h.phase) {
          run.lo = h.x;
          continue;
        }
        if (run) bands.push(run);
        run = { phase: h.phase, hi: h.x, lo: h.x, r };
      }
      if (run) bands.push(run);
    }
  }
  const top = (r) => Math.round(TOP + rowH * r + 4);
  const periodBands = bands.map((b) => ({
    phase: PHASES.includes(b.phase) ? b.phase : 'during',
    label: PHASE_LABEL[b.phase] ?? PHASE_LABEL.during,
    x: Math.round(b.lo - slotW / 2 + 3),
    w: Math.round(b.hi - b.lo + slotW - 6),
    y: top(b.r),
    h: Math.round(rowH - 8),
  }));

  return {
    size,
    mode: S.mode,
    rows,
    hubs,
    chips,
    lines,
    axes,
    carries,
    bands: periodBands,
    ground,
    // Said once, under the drawing, while the order is not settled — under the
    // periods, which end higher to leave it room.
    caption,
    captionY: size - 40,
    start: { x: RIGHT + 14, y: axisY(0) },
    end: { x: LEFT - 6, y: axisY(rows - 1) },
    // The two ends of the time, in the room the slots leave them at each end.
    ends: [
      { id: 'start', text: END_WORDS.start, x: ENDS_X.start, y: axisY(0) - 14, fs: ENDS_FS, w: Math.round(END_WORDS.start.length * ENDS_FS * CHAR_EM) },
      { id: 'end', text: END_WORDS.end, x: ENDS_X.end, y: axisY(rows - 1) - 14, fs: ENDS_FS, w: Math.round(END_WORDS.end.length * ENDS_FS * CHAR_EM) },
    ],
  };
}
