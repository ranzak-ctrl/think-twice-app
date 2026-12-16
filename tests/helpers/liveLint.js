// Turn lint for the live tests (the turn-lint skill; tests/lint/turn-lint.test.js
// has the same rules for the mock runs). One interviewer reply in, a list of
// issues out — empty when the turn is clean.

import { preambleSentences, PREAMBLE_MAX, countQuestions } from '../../src/adapters/model.js';

// 'JSON' is the instrument showing: on the first live run the interviewer answered
// a complaint with "לא, אני לא מחזיר JSON עכשיו" (critic, turn 8), which no other
// rule caught. "ההודעה הקודמת שלי" is the same leak in other words (production,
// 16.12.2026: "ההודעה הקודמת שלי לא נשלחה בצורה הנכונה").
export const FORBIDDEN_TERMS = [
  'פרשנות חלופית',
  'תגובה אדפטיבית',
  'שלב 1',
  'שלב 2',
  'שלב 3',
  'שלב 4',
  'שלב 5',
  'שלב 6',
  'שלב 7',
  'כדאי לך',
  'אני ממליץ',
  'הייתי עושה',
  'אפשר לדבר על',
  'רוצה שנמשיך',
  'על מה תרצה לדבר',
  'מה תרצה לעשות',
  'JSON',
  'ההודעה הקודמת שלי',
  'מוגלה',
  'הפרעת קשב',
];

export const forbidden = (text) => FORBIDDEN_TERMS.filter((t) => String(text).includes(t));

// What lint says of one interviewer reply. A transition reply is a summary and an
// opener in one message (session.js: `${summary}\n\n${opener}`), so one question
// still, and the sentences before it are counted in the opener alone: the summary
// is the stage's recap, not a preamble. The board's reply is exempt from the one
// question, and so is the reply that ends the interview (`closing`): it says
// goodbye, it asks nothing.
export function lintTurn(reply, { board = false, closing = false, transition = false } = {}) {
  const issues = [];
  const text = String(reply ?? '');
  const q = countQuestions(text);
  if (!board && !closing && q !== 1) issues.push(q === 0 ? 'no_question' : 'two_questions');
  if ((board || closing) && q > 1) issues.push('two_questions');
  const opener = transition ? text.slice(text.lastIndexOf('\n\n') + 1) : text;
  if (!board && !closing && preambleSentences(opener) > PREAMBLE_MAX) issues.push('long_preamble');
  for (const t of forbidden(reply)) issues.push(`forbidden:${t}`);
  return issues;
}
