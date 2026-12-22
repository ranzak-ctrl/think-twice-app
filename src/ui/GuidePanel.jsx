// Clinician debug panel — visible only in "guide mode".
// Shows live StateDocument, Scorecard, Router decisions, KPIs.

import { useState, useEffect, useRef } from 'react';
import { formatSelfOther } from '../core/kpi.js';
import { castOf, intensityStages, intensityKey } from '../core/pack.js';
import { renderStagePicture, renderDelta, recordedUnscored } from '../core/stagePicture.js';
import { Close } from './icons.jsx';
import { DEFAULT_MODEL, chooseModel } from '../adapters/model.js';
import { APP_VERSION } from '../adapters/appVersion.js';
import { STRATEGY_TEXT } from './strategyText.js';

// The stages, their working names, the cast's slot and where intensity is measured
// are the interview's — read from its pack, so the panel shows whichever interview
// is running. The name is the pack's `name` (clinical shorthand for testers), with
// the person-facing label as the fallback.
const stageName = (pack, n) => pack.stages[n - 1]?.name ?? pack.stages[n - 1]?.label ?? '';

const SLOT_COLOR = (v) => {
  if (v === 2) return '#1a7a3c';
  if (v === 1) return '#b88000';
  if (v === 'U') return '#0066cc';
  return '#aaa';
};

// Router decision codes → Hebrew labels for the guide-mode trail.
const DECISION_LABELS = {
  stay: 'נשאר',
  requestConfirmation: 'סיכום ומעבר',
  advance: 'מעבר שלב',
  reopen: 'פתיחה מחדש',
  showBoard: 'הצגת לוח',
  safetyStop: 'עצירת בטיחות',
  sessionComplete: 'סיום סשן',
};

// Gap-management (Build 1) — consistency records display.
const GAP_STATUS = {
  starred: { label: 'כוכבית', color: '#b88000' },
  resolved: { label: 'נפתר', color: '#1a7a3c' },
  escalated: { label: 'מהותי', color: '#c0392b' },
};

const GAP_LEVEL_COLOR = (v) => (v >= 8 ? '#1a7a3c' : v <= 3 ? '#c0392b' : '#b88000');

// Trend from the level history: ▲ improving (toward consistent), ▼ worsening.
function gapTrend(history) {
  if (!history || history.length < 2) return { arrow: '–', color: '#aaa' };
  const delta = history[history.length - 1].level - history[history.length - 2].level;
  if (delta > 0) return { arrow: '▲', color: '#1a7a3c' };
  if (delta < 0) return { arrow: '▼', color: '#c0392b' };
  return { arrow: '–', color: '#aaa' };
}

// Patterns summary (§9, Phase 1): counts by status and by dimension.
function gapsSummary(byTarget) {
  const recs = Object.values(byTarget);
  const count = (key) => {
    const acc = {};
    for (const r of recs) acc[r[key]] = (acc[r[key]] ?? 0) + 1;
    return Object.entries(acc)
      .map(([k, n]) => `${k}:${n}`)
      .join(' ');
  };
  return `${recs.length} פערים · ${count('status')} · ${count('dimension')}`;
}

/* ------------------------------------------------------------------ cost -- */
/* Rates are USD per 1M tokens, keyed by the model the adapter actually calls.
   Previously this was hardcoded to Sonnet 4.6's $3/$15 while the app sent
   claude-sonnet-5 — the meter over-reported by 50%, and would have gone
   silently correct on 1.9.2026 when the intro period ends. Keep the table
   keyed by model id so the two cannot drift again. */

const ILS_PER_USD = 3.7; // approximate

// Sonnet 5 launched on introductory pricing. After this date it moves to the
// standard rate; the meter switches on its own rather than quietly going stale.
const SONNET_5_INTRO_ENDS = Date.UTC(2026, 7, 31, 23, 59, 59); // 31.8.2026

const RATES = {
  'claude-sonnet-5': () =>
    Date.now() <= SONNET_5_INTRO_ENDS ? { in: 2, out: 10 } : { in: 3, out: 15 },
  'claude-sonnet-4-6': () => ({ in: 3, out: 15 }),
  'claude-opus-4-8': () => ({ in: 5, out: 25 }),
  'claude-haiku-4-5': () => ({ in: 1, out: 5 }),
  'claude-sonnet-5-5': () => ({ in: 2, out: 10 }),
  // Two rate cards, by prompt length: $0.10/$0.50 up to a 100K-token prompt,
  // $0.50/$2.50 beyond. An interview never reaches 100K, so the first is the one.
  'claude-haiku-5-5': () => ({ in: 0.1, out: 0.5 }),
};

