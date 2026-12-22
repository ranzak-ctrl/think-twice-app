import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import Chat from './Chat.jsx';
import Intake from './Intake.jsx';
import { reportFailure } from '../adapters/errorReport.js';
import GuidePanel from './GuidePanel.jsx';
import StageRail from './StageRail.jsx';
import StoryMap from './StoryMap.jsx';
import { serializeMap, rasterize, withTextOf } from './mapExport.js';
import ConfirmDialog from './ConfirmDialog.jsx';
import EndScreen from './EndScreen.jsx';
import { Logo, Download, Upload, Gauge, MapSketch, Exit } from './icons.jsx';
import { importState } from '../core/state.js';
// The interview — pack, texts and model adapter, composed once (interview.js).
import { interview, interviewMigrations, interviewCopy } from './interview.js';
import {
  buildSessionExport,
  buildInterviewFile,
  importCompatibility,
  interviewHeader,
  upgradeSession,
} from './sessionExport.js';
import { sealInterview, openInterviewFile, isSealedFile, interviewFileName, FILE_EXTENSION } from '../adapters/interviewFile.js';
import { mailAvailable, sendInterviewMail } from '../adapters/interviewMail.js';

// Mail from the end screen: the adapter, handed down so EndScreen stays free of it.
const MAIL = { available: mailAvailable, send: sendInterviewMail };
import { APP_VERSION } from '../adapters/appVersion.js';
import { chooseModel } from '../adapters/model.js';
import { rewriteTurn, buildRevision } from './rewriteTurn.js';
import { withoutTrailingNotice, retryTarget, keptAfter } from './lostTurn.js';
import { createGatherer, pendingTurn } from './gather.js';

// The notice under messages that never reached the interviewer (a file saved
// while they waited to go). Interface copy: the model never reads it.
const UNSENT_NOTICE = 'ההודעה האחרונה שלך עוד לא נשלחה למראיין.';
import { textFor, WITHHELD } from '../core/intake.js';

// Why an export was not loaded — said plainly to whoever chose the file.
const IMPORT_REFUSAL = {
  'other-interview': (f) => `הקובץ הזה הוא ייצוא של ראיון אחר (${f.name}), ולכן אי אפשר לטעון אותו כאן.`,
  'other-version': (f) => `הקובץ הזה נוצר בגרסה אחרת של הראיון (גרסה ${f.from}, והנוכחית ${f.current}), ולכן אי אפשר לטעון אותו.`,
  'no-header': () => 'הקובץ הזה נוצר בגרסה ישנה של האפליקציה, ולכן אי אפשר לטעון אותו.',
};

// Why a person's encrypted file did not open. Theirs is the only copy, so each
// message says what is wrong with the file — or that the fault is ours.
const OPEN_REFUSAL = {
  // The function (api/interview-file.js)
  tampered: () => 'הקובץ הזה פגום או ששונה, ולכן אי אפשר לפתוח אותו.',
  'not-a-file': () => 'הקובץ הזה פגום או ששונה, ולכן אי אפשר לפתוח אותו.',
  'unknown-key': () => 'הקובץ הזה לא נוצר באפליקציה הזו, ולכן אי אפשר לפתוח אותו כאן.',
  'newer-file': () => 'הקובץ הזה נוצר בגרסה חדשה יותר של האפליקציה. רענן את הדף ונסה שוב.',
  'not-configured': () => 'פתיחת קבצים לא זמינה כרגע. נסה שוב מאוחר יותר.',
  'too-large': () => 'הקובץ גדול מדי, ולכן אי אפשר לפתוח אותו.',
  network: () => 'בעיית תקשורת. בדוק את החיבור לאינטרנט ונסה שוב.',
  // What is inside (sessionExport.js, upgradeSession)
  'other-interview': (f) => `הקובץ הזה הוא ראיון אחר (${f.name}), ולכן אי אפשר לפתוח אותו כאן.`,
  'newer-version': () => 'הקובץ הזה נוצר בגרסה חדשה יותר של הראיון. רענן את הדף ונסה שוב.',
  'no-migration': () => 'הקובץ הזה נוצר בגרסה קודמת, ועדיין אי אפשר לפתוח אותו כאן. זו תקלה אצלנו, ולא בקובץ.',
  'no-header': () => 'הקובץ הזה פגום, ולכן אי אפשר לפתוח אותו.',
};
const openRefusal = (r) => (OPEN_REFUSAL[r.reason ?? r.error] ?? (() => 'לא הצלחנו לפתוח את הקובץ.'))(r);

// Opening turn. Ran's wording, revised 15.8.2026: the arc now ends on the
// person choosing rather than on a response being arrived at, and the close
// promises an informed decision instead of just locating ownership.
//
// Split with the redesign: the three framing sentences that used to precede
// the question were never a reply — they introduced the process rather than
// answering anything — so they left the transcript and became the preamble
// (Preamble.jsx), pinned under the header as interface. Not a word of Ran's
// changed; only the frame moved out of the conversation.
//
// What is left is what the interviewer actually says first: exactly one
// directed question, which is what the turn-lint asks of every system turn.
// The roadmap the preamble carries is interface copy and not bound by it.
// Both are per interview since the parents' interview joined (16.10.2026), and
// live with its composition in interview.js.
const OPENING_QUESTION = interviewCopy.opening;

