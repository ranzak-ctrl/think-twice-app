// Interview packs — how the engine reads one, and what it refuses to run.
//
// docs/interview-platform-plan.md: the engine is the craft of interviewing and
// knows no topic; a pack is the professional model of one interview, as data.
// This module is the engine's side of that contract: accessors that ask a pack
// questions, and validatePack, which is the gate a pack passes before it runs —
// and, later, the save gate of the interview editor.
//
// ── THE CATALOG IS CLOSED ──
// A stage names components; it never carries logic. Each type below is behaviour
// the engine implements and the transition matrix tests. A pack that needs one
// that is not here is asking for an engine change (router-guard, and the matrices
// of every pack), never for an exception inside itself.
//
// ── THIS MODULE IMPORTS NOTHING FROM src/core, AND NEITHER DOES ANY PACK ──
// router.js and signposting.js read DEFAULT_PACK while they load. That is safe
// only because nothing below this file can import them back: an import from here
// (or from a pack) into core would make those reads a TDZ ReferenceError in one
// import order only — the trap vocabulary.js was made import-free to avoid.

// TRANSITIONAL — phase 1 of the plan. The engine must not know any pack, and this
// import is the one place it still does: every entry point defaults to Think Twice
// so that the 176 createState() and 41 route() call sites keep their meaning while
// the configuration moves out. Phase 2 removes the default and injects the pack.
import { thinkTwiceAdult } from '../packs/think-twice-adult/pack.js';

export const DEFAULT_PACK = thinkTwiceAdult;

export const COMPONENT_TYPES = new Set([
  'castClarity', // block advance while an actor is unclear; derive the named slot from the cast
  'closing',     // the last stage, after the decision: covered, its summary ends the interview
  'collector',   // the production stage: options accumulate in the basket, never ranked
  'decision',    // board from the basket, sharpness, package test; a vague decision never closes
  'intensity',   // record the reported emotion intensity (1–10) while standing here — the delta KPI
]);

// What a slot may say about itself, beyond its id. Both are matched BY NAME,
// wherever the slot is referenced — see barredSlots below.
//   barred — never drawn or recited to the person: stored, scored, probed, and
//            refused by every display store and projection (plan §3.1). Think
//            Twice: the wound and the ADHD pattern (CLAUDE.md, Natali 14.8.2026).
//   mental — a mind: a reading, a want or a feeling. Only a mind can be "about"
//            something, and mergeEdges refuses an `about` edge from anything else.
export const SLOT_FLAGS = ['barred', 'mental'];

// What else a slot may say — about ITSELF IN ITS STAGE, never by name: the same
// name in two stages (`auto_reaction` in stages 1 and 4 of Think Twice) may say
// different things here. Both are for the interviewer's reading only
// (stagePicture.js); the Router reads neither (Ran, 22.12.2026).
//   also — other slots whose recorded material this topic's interviewer reads as
//          its own: the registrar files each thing the person says under ONE slot,
//          by when and how it was told, and a topic often lives under two. A
//          reaction told while telling the story is filed under stage 1's
//          `auto_reaction`; stage 4's `auto_reaction` is the same topic.
//   step — a move the stage makes, not information the person holds: the emotion
//          measured again after the other side was seen, the decision itself. What
//          was said about it earlier is background, and the question is asked in
//          its stage anyway (Ran's limit 2). When in doubt a slot is a step: the
//          cost of asking once more is a repeated question; the cost of not asking
//          is a move the interview never made.
export const SLOT_NOTES = ['also', 'step'];
export const slotFeeds = (slot) => (Array.isArray(slot?.also) ? slot.also.filter((r) => typeof r === 'string') : []);
export const isStep = (slot) => slot?.step === true;

// The shapes the story map draws a slot's cube as. StoryMap.jsx places fact,
// action and plan in the events column and the rest in the meaning column. A pack
// puts its slots on the map by naming one of these; a new shape is a change to the
// map, not to a pack.
export const MAP_KINDS = new Set(['fact', 'thought', 'feeling', 'action', 'plan', 'other']);

// The decision component reads these slots by name — they are the engine's, not
// the pack's, for as long as the component is written against them.
export const DECISION_SLOTS = ['goal', 'board_presented', 'sharp_decision', 'package_test'];
// Of those, the one the code writes and the model never does (principle 1): the
// board was presented when the code presented it (session.js, SHOW_BOARD). A
// model's report of it is ignored — before 16.12.2026 a non-zero one, sent before
// the board was shown, kept SHOW_BOARD from ever firing (router-guard).
export const CODE_OWNED_SLOTS = new Set(['board_presented']);

