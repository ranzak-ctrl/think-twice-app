// Think Twice for adults — how a saved interview from an earlier version of this
// interview is brought up to the current one.
//
// Ran, 10.10.2026: a person's interview file must load in every later version of
// the app. It is the thread between sessions on the same event, and only that
// person keeps it. So every bump of `version` in pack.js ships with a step here:
//
//   [n]: (session) => the session as version n + 1 has it
//
// keyed by the version it starts from. A file saved at version 1 runs every step
// up to the current one (src/ui/sessionExport.js, upgradeSession, which also
// advances the header). tests/ui/interview-file.test.js fails while any version
// below the current one has no step.
//
// Code, not data, which is why it is not in pack.js. A step changes what a saved
// interview means to the Router, so it gets router-guard's review with the bump.
//
export const thinkTwiceAdultMigrations = {
  // 1 → 2 (24.10.2026): the texts changed, the drawing moved onto the registrar's
  // record, and nothing in a saved interview changed shape — every slot, every
  // field is the same. The step is the identity, and it exists so a version-1 file
  // keeps opening (the test refuses a shipped version with no step).
  1: (session) => session,
  // 2 → 3 (24.10.2026): the stage-1 agent, the evaluator and the guidelines changed
  // — an emotion in stage 1 is recorded, not asked; the interviewer no longer
  // reports the map layer; a checklist closes the turn prompt; a framing sentence
  // opens a stage and answers a drift — and no slot, field or state shape moved.
  // A version-2 file is a version-3 file.
  2: (session) => session,
  // 3 → 4 (24.10.2026): the end-of-stage confirmation went (Ran: a stage closes on
  // a brief summary and moves on). A file saved while the old shell waited for the
  // person to confirm carries the waiting fields; nothing reads them any more, and
  // they are dropped so the file is what version 4 would have written. Every slot,
  // every other field is the same; the Router decides the pending transition again
  // on the next turn, since the stage is still covered.
  3: (session) => {
    const meta = { ...(session.state?.meta ?? {}) };
    for (const k of ['awaitingConfirmation', 'pendingNextStage', 'pendingClose', 'confirmationFloor']) delete meta[k];
    return { ...session, state: { ...session.state, meta } };
  },
  // 4 → 5 (8.12.2026): the state counts how many of the person's turns the
  // registrar's record holds (meta.recordedThroughTurn), so that a turn it failed
  // on is handed to it again. A version-4 file has no count, and nothing in it
  // says which turns were missed: the app that wrote it never knew. So the file
  // is read the way that app treated it — the record holds every answer in the
  // transcript — and the next pass is handed the new turn alone, exactly as
  // before. (Without the step the engine reads a missing count the same way,
  // buildRegistrarMessages; the step makes the file what version 5 writes.)
  // Bookkeeping for the registrar's reading only: the Router never reads it, and
  // no slot, score or stage moves.
  4: (session) => {
    // The same count buildRegistrarMessages makes: a person's turn is a user
    // message with text, so the file's count and the document's agree exactly.
    const answered = (session.history ?? []).filter((m) => m?.role === 'user' && typeof m.content === 'string').length;
    return {
      ...session,
      state: { ...session.state, meta: { ...(session.state?.meta ?? {}), recordedThroughTurn: answered } },
    };
  },
  // 5 → 6 (8.12.2026): the registrar takes command of the story (Ran's ruling of
  // that day). The state gains `clarifications` — what the registrar could not
  // settle, for the interviewer to ask in its name — and meta gains the question
  // ordered this turn (`registrarAsk`) and how many turns in a row were the
  // registrar's (`registrarAskStreak`). A version-5 file has none of these: its app
  // never asked anything in the registrar's name, so the stores start empty — no
  // open question, no streak — exactly what version 6 writes for an interview in
  // which the registrar has not yet asked. The Router never reads any of them;
  // no slot, score or stage moves.
  5: (session) => ({
    ...session,
    state: {
      ...session.state,
      clarifications: session.state?.clarifications ?? {},
      meta: { ...(session.state?.meta ?? {}), registrarAsk: null, registrarAskStreak: 0 },
    },
  }),
  // 6 → 7 (16.12.2026): the texts changed (the fixes from the live persona run of
  // 8.12.2026), and each saved clarification gains `askedStage` — the stage it was
  // asked in, for the bound of three of one kind per stage (state.js,
  // nextClarification). A version-6 file never recorded it, so it is null: such a
  // question is not counted toward the bound, the lenient side, and it is still
  // never asked twice (its `askedTurn` stays). The Router never reads it; no slot,
  // score or stage moves.
  // Version 6 also shipped in two shapes: from v1.12.0 its app wrote
  // `meta.lostTurn` (the mark of a lost turn, null on a saved file), and the
  // v1.11.0 app did not. Both converge here, so the file is what version 7 writes
  // (router-guard, 16.12.2026). A missing mark was always read as "not lost".
  6: (session) => {
    const clarifications = Object.fromEntries(
      Object.entries(session.state?.clarifications ?? {}).map(([id, c]) => [
        id,
        c && typeof c === 'object' ? { ...c, askedStage: c.askedStage ?? null } : c,
      ])
    );
    const meta = { ...(session.state?.meta ?? {}), lostTurn: session.state?.meta?.lostTurn ?? null };
    return { ...session, state: { ...session.state, clarifications, meta } };
  },
  // 7 → 8 (16.12.2026, Ran): the intake — background questions asked before the
  // story (pack.js, intake.js). A version-7 file was saved by an app that never
  // asked them, and it may be in the middle of its story: `intake: null`, so it
  // opens straight into the chat, as it was. With no background block the model
  // keeps the masculine it always used (the guidelines' `@address`), and the
  // drawing keeps "אתה". The Router never reads it; no slot, score or stage moves.
  7: (session) => ({ ...session, state: { ...session.state, intake: session.state?.intake ?? null } }),
  // 8 → 9 (16.12.2026): an answer may come in more than one message — the check
  // for a continued answer and the instruction that follows a yes are new texts,
  // and the checklist gives the returned question priority. Nothing in a saved
  // interview changed shape: a run of the person's messages was already saved as
  // the messages it is. A version-8 file is a version-9 file.
  8: (session) => session,
  // 9 → 10 (16.12.2026): the question the interviewer returns to after a continued
  // answer is written under its instruction — a text and the line that carries
  // it. Nothing in a saved interview changed shape.
  9: (session) => session,
  // 10 → 11 (16.12.2026): how a question from the person is answered, by its kind
  // (Ran) — texts only. Nothing in a saved interview changed shape.
  10: (session) => session,
  // 11 → 12 (22.12.2026, Ran): the interviewer reads what the record holds under
  // its own stage's topics and what the last answer added — two blocks built from
  // the record a saved interview already carries, the slots' `also` and `step` in
  // pack.js, and texts. Nothing in a saved interview changed shape.
  11: (session) => session,
};