// Messages carry a timestamp so the chat can show one; `at` is additive and
// ignored by the core (formatHistory maps role/content only), so older exports
// import cleanly without it.
//
// In the person's form of address once the intake has set it (Ran, 16.12.2026):
// the opening may be one string or one per form (interview.js).
const openingMessage = (address = 'neutral') => ({
  role: 'assistant',
  content: textFor(OPENING_QUESTION, address),
  at: Date.now(),
});

// The transcript an interview starts with: nothing while its intake is still
// asking (the intake is not a chat), the opening question otherwise.
const startingHistory = (state) => (interview.intakeQuestion(state) ? [] : [openingMessage(interview.addressOf(state))]);

// The drawing beside the chat is closed when the app comes up (Ran, 8.12.2026).
const MAP_OPEN_AT_START = false;

// How much of what the model failed to say is kept for the readable export.
const FAILED_REPLIES_KEPT = 60;
const FAILED_REPLY_CHARS = 20000;

const GUIDE_MIN = 260;
const CHAT_MIN = 360;

export default function App({ onUnauthorized }) {
  const [state, setState] = useState(() => interview.createState());
  const [history, setHistory] = useState(() => startingHistory(interview.createState()));
  // The intake agent's redirect line, shown above the next intake question.
  const [intakeRedirect, setIntakeRedirect] = useState(null);
  const [guideOpen, setGuideOpen] = useState(false);
  // Whether the case map is on screen. THE APP COMES UP WITH IT CLOSED (Ran,
  // 8.12.2026: the drawing looks bad and does not tell the story right). The
  // button in the header opens it, once the map holds something, and that lasts
  // for this visit: nothing is remembered, so every load starts closed, whatever
  // was clicked before. (Ran's button of 6.9.2026 used to show the map by
  // default and remember the choice per browser.)
  const [mapOpen, setMapOpen] = useState(MAP_OPEN_AT_START);
  const [guideWidth, setGuideWidth] = useState(340); // resizable via the divider
  const [loading, setLoading] = useState(false);
  // The end screen, while it is open: { reason: 'complete' | 'leave', fileName }.
  const [end, setEnd] = useState(null);
  // Closed with its X after the interview ended: it does not open by itself again
  // (the header's "סיום" does).
  const [endDismissed, setEndDismissed] = useState(false);
  // An interview opened from a person's file, shown for reading: { complete }.
  // Null while an interview is live.
  const [viewing, setViewing] = useState(null);
  // A file that opened, waiting for "replace the interview on screen?".
  const [pendingOpen, setPendingOpen] = useState(null);
  // Set the moment the page reloads on purpose, so the browser's "leave site?"
  // does not stand between the person and the erasing they just chose.
  const exitingRef = useRef(false);
  // Append-only log of every tester rewrite, including the turns each one
  // discarded. Separate from `history` precisely because history gets cut.
  const [revisions, setRevisions] = useState([]);
  // Technical failures seen this session, for the error report. Metadata only —
  // the adapter builds each entry and puts no interview content in it. Held in
  // memory like everything else; nothing is persisted (principle 6).
  const [failures, setFailures] = useState([]);
  // What the registrar did on the last turn — ran, failed, how many things it
  // recorded — shown in guide mode. Counts only, like the failures.
  const [lastRegistrar, setLastRegistrar] = useState(null);
  // What the last turn's "what the last answer added" was taken against
  // (core/stagePicture.js), as the engine returned it — so guide mode shows the
  // list the interviewer read. The interview itself, held in the tab's memory
  // like `state` and nowhere else; null when there was no list.
  const [turnFrom, setTurnFrom] = useState(null);
  // What a lost turn returned as its `since` — the state it started from and
  // what its registrar pass knew — handed back to the engine on the turn after
  // it: the registrar wrote on the lost turn, the interviewer never read it, and
  // without this the next turn's list would leave it out (session.js,
  // `baseline`; lostTurn.js, keptAfter). In memory only, cleared by any turn
  // that goes through and by opening a file.
  const lostFrom = useRef(null);
  // Whether the last turn's message continued the answer before the last question
  // (src/core/continuation.js), for guide mode.
  const [lastContinued, setLastContinued] = useState(false);
  // Which of the two strategies the interviewer chose for its last question
  // (Ran, 22.12.2026), for guide mode: 'deepen' (מיצוי), 'broaden' (הרחבה), or
  // null when the question was set for it. In memory only.
  const [lastStrategy, setLastStrategy] = useState(null);
  // The same, for every question of this visit: the choice behind each one, by
  // the time its message carries, so guide mode can name it beside the question.
  // Kept BESIDE the transcript and never in it — `history` is what the person's
  // file and the readable export hold, and a strategy is in neither.
  const [strategies, setStrategies] = useState({});
  // The text of model replies that could not be used — a registrar reply that was
  // not a report, a turn that did not parse (fix plan א7, 8.12.2026). THIS IS
  // INTERVIEW CONTENT, unlike the failures above: it stays in the tab's memory
  // like the transcript, goes into no report and no log, and leaves only in the
  // readable export of guide mode. Bounded, so a long outage cannot grow it
  // without end.
  const [failedReplies, setFailedReplies] = useState([]);
  // Every model id the API said answered, for the export's header.
  const [servedModels, setServedModels] = useState([]);
  // Registrar reports that were read and carried keys the record does not have
  // (registrar.js): names from a closed list and a count. Not failures — nothing
  // failed, so they never touch the error report or its button — and kept, like
  // the unusable replies, for the readable export of guide mode.
  const [registrarNotices, setRegistrarNotices] = useState([]);

  // The bundle filename is the build's fingerprint: it encodes which VITE_ config
  // produced the deployment, so a report names the exact build that failed.
  const bundleName = () =>
    document.querySelector('script[src*="/assets/index-"]')?.src?.split('/').pop() ?? null;

  // One path for both halves: keep it for the downloadable report, and send the
  // metadata to the Runtime Log so a failure is visible without the tester doing
  // anything. The send is fire-and-forget and cannot affect the turn.
  const recordFailure = useCallback(
    (failure, atState) => {
      const entry = { ...failure, at: new Date().toISOString() };
      setFailures((f) => [...f, entry]);
      reportFailure({
        failures: [entry],
        stage: atState.meta.currentStage,
        questionCount: atState.meta.questionCount,
        bundle: bundleName(),
      });
    },
    []
  );
  const fileRef = useRef(null);

  // Built once and used twice: the drawing itself, and the header toggle, which
  // only appears once there is something on the map to hide.
  const map = useMemo(() => interview.buildMap(state), [state]);
  // The intake's question, while it is still asking (never over a file opened to read).
  const intakeQuestion = viewing ? null : interview.intakeQuestion(state);

  // Nothing is persisted anywhere (no server, no storage — see CLAUDE.md), so
  // anything past the opening message is lost for good unless it is saved to a
  // file. An interview opened for reading is not: the person holds its file.
  // The intake counts: six answers are lost to a refresh as surely as a chat turn,
  // and so is a safety stop, whose help line is reached through "סיום"
  // (router-guard, 16.12.2026).
  const isDirty =
    !viewing &&
    (history.length > 1 || Boolean(state.meta.safetyFlag) || Object.keys(state.intake?.answers ?? {}).length > 0);

  // Closing the browser should meet the person the way "סיום" does (Ran,
  // 14.10.2026). No browser lets a page show its own screen as it closes: it
  // allows only its generic "leave site?" prompt — no text of ours, no button.
  // So the prompt asks, and if the person stays, the end screen is already open
  // behind it: the timer below runs only once the prompt is answered "stay"; on
  // "leave" the page is gone and nothing runs. Leaving through the end screen is
  // not "leaving by accident", so it is let through.
  const openEndRef = useRef(null);
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e) => {
      if (exitingRef.current) return;
      e.preventDefault();
      e.returnValue = '';
      setTimeout(() => openEndRef.current?.(), 0);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // Tester feedback on a specific interviewer question. It lives on the history
  // entry, so it rides along in the export with no storage of any kind — and the
  // core strips it (formatHistory maps role/content only), so a note can never
  // reach the model. Passing null removes the note entirely.
  const handleFeedback = useCallback((index, feedback) => {
    setHistory((h) =>
      h.map((m, i) => {
        if (i !== index) return m;
        if (!feedback) {
          const { feedback: _removed, ...rest } = m;
          return rest;
        }
        return { ...m, feedback };
      })
    );
  }, []);

  // Guide-mode instrument: the tester replaces an interviewer question with the
  // one they expected, and the interview carries on from there.
  //
  // "Continues from" is literal — everything after the rewritten turn is
  // dropped, because those turns answered a question that is no longer on
  // screen. Keeping them would leave a transcript that reads as a non-sequitur
  // and would feed the model a conversation that never happened.
  //
  // The model's original wording is kept on the feedback entry, never
  // overwritten by a second rewrite, so the export still shows what the
  // interviewer actually asked and what the tester wanted instead. The core
  // strips feedback (formatHistory maps role/content only), so only the new
  // question reaches the model — as the interviewer's own turn, which is the
  // point: the next reply answers the tester's question.
  //
  // The StateDocument is deliberately NOT rewound. It cannot be: coverage
  // scores came from the model's evaluations of turns that are now gone, and
  // there is no inverse. So a rewrite that discards turns leaves state ahead of
  // the transcript. That is acceptable in guide mode — this is an instrument
  // for probing phrasing, not a time machine — but it is why the editor warns
  // before discarding, and why exports of a rewritten session should be read
  // with the rewrite in mind.
  const handleRewrite = useCallback(
    (index, question, note) => {
      // Record before cutting — buildRevision needs the turns that are about to
      // stop existing. Built out here rather than inside a setState updater: a
      // side effect in an updater double-fires under StrictMode, which would
      // log every rewrite twice.
      const revision = buildRevision(history, index, question, note, state.meta.currentStage);
      if (!revision) return;
      setRevisions((r) => [...r, revision]);
      setHistory((h) => rewriteTurn(h, index, question, note));
    },
    [history, state]
  );

  // Escape closes the guide — it is an overlay drawer on narrow screens.
  useEffect(() => {
    if (!guideOpen) return;
    const onKey = (e) => e.key === 'Escape' && setGuideOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guideOpen]);

  // Drag the divider to resize the guide panel vs. the chat. RTL: the guide panel
  // sits on the left (x: 0..width), so its right edge follows the cursor's clientX.
  const startGuideResize = useCallback((e) => {
    e.preventDefault();
    const onMove = (ev) => {
      const w = Math.min(Math.max(ev.clientX, GUIDE_MIN), window.innerWidth - CHAT_MIN);
      setGuideWidth(w);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  // One turn of the portable core loop (src/core/session.js), for a message the
  // person just wrote and for the same message sent again after a lost turn.
  // `base` is the history BEFORE the person's message; the message itself is
  // already on screen when this runs.
  // `signal` and `seq` come from the gatherer (below): a turn that a newer message
  // called off returns into nothing — its state, its reply, its failures, all
  // dropped (gather.js).
  const converse = useCallback(
    async (base, text, { signal, seq } = {}) => {
      const current = () => seq === undefined || gatherer.isCurrent(seq);
      setLoading(true);
      try {
        const {
          nextState,
          reply,
          unauthorized,
          lost,
          failure,
          registrar,
          registrarFailure,
          continuation,
          continuationFailure,
          failedReplies: unusable,
          model,
          since,
          strategy,
        } = await interview.runTurn(state, base, text, { signal, baseline: lostFrom.current });
        if (!current()) return;
        if (seq !== undefined) gatherer.settled(seq);
        setState(nextState);
        setLastContinued(Boolean(continuation));
        setLastStrategy(strategy ?? null);
        if (unusable?.length) {
          const at = new Date().toISOString();
          setFailedReplies((kept) =>
            [...kept, ...unusable.map((r) => ({ ...r, raw: String(r.raw ?? '').slice(0, FAILED_REPLY_CHARS), at }))].slice(-FAILED_REPLIES_KEPT)
          );
        }
        if (model) setServedModels((seen) => (seen.includes(model) ? seen : [...seen, model]));
        // A turn that never reached the registrar (a safety stop, a locked door)
        // clears the line rather than leaving an earlier turn's status on it.
        setLastRegistrar(registrar ?? null);
        setTurnFrom(since ?? null);
        // A turn that was lost keeps what it returned to compare with; a locked
        // door changes nothing; any other turn went through (lostTurn.js).
        lostFrom.current = keptAfter(lostFrom.current, { lost, unauthorized, since });
        if (registrar?.keys) {
          const at = new Date().toISOString();
          setRegistrarNotices((kept) => [...kept, { at, ...registrar.keys }].slice(-FAILED_REPLIES_KEPT));
        }
        // A registrar failure never costs the person their turn, so it is not the
        // turn's `failure` — but it goes into the error report all the same.
        if (registrarFailure) recordFailure(registrarFailure, nextState);
        // Likewise the check for a continued answer: it never costs the turn.
        if (continuationFailure) recordFailure(continuationFailure, nextState);
        if (failure) recordFailure(failure, nextState);
        if (unauthorized) {
          // A locked door, not a failed turn. Take the person's message back out
          // of the transcript (and the notice under it, if this was a retry) so
          // they can send it again once they are through, rather than leaving it
          // answered by an error.
          // Every message of the run: a batch went out as one turn, and comes back as one.
          setHistory((h) => {
            const kept = withoutTrailingNotice(h);
            let end = kept.length;
            while (end > 0 && kept[end - 1].role === 'user') end -= 1;
            return kept.slice(0, end);
          });
          onUnauthorized?.();
          return;
        }
        if (lost) {
          // The interviewer's call did not survive (session.js: nothing the Router
          // reads has moved). The person's words stay, and under them a notice
          // with a way to send them again — not an interviewer line, and never
          // read by the model (lostTurn.js). A retry that is lost again replaces
          // the notice rather than stacking another.
          setHistory((h) => [...withoutTrailingNotice(h), { role: 'notice', content: reply, kind: failure?.kind ?? null, at: Date.now() }]);
          return;
        }
        const at = Date.now();
        if (strategy) setStrategies((seen) => ({ ...seen, [at]: strategy }));
        setHistory((h) => [...withoutTrailingNotice(h), { role: 'assistant', content: reply, at }]);
      } finally {
        if (current()) setLoading(false);
      }
    },
    [state, onUnauthorized, recordFailure]
  );

  // ── AN ANSWER IN MORE THAN ONE MESSAGE (gather.js; Ran, 16.12.2026) ──
  // A message waits GATHER_MS after the person's last send or keystroke, and
  // every message sent in between goes with it. A message sent while the model
  // works calls that turn off and goes with the ones before it. The gatherer runs
  // from a timer, so it reads the newest history and the newest converse.
  const historyRef = useRef(history);
  historyRef.current = history;
  const endRef = useRef(end);
  endRef.current = end;
  const converseRef = useRef(converse);
  converseRef.current = converse;
  const gatherer = useMemo(
    () =>
      createGatherer({
        pending: () => pendingTurn(historyRef.current),
        run: (turn, opts) => converseRef.current(turn.before, turn.text, opts),
        onCallOff: () => setLoading(false),
        ended: () => Boolean(endRef.current),
      }),
    []
  );

  // A keystroke in the composer.
  const handleTyping = useCallback(() => gatherer.typed(), [gatherer]);

  // Nothing waits past the interview it was written in, nor past its end screen.
  useEffect(() => () => gatherer.cancel(), [gatherer]);
  useEffect(() => {
    if (end) gatherer.cancel();
  }, [end, gatherer]);

  // One intake answer (Intake.jsx; src/core/intake.js). The engine checks it for
  // acute distress before anything else reads it; on a stop the transcript holds
  // the stop message alone, exactly as after a chat turn. When the last answer is
  // in, the chat opens on the opening question in the person's form of address,
  // and the drawing opens in the middle of the screen with the intake's answers
  // already on it (Ran, 16.12.2026: "בסוף ה intake הממשק של השיחה עובר ימינה
  // והמסך המרכזי מתפנה לטובת הייצוג הויזואלי של הסיפור").
  const handleIntakeAnswer = useCallback(
    async (input) => {
      if (loading) return;
      setLoading(true);
      try {
        const asked = interview.intakeQuestion(state);
        const out = await interview.answerIntake(state, input);
        if (out.decision) {
          // A safety stop, exactly as in the chat: the question, what the person
          // wrote, and the stop message with the help line. The intake is over
          // (pendingIntake returns nothing after a stop), so the chat is what is
          // drawn, and "סיום" leads to the end screen that keeps the help line.
          const typed = [input?.other, input?.value].find((v) => typeof v === 'string' && v.trim() && !asked?.options?.some((o) => o.id === v));
          const now = Date.now();
          setState(out.nextState);
          setIntakeRedirect(null);
          setHistory([
            ...(asked ? [{ role: 'assistant', content: asked.ask, at: now }] : []),
            // The answer to a private question (the name) is on screen like
            // everything the person typed, and stays out of the testers' export.
            ...(typed ? [{ role: 'user', content: typed, at: now, ...(asked?.private ? { private: true } : {}) }] : []),
            { role: 'assistant', content: out.reply, at: now },
          ]);
          return;
        }
        // A locked door, not a failed answer: nothing was taken, and the password
        // is asked for as it is for a turn.
        if (out.unauthorized) {
          onUnauthorized?.();
          return;
        }
        if (out.invalid || out.ignored) return;
        if (out.failure) recordFailure(out.failure, out.nextState);
        setState(out.nextState);
        setIntakeRedirect(out.redirect ?? null);
        if (out.nextState.intake?.done) {
          setHistory([openingMessage(interview.addressOf(out.nextState))]);
          setMapOpen(true);
        }
      } finally {
        setLoading(false);
      }
    },
    [state, loading, recordFailure, onUnauthorized]
  );

  const handleUserMessage = useCallback(
    (text) => {
      if (endRef.current) return;
      const message = { role: 'user', content: text, at: Date.now() };
      const before = historyRef.current;
      historyRef.current = [...before, message];
      setHistory((h) => [...h, message]);
      // Sent while the model works: that turn is called off, and this message goes
      // with the ones before it, after the pause. Never held: a run in acute
      // distress — this message with the ones waiting before it, so a phrase split
      // across two is caught — goes now, and the turn's safety check stops the
      // interview.
      const run = [];
      for (let i = before.length - 1; i >= 0 && before[i].role !== 'assistant'; i -= 1) {
        if (before[i].role === 'user') run.unshift(before[i].content);
      }
      run.push(text);
      gatherer.sent({ urgent: interview.acuteDistress(run.join('\n')) ? { before, text } : null });
    },
    [gatherer]
  );

  // "נסה שוב" on the notice of a lost turn: the person's last message, sent again
  // with the history it was first sent with. Nothing is retyped and nothing is
  // duplicated on screen.
  const handleRetry = useCallback(() => {
    if (loading) return;
    const target = retryTarget(history);
    if (!target) return;
    gatherer.retry(target);
  }, [history, loading, gatherer]);

  const download = (href, filename) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    a.click();
  };

  // Technical error report — deliberately NOT the session. It carries what
  // diagnoses a failure and nothing that identifies a person or an interview:
  // no transcript, no prompt, no state document, no map. `requestId` matches the
  // `x-request-id` the proxy logged, so this file and the Vercel Runtime Log line
  // point at the same request without either one holding the conversation.
  //
  // Storing the interview outside the browser is forbidden (principle 6). This
  // stays inside it: the file is built in memory and handed to the person, who
  // decides where it goes. Nothing is uploaded.
  const handleErrorReport = () => {
    const payload = {
      reportedAt: new Date().toISOString(),
      interview: interviewHeader(interview.pack),
      app: {
        version: APP_VERSION,
        bundle: bundleName(),
        userAgent: navigator.userAgent,
        href: window.location.origin,
      },
      stage: state.meta.currentStage,
      questionCount: state.meta.questionCount,
      failures,
    };
    const json = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    );
    download(json, `think-twice-error-${Date.now()}.json`);
    URL.revokeObjectURL(json);
  };

  // The testers' readable export — guide mode only (GuidePanel). A person's own
  // file is the encrypted one below; this one carries the interview in the clear,
  // gaps and barred findings included, for /live-test and the analyst.
  const handleExportPlain = async () => {
    // Full session: the transcript (history) + the StateDocument. The
    // /export-conversation command turns this file into a Drive .docx.
    // history + state is the interview; revisions is what the tester wanted
    // changed and what that cost. The second half is the point of a guide-mode
    // run, so it ships in the same file rather than in a parallel one nobody
    // remembers to save.
    //
    // The map ships three ways, because they answer different questions. `map`
    // is the projection the drawing is a rendering of — the cubes, the arrows
    // and who owns them — and it is what a fixture or an analysis reads.
    // `mapSvg` is the drawing itself, still text, still diffable. The PNG is
    // for looking at: Ran's review of a run is of the picture, and a picture
    // nobody can open without running code is not one.
    //
    // Only the picture depends on the panel being open — it is captured from
    // what is on screen, so that it records what the tester actually saw. The
    // data goes out either way, and the drawing can be rebuilt from it.
    // The transcript is the point of the export and the only copy that exists —
    // nothing is persisted anywhere. So capturing the picture must never be able
    // to cost it: a throw here (no XMLSerializer, a detached node, a browser
    // that will not compute styles) drops the drawing, not the run.
    const stamp = Date.now();
    let mapSvg = null;
    try {
      mapSvg = serializeMap(document.querySelector('svg.mp'));
    } catch {
      mapSvg = null;
    }

    // Opens with which interview and which app version (Ran, 9.10.2026).
    // The name from the intake stays in the person's own file only (Ran,
    // 16.12.2026): this export carries the state, and the map built from it,
    // with it withheld — and with it withheld from whatever a model wrote: the
    // interviewer's messages, the drawing (the SVG and the PNG made from it),
    // the raw replies, the testers' rewrites. The person's own words in the chat
    // go out as they were said — except an answer to a private intake question,
    // which a safety stop put into the chat (marked `private`).
    const shared = interview.withoutPrivate(state);
    const unnamed = (value) => interview.withoutPrivateWords(value, state);
    const said = (m) => (m.role !== 'user' ? unnamed(m) : m.private ? { ...m, content: WITHHELD } : m);
    const drawing = withTextOf(mapSvg, unnamed);
    const payload = buildSessionExport({
      pack: interview.pack,
      appVersion: APP_VERSION,
      bundle: bundleName(),
      exportedAt: new Date().toISOString(),
      history: history.map(said),
      state: shared,
      revisions: revisions.map((r) => ({ ...unnamed(r), discarded: (r.discarded ?? []).map(said) })),
      map: shared === state ? map : interview.buildMap(shared),
      mapSvg: drawing,
      model: { configured: chooseModel(), support: chooseModel({ mode: 'registrar' }), served: servedModels },
      failures,
      failedReplies: unnamed(failedReplies),
      notices: registrarNotices,
    });
    const json = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    );
    download(json, `think-twice-session-${stamp}.json`);
    URL.revokeObjectURL(json);

    if (drawing) {
      const png = await rasterize(drawing);
      // Same stamp as the transcript, so the pair stays obvious in a folder.
      if (png) download(png, `think-twice-map-${stamp}.png`);
    }
  };

  // ── A person's file ──
  //
  // Sealed on the server and handed to the person; nothing is kept anywhere else
  // (plan 2ב, stage 4.7). The same payload whether it is saved midway, from the
  // header, or by the end screen.
  const sealCurrent = useCallback(async () => {
    const out = await sealInterview(
      buildInterviewFile({
        pack: interview.pack,
        appVersion: APP_VERSION,
        bundle: bundleName(),
        savedAt: new Date().toISOString(),
        history,
        state,
        revisions,
      })
    );
    if (out.unauthorized) onUnauthorized?.();
    return out;
  }, [history, state, revisions, onUnauthorized]);

  const [saving, setSaving] = useState(false);
  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const out = await sealCurrent();
      if (!out.ok) {
        if (!out.unauthorized) alert('לא הצלחנו לשמור את הקובץ. נסה שוב.');
        return;
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(out.file)], { type: 'application/octet-stream' }));
      download(url, interviewFileName());
      URL.revokeObjectURL(url);
    } finally {
      setSaving(false);
    }
  };

  // Leaving reloads the page: the one way to be sure the interview is gone from
  // the tab's memory. The access password stays — it is per tab, and not content.
  const exitApp = useCallback(() => {
    exitingRef.current = true;
    window.location.reload();
  }, []);

  // The interview ended by itself: the end screen opens with it. Not for an
  // interview opened for reading — the person already holds that file.
  useEffect(() => {
    if (state.meta.sessionComplete && !viewing && !end && !endDismissed) {
      setEnd({ reason: 'complete', fileName: interviewFileName() });
    }
  }, [state.meta.sessionComplete, viewing, end, endDismissed]);

  // The X: back to the interview — to read it, after one that ended.
  const closeEnd = () => {
    if (end?.reason === 'complete') setEndDismissed(true);
    setEnd(null);
    // Messages that were waiting when the end screen opened go on their way now
    // (router-guard, 16.12.2026): they are on screen, and nothing else would send them.
    gatherer.resume();
  };

  // Opened by the "leave site?" prompt above, when the person chose to stay.
  openEndRef.current = () => {
    if (end || loading || !isDirty) return;
    setEndDismissed(false);
    setEnd({ reason: state.meta.sessionComplete ? 'complete' : 'leave', fileName: interviewFileName() });
  };

  const handleLeave = () => {
    if (viewing) {
      // Nothing new to save: close the file, and the page with it.
      exitApp();
      return;
    }
    setEnd({ reason: state.meta.sessionComplete ? 'complete' : 'leave', fileName: interviewFileName() });
  };

  const applyOpened = ({ session, viewOnly }) => {
    // Messages waiting to go belonged to the interview this one replaces.
    gatherer.cancel();
    setLastContinued(false);
    setLastStrategy(null);
    setStrategies({}); // they named the questions of the interview this one replaces
    setState(importState(JSON.stringify(session)));
    setLastRegistrar(null); // the status belonged to the interview this one replaces
    setTurnFrom(null);
    lostFrom.current = null;
    // So did what the model failed to say about it: another interview's content
    // must not ride out in this one's export.
    setFailedReplies([]);
    setRegistrarNotices([]);
    setServedModels([]);
    setRevisions(Array.isArray(session.revisions) ? session.revisions : []);
    // A file saved while messages waited to go ends on them: they are said, and the
    // interviewer has not read them. So they get the lost turn's notice, and the
    // person sends them on with "נסה שוב" — nothing goes to the model by itself on
    // opening a file (router-guard, 16.12.2026).
    const opened = Array.isArray(session.history) && session.history.length ? session.history : startingHistory(importState(JSON.stringify(session)));
    const unsent = !viewOnly && pendingTurn(opened) && !session.state?.meta?.sessionComplete && !session.state?.meta?.safetyFlag;
    setHistory(unsent ? [...opened, { role: 'notice', content: UNSENT_NOTICE, kind: 'unsent', at: Date.now() }] : opened);
    setIntakeRedirect(null);
    // A person's file of an unfinished interview opens straight into it, the
    // composer open: opening it is wanting to go on (Ran, 14.10.2026 — "הצ'אט
    // פשוט צריך להיות פתוח. זו לחיצה מיותרת"). One that ended opens for reading,
    // and so does one saved after a safety stop — an interim default until
    // Natali decides what a later session on a stopped interview should be
    // (questions-for-natali §16, question 3).
    const meta = session.state?.meta ?? {};
    const complete = Boolean(meta.sessionComplete);
    const stopped = Boolean(meta.safetyFlag);
    setViewing(viewOnly && (complete || stopped) ? { complete, stopped } : null);
    setPendingOpen(null);
  };

  // Replacing a live interview with a file erases it, so it asks first.
  // While a call is out, an opened file always waits for the person's confirmation:
  // the call's answer would otherwise land on the file just opened (router-guard,
  // 16.12.2026). The confirmation itself is held until the call has come back.
  const offerOpened = (opened) => {
    if (isDirty || loading) setPendingOpen(opened);
    else applyOpened(opened);
  };

  const handleImport = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // re-choosing the same file must fire change again
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      let parsed;
      try {
        parsed = JSON.parse(ev.target.result);
      } catch {
        alert('קובץ לא תקין.');
        return;
      }

      // A person's encrypted file: opened by the server, brought up to this
      // version, and shown for reading first.
      if (isSealedFile(parsed)) {
        const opened = await openInterviewFile(parsed);
        if (!opened.ok) {
          if (opened.unauthorized) onUnauthorized?.();
          else alert(openRefusal(opened));
          return;
        }
        const up = upgradeSession(opened.payload, interview.pack, interviewMigrations);
        if (!up.ok) {
          alert(openRefusal(up));
          return;
        }
        try {
          importState(JSON.stringify(up.session));
        } catch {
          alert(openRefusal({ reason: 'no-header' }));
          return;
        }
        offerOpened({ session: up.session, viewOnly: true });
        return;
      }

      // A testers' readable export: only this interview model at this version
      // (Ran, 9.10.2026: old exports are not supported). See sessionExport.js.
      const fit = importCompatibility(parsed, interview.pack);
      if (!fit.ok) {
        alert(IMPORT_REFUSAL[fit.reason](fit));
        return;
      }
      try {
        importState(JSON.stringify(parsed));
      } catch {
        alert('קובץ לא תקין.');
        return;
      }
      offerOpened({ session: parsed, viewOnly: false });
    };
    reader.readAsText(file);
  };

  return (
    <div className="app" dir="rtl">
      <div className="main">
        <header className="header">
          <div className="brand">
            <Logo />
            {interviewCopy.badge && <span className="interview-badge">{interviewCopy.badge}</span>}
          </div>

          <div className="header-spacer" />

          <div className="header-actions">
            {/* Leaving midway opens the end screen (Ran, 10.10.2026). There is
                no "new interview" any more: the next one starts after the page
                reloads, which is what erases this one. */}
            {(isDirty || viewing) && (
              <button
                className="btn"
                onClick={handleLeave}
                disabled={loading || Boolean(end)}
                title={viewing ? 'סגירת הקובץ' : 'סיום ויציאה'}
              >
                <Exit />
                <span className="btn-label">{viewing ? 'סגירה' : 'סיום'}</span>
              </button>
            )}

            {isDirty && !end && (
              <button
                className="btn"
                onClick={handleSave}
                disabled={saving}
                title="שמירת הראיון בקובץ מוצפן"
              >
                <Download />
                <span className="btn-label">{saving ? 'שומר…' : 'שמירה'}</span>
              </button>
            )}

            {/* Appears only once something has actually failed, so a clean run
                never shows a button about errors. */}
            {failures.length > 0 && (
              <button
                className="btn"
                onClick={handleErrorReport}
                title="דוח תקלה טכנית — בלי תוכן הראיון"
              >
                <span className="btn-label">דוח תקלה ({failures.length})</span>
              </button>
            )}

            {/* Not while a call is out: its answer would land on the opened file
                (router-guard, 16.12.2026). */}
            {!end && (
              <button className="btn" onClick={() => fileRef.current?.click()} title="פתיחת קובץ ראיון" disabled={loading}>
                <Upload />
                <span className="btn-label">פתיחת קובץ</span>
              </button>
            )}
            {/* A person's encrypted file, or a testers' readable export. */}
            <input
              ref={fileRef}
              type="file"
              accept={`${FILE_EXTENSION},.json`}
              hidden
              onChange={handleImport}
            />

            {/* Only once the map holds something. A toggle for an empty panel is a
                control that appears to do nothing, and this one sits next to the
                first answer of the interview, where confusion is expensive. */}
            {(!map.isEmpty || map.background) && !intakeQuestion && (
              <button
                className={`btn btn-map${mapOpen ? ' is-on' : ''}`}
                onClick={() => setMapOpen((open) => !open)}
                aria-pressed={mapOpen}
                title={mapOpen ? 'הסתר את האיור' : 'הצג את האיור'}
              >
                <MapSketch />
                <span className="btn-label">האיור</span>
              </button>
            )}

            <button
              className={`btn${guideOpen ? ' is-on' : ''}`}
              onClick={() => setGuideOpen((o) => !o)}
              aria-pressed={guideOpen}
              title="מצב מדריך"
            >
              <Gauge />
              <span className="btn-label">מדריך</span>
            </button>
          </div>
        </header>

        {/* Chat, then the mirror, then the rail: in RTL the first child takes the
            right, so the conversation keeps the side the eye starts on and the
            map is drawn beside it rather than in front of it. StoryMap renders
            null until something is understood, so this is a two-column screen for
            the whole of the first answer and only widens once the map has
            something true on it — see src/core/storyMap.js. */}
        <div className="main-body">
          {intakeQuestion ? (
            <Intake
              question={intakeQuestion}
              preamble={interviewCopy.preamble}
              redirect={intakeRedirect}
              busy={loading}
              onAnswer={handleIntakeAnswer}
            />
          ) : (
          <Chat
            history={history}
            loading={loading}
            board={state.board}
            sessionComplete={state.meta.sessionComplete}
            feedbackEnabled={guideOpen}
            strategies={guideOpen ? strategies : null}
            onFeedback={handleFeedback}
            onRewrite={handleRewrite}
            onSend={handleUserMessage}
            onTyping={handleTyping}
            onRetry={handleRetry}
            viewing={viewing}
            // An interview with an intake showed its preamble above the first
            // intake question; it is not shown a second time over the chat.
            preamble={state.intake ? '' : interviewCopy.preamble}
          />
          )}
          {mapOpen && !intakeQuestion && <StoryMap map={map} stale={guideOpen ? (lastRegistrar?.behind ?? 0) : 0} />}
          <StageRail
            stage={state.meta.currentStage}
            sessionComplete={state.meta.sessionComplete}
            pack={interview.pack}
          />
        </div>
      </div>

      {/* Draggable divider — desktop split only; CSS hides it under 900px, where
          the guide becomes an overlay drawer with a backdrop. */}
      {guideOpen && (
        <>
          <div
            className="guide-backdrop"
            onClick={() => setGuideOpen(false)}
            aria-hidden="true"
          />
          <div
            className="divider"
            onMouseDown={startGuideResize}
            title="גרור לשינוי רוחב"
            role="separator"
            aria-orientation="vertical"
          />
          <GuidePanel
            state={state}
            pack={interview.pack}
            account={interview.renderEvent}
            lastRegistrar={lastRegistrar}
            lastContinued={lastContinued}
            lastStrategy={lastStrategy}
            since={turnFrom}
            width={guideWidth}
            revisions={revisions}
            notes={history
              .map((m, i) => (m.feedback ? { i, question: m.content, ...m.feedback } : null))
              .filter(Boolean)}
            onClose={() => setGuideOpen(false)}
            onExportPlain={handleExportPlain}
          />
        </>
      )}

      {end && (
        <EndScreen
          reason={end.reason}
          fileName={end.fileName}
          seal={sealCurrent}
          onClose={closeEnd}
          onExit={exitApp}
          safetyStop={Boolean(state.meta.safetyFlag)}
          mail={MAIL}
        />
      )}

      {pendingOpen && (
        <ConfirmDialog
          title="לפתוח את הקובץ?"
          body="הראיון שעל המסך יוחלף בזה שבקובץ, וכל מה שנאמר בו יימחק. כדי לשמור אותו קודם, בטל ולחץ על 'שמירה'."
          onClose={() => setPendingOpen(null)}
          actions={
            <>
              <button className="btn btn-primary" onClick={() => applyOpened(pendingOpen)} disabled={loading}>
                <Upload />
                לפתוח את הקובץ
              </button>
              <button className="btn" onClick={() => setPendingOpen(null)}>
                ביטול
              </button>
            </>
          }
        />
      )}
    </div>
  );
}