// The load guard is the anti-deadlock backstop: the one guarantee that a stage
// can end when saturation never fires. A pack chooses its value; this bound only
// keeps a pack from switching the backstop off by setting it out of reach. It is
// an engine bound, not a clinical value — Think Twice runs at 20 and 15.
export const LOAD_GUARD_MAX = 50;

// ── Accessors. Stages are addressed by position, 1-based, as meta.currentStage is.
// Anything that is not a whole number names no stage — the engine never guesses.
// They expect a pack validatePack accepted, except where marked tolerant.
export const stageCount = (pack) => pack.stages.length;
export const stageAt = (pack, n) => (Number.isInteger(n) ? pack.stages[n - 1] : undefined);
export const stageKey = (n) => `stage${n}`;
// Tolerant of malformed stages, because validatePack calls them on one.
export const slotIds = (stage) => (Array.isArray(stage?.slots) ? stage.slots.map((s) => s?.id) : []);
export const componentOf = (stage, type) =>
  Array.isArray(stage?.components) ? stage.components.find((c) => c?.type === type) : undefined;
export const hasComponent = (stage, type) => !!componentOf(stage, type);

// Position of the first stage carrying a component, or null.
export function stageWith(pack, type) {
  const i = pack.stages.findIndex((s) => hasComponent(s, type));
  return i === -1 ? null : i + 1;
}

export function stageNumberOf(pack, key) {
  const i = pack.stages.findIndex((s) => s.key === key);
  return i === -1 ? null : i + 1;
}

// ── Slot references. "stageN.slot" is how the StateDocument, the model's reports
// and every store address a slot. A reference names a stage of THIS pack or it is
// not a reference: N is a whole number from 1 to the pack's stage count, written
// without a leading zero. For Think Twice's seven stages that is exactly the
// /^stage([1-7])\.(.+)$/ that nine places in the core used to repeat.
const SLOT_REF = /^stage([1-9]\d*)\.(.+)$/;

export function parseSlotRef(pack, ref) {
  const m = typeof ref === 'string' ? SLOT_REF.exec(ref) : null;
  if (!m) return null;
  const stage = Number(m[1]);
  if (stage > stageCount(pack)) return null;
  return { stage, key: stageKey(stage), slot: m[2] };
}

// A reference to a slot the pack actually has.
export function isSlotOf(pack, ref) {
  const r = parseSlotRef(pack, ref);
  return !!r && slotIds(stageAt(pack, r.stage)).includes(r.slot);
}

// Slot ids carrying a flag anywhere in the pack. Matched by NAME, as the guards
// always matched them: "stage3.wound" is refused although stage 3 has no such
// slot, which is the safe direction for a rule whose failure is the wound drawn on
// someone's screen. validatePack holds a name to the same flags in every stage
// that uses it, so matching by name is never ambiguous.
const flagged = (pack, flag) =>
  new Set(
    pack.stages.flatMap((s) =>
      (Array.isArray(s?.slots) ? s.slots : []).filter((x) => x?.[flag] === true).map((x) => x.id)
    )
  );
export const barredSlots = (pack) => flagged(pack, 'barred');
export const mentalSlots = (pack) => flagged(pack, 'mental');

// The castClarity component: the stage it gates, and the slot the code derives
// from the cast's clarity instead of taking the model's number. One per pack
// (validatePack) — an interview has one cast.
export function castOf(pack) {
  const n = stageWith(pack, 'castClarity');
  return n == null ? null : { stage: n, key: stageKey(n), slot: componentOf(stageAt(pack, n), 'castClarity').slot };
}

// The stages carrying the intensity component, in order, and the KPI key each one
// records into. The first is the baseline, the last the re-measure; the delta
// between them is the KPI. Think Twice: stage 3 against stage 5.
export const intensityStages = (pack) =>
  pack.stages.flatMap((s, i) => (hasComponent(s, 'intensity') ? [i + 1] : []));
export const intensityKey = (n) => `emotionIntensityStage${n}`;

// The story map's fallback order, as [stageKey, slot] pairs per kind — the shape
// storyMap.js lays out. Only for a validated pack: every reference parses.
export function mapNarrative(pack) {
  const rows = Array.isArray(pack.map?.narrative) ? pack.map.narrative : [];
  return rows.map(({ kind, slots }) => ({
    kind,
    slots: slots.map((ref) => {
      const r = parseSlotRef(pack, ref);
      return [r.key, r.slot];
    }),
  }));
}

// The slot whose certainty turns the map from a scene into a journey, or null.
export const mapTimeline = (pack) => parseSlotRef(pack, pack.map?.timeline);

