import { Fragment, useEffect, useRef, useState } from 'react';
import { HEADLINE, OPENING, EXCHANGES, NODES, EDGES, TRAIL, frameAt, clockAt } from './gateDemo.js';

// The animation beside the password gate (Ran, 8.12.2026): version E of the
// entry-page canvas. The logic and the words are in gateDemo.js; this runs the
// clock, scales the canvas's stage to the box it is given, and draws.
//
// Above the picture stands one line in a large font (Ran, 8.12.2026), and the
// picture is lower by its height: the line and the picture together are as tall
// as the login card. The chat beside them keeps its whole height. The line
// stays put through every loop; only the two panels come and go.
//
// Decorative for assistive technology: one label says the line and what the
// panels show, and what moves inside is hidden from screen readers, so it is
// not read out again on every loop. With reduced motion it is a still picture
// of the end.
//
// The clock runs at about 30 frames a second: the picture is drawn from `t` on
// every frame, and nothing in it moves fast enough to need more.
//
// It plays three times and stops on the finished picture (Ran, 8.12.2026;
// gateDemo.js `clockAt`). What counts is animation actually shown: while
// something stands in front of the door (`paused`, the popup that introduces the
// prototype) the clock waits, and so do the three times.
const FRAME_MS = 33;
// The longest step one frame may add to the clock. A tab left in the background
// draws no frames, and the time it spent there is not animation anyone saw:
// without this, coming back to the tab would find the three times already over.
const MAX_STEP_MS = 100;

// Below this the door is the form alone (styles.css hides the demo there as
// well, for a browser that cannot be asked).
const SHOWN = '(min-width: 920px)';
const REDUCED = '(prefers-reduced-motion: reduce)';

