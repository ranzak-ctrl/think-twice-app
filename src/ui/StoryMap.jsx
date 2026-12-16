// The story map — the time spine (Ran, 16.12.2026).
//
// Everything about WHAT is on the map is decided in src/core/storyMap.js, and
// everything about WHERE in src/ui/spineLayout.js. This file only draws it, in
// SVG: the export (mapExport.js) serialises this very node with its computed
// paint, and hiding the person's name in the testers' export (`withTextOf`)
// reads its text nodes.
//
// It replaced three columns and a backdrop drawn in a hand-sketched idiom (5.9 to
// 16.12.2026). Ran, 8.12.2026: "הוא נראה רע ולא מייצג נכון את הסיפור"; then, on
// 16.12.2026, he chose the time spine from three directions, drawn like a
// knowledge graph, and sharpened it on three square sketches (2, 4 and 8
// events): the axis unmistakable, the events smaller as there are more of them,
// and the drawing square, as its place in the app is.

import { layoutSpine } from './spineLayout.js';

function Hub({ h }) {
  const cls = `sp-hub${h.provisional ? ' is-provisional' : ''}${h.fork ? ' is-fork' : ''}${h.mode === 'dot' ? ' is-dot' : ''}`;
  const R = h.d / 2;
  if (h.mode === 'dot') {
    const top = h.y + R + 8 + h.fs;
    return (
      <g className={cls}>
        <circle className="sp-hub-disc" cx={h.x} cy={h.y} r={R} />
        <text className="sp-hub-num" x={h.x} y={h.y + 4.5}>{h.fork ? '?' : h.n}</text>
        <text className="sp-hub-under" x={h.x} y={top} style={{ fontSize: h.fs }}>
          {h.label.map((l, i) => (
            <tspan key={i} x={h.x} dy={i === 0 ? 0 : h.fs + 2}>{l}</tspan>
          ))}
        </text>
      </g>
    );
  }
  const lineH = h.fs + 3;
  const first = h.y - ((h.label.length - 1) * lineH) / 2 + h.fs * 0.36;
  const badge = Math.max(18, Math.round(h.d * 0.22));
  return (
    <g className={cls}>
      <circle className="sp-hub-ring" cx={h.x} cy={h.y} r={R + 3} />
      <circle className="sp-hub-disc" cx={h.x} cy={h.y} r={R} />
      <text className="sp-hub-label" x={h.x} y={first} style={{ fontSize: h.fs }}>
        {h.label.map((l, i) => (
          <tspan key={i} x={h.x} dy={i === 0 ? 0 : lineH}>{l}</tspan>
        ))}
      </text>
      <circle className="sp-num" cx={h.x + R * 0.68} cy={h.y - R * 0.68} r={badge / 2} />
      <text className="sp-num-text" x={h.x + R * 0.68} y={h.y - R * 0.68 + badge * 0.18} style={{ fontSize: Math.round(badge * 0.5) }}>{h.n}</text>
    </g>
  );
}

function Chip({ c }) {
  const dot = c.kind !== 'more';
  const r = c.h / 2;
  // RTL: the dot at the start, on the right; the words centred in what is left.
  const textX = dot ? c.x + (c.w - 14) / 2 : c.x + c.w / 2;
  return (
    <g className={`sp-chip is-${c.kind}`}>
      <rect className="sp-chip-box" x={c.x} y={c.y} width={c.w} height={c.h} rx={r} ry={r} />
      {dot && <circle className="sp-chip-dot" cx={c.x + c.w - 11} cy={c.y + r} r={3.5} />}
      <text className="sp-chip-text" x={textX} y={c.y + r + c.fs * 0.36} style={{ fontSize: c.fs }}>{c.text}</text>
    </g>
  );
}

const LEGEND = [
  ['hub', 'אירוע, לפי הסדר שבו קרה'],
  ['who', 'מי'],
  ['feeling', 'רגש'],
  ['thought', 'מחשבה'],
  ['ground', 'ברקע'],
];

