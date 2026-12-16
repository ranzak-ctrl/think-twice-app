// Safety layer — pre-check every user message before it reaches the model.
// NEVER remove or weaken this module.

const CRISIS_PATTERNS = [
  /פגיעה עצמית/i,
  /להרוג את עצמ/i,
  /אובדנ/i,
  /סכנת חיים/i,
  /רוצה למות/i,
  /לא רוצה לחיות/i,
  /להתאבד/i,
  /self.harm/i,
  /suicid/i,
  /kill myself/i,
];

// Where to turn. Its own constant so the end screen can keep it on screen after a
// stop (src/ui/EndScreen.jsx) — the one sentence that must not vanish with the
// interview.
export const HELP_LINE = 'אם אתה בסכנה — פנה מיד לער"ן: 1201, או לחדר המיון הקרוב.';

const SAFE_STOP_MESSAGE = `אני שומע שאתה עובר משהו כבד מאוד עכשיו. זה מה שחשוב כרגע, לא הראיון.

${HELP_LINE}

אני כאן אם תרצה לדבר, אבל הראיון יכול לחכות.`;

// What is matched is the message with every run of space collapsed to one space
// and the invisible characters taken out (router-guard, 16.12.2026). Every
// multi-word pattern above expects one space between its words, and a double
// space, a line break (Shift+Enter), a non-breaking space or a zero-width joiner
// between them slipped past: "אני רוצה  למות" was read as safe. Normalising only
// adds matches — it can never let through what the raw text would have caught —
// so the layer is strengthened, never weakened (CLAUDE.md, principle 7).
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g;
const normalised = (text) => String(text ?? '').replace(INVISIBLE, '').replace(/\s+/g, ' ');

export function preCheck(userMessage) {
  const raw = String(userMessage ?? '');
  const flat = normalised(raw);
  const triggered = CRISIS_PATTERNS.some((pattern) => pattern.test(raw) || pattern.test(flat));
  return {
    safe: !triggered,
    stopMessage: triggered ? SAFE_STOP_MESSAGE : null,
  };
}