// The price of the model this interview calls (model.js, chooseModel): each
// interview has its own, so the meter takes the id it was given.
function rates(modelId) {
  return (RATES[modelId] ?? RATES[DEFAULT_MODEL])();
}

/* Cache multipliers, per Anthropic pricing: a write costs 1.25x base input
   (2x on the 1h TTL), a read costs 0.1x. Uncached input and output are 1x. */
const CACHE_WRITE_MULTIPLIER = 1.25;
const CACHE_READ_MULTIPLIER = 0.1;

// One tally at one model's rates.
function costAt(usage, modelId) {
  const { in: rIn, out: rOut } = rates(modelId);
  const m = 1e6;
  return (
    ((usage.inputTokens ?? 0) / m) * rIn +
    ((usage.cacheWriteTokens ?? 0) / m) * rIn * CACHE_WRITE_MULTIPLIER +
    ((usage.cacheReadTokens ?? 0) / m) * rIn * CACHE_READ_MULTIPLIER +
    ((usage.outputTokens ?? 0) / m) * rOut
  );
}
function uncachedAt(usage, modelId) {
  const { in: rIn, out: rOut } = rates(modelId);
  const cached = (usage.cacheWriteTokens ?? 0) + (usage.cacheReadTokens ?? 0);
  return ((usage.inputTokens ?? 0) / 1e6) * rIn + (cached / 1e6) * rIn + ((usage.outputTokens ?? 0) / 1e6) * rOut;
}

// The tally split by the model each call was sent to (session.js, addUsage). One
// interview's calls may go to different models — on the QA link the interviewer's
// to one, the registrar's to another (model.js, chooseModel) — and each is priced
// at its own rate. What the split does not cover is priced at `fallbackId`, as the
// whole tally always was: a file from before the split, or a call whose usage
// named no model.
const TALLY = ['inputTokens', 'outputTokens', 'cacheWriteTokens', 'cacheReadTokens', 'calls'];
export function usageByModel(usage, fallbackId) {
  if (!usage) return [];
  const parts = Object.entries(usage.byModel ?? {}).map(([id, u]) => ({ id, usage: u }));
  const rest = Object.fromEntries(
    TALLY.map((k) => [k, Math.max(0, (usage[k] ?? 0) - parts.reduce((n, p) => n + (p.usage[k] ?? 0), 0))])
  );
  if (!parts.length || TALLY.some((k) => rest[k] > 0)) {
    const same = parts.find((p) => p.id === fallbackId);
    if (same) same.usage = Object.fromEntries(TALLY.map((k) => [k, (same.usage[k] ?? 0) + rest[k]]));
    else parts.push({ id: fallbackId, usage: rest });
  }
  return parts;
}

export function sessionCostUsd(usage, modelId) {
  return usageByModel(usage, modelId).reduce((usd, p) => usd + costAt(p.usage, p.id), 0);
}

const usdText = (usd) => '$' + usd.toFixed(4) + ' (≈ ' + (usd * ILS_PER_USD).toFixed(2) + ' ₪)';

function formatCost(usage, modelId) {
  if (!usage || !usage.calls) return '—';
  return usdText(sessionCostUsd(usage, modelId));
}

// What the same tokens would have cost with no caching — every cached token
// billed at full input rate. Shown only once caching is actually in play.
function formatCacheSaving(usage, modelId) {
  const cached = (usage?.cacheWriteTokens ?? 0) + (usage?.cacheReadTokens ?? 0);
  if (!cached) return null;
  const uncachedUsd = usageByModel(usage, modelId).reduce((usd, p) => usd + uncachedAt(p.usage, p.id), 0);
  const saved = uncachedUsd - sessionCostUsd(usage, modelId);
  if (saved <= 0) return null;
  return '$' + saved.toFixed(4) + ' (' + Math.round((saved / uncachedUsd) * 100) + '%)';
}

