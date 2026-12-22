// Think Twice for adults — the interview pack.
//
// docs/interview-platform-plan.md: the engine holds the craft of interviewing and
// knows no topic; a pack holds the professional model of ONE interview. This file
// is that model's structure, written as data.
//
// ── IT IS DATA, AND THAT IS THE CONTRACT ──
// No functions, no imports, nothing that does not survive JSON.stringify. A pack
// is what an interview editor will read and write, and what the engine validates
// before it runs one (core/pack.js, validatePack). Behaviour is never written
// here: a stage NAMES a component from the engine's closed catalog and sets its
// parameters, and the engine owns what the component does — principle 1, "the
// model proposes, the code decides", one level up: the pack configures, the
// engine decides. tests/core/pack.test.js fails if this stops being plain data.
//
// ── EVERYTHING THE ENGINE KNOWS ABOUT THESE SEVEN STAGES IS HERE ──
// Phase 1 moved the configuration out in three slices, each guarded by
// tests/core/prompt-fingerprint.test.js (docs/interview-platform-plan.md, phase 1).
// The last one (10.10.2026) took the turn loop off the number seven: which slot is
// barred or a mind, where the cast is gated, where intensity is measured and how
// the map lays the story out used to be constants in session.js, vocabulary.js,
// state.js and storyMap.js, and are now the flags, components and `map` below.
// What the engine still holds in Hebrew is its own craft — the summary and opener
// mechanics, the fallbacks — and it moves with the craft/content split of phase 2.
//
// ── WHO OWNS WHAT HERE ──
// Two kinds of content share this file. The labels and signposts are Natali's
// wording. The routing numbers, `requires` and the components are the Router's
// rules — tests/transitions/router.test.js pins every one of them, so an edit
// here fails the matrix until the change is made on purpose. Any change to this
// file gets router-guard's review, as a change to router.js would (Ran, 9.10.2026).
//
// Clinical source of truth: the "Think Twice" Drive folder, and
// docs/transition-protocol.md for the slots and the transition rules.

