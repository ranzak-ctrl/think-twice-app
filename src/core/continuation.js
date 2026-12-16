// ── AN ANSWER THAT COMES IN MORE THAN ONE MESSAGE ──
// Natali, 23.11.2026 (docs/fix-plan-2026-11-23.md, ה3): "לפעמים מרואיין יענה על
// אותה שאלה בשני פרומפטים שונים שמתייחסים לאותה שאלה. אתה חייב לזהות את זה."
// Ran approved three layers on 16.12.2026. Two belong to the shell
// (src/ui/gather.js): the call waits for a pause in the person's writing, and a
// message sent while the model is working cancels the call and goes with the one
// before it. This module is the third: a message that arrives AFTER the
// interviewer has asked its next question, and still continues the answer before
// it. On Natali's run it was "ו[רגש נוסף]", some 24 seconds after the question,
// which no pause could have caught.
//
// A small call reads three things — the person's answer, the interviewer's
// question after it, and the new message — and says whether the new message
// continues the answer rather than answering the question. When it does, the
// interviewer is told, hidden, to take in what was added and return to its own
// question (prompts.continuationNote, promptBuilder.js). The model proposes; the
// code decides what the interviewer is told. The Router reads the same thing on
// that turn either way: the turn is scored and counted like any other, and a
// registrar's question the yes puts off still counts as asked (session.js). The
// question is put off once at most and asked the next time, so afterwards the
// check can postpone a transition by a turn for each question it put off, inside
// rule 3's limit, and never bring one sooner.
//
// Portable like the rest of the core: the call is the injected `complete`.

// Each part handed to the check is cut at this many characters: what decides
// continuation is how a message begins and what it adds, not a long story.
export const CONTINUATION_TEXT_MAX = 1200;

// The person's words cannot write the document's structure (as in the registrar's
// transcript, promptBuilder.js): only these three tags are touched.
const TAGS = /<(\/?)(answer|question|message)>/gi;
const inert = (text) => String(text).replace(TAGS, '‹$1$2›');
const clip = (text) => (text.length > CONTINUATION_TEXT_MAX ? `${text.slice(0, CONTINUATION_TEXT_MAX)}…` : text);
// The answer and the question are cut from the front: an answer is continued
// where it ended, and the interviewer's message ends with its question — a
// stage's summary and opener put the question last (prompt-editor, 16.12.2026).
const clipEnd = (text) => (text.length > CONTINUATION_TEXT_MAX ? `…${text.slice(-CONTINUATION_TEXT_MAX)}` : text);

// What the check reads, from a history that ends on the person's new message(s):
//   now      — the person's messages after the interviewer's last one (a batch
//              the shell gathered, or the words before and after a lost turn);
//   question — the interviewer's last message;
//   answer   — the person's messages before it.
// Null when there is nothing to continue: the interview's first answer, or no
// message of the interviewer's between the two. Notices of a lost turn are the
// shell's and are skipped, as the model never sees them (formatHistory).
export function continuationContext(history) {
  const said = (history ?? []).filter(
    (m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()
  );
  let i = said.length - 1;
  const now = [];
  while (i >= 0 && said[i].role === 'user') now.unshift(said[i--].content.trim());
  if (!now.length || i < 0) return null;
  const question = said[i].content.trim();
  while (i >= 0 && said[i].role === 'assistant') i--;
  const answer = [];
  while (i >= 0 && said[i].role === 'user') answer.unshift(said[i--].content.trim());
  if (!answer.length) return null;
  return { answer: answer.join('\n'), question, now: now.join('\n') };
}

// The check's one message: a document with three parts, not a conversation the
// model is a party to (the lesson of the registrar, 8.12.2026).
export function continuationMessages(ctx) {
  const part = (tag, text, cut = clip) => `<${tag}>\n${inert(cut(text))}\n</${tag}>`;
  return [
    {
      role: 'user',
      content: [part('answer', ctx.answer, clipEnd), part('question', ctx.question, clipEnd), part('message', ctx.now)].join('\n'),
    },
  ];
}

// { "continuation": true } and nothing else reads as a continuation. Anything
// unreadable is "no": the message is then an answer, as it was before this layer.
export function parseContinuation(raw) {
  return readContinuation(raw) === true;
}
// true, false, or null when the reply holds no readable answer at all — which
// the check reports, so a broken text cannot switch this layer off unseen.
export function readContinuation(raw) {
  try {
    const m = String(raw ?? '').match(/\{[\s\S]*\}/);
    const obj = m ? JSON.parse(m[0]) : null;
    return obj && typeof obj === 'object' && typeof obj.continuation === 'boolean' ? obj.continuation : null;
  } catch {
    return null;
  }
}

// One small call. It never stops a turn: a call that fails, or a reply that
// cannot be read, leaves the message an answer, and the failure goes to the
// error report like the registrar's. An interview whose texts do not include the
// check never calls it.
export async function checkContinuation({ history, prompts, complete, stage }) {
  const text = typeof prompts?.continuation === 'string' ? prompts.continuation.trim() : '';
  if (!text) return { continuation: false, ran: false, usage: null, failure: null };
  const ctx = continuationContext(history);
  if (!ctx) return { continuation: false, ran: false, usage: null, failure: null };
  let out;
  try {
    out = await complete({ stage, systemPrompt: text, messages: continuationMessages(ctx), mode: 'continuation' });
  } catch (err) {
    return {
      continuation: false,
      ran: true,
      usage: null,
      // A fixed line, not the exception's own message: a parser's error can quote
      // the reply it choked on, and the report carries no interview content.
      failure: { kind: 'exception', status: null, requestId: null, stage, mode: 'continuation', attempt: 1, detail: 'the continuation call threw' },
    };
  }
  if (!out?.ok) {
    return { continuation: false, ran: true, usage: out?.usage ?? null, failure: out?.aborted ? null : out?.failure ?? null };
  }
  const read = readContinuation(out.raw ?? out.message);
  if (read === null) {
    // Metadata only: the reply itself is the model's, and stays out of the report.
    return {
      continuation: false,
      ran: true,
      usage: out.usage ?? null,
      failure: { kind: 'unreadable', status: null, requestId: out.requestId ?? null, stage, mode: 'continuation', attempt: 1, detail: 'the check answered no {"continuation": true|false}' },
    };
  }
  // The question the person was asked, for the interviewer's instruction on a yes
  // (promptBuilder.js, renderContinuation): its own words, in memory only.
  return { continuation: read, ran: true, usage: out.usage ?? null, failure: null, question: ctx.question };
}
