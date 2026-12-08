// The animation beside the password gate (Ran, 8.12.2026): version E of the
// entry-page canvas, "ה · אנימציה: הצ'אט והתמונה". A conversation already under
// way on one side; on the other, the scattered thoughts it is about settle into
// one picture while it goes on, and land as the fourth answer goes out.
//
// Everything here is a pure function of `t`, milliseconds from the start of the
// loop, so it can be tested without a browser. GateDemo.jsx only runs the clock
// and draws what frameAt(t) returns. The timings are the canvas's own, tuned with
// Ran comment by comment on 21.11.2026; change them there first.
//
// Interface copy, not prompt content: the model never reads any of it, and the
// dialogue is an illustration, not an interview anyone gave.

// The stage it is drawn on (the canvas's 1600×860) is sized in styles.css, and
// the component scales it to its box.

// On screen when the loop opens: the first two exchanges and the third question.
// `h` is roughly each message's full height (see .gd-row/.gd-ans in styles.css).
// The line above the picture, in a large font (Ran, 8.12.2026). Above the
// picture only: the chat beside it keeps its whole height.
export const HEADLINE = 'עוצרים. חושבים. ביחד.';

export const OPENING = [
  { kind: 'q', h: 'qh1', text: 'אז ספר לי — מה קרה?' },
  {
    kind: 'a',
    h: 'lh3',
    text: 'אחי אמר לי ליד כל המשפחה, באמצע ארוחת שישי, שאני אף פעם לא עוזר עם אמא. וזה פשוט לא נכון. אני זה שלוקח אותה לבדיקות כבר חצי שנה, והוא בכלל לא יודע.',
  },
  { kind: 'q', h: 'qh2', text: 'ליד כל המשפחה, ועל משהו שאתה עושה כבר חצי שנה. ומה עשית באותו רגע?' },
  { kind: 'a', h: 'lh2', text: 'צעקתי עליו ויצאתי מהחדר. טרקתי את הדלת כל כך חזק שאמא נבהלה, וזה רק החמיר.' },
  { kind: 'q', h: 'qh2', text: 'צעקת, יצאת וטרקת את הדלת, ואמא נבהלה. מה הרגשת ברגע שהוא אמר את זה?' },
];

// What happens during the loop: the third answer is typed at once (its question
// is already on screen); each of the others follows a question.
export const EXCHANGES = [
  {
    question: null,
    answer: 'עלבון. כאילו כל מה שאני עושה לא נחשב, ושוב אני זה שיוצא הבעייתי. וגם בושה, כי כולם ראו אותי מתפוצץ.',
    ah: 'lh2',
  },
  {
    question: 'עלבון, וגם בושה מול כל המשפחה. מה לדעתך גרם לזה לתפוס אותך כל כך חזק?',
    qh: 'qh2',
    answer: 'כי זה תמיד ככה אצלנו. אני עושה הכול בשקט, ואף אחד לא רואה. ואז מגיע מישהו שבקושי היה שם ומסביר לי שאני לא בסדר.',
    ah: 'lh3',
  },
  {
    question: 'ואיך לדעתך זה נראה מהצד של אחיך?',
    qh: 'qh1',
    answer: 'אולי הוא מרגיש אשם שהוא לא שם. הוא גר רחוק, ולא קל לו עם זה. אז הוא מעיר.',
    ah: 'lh2',
  },
  {
    question: 'הוא רחוק, ואולי מרגיש אשם. מה היית רוצה שיקרה בינך לבין אחיך עכשיו?',
    qh: 'qh2',
    answer: 'שנדבר בשקט, בלי קהל. שהוא יבין כמה אני כן עושה, ושנחלק את הטיפול באמא בצורה שתהיה הוגנת לשנינו.',
    ah: 'lh2',
  },
];

// The pacing, in milliseconds. stretch: the picture runs 1.5 s longer than
// landing on the fourth answer; delay: it starts moving half a second in;
// chatAfter: the chat stops 1.5 s after the picture lands (all Ran, 21.11.2026).
export const PACE = {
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
};

function buildSchedule() {
  const ex = [];
  let t = PACE.lead;
  EXCHANGES.forEach((x, i) => {
    const e = {};
    if (i === 0) {
      e.dotsFrom = -1;
      e.q = 0;
      e.typeFrom = t;
    } else {
      e.dotsFrom = t;
      e.q = t + PACE.think;
      e.typeFrom = e.q + PACE.beforeTyping;
    }
    e.typeTo = e.typeFrom + x.answer.length * PACE.perChar;
    e.a = e.typeTo + PACE.beforeSend;
    e.text = x.answer;
    ex.push(e);
    t = e.a + PACE.nextThink;
  });
  // The picture's three waves, each from its start to its landing. On this clock
  // the last would land as the fourth answer (ex[1]) is sent; then the whole
  // picture is stretched PACE.stretch longer in proportion, and starts PACE.delay
  // later.
  const raw = {
    A: { s: 300, e: ex[1].q },
    B: { s: 1100, e: Math.round((ex[1].typeFrom + ex[1].typeTo) / 2) },
    C: { s: ex[0].a, e: ex[1].a },
  };
  const k = (raw.C.e - 300 + PACE.stretch) / (raw.C.e - 300);
  const at = (ms) => PACE.delay + 300 + (ms - 300) * k;
  const waves = {};
  for (const name of Object.keys(raw)) waves[name] = { s: at(raw[name].s), e: at(raw[name].e) };
  const stopAt = waves.C.e + PACE.chatAfter;
  // The glow around the decision settles about two seconds after it lands.
  const done = Math.max(waves.C.e + 2100, stopAt);
  return { ex, waves, k, at, stopAt, done, hideAt: done + PACE.hold, cycle: done + PACE.hold + PACE.fadeOut };
}