// `account` is the interview's own renderEvent (engine.js), bound to its pack, so
// the panel shows the redacted account the summary and opener are built from.
// What the registrar did on the last turn. "It ran and found nothing new" and "it
// failed" leave the same empty account behind; this line tells them apart (Ran,
// 16.10.2026). The failure itself, with its technical detail, is in the error report.
//
// A failure is said loudly, and counted (fix plan ב3, 8.12.2026): on 23.11.2026
// the registrar failed for an hour and a half and the only sign was a counter on
// another button. `behind` is how many of the person's turns this pass left out
// of the record; the next turn hands them to the registrar again (ב2) — all but
// `dropped`, which a reply cut at its ceiling gave up (session.js).
export function registrarBehindText(run) {
  if (!run?.ran || !run.error) return null;
  const n = Math.max(1, run.behind ?? 1);
  return n === 1 ? 'הרשם לא רשם את התור האחרון' : `הרשם לא רשם ${n} תורות`;
}

// What happens next to the turns that were not recorded. Says only what is true
// of this failure: a call that failed outright left no reply to export, and
// turns given up will not be handed over again.
export function registrarNextText(run) {
  if (!run?.ran || !run.error) return null;
  const n = Math.max(1, run.behind ?? 1);
  const dropped = Math.min(n, run.dropped ?? 0);
  const again = n - dropped;
  const parts = [];
  if (dropped === 0) parts.push('בתור הבא הוא יקבל שוב את מה שלא נרשם.');
  else {
    parts.push(
      dropped === 1
        ? 'התשובה שלו נקטעה כי הייתה ארוכה מדי, ולכן תור אחד לא יימסר לו שוב.'
        : `התשובה שלו נקטעה כי הייתה ארוכה מדי, ולכן ${dropped} תורות לא יימסרו לו שוב.`
    );
    if (again > 0) parts.push(again === 1 ? 'את התור שנשאר הוא יקבל שוב בתור הבא.' : `את ${again} התורות שנשארו הוא יקבל שוב בתור הבא.`);
  }
  if (run.kept > 0) parts.push('מה שהוא ענה במקום נמצא בייצוא הקריא.');
  return parts.join(' ');
}

// A report that was read, and carried keys the record does not have. The names
// are from registrar.js's closed list; the rest is a count.
export function registrarKeysText(run) {
  const keys = run?.keys;
  if (!keys) return null;
  const parts = [];
  if (keys.folded?.length) parts.push(`דיווח תחת ${keys.folded.join(', ')}, וזה צורף למדור הנכון`);
  if (keys.other > 0) parts.push(keys.other === 1 ? 'מפתח אחד שהרשומה לא מכירה לא נקרא' : `${keys.other} מפתחות שהרשומה לא מכירה לא נקראו`);
  return parts.join(' · ') || null;
}

// The kind of hole the registrar's question fills, in the tester's words. The list
// is the code's (state.js, CLARIFICATION_KINDS); a kind it does not know reads as
// "אחר", never as the raw word.
const CLARIFICATION_KIND_HE = {
  order: 'סדר הדברים',
  actor: 'מי עשה, כלפי מי',
  promised: 'מה הובטח',
  done: 'מה בוצע',
  said: 'מה נאמר',
  other: 'אחר',
};
export const clarificationKindText = (about) => CLARIFICATION_KIND_HE[about] ?? CLARIFICATION_KIND_HE.other;

// How many of the registrar's questions are still open — raised and not yet closed
// by it, asked or not.
export const openClarifications = (state) =>
  Object.values(state?.clarifications ?? {}).filter((c) => c && !c.settled).length;

// What the interviewer has in front of it beside the whole story (Ran,
// 22.12.2026): what the record holds under the topics of the stage it is in, which
// of them it has not scored yet, and what the last turn added to the record. The
// same text the interviewer reads (core/stagePicture.js), without each block's own
// heading — the section carries it. A barred topic shows a count here as it does
// there, never its words.
const blockBody = (text) => text.split('\n').slice(1).join('\n');
export function knownToInterviewer(state, pack, since = null) {
  return {
    picture: blockBody(renderStagePicture(state, { stage: state.meta.currentStage, pack, full: true })),
    unscored: recordedUnscored(state, pack),
    // What the turn that just ended added. Null before the first turn, on an
    // interview with no registrar, and on a turn the registrar was not called for.
    fresh: since
      ? blockBody(renderDelta(since.state, state, { pack, recorded: since.recorded !== false, caughtUp: since.caughtUp ?? 0 }))
      : null,
  };
}