// Where the map's cubes come from. 'reported' (the default): the cubes the
// interviewer reports in `nodes`. 'record': the registrar's record, projected by
// eventMap.js — Ran's ruling of 18.9.2026 that the map is a rendering of the ledger
// ("הגרף מוביל"), first switched on for the parents' interview (16.10.2026) and for
// Think Twice on 24.10.2026, so no shipped interview draws 'reported' now; the
// default stays for a pack that says nothing, and the tests keep it working. A
// record map needs a registrar to write the record (engine.js).
export const MAP_SOURCES = new Set(['reported', 'record']);
export const mapSource = (pack) => pack.map?.source ?? 'reported';

// ── Validation ──
// Returns { ok, errors, limits }, and never throws: an editor hands this whatever
// a person typed. Every entry is a sentence a pack author can act on.
//
//   errors — the pack breaks the contract. No engine could run it as written.
//   limits — the contract allows it, but THIS engine cannot run it yet. Each limit
//            names what lifts it. A pack is runnable only when both are empty.
//            None stands today: the two that did (exactly seven stages; the cast
//            gate only on stage 1) were lifted by phase 1, slice 3 (10.10.2026),
//            when the turn loop moved onto the pack. The channel stays for the next
//            thing the contract allows before the engine can do it.
const SLOT_ID = /^[a-z_]+$/; // gap targets are normalised against this shape (state.js normalizeTarget)
const isPosInt = (v) => Number.isInteger(v) && v >= 1;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isGuard = (v) => isPosInt(v) && v <= LOAD_GUARD_MAX;

// THE FIELDS ARE CLOSED. A field the engine does not read is an error, not an
// extra: the realistic one is a typo, and a typo in this file fails silently —
// `bared: true` leaves a slot unbarred and the wound on the person's screen,
// `require` drops a dependency (router-guard F2, 10.10.2026). A new field is an
// engine change, so it is added here on purpose.
const FIELDS = {
  pack: ['id', 'name', 'version', 'routing', 'stages', 'map', 'intake'],
  intake: ['questions', 'redirect'],
  intakeQuestion: ['id', 'kind', 'label', 'ask', 'options', 'probe', 'address', 'numeric', 'map', 'mapLabel', 'private'],
  intakeOption: ['id', 'text', 'address', 'other'],
  routing: ['softThreshold', 'saturationLimit', 'loadGuard'],
  stage: ['key', 'name', 'label', 'signpost', 'slots', 'requires', 'loadGuard', 'components'],
  slot: ['id', ...SLOT_FLAGS, ...SLOT_NOTES],
  map: ['narrative', 'timeline', 'source'],
  mapRow: ['kind', 'slots'],
};
const COMPONENT_FIELDS = { castClarity: ['type', 'slot'], closing: ['type'], collector: ['type'], decision: ['type'], intensity: ['type'] };
const unknownFields = (obj, allowed) => Object.keys(obj).filter((k) => !allowed.includes(k));

// The intake (src/core/intake.js): fixed questions asked before stage 1. A text
// is a string, or one per form of address ({ male, female, neutral }). At most
// one question sets the form of address, and its options say which.
const isText = (v) =>
  (typeof v === 'string' && v.trim() !== '') ||
  (isObj(v) && typeof v.neutral === 'string' && v.neutral.trim() !== '' &&
    Object.entries(v).every(([k, t]) => ['male', 'female', 'neutral'].includes(k) && typeof t === 'string' && t.trim() !== ''));