export const SCHEDULE = buildSchedule();
export const CYCLE = SCHEDULE.cycle;
// The frame a still picture shows (reduced motion): everything has landed.
export const STILL_T = SCHEDULE.done + 100;

// THE DOOR'S ANIMATION PLAYS THREE TIMES AND STOPS (Ran, 8.12.2026). Until then
// it looped for as long as the door stood open. The third time it does not hold,
// fade and start over: it stays on the finished picture, the frame a still
// picture shows, so what is left on screen is the event in order, not the noise.
export const LOOPS = 3;
// How much of the animation is played, in all, before it stops.
export const PLAY_MS = (LOOPS - 1) * CYCLE + STILL_T;

// Where the animation is after `played` milliseconds of it have been shown:
// the time inside the loop to draw, and whether it has stopped for good.
export function clockAt(played) {
  if (played >= PLAY_MS) return { t: STILL_T, done: true };
  return { t: Math.max(0, played) % CYCLE, done: false };
}

// Each piece of the picture: its wave, a small delay inside it (lag, ms), where
// it lands (cx, cy) and where it starts relative to that (dx, dy, r).
export const NODES = [
  { key: 'mikre', wave: 'A', lag: 0, cx: 450, cy: 230, dx: -290, dy: 190, r: -12, from: 'למה?', to: 'מה קרה', pill: { x: 380, y: 204, w: 140 }, ty: 238 },
  { key: 'ahi', wave: 'A', lag: 250, cx: 280, cy: 100, dx: 410, dy: 150, r: 4, from: 'מה חושבים עליי', to: 'אחי', pill: { x: 215, y: 74, w: 130 }, ty: 108 },
  { key: 'ani', wave: 'B', lag: 0, cx: 620, cy: 100, dx: 140, dy: 370, r: 9, from: 'תמיד', to: 'אני', pill: { x: 565, y: 74, w: 110 }, ty: 108 },
  { key: 'hirg', wave: 'B', lag: 250, cx: 630, cy: 360, dx: -400, dy: -220, r: -7, from: 'לא הוגן', to: 'מה הרגשתי', pill: { x: 545, y: 334, w: 170 }, ty: 368 },
  { key: 'nachon', wave: 'C', lag: 0, cx: 380, cy: 450, dx: 140, dy: -360, r: 5, from: 'מה עכשיו?', to: 'מה נכון לי', decision: true, ty: 459 },
];
export const EDGES = [
  { key: 'e1', wave: 'A', lag: 150, x1: 620, y1: 100, x2: 450, y2: 230, dx: -425, dy: -85, r: 40, hot: false },
  { key: 'e2', wave: 'A', lag: 350, x1: 280, y1: 100, x2: 450, y2: 230, dx: 455, dy: 165, r: -60, hot: false },
  { key: 'e3', wave: 'B', lag: 150, x1: 450, y1: 230, x2: 630, y2: 360, dx: -240, dy: 225, r: 75, hot: false },
  { key: 'e4', wave: 'B', lag: 350, x1: 620, y1: 100, x2: 630, y2: 360, dx: -155, dy: 100, r: -35, hot: false },
  { key: 'e5', wave: 'C', lag: 150, x1: 450, y1: 230, x2: 380, y2: 450, dx: 425, dy: 180, r: 50, hot: true },
  { key: 'e6', wave: 'C', lag: 300, x1: 630, y1: 360, x2: 380, y2: 450, dx: 55, dy: -365, r: -25, hot: true },
];
// The trail: copies of a moving word a little behind it in time, fainter each.
export const TRAIL = [
  { name: 'g3', back: 420, alpha: 0.06 },
  { name: 'g2', back: 280, alpha: 0.13 },
  { name: 'g1', back: 140, alpha: 0.24 },
];

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
// Moves from the first moment and slows into place.
const easeOut = (p) => 1 - (1 - p) * (1 - p);
const ramp = (x, a, b) => clamp01((x - a) / (b - a));
const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a, b, f) => {
  const x = hex(a);
  const y = hex(b);
  return `rgb(${Math.round(x[0] + (y[0] - x[0]) * f)},${Math.round(x[1] + (y[1] - x[1]) * f)},${Math.round(x[2] + (y[2] - x[2]) * f)})`;
};
const f2 = (n) => n.toFixed(2);