function Known({ state, pack, since }) {
  const { picture, unscored, fresh } = knownToInterviewer(state, pack, since);
  const pre = { whiteSpace: 'pre-wrap', fontSize: 11, lineHeight: 1.6, margin: 0 };
  const head = { fontSize: 11, fontWeight: 'bold', color: '#555', margin: '6px 0 2px' };
  return (
    <Section title="מה המראיין יודע בתחילת התור">
      {fresh !== null && (
        <>
          <div style={{ ...head, marginTop: 0 }}>מה התחדש בתור האחרון</div>
          <pre style={pre}>{fresh}</pre>
        </>
      )}
      <div style={fresh !== null ? head : { ...head, marginTop: 0 }}>מה כבר רשום בנושאים של השלב</div>
      {picture ? <pre style={pre}>{picture}</pre> : <div style={{ fontSize: 11, opacity: 0.6 }}>טרם נרשם דבר בנושאי השלב</div>}
      {unscored.length > 0 && <Row label="רשום ועוד לא נוקד" value={unscored.join(' · ')} />}
    </Section>
  );
}

function RegistrarAlert({ run }) {
  const text = registrarBehindText(run);
  if (!text) return null;
  return (
    <div
      role="alert"
      style={{ margin: '8px 12px 0', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--danger)', color: 'var(--danger)', fontSize: 12, lineHeight: 1.5 }}
    >
      <strong>✗ {text}</strong>
      <div>
        הסיבה: {run.error}
        {run.attempts > 1 ? `, אחרי ${run.attempts} ניסיונות` : ''}. {registrarNextText(run)}
      </div>
    </div>
  );
}

function RegistrarStatus({ run }) {
  if (!run) return null;
  const style = { fontSize: 11, marginBottom: 6 };
  if (!run.ran) return <div style={{ ...style, opacity: 0.6 }}>הרשם כבוי בראיון הזה</div>;
  if (run.error) {
    return (
      <div style={{ ...style, color: '#c0392b' }}>
        ✗ {registrarBehindText(run)} ({run.error}). הפרטים בדוח התקלה.
      </div>
    );
  }
  const notes = [
    run.added > 0 ? `✓ הרשם רשם בתור האחרון ${run.added} פריטים חדשים` : '✓ הרשם רץ בתור האחרון. לא נוספו פריטים חדשים',
    run.caughtUp > 0 ? (run.caughtUp === 1 ? 'השלים תור אחד שלא נרשם קודם' : `השלים ${run.caughtUp} תורות שלא נרשמו קודם`) : null,
    run.attempts > 1 ? 'בניסיון השני' : null,
    run.skipped > 0 ? `${run.skipped} תורות ישנים מדי לא נמסרו לו` : null,
    registrarKeysText(run),
  ].filter(Boolean);
  return <div style={{ ...style, color: '#2e7d4f' }}>{notes.join(' · ')}</div>;
}

// The two strategies of the next question (strategyText.js), for the row under
// the stage's title.
export { STRATEGY_TEXT };

export default function GuidePanel({ state, pack, account, lastRegistrar = null, lastContinued = false, lastStrategy = null, since = null, width = 320, notes = [], revisions = [], onClose, onExportPlain }) {
  // The interviewer's model on this build, and the one the registrar, the
  // continuation check and the intake agent go to — the same one everywhere but
  // the QA link (model.js, chooseModel).
  const modelId = chooseModel();
  const supportId = chooseModel({ mode: 'registrar' });
  const models = supportId === modelId ? [modelId] : [modelId, supportId];
  const { coverage, meta } = state;
  const perModel = usageByModel(meta.usage, modelId);
  const eventText = account(state);
  const cast = castOf(pack);
  const measured = intensityStages(pack);
  const gaps = state.gaps ?? { byTarget: {}, log: [] };
  const findings = state.findings ?? {};
  const actorMap = state.actorMap ?? {};

  // Stage progression collapse: the current stage is auto-open; on advance the new
  // stage opens and the previous collapses; any stage can still be toggled manually.
  const [openStages, setOpenStages] = useState(() => ({ [meta.currentStage]: true }));
  const prevStageRef = useRef(meta.currentStage);
  useEffect(() => {
    const prev = prevStageRef.current;
    if (prev !== meta.currentStage) {
      setOpenStages((o) => ({ ...o, [meta.currentStage]: true, [prev]: false }));
      prevStageRef.current = meta.currentStage;
    }
  }, [meta.currentStage]);

  return (
    <aside className="guide" style={{ width }} aria-label="מצב מדריך">
      <div className="guide-head">
        {/* The build's version beside the title (Ran, 24.10.2026) — the same
            number that heads every export, so a tester's report and the screen
            it came from cannot be confused for different builds. */}
        <span>מצב מדריך{APP_VERSION !== 'unknown' ? ` · v${APP_VERSION}` : ''}</span>
        {/* Visible only in the narrow-screen drawer; CSS hides it on desktop. */}
        <button className="guide-close" onClick={onClose} aria-label="סגור מדריך">
          <Close />
        </button>
      </div>

      {/* The testers' readable export — the interview in the clear, with the map,
          for /live-test and the live-run analyst. It lives here, with the rest of
          what only a tester should see: a person's own file is the encrypted one
          (header, and the end screen). Moves with guide mode when guide mode
          becomes a permission (plan 2ב, item 8). */}
      {onExportPlain && (
        <div className="guide-export">
          <button className="btn" onClick={onExportPlain} title="ייצוא קריא — לבדיקה בלבד">
            ייצוא קריא לבדיקה
          </button>
        </div>
      )}

      {/* Above everything else, because it changes how the rest is read: an
          account that is behind the conversation looks like one that is not. */}
      <RegistrarAlert run={lastRegistrar} />

      {/* Stage indicator */}
      <Section title={`שלב ${meta.currentStage} — ${stageName(pack, meta.currentStage)}`}>
        <Row label="פתח שאלה" value={meta.questionAperture} />
        {/* The last question strayed outside the stage: shown here only (a tester's
            view); the person saw the question as it was, and the next prompt names
            the stage's boundaries to the model (Ran, 24.10.2026). */}
        {meta.offStage?.asked && <Row label="חריגה מהשלב" value={`השאלה כיוונה ל-${meta.offStage.asked}; מתוקן בתור הבא`} />}
        {/* The registrar took command this turn (Ran, 8.12.2026): the question the
            interviewer was made to ask in its name, and how many of its
            questions still wait. A tester's view; the person is told nothing. */}
        {meta.registrarAsk?.question && <Row label="הרשם שאל" value={`${meta.registrarAsk.question} (${clarificationKindText(meta.registrarAsk.about)})`} />}
        {/* The last message continued the answer before the last question
            (src/core/continuation.js): the interviewer was told to take it in and
            return to its question. */}
        {lastContinued && <Row label="המשך לתשובה" value="ההודעה האחרונה המשיכה את התשובה הקודמת" />}
        {/* Which of the two strategies the interviewer chose for its last question
            (Ran, 22.12.2026). Absent when the question was set for it. */}
        {Object.prototype.hasOwnProperty.call(STRATEGY_TEXT, lastStrategy ?? '') && <Row label="אסטרטגיית השאלה" value={STRATEGY_TEXT[lastStrategy]} />}
        {openClarifications(state) > 0 && (
          <Row label="שאלות פתוחות של הרשם" value={openClarifications(state) === 1 ? 'אחת' : String(openClarifications(state))} />
        )}
      </Section>

      {/* The intake (Ran, 16.12.2026): what the person answered before the story,
          the form of address it set, and where the intake agent read the start
          of the story. A tester's view of what every prompt now carries. */}
      {state.intake && Object.keys(state.intake.answers ?? {}).length > 0 && (
        <Section title={state.intake.done ? 'רקע מהפתיחה' : `רקע מהפתיחה (${state.intake.step}/${pack.intake?.questions?.length ?? '?'})`}>
          {(pack.intake?.questions ?? [])
            .filter((q) => state.intake.answers?.[q.id])
            .map((q) => {
              const a = state.intake.answers[q.id];
              const shown = a.point && a.point !== a.text ? `${a.point} · (נקודה מתוך: ${a.text})` : a.text;
              return <Row key={q.id} label={a.details ? `${q.label} ✱` : q.label} value={shown} />;
            })}
        </Section>
      )}

      {/* Tester feedback collected on individual interviewer questions. Rides in
          the export; never sent to the model. */}
      <Section title={`הערות בודק (${notes.length})`}>
        {notes.length === 0 ? (
          <Row label="—" value="אין" />
        ) : (
          notes.map((n) => (
            <div key={n.i} className="g-note">
              {/* n.question is the turn as it stands now — for a rewritten turn
                  that is the tester's wording, so show the model's original
                  alongside it rather than letting the panel quietly lose it. */}
              <div className="g-note-q">{n.original ?? n.question}</div>
              {n.rewrite && <div className="g-note-q">← {n.rewrite}</div>}
              <div className="g-note-t">{n.text}</div>
            </div>
          ))
        )}
      </Section>

      {/* Tester rewrites. Shown so a tester can see their corrections are being
          recorded — including the turns each one dropped, which are the part
          the transcript itself no longer holds. All of this rides in the
          export; nothing here is sent to the model. */}
      <Section title={`תיקוני בודק (${revisions.length})`}>
        {revisions.length === 0 ? (
          <Row label="—" value="" />
        ) : (
          revisions.map((r, i) => (
            <div key={i} className="g-note">
              <div className="g-note-q">שלב {r.stage} · {r.original}</div>
              <div className="g-note-t">← {r.rewrite}</div>
              {r.discarded?.length > 0 && (
                <div className="g-note-q">{r.discarded.length} תורות נמחקו</div>
              )}
            </div>
          ))
        )}
      </Section>

      {/* Resistance signals — the Router reads these to set question aperture.
          Fatigue detector (load-guard replacement) still deferred — §1. */}
      <Section title="התנגדויות">
        <Row label="דפוס" value={meta.resistanceFlag ?? 'אין'} />
        <Row label="שאלות בשלב" value={meta.questionCount} />
        <Row label="מיצוי (תורות ללא מידע חדש)" value={meta.saturationCount} />
        <SignalRow label="מוצף" on={meta.signals?.overflow} acute />
        <SignalRow label="הימנעות" on={meta.signals?.avoidance} />
        <SignalRow label="בריחה" on={meta.signals?.flight} />
        <SignalRow label="ציניות" on={meta.signals?.cynicism} />
      </Section>

      {/* Router decision trail — newest first (deterministic transitions) */}
      <Section title="החלטות Router">
        {(meta.decisionLog ?? []).length === 0 ? (
          <Row label="—" value="" />
        ) : (
          [...meta.decisionLog].reverse().map((d, i) => (
            <div
              key={i}
              style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}
            >
              <span style={{ color: '#666' }}>
                שלב {d.stage} {d.reason ? `· ${d.reason}` : ''}
              </span>
              <span style={{ fontWeight: 'bold' }}>{DECISION_LABELS[d.decision] ?? d.decision}</span>
            </div>
          ))
        )}
      </Section>

      {/* Stage progression — each stage collapsible; current stage auto-open with its
          live stay-turn count; previous collapses on advance; manual toggle anytime. */}
      <Section title="התקדמות שלבים">
        {pack.stages.map((_, i) => i + 1).map((n) => {
          const isCurrent = n === meta.currentStage;
          const reached = n <= meta.currentStage;
          const open = !!openStages[n];
          const turns = isCurrent
            ? meta.questionCount
            : n < meta.currentStage
            ? meta.kpi.questionsPerStage?.[`stage${n}`] ?? '—'
            : null;
          return (
            <div key={n} style={{ marginBottom: 3 }}>
              <div
                onClick={() => setOpenStages((o) => ({ ...o, [n]: !o[n] }))}
                style={{
                  cursor: 'pointer',
                  color: isCurrent ? '#0066cc' : reached ? '#444' : '#bbb',
                  fontWeight: isCurrent ? 'bold' : 'normal',
                }}
              >
                {open ? '▾' : '▸'} {n}. {stageName(pack, n)}
                {isCurrent ? ' ●' : ''}
              </div>
              {open && (
                <div style={{ paddingRight: 16, color: '#666', marginBottom: 2 }}>
                  {turns === null
                    ? 'טרם הגענו לשלב'
                    : `${turns} תורות${isCurrent ? ' (עד כה)' : ''}`}
                </div>
              )}
            </div>
          );
        })}
      </Section>

      {/* Token / cost meter — real-API usage this session (display only).
          Title carries the live model ids so it cannot drift from the adapter:
          the interviewer's, and the registrar's when it is another. */}
      <Section title={'עלות (' + models.join(' · ') + ')'}>
        <Row label="קריאות API" value={meta.usage?.calls ?? 0} />
        <Row label="input tokens" value={(meta.usage?.inputTokens ?? 0).toLocaleString()} />
        <Row label="output tokens" value={(meta.usage?.outputTokens ?? 0).toLocaleString()} />
        {(meta.usage?.cacheWriteTokens ?? 0) > 0 && (
          <Row
            label="cache write"
            value={(meta.usage.cacheWriteTokens).toLocaleString()}
          />
        )}
        {(meta.usage?.cacheReadTokens ?? 0) > 0 && (
          <Row
            label="cache read"
            value={(meta.usage.cacheReadTokens).toLocaleString()}
          />
        )}
        {/* One row a model once the calls went to more than one: each at its
            own rate, and how many calls it took. */}
        {perModel.length > 1 &&
          perModel.map((p) => (
            <Row key={p.id} label={p.id} value={'$' + costAt(p.usage, p.id).toFixed(4) + ' · ' + (p.usage.calls ?? 0) + ' קריאות'} />
          ))}
        <Row label="עלות מצטברת" value={formatCost(meta.usage, modelId)} />
        {formatCacheSaving(meta.usage, modelId) && (
          <Row label="נחסך במטמון" value={formatCacheSaving(meta.usage, modelId)} />
        )}
      </Section>

      {/* Coverage scorecard */}
      <Section title="Scorecard">
        {Object.entries(coverage).map(([stageKey, slots]) => {
          const stageNum = Number(stageKey.replace('stage', ''));
          return (
            <div key={stageKey} style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 'bold', marginBottom: 2 }}>
                {stageNum}. {stageName(pack, stageNum)}
              </div>
              {Object.entries(slots).map(([slot, val]) => {
                // The cast's slot (Think Twice: stage-1 actors) shows the resolved
                // cast — one entry per character, with a clarity badge — instead of
                // the raw per-turn findings stream.
                const isActors = !!cast && stageKey === cast.key && slot === cast.slot;
                const actors = isActors ? Object.values(actorMap) : [];
                const slotFindings = isActors ? [] : findings[stageKey]?.[slot] ?? [];
                const hasDetail = actors.length > 0 || slotFindings.length > 0;
                return (
                  <div key={slot} style={{ paddingRight: 8, marginBottom: hasDetail ? 4 : 0 }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <span style={{ color: SLOT_COLOR(val), fontWeight: 'bold', minWidth: 16 }}>
                        {val}
                      </span>
                      <span style={{ color: '#555' }}>{slot}</span>
                    </div>
                    {actors.length > 0 && (
                      <ul style={{ listStyle: 'none', margin: '2px 22px 0 0', padding: 0 }}>
                        {actors.map((a, i) => (
                          <li
                            key={i}
                            style={{ fontSize: 11, lineHeight: 1.5, marginBottom: a.actions?.length ? 3 : 0 }}
                          >
                            <div style={{ display: 'flex', gap: 4 }}>
                              <span
                                style={{ color: a.clear ? '#1a7a3c' : '#c0392b' }}
                                title={a.clear ? 'ברור' : 'עמום / סותר'}
                              >
                                {a.clear ? '✓' : '⚠'}
                              </span>
                              <span style={{ color: '#555' }}>
                                <b>{a.label}</b>
                                {a.role ? ` — ${a.role}` : ''}
                                {a.relation ? (
                                  <span style={{ color: '#999' }}>{` · ${a.relation}`}</span>
                                ) : null}
                              </span>
                            </div>
                            {a.actions?.length > 0 && (
                              <ul style={{ listStyle: 'none', margin: '1px 18px 0 0', padding: 0 }}>
                                {a.actions.map((act, j) => (
                                  <li key={j} style={{ display: 'flex', gap: 4, color: '#888' }}>
                                    <span style={{ color: '#bbb' }}>›</span>
                                    <span>{act}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {slotFindings.length > 0 && (
                      <ul style={{ listStyle: 'none', margin: '2px 22px 0 0', padding: 0 }}>
                        {slotFindings.map((f, i) => (
                          <li
                            key={i}
                            style={{ display: 'flex', gap: 4, color: '#777', fontSize: 11, lineHeight: 1.5 }}
                          >
                            <span style={{ color: '#ccc' }}>·</span>
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </Section>

      {/* Gap-management — consistency records (Build 1, behind the scenes) */}
      <Section title="פערים / כוכביות">
        {Object.keys(gaps.byTarget).length === 0 ? (
          <Row label="—" value="אין" />
        ) : (
          <>
            {Object.entries(gaps.byTarget).map(([key, rec]) => {
              const status = GAP_STATUS[rec.status] ?? { label: rec.status, color: '#666' };
              const trend = gapTrend(rec.history);
              return (
                <div
                  key={key}
                  style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}
                >
                  <span style={{ color: '#555' }}>{rec.target?.label ?? key}</span>
                  <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 'bold' }}>
                    <span style={{ color: GAP_LEVEL_COLOR(rec.level) }}>{rec.level}</span>
                    <span style={{ color: trend.color }}>{trend.arrow}</span>
                    <span style={{ color: status.color }}>{status.label}</span>
                    <span style={{ color: '#999', fontWeight: 'normal', fontSize: 11 }}>
                      ×{rec.touches}
                    </span>
                  </span>
                </div>
              );
            })}
            <div style={{ color: '#999', fontSize: 11, marginTop: 4 }}>{gapsSummary(gaps.byTarget)}</div>
          </>
        )}
      </Section>

      {/* The assembled event — what the registrar built and what the interviewer
          reads. Replaces the four `facts`/`thoughts`/`feelings`/`reactions` boxes
          that stood here printing `{}` for the life of the project, because
          nothing ever wrote to them. Rendered as text, exactly as the interviewer
          receives it, so a tester reads the same account the model does. */}
      <Section title="המאורע">
        <RegistrarStatus run={lastRegistrar} />
        {eventText
          ? <pre style={{ whiteSpace: 'pre-wrap', fontSize: 11, lineHeight: 1.6, margin: 0 }}>{eventText}</pre>
          : <div style={{ fontSize: 11, opacity: 0.6 }}>טרם נאסף</div>}
      </Section>

      {/* Under the whole story, the two things the interviewer reads beside it
          (Ran, 22.12.2026): its own stage's topics, and what the last turn added. */}
      <Known state={state} pack={pack} since={since} />

      {/* KPIs */}
      <Section title="KPIs">
        {measured.map((n) => (
          <Row key={n} label={`רגש שלב ${n}`} value={meta.kpi[intensityKey(n)] ?? '—'} />
        ))}
        {measured.length >= 2 && (
          // Baseline minus re-measure: the first measured stage against the last.
          <Row
            label="דלתא"
            value={
              meta.kpi[intensityKey(measured[0])] != null &&
              meta.kpi[intensityKey(measured[measured.length - 1])] != null
                ? meta.kpi[intensityKey(measured[0])] - meta.kpi[intensityKey(measured[measured.length - 1])]
                : '—'
            }
          />
        )}
        <Row label="סוג הכרעה" value={meta.kpi.decisionType ?? '—'} />
        <Row
          label="מדד שינוי (≠ אוטומט)"
          value={
            meta.kpi.differsFromAutomatic == null
              ? '—'
              : meta.kpi.differsFromAutomatic
              ? 'כן'
              : 'לא'
          }
        />
        <Row
          label="יחס אני/הוא"
          value={formatSelfOther(meta.kpi.selfRefs ?? 0, meta.kpi.otherRefs ?? 0)}
        />
        {Object.keys(meta.kpi.questionsPerStage ?? {}).length > 0 && (
          <Row
            label="שאלות לשלב"
            value={Object.entries(meta.kpi.questionsPerStage)
              .map(([k, n]) => `${k.replace('stage', '')}:${n}`)
              .join('  ')}
          />
        )}
      </Section>
    </aside>
  );
}

function Section({ title, children }) {
  return (
    <div className="g-section">
      <div className="g-title">{title}</div>
      {children}
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="g-row">
      <span>{label}</span>
      <span>{String(value)}</span>
    </div>
  );
}

function SignalRow({ label, on, acute }) {
  const color = on ? (acute ? '#c0392b' : '#b88000') : '#aaa';
  return (
    <div className="g-row">
      <span>{label}</span>
      <span style={{ color }}>{on ? 'כן' : 'לא'}</span>
    </div>
  );
}

function Pre({ label, data }) {
  const content = JSON.stringify(data, null, 2);
  if (content === '{}' || content === '[]') return null;
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ color: 'var(--text-muted)', marginBottom: 2 }}>{label}</div>
      <pre className="g-pre">{content}</pre>
    </div>
  );
}