function validateIntake(intake, err) {
  if (!isObj(intake)) return err('intake must be an object');
  for (const k of unknownFields(intake, FIELDS.intake)) err(`intake: unknown field "${k}"`);
  if (!Array.isArray(intake.questions) || !intake.questions.length) return err('intake.questions must list at least one question');
  if (intake.redirect !== undefined && !isText(intake.redirect)) err('intake.redirect must be a text');
  const ids = new Set();
  let addressing = 0;
  intake.questions.forEach((q, i) => {
    const at = `intake.questions[${i}]`;
    if (!isObj(q)) return err(`${at} must be an object`);
    for (const k of unknownFields(q, FIELDS.intakeQuestion)) err(`${at}: unknown field "${k}"`);
    if (typeof q.id !== 'string' || !q.id.trim()) err(`${at}.id is required`);
    else if (ids.has(q.id)) err(`${at}.id "${q.id}" is used twice`);
    else ids.add(q.id);
    if (!['text', 'choice'].includes(q.kind)) err(`${at}.kind must be text or choice`);
    if (typeof q.label !== 'string' || !q.label.trim()) err(`${at}.label is required`);
    if (!isText(q.ask)) err(`${at}.ask must be a text`);
    for (const flag of ['probe', 'address', 'numeric', 'private']) {
      if (q[flag] !== undefined && typeof q[flag] !== 'boolean') err(`${at}.${flag} must be true or false`);
    }
    if (q.kind === 'choice') {
      if (!Array.isArray(q.options) || q.options.length < 2) return err(`${at}.options must list at least two options`);
      const optionIds = new Set();
      q.options.forEach((o, j) => {
        const ot = `${at}.options[${j}]`;
        if (!isObj(o)) return err(`${ot} must be an object`);
        for (const k of unknownFields(o, FIELDS.intakeOption)) err(`${ot}: unknown field "${k}"`);
        if (typeof o.id !== 'string' || !o.id.trim() || optionIds.has(o.id)) err(`${ot}.id must be unique and non-empty`);
        optionIds.add(o.id);
        if (!isText(o.text)) err(`${ot}.text must be a text`);
        if (o.address !== undefined && !['male', 'female', 'neutral'].includes(o.address)) err(`${ot}.address must be male, female or neutral`);
        if (o.other !== undefined && typeof o.other !== 'boolean') err(`${ot}.other must be true or false`);
      });
    } else if (q.options !== undefined) err(`${at}.options belong to a choice question`);
    if (q.address) {
      addressing += 1;
      if (q.kind !== 'choice') err(`${at}: the question that sets the form of address must be a choice`);
    }
    if (q.probe && q.kind !== 'text') err(`${at}: only a text answer can be probed`);
    if (q.map !== undefined && !['title', 'fact', 'self'].includes(q.map)) err(`${at}.map must be title, fact or self`);
    if (q.mapLabel !== undefined && (typeof q.mapLabel !== 'string' || !q.mapLabel.trim())) err(`${at}.mapLabel must be a non-empty string`);
    // Fields that would do nothing are errors, like a misspelt one: a reader of
    // the pack would believe they do something (router-guard, 16.12.2026).
    if (q.mapLabel !== undefined && q.map !== 'fact') err(`${at}.mapLabel belongs to a question drawn as a fact`);
    if (q.numeric && q.kind !== 'text') err(`${at}.numeric belongs to a text question`);
    if (q.address && Array.isArray(q.options) && !q.options.some((o) => isObj(o) && o.address !== undefined)) {
      err(`${at}: the question that sets the form of address has no option that sets one`);
    }
  });
  if (addressing > 1) err('intake: at most one question sets the form of address');
  if (intake.questions.filter((q) => isObj(q) && q.map === 'title').length > 1) err('intake: at most one question is drawn as the title');
}

