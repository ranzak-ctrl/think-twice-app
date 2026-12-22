// A lost turn on screen (session.js returns `lost`): the interviewer's call did
// not survive, nothing the Router reads has moved, and the person is owed a way
// forward that is not an error in the interviewer's voice. The shell keeps the
// person's message in the transcript and puts a NOTICE under it — a technical
// line, with a way to send the same words again. A notice is a history entry of
// its own role, so the model never reads it (promptBuilder.formatHistory keeps
// only what the two speakers said, and the registrar's document picks speakers by
// role), and so a saved file that holds one shows it again as a notice.
//
// Pure functions over the history array, so the shell's two paths — a new message
// and "send again" — share one truth about where the person's last words are.

export const isNotice = (m) => m?.role === 'notice';

// The history without the notice(s) at its end — what a reply, or a fresh notice,
// is appended to. A notice elsewhere in the transcript is history and stays.
export function withoutTrailingNotice(history) {
  let end = history.length;
  while (end > 0 && isNotice(history[end - 1])) end -= 1;
  return end === history.length ? history : history.slice(0, end);
}

// What "send again" sends: the person's last message, with the history before it,
// exactly as the first attempt had them. Only while a notice is the last thing on
// screen — once the person writes something else, that message is the turn.
export function retryTarget(history) {
  if (!history.length || !isNotice(history[history.length - 1])) return null;
  const spoken = withoutTrailingNotice(history);
  const idx = spoken.length - 1;
  if (idx < 0 || spoken[idx].role !== 'user') return null;
  return { before: spoken.slice(0, idx), text: spoken[idx].content };
}

// What the shell keeps of a lost turn for the turn after it (engine.js, the
// `baseline` of runTurn): the `since` the lost turn returned — the state it
// started from, and what its registrar pass knew. The engine works the next
// turn's "what the last answer added" from it, so that what the registrar wrote
// on the lost turn is still on the list the interviewer finally reads.
//   · a turn that was lost keeps what it returned; when it returned none (no
//     list was worked out: a file opened with a lost turn pending, a pack with
//     no registrar), what was kept before it stays;
//   · a locked door changes nothing: the turn never ran;
//   · any other turn went through, and nothing is kept.
// Opening a file drops it too (App.jsx, applyOpened): it belonged to the
// interview the file replaces. In memory only, like everything of the interview.
export function keptAfter(kept, { lost = false, unauthorized = false, since = null } = {}) {
  if (lost) return since ?? kept ?? null;
  if (unauthorized) return kept ?? null;
  return null;
}