// A media query as state, followed while the component is mounted: a tablet is
// turned while the door is open, or the motion setting changes. Outside a
// browser there is nothing to ask, and the fallback stands.
function useMedia(query, fallback) {
  const [matches, setMatches] = useState(() => {
    try {
      return window.matchMedia(query).matches;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    let list;
    try {
      list = window.matchMedia(query);
    } catch {
      return undefined;
    }
    const update = () => setMatches(list.matches);
    update();
    if (list.addEventListener) {
      list.addEventListener('change', update);
      return () => list.removeEventListener('change', update);
    }
    // Safari before 14.
    list.addListener(update);
    return () => list.removeListener(update);
  }, [query]);
  return matches;
}

export default function GateDemo({ still: forcedStill = false, paused = false }) {
  const shown = useMedia(SHOWN, true);
  const reduced = useMedia(REDUCED, false);
  const still = forcedStill || reduced;
  // The clock runs only while there is something moving to see: not on a phone,
  // where the demo is not drawn, not for a still picture, and not while the door
  // is covered.
  const running = shown && !still && !paused;
  const [t, setT] = useState(0);
  const [fit, setFit] = useState(null);
  const boxRef = useRef(null);
  const stageRef = useRef(null);
  // How much of the animation has been shown so far. It outlives a pause, a
  // turned tablet and a strict-mode remount: the count of three is one count.
  const played = useRef(0);

  useEffect(() => {
    if (!running || clockAt(played.current).done) return undefined;
    let raf = 0;
    let prev = null;
    let last = -Infinity;
    const frame = (now) => {
      if (prev !== null) played.current += Math.min(Math.max(0, now - prev), MAX_STEP_MS);
      prev = now;
      const clock = clockAt(played.current);
      if (clock.done) {
        // The last frame, and no other is asked for: the clock is off.
        setT(clock.t);
        return;
      }
      if (now - last >= FRAME_MS) {
        last = now;
        setT(clock.t);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  // The box is as tall as the login form beside it and as wide as styles.css
  // says. The stage keeps its own height (the canvas's panels) and is scaled so
  // that this height is the box's; its width is then whatever fills the box, and
  // the picture's panel takes up the difference. So the panels meet the form's
  // top and bottom exactly, at any size of the form.
  useEffect(() => {
    const box = boxRef.current;
    const stage = stageRef.current;
    if (!box || !stage) return undefined;
    const measure = () => {
      const own = stage.offsetHeight;
      const next = own && box.clientHeight && box.clientWidth ? { scale: box.clientHeight / own, width: (box.clientWidth * own) / box.clientHeight } : null;
      setFit((prev) => (prev && next && prev.scale === next.scale && prev.width === next.width ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [shown]);

  if (!shown) return null;

  const f = frameAt(t, { still });
  const p = f.picture;

  return (
    <div className="gate-demo" role="img" aria-label={`${HEADLINE} הדגמה: בזמן שיחה עם Think Twice, מחשבות מפוזרות מתארגנות לתמונה אחת ברורה`}>
      <div className="gd-box" ref={boxRef}>
        <div
          className="gd-stage"
          ref={stageRef}
          style={fit ? { width: `${fit.width}px`, transform: `scale(${fit.scale})` } : { visibility: 'hidden' }}
          aria-hidden="true"
        >
          <div className={`gd-scene${f.scene ? ' is-on' : ''}`}>
            <section className="gd-chat">
              <div className="gd-chat-head">
                <span dir="ltr">Think Twice</span>
              </div>
              <div className="gd-feed">
                {OPENING.map((m, i) =>
                  m.kind === 'q' ? (
                    <div key={`o${i}`} className={`gd-row gd-${m.h} is-pre`}>
                      <span className="gd-mark" />
                      <span className="gd-bubble">
                        <span className="gd-q is-pre">{m.text}</span>
                      </span>
                    </div>
                  ) : (
                    <div key={`o${i}`} className={`gd-ans gd-${m.h} is-pre`}>
                      {m.text}
                    </div>
                  )
                )}
                {EXCHANGES.map((x, i) => {
                  const s = f.exchanges[i];
                  return (
                    <Fragment key={`x${i}`}>
                      {x.question && (
                        <div className={`gd-row gd-${x.qh}${s.row ? ' is-on' : ''}${s.question ? ' is-q' : ''}`}>
                          <span className="gd-mark" />
                          <span className="gd-bubble">
                            <span className={`gd-typing${s.dots ? ' is-on' : ''}`}>
                              <i />
                              <i />
                              <i />
                            </span>
                            <span className={`gd-q${s.question ? ' is-on' : ''}`}>{x.question}</span>
                          </span>
                        </div>
                      )}
                      <div className={`gd-ans gd-${x.ah}${s.answer ? ' is-on' : ''}`}>{x.answer}</div>
                    </Fragment>
                  );
                })}
              </div>
              <div className="gd-compose-wrap">
                <div className="gd-compose">
                  <span className="gd-compose-text">
                    <span className={`gd-ph${f.typing ? ' is-off' : ''}`}>כתוב כאן…</span>
                    {f.typed}
                    <span className={`gd-caret${f.typing ? ' is-on' : ''}`} />
                  </span>
                  <span className="gd-send">
                    <svg viewBox="0 0 24 24" width="18" height="18">
                      <path d="M19 12 H6 M11 7 L6 12 L11 17" />
                    </svg>
                  </span>
                </div>
              </div>
            </section>

            <div className="gd-pic-col">
              <p className="gd-headline">{HEADLINE}</p>
              <section className="gd-pic">
                <svg viewBox="0 0 900 580">
                  <path className="gd-dis-s" opacity={p.noise.s1} d="M60,520 q16,-14 32,0 t32,0" />
                  <path className="gd-dis-s" opacity={p.noise.s2} d="M840,60 l-22,26" />
                  <path className="gd-dis-s" opacity={p.noise.s3} d="M700,540 l34,-8" />
                  <text className="gd-dis-w" opacity={p.noise.w1.op} transform={p.noise.w1.tf} x="800" y="160">
                    שוב
                  </text>
                  <text className="gd-dis-w" opacity={p.noise.w2.op} transform={p.noise.w2.tf} x="110" y="270">
                    אולי
                  </text>

                  {EDGES.map((e) => (
                    <line
                      key={e.key}
                      className={`gd-edge${e.hot ? ' is-key' : ''}`}
                      transform={p.edges[e.key].tf}
                      stroke={p.edges[e.key].stroke}
                      x1={e.x1}
                      y1={e.y1}
                      x2={e.x2}
                      y2={e.y2}
                    />
                  ))}

                  {NODES.map((n) => {
                    const v = p.nodes[n.key];
                    return (
                      <Fragment key={n.key}>
                        {TRAIL.map((tr) => (
                          <text key={tr.name} className="gd-t-old" transform={v.trail[tr.name].tf} opacity={v.trail[tr.name].op} x={n.cx} y={n.ty}>
                            {n.from}
                          </text>
                        ))}
                        <g transform={v.tf}>
                          {n.decision ? (
                            <>
                              <rect className="gd-halo" opacity={p.halo} x="274" y="408" width="212" height="84" rx="42" />
                              <rect className="gd-pill-key" opacity={v.pill} x="288" y="421" width="184" height="58" rx="29" />
                            </>
                          ) : (
                            <rect className="gd-pill" opacity={v.pill} x={n.pill.x} y={n.pill.y} width={n.pill.w} height="52" rx="26" />
                          )}
                          <text className="gd-t-old" opacity={v.old} x={n.cx} y={n.ty}>
                            {n.from}
                          </text>
                          <text className={n.decision ? 'gd-t-new is-key' : 'gd-t-new'} opacity={v.to} x={n.cx} y={n.ty}>
                            {n.to}
                          </text>
                        </g>
                      </Fragment>
                    );
                  })}

                  <text className="gd-cap" opacity={p.caption.before} x="450" y="562">
                    מה שרץ בראש
                  </text>
                  <text className="gd-cap" opacity={p.caption.after} x="450" y="562">
                    אותו מאורע, בתמונה ברורה
                  </text>
                </svg>
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