export function validatePack(pack) {
  const errors = [];
  const limits = [];
  const err = (m) => errors.push(m);
  const done = () => ({ ok: errors.length === 0 && limits.length === 0, errors, limits });

  if (!isObj(pack)) {
    err('pack is not an object');
    return done();
  }

  // Data, not code: anything JSON cannot carry (a function, undefined, a Set) is
  // either lost or changed by the round trip.
  try {
    if (hasNonJson(pack) || JSON.stringify(JSON.parse(JSON.stringify(pack))) !== JSON.stringify(pack)) {
      err('pack must be plain data — it holds something JSON cannot carry');
    }
  } catch {
    err('pack must be plain data — it does not serialise');
  }

  for (const k of unknownFields(pack, FIELDS.pack)) err(`pack: unknown field "${k}"`);
  if (typeof pack.id !== 'string' || !pack.id.trim()) err('pack.id is required');
  // Every export opens with which interview it was (Ran, 9.10.2026), so an
  // interview without a name or a version cannot say what it is.
  if (typeof pack.name !== 'string' || !pack.name.trim()) err('pack.name is required');
  if (!isPosInt(pack.version)) err('pack.version must be a positive integer');

  const r = isObj(pack.routing) ? pack.routing : {};
  for (const k of unknownFields(r, FIELDS.routing)) err(`routing: unknown field "${k}"`);
  if (!(typeof r.softThreshold === 'number' && r.softThreshold > 0 && r.softThreshold <= 1)) {
    err('routing.softThreshold must be a number in (0, 1]');
  }
  if (!isPosInt(r.saturationLimit)) err('routing.saturationLimit must be a positive integer');
  if (!isGuard(r.loadGuard)) err(`routing.loadGuard must be a whole number from 1 to ${LOAD_GUARD_MAX}`);

  if (pack.intake !== undefined) validateIntake(pack.intake, err);

  if (!Array.isArray(pack.stages) || !pack.stages.length) {
    err('pack.stages must list at least one stage');
    return done();
  }
  const stages = pack.stages;
  if (!stages.every(isObj)) {
    err('every stage must be an object');
    return done();
  }

  // Stage key → position, for `requires`, read only from well-formed keys.
  const position = new Map(stages.map((s, i) => [s.key, i + 1]));

  stages.forEach((stage, i) => {
    const n = i + 1;
    const where = `stage ${n}`;
    for (const k of unknownFields(stage, FIELDS.stage)) err(`${where}: unknown field "${k}"`);
    if (stage.key !== stageKey(n)) err(`${where}: key must be "${stageKey(n)}" (keys follow order)`);
    if (typeof stage.label !== 'string' || !stage.label.trim()) err(`${where}: label is required`);
    if (stage.name !== undefined && (typeof stage.name !== 'string' || !stage.name.trim())) {
      err(`${where}: name must be text`);
    }
    if (stage.signpost !== undefined && typeof stage.signpost !== 'string') err(`${where}: signpost must be text`);
    if (stage.loadGuard !== undefined && !isGuard(stage.loadGuard)) {
      err(`${where}: loadGuard must be a whole number from 1 to ${LOAD_GUARD_MAX}`);
    }

    if (!Array.isArray(stage.slots) || !stage.slots.length) {
      err(`${where}: slots must list at least one slot`);
    } else if (!stage.slots.every((s) => isObj(s) && typeof s.id === 'string' && SLOT_ID.test(s.id))) {
      err(`${where}: every slot needs an id of lowercase letters and _`);
    } else if (new Set(slotIds(stage)).size !== stage.slots.length) {
      err(`${where}: slot ids must be unique`);
    }
    const ids = Array.isArray(stage.slots) ? stage.slots.filter(isObj).map((s) => s.id) : [];
    for (const s of Array.isArray(stage.slots) ? stage.slots.filter(isObj) : []) {
      for (const k of unknownFields(s, FIELDS.slot)) {
        err(`${where}: slot "${s.id}" has an unknown field "${k}" — a slot carries only ${FIELDS.slot.join(', ')}`);
      }
      for (const flag of SLOT_FLAGS) {
        if (s[flag] !== undefined && typeof s[flag] !== 'boolean') err(`${where}: slot "${s.id}" — ${flag} must be true or false`);
      }
      if (s.step !== undefined && typeof s.step !== 'boolean') err(`${where}: slot "${s.id}" — step must be true or false`);
      // A barred slot is never put to the interviewer as something to ask or to
      // score from the record (stagePicture.js), so `step` on it would say nothing.
      if (s.barred === true && s.step !== undefined) err(`${where}: slot "${s.id}" is barred — step has no effect on it`);
      if (s.also !== undefined && !(Array.isArray(s.also) && s.also.length && s.also.every((r) => typeof r === 'string'))) {
        err(`${where}: slot "${s.id}" — also must list at least one slot, as "stageN.slot"`);
      }
      // The code writes this slot (CODE_OWNED_SLOTS); no interviewer asks about it,
      // so it has nothing to read and nothing to ask anyway.
      if (CODE_OWNED_SLOTS.has(s.id) && (s.step !== undefined || s.also !== undefined)) {
        err(`${where}: slot "${s.id}" is the code's to write — it carries no step and no also`);
      }
    }

    if (stage.requires !== undefined && !Array.isArray(stage.requires)) {
      err(`${where}: requires must be a list of stage keys`);
    }
    for (const req of Array.isArray(stage.requires) ? stage.requires : []) {
      const m = position.get(req);
      if (m == null) err(`${where}: requires unknown stage "${req}"`);
      else if (m >= n) err(`${where}: may only require an earlier stage, not "${req}"`);
    }

    if (stage.components !== undefined && !Array.isArray(stage.components)) {
      err(`${where}: components must be a list`);
    }
    const listed = new Set();
    for (const c of Array.isArray(stage.components) ? stage.components : []) {
      if (!isObj(c) || !COMPONENT_TYPES.has(c.type)) {
        err(`${where}: unknown component "${isObj(c) ? c.type : c}"`);
        continue;
      }
      // The engine reads the first of a type (componentOf), so a second is ignored
      // in silence — two cast gates on one stage would gate on only one of them.
      if (listed.has(c.type)) err(`${where}: "${c.type}" is listed twice`);
      listed.add(c.type);
      for (const k of unknownFields(c, COMPONENT_FIELDS[c.type])) err(`${where}: ${c.type} has an unknown field "${k}"`);
      if (c.type === 'castClarity' && !ids.includes(c.slot)) err(`${where}: castClarity.slot must be one of this stage's slots`);
      // The cast's slot is scored by the code, from the cast's clarity (session.js),
      // and is never put to the interviewer as one to score or to ask: `step` on it
      // would say nothing, exactly as on a barred slot and on the code's own.
      if (c.type === 'castClarity') {
        const castSlot = (Array.isArray(stage.slots) ? stage.slots : []).find((s) => isObj(s) && s.id === c.slot);
        if (castSlot && castSlot.step !== undefined) {
          err(`${where}: slot "${c.slot}" is scored by the code from the cast — step has no effect on it`);
        }
      }
      if (c.type === 'decision') {
        for (const s of DECISION_SLOTS) if (!ids.includes(s)) err(`${where}: the decision component needs slot "${s}"`);
      }
    }
    // A slot only the code writes (CODE_OWNED_SLOTS) belongs to the decision stage:
    // anywhere else the model could never fill it, and the stage could leave only on
    // its load guard (router-guard, 16.12.2026).
    if (!hasComponent(stage, 'decision')) {
      for (const id of ids) if (CODE_OWNED_SLOTS.has(id)) err(`${where}: slot "${id}" is the code's to write, and belongs to the decision stage only`);
    }
    // The decision stage routes by its own rules (board, sharpness, close) and the
    // Router returns before it reads the cast, so a cast gate there would never
    // gate — and deriving a decision slot from the cast would let the cast close
    // the session (router-guard F1, 10.10.2026).
    if (hasComponent(stage, 'castClarity') && hasComponent(stage, 'decision')) {
      err(`${where}: castClarity cannot sit on the decision stage — the decision never reads the cast`);
    }
    // One stage, one way to end: the decision closes on a sharp choice, the
    // closing stage on its summary. Both on one stage would be two
    // closures racing for the same turn.
    // The decision stage routes by its own rules and never reads a load guard, so
    // one set there would promise a backstop that cannot fire.
    if (hasComponent(stage, 'decision') && stage.loadGuard !== undefined) {
      err(`${where}: loadGuard has no effect on the decision stage — it routes by the board and the choice`);
    }
    if (hasComponent(stage, 'closing') && hasComponent(stage, 'decision')) {
      err(`${where}: closing cannot sit on the decision stage — the decision closes the interview itself`);
    }
  });

  const carriers = (type) => stages.map((s, i) => (hasComponent(s, type) ? i + 1 : null)).filter(Boolean);
  const collectors = carriers('collector');
  const decisions = carriers('decision');
  // One cast per interview, so one gate on it: the derived slot is the cast's one
  // score, and two stages deriving it would be two scores of the same thing.
  const closings = carriers('closing');
  for (const [type, at] of [
    ['castClarity', carriers('castClarity')],
    ['closing', closings],
    ['collector', collectors],
    ['decision', decisions],
  ]) {
    if (at.length > 1) err(`only one stage may carry "${type}"`);
  }
  // How an interview ends. Two closures exist: the decision, which closes on a
  // sharp choice that passed the package test, and the closing stage, which
  // closes once it is covered and its summary is confirmed — what comes after a
  // decision, as in the parents' interview: choose a response, then practise it
  // for next time (Natali's step 7). Either way the closure is the last stage:
  // nothing could run after the interview ended.
  const last = stages.length;
  if (!hasComponent(stages[last - 1], 'decision') && !hasComponent(stages[last - 1], 'closing')) {
    err('the last stage must carry "decision" or "closing" — an interview needs a way to end');
  }
  if (closings.length === 1 && closings[0] !== last) {
    err('"closing" must sit on the last stage — the interview ends there');
  }
  // The closing stage is what comes after a decision; the turn loop reads the
  // decision stage on every turn (session.js), so an interview without one cannot
  // run (router-guard, 16.10.2026).
  if (closings.length === 1 && !(decisions.length === 1 && decisions[0] < closings[0])) {
    err('"closing" needs a "decision" stage before it');
  }
  // The board is built from the basket, and an either-or merge re-opens the stage
  // that filled it. Without a collector before it the board is empty and a merge
  // goes nowhere; on the same stage a merge would re-open the stage it is in.
  if (decisions.length === 1 && !(collectors.length === 1 && collectors[0] < decisions[0])) {
    err('the decision component needs a "collector" stage before it');
  }

  // A slot name means one thing. The barred and mental guards match by name (see
  // barredSlots), so a name barred in one stage and not in another would be barred
  // in both — or, read the other way, unbarred where someone meant it barred.
  const flagsOf = new Map();
  for (const s of stages.flatMap((st) => (Array.isArray(st.slots) ? st.slots.filter(isObj) : []))) {
    const sig = SLOT_FLAGS.map((f) => s[f] === true).join();
    if (flagsOf.has(s.id) && flagsOf.get(s.id) !== sig) {
      err(`slot "${s.id}" appears in two stages with different flags — the guards match slots by name`);
    }
    flagsOf.set(s.id, sig);
  }

  // What a topic's interviewer also reads (`also`). Every reference is a real slot
  // of this pack, another one, named once — and never a barred slot, in either
  // direction: what is filed under a barred slot is shown to no interviewer as
  // text under a topic (stagePicture.js prints a count for it and nothing else),
  // and a barred slot fed from elsewhere would be that text arriving by a side door.
  const barredNames = barredSlots(pack);
  stages.forEach((st, i) => {
    for (const s of Array.isArray(st.slots) ? st.slots.filter(isObj) : []) {
      if (!Array.isArray(s.also)) continue;
      const at = `stage ${i + 1}: slot "${s.id}"`;
      if (s.barred === true) err(`${at} is barred — it reads no other slot's material`);
      const seen = new Set();
      for (const ref of s.also.filter((r) => typeof r === 'string')) {
        if (!isSlotOf(pack, ref)) {
          err(`${at} — also names "${ref}", which is not a slot of this pack`);
          continue;
        }
        if (ref === `${st.key}.${s.id}`) err(`${at} — also names the slot itself`);
        if (seen.has(ref)) err(`${at} — also names "${ref}" twice`);
        seen.add(ref);
        if (barredNames.has(parseSlotRef(pack, ref).slot)) err(`${at} — also names "${ref}", which is barred and is shown under no topic`);
      }
    }
  });

  validateMap(pack, err);
  return done();
}