// How far a piece has come at time t, 0 to 1 (raw: not clamped).
function rawP(el, t) {
  const w = SCHEDULE.waves[el.wave];
  const s = w.s + el.lag;
  const e = w.e + el.lag;
  return (t - s) / (e - s);
}
function nodeTf(n, t) {
  const k = 1 - easeOut(clamp01(rawP(n, t)));
  return `translate(${f2(n.dx * k)} ${f2(n.dy * k)}) rotate(${f2(n.r * k)} ${n.cx} ${n.cy})`;
}
// Trails show only while a piece is on its way.
const moving = (p) => (p <= 0 || p >= 1 ? 0 : Math.min(1, p * 12, (1 - p) * 3));

function picture(t) {
  const { waves, at } = SCHEDULE;
  const nodes = {};
  for (const n of NODES) {
    const p = rawP(n, t);
    const old = 1 - ramp(p, 0.45, 0.75);
    const trail = {};
    for (const tr of TRAIL) trail[tr.name] = { tf: nodeTf(n, t - tr.back), op: f2(tr.alpha * old * moving(p)) };
    nodes[n.key] = { tf: nodeTf(n, t), old: f2(old), to: f2(ramp(p, 0.7, 1)), pill: f2(ramp(p, 0.75, 1.05)), trail };
  }
  const edges = {};
  for (const ed of EDGES) {
    const pe = rawP(ed, t);
    const e = easeOut(clamp01(pe));
    const q = 1 - e;
    const mx = (ed.x1 + ed.x2) / 2;
    const my = (ed.y1 + ed.y2) / 2;
    edges[ed.key] = {
      tf: `translate(${f2(ed.dx * q)} ${f2(ed.dy * q)}) rotate(${f2(ed.r * q)} ${mx} ${my}) translate(${mx} ${my}) scale(${f2(0.2 + 0.8 * e)}) translate(${-mx} ${-my})`,
      stroke: ed.hot ? mix('#4b5563', '#ff8a00', ramp(pe, 0.7, 1.05)) : mix('#4b5563', '#6b7280', ramp(pe, 0.45, 1)),
    };
  }
  // The decision's glow, after it lands.
  const landed = t - waves.C.e;
  const halo = landed < 320 ? 0 : landed < 960 ? 0.38 * ramp(landed, 320, 960) : landed < 2080 ? 0.38 - 0.22 * ramp(landed, 960, 2080) : 0.16;
  // The two words that are only noise drift off and fade, one per early wave.
  const w1 = ramp(t, at(300), at(2600));
  const w2 = ramp(t, waves.B.s, waves.B.s + 2400 * SCHEDULE.k);
  return {
    nodes,
    edges,
    halo: f2(halo),
    noise: {
      w1: { op: f2(1 - w1), tf: `translate(${f2(40 * easeOut(w1))} ${f2(-24 * easeOut(w1))}) rotate(7 800 160)` },
      w2: { op: f2(1 - w2), tf: `translate(${f2(-40 * easeOut(w2))} ${f2(24 * easeOut(w2))}) rotate(-5 110 270)` },
      s1: f2(1 - ramp(t, at(300), at(2400))),
      s2: f2(1 - ramp(t, waves.B.s + 400 * SCHEDULE.k, waves.B.s + 2700 * SCHEDULE.k)),
      s3: f2(1 - ramp(t, at(800), at(3000))),
    },
    caption: { before: f2(1 - ramp(t, at(SCHEDULE.ex[0].a), at(SCHEDULE.ex[1].q))), after: f2(ramp(t, waves.C.e, waves.C.e + 800)) },
  };
}

// Everything one frame draws. `still` is the reduced-motion picture: the scene
// shown, everything landed, the chat stopped where the loop stops it.
export function frameAt(t, { still = false } = {}) {
  const time = still ? STILL_T : t;
  // The chat stops at stopAt; the picture keeps its own clock.
  const tc = Math.min(time, SCHEDULE.stopAt);
  let typed = '';
  let typing = false;
  const exchanges = SCHEDULE.ex.map((e, i) => {
    if (tc >= e.typeFrom && tc < e.a) {
      const n = Math.round(((tc - e.typeFrom) / (e.typeTo - e.typeFrom)) * e.text.length);
      typed = e.text.slice(0, Math.max(0, Math.min(e.text.length, n)));
      typing = true;
    }
    return {
      // The question row appears with the typing dots; the question replaces them.
      row: i > 0 && tc >= e.dotsFrom,
      dots: i > 0 && tc >= e.dotsFrom && tc < e.q,
      question: i > 0 && tc >= e.q,
      answer: tc >= e.a,
    };
  });
  return {
    scene: still || (time >= 120 && time < SCHEDULE.hideAt),
    exchanges,
    typed,
    typing,
    picture: picture(time),
  };
}