export const thinkTwiceAdult = {
  // Who this interview is. The id is fixed: exports and code refer to it, so it
  // never changes. The name is for people — it heads every export, and the guide's
  // interview picker will show it (plan §2א). Ran named both models on 9.10.2026:
  // "Think Twice · אישי" for this one, "Think Twice · הורים" for the parents'. The
  // version goes up whenever this file or the interview's texts change in a way an
  // analysis of a run would need to know about.
  id: 'think-twice-adult',
  name: 'Think Twice · אישי',
  // 2 (24.10.2026): the interviewer's texts changed — no routine restating, one
  // question per turn, the headers no longer reach the model — and the drawing is
  // the registrar's record. 3 (24.10.2026, later that day): an emotion in stage 1
  // is recorded, not asked; the evaluator stops reporting the map layer; a
  // checklist closes the turn prompt. 4 (24.10.2026, night): a stage closes on a
  // brief summary and moves on — no confirmation; the saved state loses the four
  // waiting fields (migrations.js, step 3). The state's shape did not change in
  // 2 and 3. 5 (8.12.2026): the registrar reads the transcript as a document it is
  // not a party to, and is handed again the turns an earlier pass failed on (its
  // text, v3); the saved state counts how many of the person's turns the record
  // holds (meta.recordedThroughTurn; migrations.js, step 4). No stage, slot,
  // threshold or dependency moved. 6 (8.12.2026, Ran's ruling of that day): the
  // registrar takes command of the story — it reports what it could not settle
  // (`clarifications`) and the interviewer is made to ask it; the registrar sees
  // the ids of what it recorded; the drawing says who did what to whom. The saved
  // state gains `clarifications` and two bookkeeping fields in meta (its text, v4;
  // migrations.js, step 5). Again no stage, slot, threshold or dependency moved.
  // 7 (16.12.2026, the fixes from the live persona run of 8.12): the interviewer is
  // told which slots of its stage are untouched and which questions it asked
  // before its window; it never talks about the format; one question is one
  // question word; the registrar sees what it settled, raises no twin of it, and
  // commands up to four turns in a row (Ran); stage 2 carries Natali's two rules
  // (§6). The saved clarifications gain `askedStage` (migrations.js, step 6). No
  // stage, slot, threshold or dependency moved. 8 (16.12.2026, Ran): the intake —
  // six background questions before the story, below; the saved state gains
  // `intake` (migrations.js, step 7: a file from before it goes straight to the
  // chat). No stage, slot, threshold or dependency moved. 9 (16.12.2026, Natali's
  // 23.11 ruling, Ran's three layers): an answer may come in more than one message
  // — a small check (its text, `continuation`) asks whether a message after the
  // question continues the answer before it, and on a yes the interviewer is told
  // to take it in and return to its question (`continuationNote`; the checklist,
  // v9, gives that question priority). The saved state did not change shape
  // (migrations.js, step 8). No stage, slot, threshold or dependency moved.
  // 10 (16.12.2026, the same day, after a live probe): the interviewer returned to
  // its question on 4 of 9 continued answers, so the question itself is written
  // under the instruction (continuation-note v2; promptBuilder renderContinuation).
  // Nothing saved changed shape (migrations.js, step 9). 11 (16.12.2026, Ran's
  // three rulings of that day): a question from the person is never left without
  // an answer, given before the next question by its kind — the process ("ומה
  // עכשיו?" included: where we are and what is next, or the whole path on request,
  // from the new `interview_path:` line), the question asked, an opinion or advice
  // (understanding, never a position; for advice, the hope that they will find
  // their own way), the world (no such knowledge), "was I understood" (a reflection
  // to confirm or correct, the turn's question), frustration (empathy) — even when
  // it may be avoidance: a closed question comes after the answer, not instead of
  // it. In super.md @person-asks and @untouched-slots, the adult @echo and
  // @checklist, and resistance.md. Nothing saved changed shape (migrations.js,
  // step 10). 12 (22.12.2026, Ran's ruling of that day): at the start of every turn
  // the interviewer has, beside the whole story, what the record already holds
  // under the topics of its own stage and what the last answer added
  // (core/stagePicture.js), so nothing already told is asked again and the next
  // question rests on what is known. For that the slots below say two things about
  // themselves: `also` — another slot whose recorded material is the same topic —
  // and `step` — a move the stage makes whatever was said before it. The texts
  // say what the interviewer does with both, and hold the next question to two
  // tests (the person hears they were listened to; it draws what the story still
  // needs). The registrar files content, never a score: the stage's interviewer
  // still scores each slot and the Router still decides. Nothing saved changed
  // shape (migrations.js, step 11). No stage, slot, threshold or dependency moved.
  version: 12,

  // ── THE INTAKE (Ran, 16.12.2026; src/core/intake.js) ──
  // Asked before stage 1, one question at a time, each alone in the grey box with
  // its answer under it — no chat. Ran's order and wording. A text is a string, or
  // one per form of address once the gender question has set it. `probe`: the
  // intake agent reads the answer, and when the person started telling the story
  // the redirect line is shown before the next question; what they told is kept
  // for the registrar. `map`: where the answer shows in the drawing from the end
  // of the intake (Ran, 16.12.2026: "פרטי ה intake כבר מופיעים באיור") — the event
  // as its heading, the facts under it, the name and age beside the person. The
  // words are interface copy for the person, like the signposts below, and wait
  // on Natali's review (questions-for-natali).
  intake: {
    questions: [
      // Like a nickname: in the tab and the person's encrypted file only, deleted
      // at the end, withheld from every other file (Ran, 16.12.2026).
      { id: 'name', kind: 'text', label: 'שם', ask: 'איך קוראים לך?', map: 'self', private: true },
      {
        id: 'gender',
        kind: 'choice',
        label: 'מגדר',
        ask: 'מה המין שלך?',
        address: true,
        options: [
          { id: 'male', text: 'זכר', address: 'male' },
          { id: 'female', text: 'נקבה', address: 'female' },
          { id: 'other', text: 'אחר', address: 'neutral', other: true },
          { id: 'undisclosed', text: 'לא מעוניין/ת לענות', address: 'neutral' },
        ],
      },
      {
        id: 'age',
        kind: 'text',
        label: 'גיל',
        ask: { male: 'בן כמה אתה?', female: 'בת כמה את?', neutral: 'מה הגיל שלך?' },
        numeric: true,
        map: 'self',
      },
      { id: 'event', kind: 'text', label: 'האירוע', ask: 'על איזה אירוע אנחנו מדברים? (בשורה אחת)', probe: true, map: 'title' },
      { id: 'when', kind: 'text', label: 'מתי', ask: 'מתי הוא התרחש?', probe: true, map: 'fact', mapLabel: 'מתי' },
      {
        id: 'reacted',
        kind: 'choice',
        label: 'האם כבר הגיב',
        ask: 'האם כבר הגבת?',
        map: 'fact',
        mapLabel: 'כבר הגבת?',
        options: [
          { id: 'yes', text: 'כן' },
          { id: 'no', text: 'לא' },
          { id: 'followup', text: 'כן, אבל נדרשת תגובת המשך' },
        ],
      },
    ],
    redirect: 'אני רוצה לשמוע הכל, אבל לפני שנתחיל אני רוצה קצת רקע.',
  },

  // The Router's numbers. Each is a pack decision; none is clinically validated
  // beyond what docs/questions-for-natali.md records (§1 load guard; the §13 grace went with the confirmation step on 24.10.2026).
  routing: {
    softThreshold: 0.8,  // share of core slots at 2 for the soft path
    saturationLimit: 2,  // consecutive turns with no new information
    loadGuard: 20,       // TEMPORARY backstop — placeholder, questions-for-natali §1; see router.js
  },

  // Order is the interview's order. A stage's key is `stage{n}` by position: the
  // StateDocument, exports and every "stageN.slot" reference are keyed that way,
  // so the key is a fact of the export format and validatePack holds it.
  //
  // `label` is what the stage rail shows the person; `signpost` is the static
  // fallback when a generated opener fails. Both are Natali's register and must
  // never carry a stage number or a clinical term. Since 31.10.2026 a signpost is a
  // frame and the stage's first question: the summary it follows asks nothing
  // (Ran, 24.10.2026), so without the question the turn would end without one. `name` is the stage's working
  // name for the guide panel — clinical shorthand a tester reads, never the person.
  //
  // A slot's flags are clinical rules, not display settings:
  //   barred — the wound and the ADHD pattern are never drawn or recited to the
  //            person (CLAUDE.md "כללים קליניים — שלב 2"; Natali, 14.8.2026). They
  //            are still stored, scored and probed — stage 2 needs them.
  //   mental — a mind, which alone can be "about" something (docs/event-vocabulary.md).
  stages: [
    {
      key: 'stage1',
      name: 'עובדות',
      label: 'מה קרה',
      slots: [
        { id: 'trigger' },
        { id: 'timeline' },
        { id: 'actors' },
        { id: 'status' },
        // The same topic as stage 4's, and the registrar files a reaction under
        // one of the two whatever stage the interview is in (a saved live run of a
        // fictional interview has four under each). Each stage's interviewer
        // reads the other's: it must not ask for the reaction because the
        // registrar filed it as the other stage's.
        { id: 'auto_reaction', also: ['stage4.auto_reaction'] },
      ],
      // No advance on a muddled cast; the code derives `actors` from its clarity.
      components: [{ type: 'castClarity', slot: 'actors' }],
    },
    {
      key: 'stage2',
      name: 'פרשנות',
      label: 'איך הבנת את זה',
      signpost: 'מיפינו את מה שקרה. עכשיו אני רוצה להבין איך אתה רואה את זה — מה לדעתך הוביל לזה?',
      slots: [
        { id: 'causal', mental: true },
        { id: 'meaning', mental: true },
        { id: 'wound', mental: true, barred: true },
        { id: 'adhd_pattern', mental: true, barred: true },
      ],
    },
    {
      key: 'stage3',
      name: 'רגש',
      label: 'מה הרגשת',
      signpost: 'הבנו איך אתה רואה את זה. עכשיו בוא נראה מה הרגשת — מה עלה בך באותו רגע?',
      // `intensity` is a step: it is the baseline the stage-5 measure is read
      // against, taken here whatever number came up while telling the story. An
      // interim, and the safe side of a doubt (questions-for-natali §28, 2א).
      // The two read each other: an emotion is one entity that carries its name
      // and its number, filed under one of the two (a saved live run of a
      // fictional interview has the word under `intensity`), and the interviewer
      // must not ask for the one because the registrar filed it as the other.
      slots: [
        { id: 'emotion', mental: true, also: ['stage3.intensity'] },
        { id: 'intensity', step: true, also: ['stage3.emotion'] },
        { id: 'past_echo', mental: true },
      ],
      // The baseline of the emotion delta (רף הקבלה: "דלתא רגש נרשמת בכל ראיון מלא").
      components: [{ type: 'intensity' }],
    },
    {
      key: 'stage4',
      name: 'תגובה',
      label: 'איך הגבת',
      signpost: 'זיהינו את הרגש. עכשיו בוא נדבר על התגובה — מה רצית לעשות באותו רגע?',
      slots: [{ id: 'auto_reaction', also: ['stage1.auto_reaction'] }, { id: 'planned_reaction', mental: true }],
    },
    {
      key: 'stage5',
      name: 'פרשנות חלופית',
      label: 'זווית אחרת',
      signpost: 'הבנו את התגובה. עכשיו בוא ננסה לראות את זה מנקודת מבט אחרת — איך זה נראה מהצד של מי שהיה מולך?',
      slots: [
        { id: 'perspective', mental: true },
        { id: 'intention', mental: true },
        // Two moves of this stage (Ran's limit 2, 22.12.2026): the other reading
        // as a sentence that starts "הוא/היא", and the emotion measured again after
        // the other side was seen — read against what stage 3 heard.
        { id: 'alt_formulation', mental: true, step: true },
        { id: 're_emotion', mental: true, step: true, also: ['stage3.emotion', 'stage3.intensity'] },
      ],
      requires: ['stage2'],
      loadGuard: 15, // TEMPORARY backstop — placeholder, questions-for-natali §1
      // The re-measure: the same feeling, after the move out of self.
      components: [{ type: 'intensity' }],
    },
    {
      key: 'stage6',
      name: 'חלופות',
      label: 'מה אפשר לעשות',
      signpost: 'יש לנו תמונה רחבה יותר. בוא נחשוב מה עוד אפשר לעשות — מה האפשרות הראשונה שעולה לך?',
      slots: [
        // A step, as an interim (router-guard, 22.12.2026): what the person
        // already said they are weighing (stage 4), and what they did on the
        // spot, is BACKGROUND for this stage's question. The stage still asks for
        // the options, and the basket is filled only from what is said here, as
        // before. Without the mark the slot would be scored from what was said
        // earlier, the stage could close with an empty basket, and the board
        // would be built on nothing. Whether an option told before this stage
        // reaches the board without being said again is Natali's to answer
        // (questions-for-natali §28, 3).
        { id: 'alternatives', step: true, also: ['stage4.planned_reaction', 'stage4.auto_reaction', 'stage1.auto_reaction'] },
        // Checked explicitly, and born of the other reading: two moves.
        { id: 'zero_action', step: true },
        { id: 'alt_from_transform', step: true, also: ['stage5.alt_formulation'] },
      ],
      components: [{ type: 'collector' }],
    },
    {
      key: 'stage7',
      name: 'הכרעה',
      label: 'מה תבחר',
      signpost: 'יש לנו אפשרויות על השולחן. הגיע הזמן לבחור — מה אתה רוצה שיקרה בסוף?',
      slots: [
        // The decision's own moves: the goal is asked before the board whatever
        // the person wanted earlier, and the choice and its test are made here.
        { id: 'goal', mental: true, step: true },
        { id: 'board_presented' },
        { id: 'sharp_decision', step: true },
        { id: 'package_test', step: true },
      ],
      // The goal gates the board, not entry here — it is this stage's first question.
      requires: ['stage6'],
      components: [{ type: 'decision' }],
    },
  ],

  // The story map (storyMap.js). `narrative` is the order slots are laid out in
  // until the person says what led to what — the interview's own arc, event →
  // interpretation → feeling → what was done, and only a fallback: an edge he
  // stated always outranks it. Stages 6 and 7 are not on it: the alternatives and
  // the decision belong to the decision board, which has rules of its own
  // (design/brief.md:62 — nothing ranks, stars or pre-selects an option).
  // `timeline` is the slot whose certainty re-forms the map from a scene into a
  // journey — "then timing arrives" (Ran, 4.9.2026).
  map: {
    // The drawing is the registrar's record (Ran, 24.10.2026): the cubes, their
    // order and their links come from what the registrar wrote down, not from what
    // the interviewer reports in the same turn as its question.
    source: 'record',
    narrative: [
      { kind: 'fact', slots: ['stage1.trigger', 'stage1.timeline', 'stage1.status'] },
      { kind: 'thought', slots: ['stage2.causal', 'stage2.meaning'] },
      { kind: 'feeling', slots: ['stage3.emotion', 'stage3.past_echo'] },
      { kind: 'action', slots: ['stage1.auto_reaction', 'stage4.auto_reaction'] },
      { kind: 'plan', slots: ['stage4.planned_reaction'] },
      { kind: 'other', slots: ['stage5.perspective', 'stage5.intention', 'stage5.alt_formulation'] },
    ],
    timeline: 'stage1.timeline',
  },
};