// The story map: where each slot's cube goes until the person relates the pieces
// himself, and which slot turns the scene into a journey. Optional — a pack with
// no map still draws what the model reports, every cube as 'other', in report order.
function validateMap(pack, err) {
  if (pack.map === undefined) return;
  if (!isObj(pack.map)) {
    err('map must be an object');
    return;
  }
  const barred = barredSlots(pack);
  // A reference the map can draw: a real slot, and never a barred one — a barred
  // slot listed here would be drawn by the one consumer told where to put it.
  const drawable = (at, ref) => {
    if (!isSlotOf(pack, ref)) {
      err(`${at}: "${ref}" is not a slot of this pack`);
      return false;
    }
    if (barred.has(parseSlotRef(pack, ref).slot)) {
      err(`${at}: "${ref}" is barred and is never drawn`);
      return false;
    }
    return true;
  };

  for (const k of unknownFields(pack.map, FIELDS.map)) err(`map: unknown field "${k}"`);
  const { narrative, timeline, source } = pack.map;
  if (source !== undefined && !MAP_SOURCES.has(source)) err(`map.source must be one of ${[...MAP_SOURCES].join(', ')}`);
  if (narrative !== undefined && !Array.isArray(narrative)) err('map.narrative must be a list');
  const seen = new Set();
  (Array.isArray(narrative) ? narrative : []).forEach((row, i) => {
    const at = `map.narrative[${i}]`;
    if (!isObj(row) || !MAP_KINDS.has(row.kind)) {
      err(`${at}: kind must be one of ${[...MAP_KINDS].join(', ')}`);
      return;
    }
    for (const k of unknownFields(row, FIELDS.mapRow)) err(`${at}: unknown field "${k}"`);
    if (!Array.isArray(row.slots) || !row.slots.length) {
      err(`${at}: slots must list at least one slot`);
      return;
    }
    for (const ref of row.slots) {
      if (!drawable(at, ref)) continue;
      // One place per cube: listed twice, the later rank would silently win.
      if (seen.has(ref)) err(`${at}: "${ref}" is already placed on the map`);
      seen.add(ref);
    }
  });
  if (timeline !== undefined) drawable('map.timeline', timeline);
}