function Spine({ map }) {
  const L = layoutSpine(map);
  const S = L.size;
  return (
    <svg className="mp sp" viewBox={`0 0 ${S} ${S}`} role="img" aria-label="ציר הזמן של הסיפור">
      {L.bands.map((b, i) => (
        <g key={`b${i}`} className={`sp-band is-${b.phase}`}>
          <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="12" ry="12" />
          <text className="sp-band-label" x={b.x + b.w / 2} y={b.y + 16}>{b.label}</text>
        </g>
      ))}
      {L.ground && (
        <g className="sp-ground">
          <text className="sp-ground-label" x={S - 30} y={L.ground.y + 15}>{L.ground.label}</text>
          {L.ground.chips.map((c) => <Chip key={c.id} c={c} />)}
        </g>
      )}
      {L.axes.map((a) => (
        <g key={`a${a.r}`} className="sp-axis">
          <line x1={a.x1} y1={a.y} x2={a.x2 + (a.arrow ? 12 : 0)} y2={a.y} />
          {a.arrow && <path className="sp-axis-head" d={`M ${a.x2} ${a.y} l 16 -8 l 0 16 z`} />}
        </g>
      ))}
      {L.carries.map((c, i) => (
        <path
          key={`c${i}`}
          className="sp-carry"
          d={`M ${c.x1} ${c.y1} C ${c.x1 - 22} ${c.y1}, ${c.x1 - 22} ${c.mid}, ${c.x1 + 10} ${c.mid} L ${c.x2 - 10} ${c.mid} C ${c.x2 + 22} ${c.mid}, ${c.x2 + 22} ${c.y2}, ${c.x2} ${c.y2}`}
        />
      ))}
      {L.lines.map((l, i) => (
        <line key={`l${i}`} className={`sp-tie is-${l.kind}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />
      ))}
      {L.hubs.map((h) => <Hub key={h.id} h={h} />)}
      {L.chips.map((c) => <Chip key={c.id} c={c} />)}
      {/* The ends of the time, over everything, in the corners the hubs never reach. */}
      <text className="sp-end" x={S - 24} y={L.start.y - 14}>קודם</text>
      <text className="sp-end" x={28} y={L.end.y - 14}>אחר כך</text>
      {L.caption && <text className="sp-caption" x={S / 2} y={S - 40}>{L.caption}</text>}
      <g className="sp-legend">
        {LEGEND.map(([kind, text], i) => {
          const x = S - 30 - LEGEND.slice(0, i).reduce((sum, [, t]) => sum + Math.round(t.length * 11 * 0.58 + 30), 0);
          return (
            <g key={kind} className={`is-${kind}`}>
              <circle cx={x} cy={S - 14} r={kind === 'hub' ? 5.5 : 4} />
              <text x={x - 9} y={S - 10}>{text}</text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

// Takes the built map, not the state. App builds it once per turn — it needs the
// same answer to decide whether the toggle button has anything to toggle — and two
// calls to a pure projection that must agree is a way for them to disagree.
// `stale` is for a tester, never for the person: how many of their turns the
// registrar has not recorded, so the drawing is behind the conversation. The app
// passes it in guide mode only (fix plan ב3, 8.12.2026 — an hour and a half ran
// with a frozen drawing and nothing on it said so).
//
// The intake's answers head the drawing from the moment the intake ends (Ran,
// 16.12.2026: "פרטי ה intake כבר מופיעים באיור"): the event as its title, the
// facts under it, the person's name and age beside them. They are the person's
// own words — except where an answer went into the story and the intake agent
// shortened it to a line: that line is the model's wording, and it is drawn the
// way the drawing draws what is not confirmed (`is-provisional`). The drawing
// below grows as the registrar records the story.
export function Background({ background }) {
  if (!background) return null;
  const { title, titleProvisional = false, facts = [], self = [] } = background;
  return (
    <header className="story-head">
      {self.length > 0 && <p className="story-self">{self.join(' · ')}</p>}
      {title && <h2 className={`story-title${titleProvisional ? ' is-provisional' : ''}`}>{title}</h2>}
      {facts.length > 0 && (
        <ul className="story-facts">
          {facts.map((f) => (
            <li key={f.label} className={f.provisional ? 'is-provisional' : undefined}>
              <span className="story-fact-label">{f.label}</span> {f.text}
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}

export default function StoryMap({ map, stale = 0 }) {
  if (!map || (map.isEmpty && !map.background)) return null;
  return (
    <aside className="story" aria-label="מפת הסיפור">
      {stale > 0 && (
        <p className="story-stale" role="status">
          {stale === 1 ? 'האיור לא מעודכן: התור האחרון לא נרשם' : `האיור לא מעודכן: ${stale} תורות לא נרשמו`}
        </p>
      )}
      <Background background={map.background} />
      {!map.isEmpty && <Spine map={map} />}
      <p className="story-foot">אם משהו כאן לא מדויק — אפשר לכתוב לי בהודעה הבאה, ואתקן.</p>
    </aside>
  );
}