// ── The pack's texts ──
// What the engine needs from `prompts` to run an interview of this pack (the shape
// is documented in promptBuilder.js). Three texts are conditional and checked where
// they are used: `registrar` only while the registrar is switched on (engine.js
// knows the switch; this module must import nothing from core); `registrarAsk`,
// which goes with it — a pack that has a registrar must say how the interviewer
// asks a question in its name (below); and `judge`, which belongs to the
// acceptance harness and not to the interview (judge.js).
export const REQUIRED_PROMPTS = ['resistance', 'evaluator', 'summary', 'summaryNudge', 'opener', 'board'];

export function validatePrompts(pack, prompts) {
  const errors = [];
  if (!isObj(prompts)) return { ok: false, errors: ['prompts is not an object'] };
  for (const k of REQUIRED_PROMPTS) {
    if (typeof prompts[k] !== 'string' || !prompts[k].trim()) errors.push(`prompts.${k} is missing`);
  }
  // The interviewer's guidelines: the shared super file and this interview's own.
  // Only the shape is checked here; how the two compose (locked and required
  // blocks) is checked by createEngine through guidelines.js — this module imports
  // nothing from core.
  const g = prompts.guidelines;
  if (!isObj(g) || typeof g.super !== 'string' || !g.super.trim() || typeof g.specific !== 'string' || !g.specific.trim()) {
    errors.push('prompts.guidelines must be { super, specific }, both non-empty');
  }
  // An interview with a registrar lets it hand the interviewer a question to ask in
  // its name (Ran, 8.12.2026; promptBuilder.js renderRegistrarAsk). The words of
  // that instruction are the pack's. One that opts out of the registrar (null) has
  // nobody to ask, and needs none.
  if (prompts.registrar !== null && (typeof prompts.registrarAsk !== 'string' || !prompts.registrarAsk.trim())) {
    errors.push('prompts.registrarAsk is missing — the registrar hands its questions to the interviewer through it');
  }
  // An intake that reads an answer for "did the person start telling the story"
  // needs the intake agent's text (src/core/intake.js). One with no probed
  // question asks its questions and never calls the model.
  if (isObj(pack?.intake) && Array.isArray(pack.intake.questions) && pack.intake.questions.some((q) => q?.probe)) {
    if (typeof prompts.intake !== 'string' || !prompts.intake.trim()) {
      errors.push('prompts.intake is missing — the intake reads its probed answers through it');
    }
  }
  // The check for an answer that continues in a second message (continuation.js)
  // is optional, and comes with its instruction to the interviewer: a check whose
  // "yes" tells the interviewer nothing would be a call for nothing, and an
  // instruction with no check would never be read.
  const has = (k) => typeof prompts[k] === 'string' && prompts[k].trim().length > 0;
  if (prompts.continuation !== undefined && !has('continuation')) {
    errors.push('prompts.continuation must be a non-empty text when given');
  }
  if (has('continuation') !== has('continuationNote')) {
    errors.push('prompts.continuation and prompts.continuationNote go together — the check, and what the interviewer is told when it says yes');
  }
  // At least one real line: every prompt prints this list under its own heading.
  if (
    !Array.isArray(prompts.forbidden) ||
    !prompts.forbidden.every((l) => typeof l === 'string') ||
    !prompts.forbidden.some((l) => l.trim())
  ) {
    errors.push('prompts.forbidden must be a non-empty list of lines');
  }
  if (!isObj(prompts.stages)) {
    errors.push('prompts.stages is missing');
  } else {
    const keys = Array.isArray(pack?.stages) ? pack.stages.filter(isObj).map((s) => s.key) : [];
    for (const key of keys) {
      if (typeof prompts.stages[key] !== 'string' || !prompts.stages[key].trim()) {
        errors.push(`prompts.stages.${key} is missing — every stage needs its agent`);
      }
    }
    // A text for a stage the pack does not have would never run — almost always a
    // typo in a key, which is worth hearing about before an interview starts.
    for (const key of Object.keys(prompts.stages)) {
      if (!keys.includes(key)) errors.push(`prompts.stages.${key} names no stage of this pack`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function hasNonJson(v) {
  if (v === null) return false;
  const t = typeof v;
  if (t === 'function' || t === 'undefined' || t === 'symbol' || t === 'bigint') return true;
  if (t === 'number') return !Number.isFinite(v); // JSON turns NaN and Infinity into null
  if (t !== 'object') return false;
  if (Array.isArray(v)) return v.some(hasNonJson);
  if (Object.getPrototypeOf(v) !== Object.prototype) return true; // Set, Map, Date, class instances
  return Object.values(v).some(hasNonJson);
}

// Fail at load, not mid-interview. The pack the engine runs by default is checked
// once, when this module first loads, and a broken one stops the app before the
// first turn instead of mis-routing a real person's interview. At the bottom on
// purpose: everything validatePack reads is initialised by now.
const check = validatePack(DEFAULT_PACK);
if (!check.ok) {
  throw new Error(`The default interview pack cannot run: ${[...check.errors, ...check.limits].join('; ')}`);
}
