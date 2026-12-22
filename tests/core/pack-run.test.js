// A whole interview on a pack that is not Think Twice.
//
// Phase 1, slice 3 (10.10.2026): the turn loop used to be written for Think Twice's
// seven stages — slot references by /^stage([1-7])\./, the cast merged and scored
// only in stage 1 as `actors`, the board and the close written into stage 7,
// intensity measured in stages 3 and 5, the wound and the ADHD pattern barred by
// name in a constant. validatePack refused to run any other shape. This file is the
// proof that it no longer has to: four stages, the cast gated on stage 2 under
// another slot name, intensity measured in stages 2 and 3, the decision on stage 4,
// and a barred slot called neither `wound` nor `adhd_pattern` — run from the first
// turn to a closed session through createEngine, the way a shell runs one.
//
// The barred slot is the part that matters most. Its failure is not a crash, it is
// the hidden material drawn on the person's screen, so every path that could leak
// it is walked: the display stores, the map, the redacted account the summary and
// the opener are written from — and the full account the probe needs, where it must
// still be.

import { describe, it, expect, beforeAll } from 'vitest';
import { createEngine } from '../../src/core/engine.js';
import { validatePack } from '../../src/core/pack.js';
import { Decision } from '../../src/core/router.js';
import { four, prompts } from '../helpers/four-stage.js';
import { createEventRecord, mergeBeats, mergeStances } from '../../src/core/eventRecord.js';
import { mergeActorMap } from '../../src/core/state.js';
import { stagePicture, renderStagePicture, renderDelta, recordedUnscored } from '../../src/core/stagePicture.js';

// The hidden material, in words that cannot turn up anywhere by accident.
const HURT_TEXT = 'אני לא שווה כלום';
const HURT_LABEL = 'פגיעה עמוקה';

// A scripted model. Each turn sets what the registrar and the probe report; the
// summary, the opener and the board answer the same way every time.
const calls = [];
let next = { registrar: {}, probe: {} };
const complete = async (req) => {
  const p = req.systemPrompt;
  const sys = typeof p === 'string' ? p : `${p.stable}\n${p.volatile}`;
  calls.push({ mode: req.mode ?? 'probe', stage: req.stage, sys });
  switch (req.mode) {
    case 'registrar':
      return { ok: true, raw: JSON.stringify(next.registrar) };
    case 'summary':
      return { ok: true, message: 'בוא נוודא שהבנתי נכון — זה מדויק?' };
    case 'opener':
      return { ok: true, message: 'נמשיך מכאן. מה עוד חשוב?' };
    case 'board':
      return { ok: true, message: 'הנה מה שאספנו.', evaluation: { board: [{ option: 'לדבר איתו' }] } };
    default:
      return { ok: true, message: 'ומה קרה אז?', evaluation: { slots: {}, ...next.probe } };
  }
};

describe('a four-stage interview runs from the first turn to a close', () => {
  const interview = createEngine({ pack: four, prompts, complete });
  let state;
  let history = [];
  const log = [];
  let heldOnCast; // the state after the turn the muddled cast held stage 2

  const turn = async (text, script) => {
    next = { registrar: {}, probe: {}, ...script };
    const r = await interview.runTurn(state, history, text);
    state = r.nextState;
    history = [...history, { role: 'user', content: text }, { role: 'assistant', content: r.reply }];
    log.push(r.decision);
    return r;
  };
  const lastCall = (mode) => calls.filter((c) => c.mode === mode).at(-1);

  beforeAll(async () => {
    state = interview.createState();

    // Stage 1 — the registrar records a beat, the hidden hurt and a muddled cast;
    // the probe tries to put the hurt on the map by every route it has.
    await turn('נפגשנו במשרד והוא צעק עליי', {
      registrar: {
        beats: [
          { id: 'met', slot: 'stage1.event', actor: 'self', text: 'נפגשתם במשרד', label: 'הפגישה' },
          // Stage 6 of a four-stage interview names nothing — it is not stored.
          { id: 'ghost', slot: 'stage6.event', actor: 'self', text: 'משהו אחר', label: 'אחר' },
        ],
        stances: [{ id: 'hurt', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: HURT_TEXT, label: HURT_LABEL, source: 'stated' }],
        actors: [{ id: 'boss', label: 'המנהל', clear: false }],
        edges: [{ from: 'stage2.hidden_hurt', to: 'stage1.when', kind: 'because', confirmed: true }],
        groups: [{ id: 'ground', label: 'ברקע', kind: 'community', members: ['stage2.hidden_hurt', 'stage1.event', 'stage1.when'], confirmed: true }],
      },
      probe: {
        slots: { event: 2, when: 2, 'stage2.reading': 1 },
        emotionIntensity: 9, // no intensity component on stage 1 — not recorded
        mapLabels: { event: 'צעקה', when: 'בבוקר', 'stage2.hidden_hurt': HURT_LABEL },
        nodes: [
          { id: 'shout', label: 'צעקה', slot: 'stage1.event' },
          { id: 'hurt_cube', label: HURT_LABEL, slot: 'stage2.hidden_hurt' },
        ],
        edges: [
          { from: 'stage2.hidden_hurt', to: 'shout', kind: 'because', confirmed: true },
          { from: 'stage2.reading', to: 'shout', kind: 'about', confirmed: true },
          { from: 'shout', to: 'stage1.when', kind: 'about', confirmed: true },
        ],
        groups: [{ id: 'office', label: 'המשרד', kind: 'process', members: ['shout', 'stage2.hidden_hurt', 'stage1.when'], confirmed: true }],
      },
    });

    // Stage 2 — the cast is unclear, so the stage holds; then it clears.
    await turn('אני לא בטוח מי עוד היה שם', {
      probe: {
        slots: { people: 2, reading: 2, hidden_hurt: 2 },
        actorMap: [{ id: 'boss', label: 'המנהל', clear: false }],
        emotionIntensity: 7,
      },
    });
    heldOnCast = state;
    await turn('רק הוא, ואני', { probe: { actorMap: [{ id: 'boss', label: 'המנהל', clear: true }] } });

    // Stage 3 — the collector.
    await turn('אפשר לדבר איתו או לחכות', {
      probe: { slots: { options: 2 }, alternatives: ['לדבר איתו', 'לחכות'], emotionIntensity: 4 },
    });

    // Stage 4 — the board, a real either-or that re-opens the collector, and back.
    await turn('אני רוצה שזה ייפתר', { probe: { slots: { goal: 1 } } });
    await turn('אולי גם וגם — לדבר איתו מחר וגם לכתוב לו', { probe: { mergeAttempt: 'real' } });
    await turn('כן, זה מה שאני רוצה להוסיף', { probe: { alternatives: ['לכתוב לו מחר'] } });
    await turn('המטרה שלי ברורה', { probe: { slots: { goal: 2 } } });
    await turn('אני אדבר איתו מחר בבוקר', {
      probe: { slots: { sharp_decision: 2, package_test: 2 }, decisionType: 'sharp', decision: { choice: 'לדבר איתו' } },
    });
  });

  it('is a pack this engine accepts', () => {
    expect(validatePack(four)).toEqual({ ok: true, errors: [], limits: [] });
  });

  it('walks the Router through every stage and closes on the fourth', () => {
    expect(log).toEqual([
      Decision.REQUEST_CONFIRMATION, // stage 1 complete
      Decision.STAY, // stage 2 held on the muddled cast
      Decision.REQUEST_CONFIRMATION, // stage 2 complete once the cast is clear
      Decision.REQUEST_CONFIRMATION, // stage 3 complete
      Decision.SHOW_BOARD, // stage 4: the board, as soon as the goal is known
      Decision.REOPEN, // a real either-or goes back to the collector
      Decision.REQUEST_CONFIRMATION, // stage 3 again
      Decision.SHOW_BOARD, // the board again, on the new basket
      Decision.SESSION_COMPLETE,
    ]);
    expect(state.meta.sessionComplete).toBe(true);
    expect(state.meta.currentStage).toBe(4);
  });

  it('gates and scores the cast where the pack put it', () => {
    // The model said 2; the code derived 1 from a cast with an unclear character,
    // and the stage held on it. Once the cast cleared, the score followed.
    expect(heldOnCast.coverage.stage2.people).toBe(1);
    expect(heldOnCast.meta.currentStage).toBe(2);
    expect(state.coverage.stage2.people).toBe(2);
    // Nothing is written where Think Twice keeps its cast.
    expect(state.coverage.stage1).toEqual({ event: 2, when: 2 });
  });

  it('routes a cross-stage report into the stage it names', () => {
    // "stage2.reading" was reported in stage 1 and pre-seeded to 1; stage 2 took it to 2.
    expect(state.coverage.stage2.reading).toBe(2);
    // And a reference past the last stage is no reference at all.
    expect(state.eventRecord.beats.met).toBeDefined();
    expect(state.eventRecord.beats.ghost).toBeUndefined();
  });

  it('measures intensity only on the stages that carry the component', () => {
    expect(state.meta.kpi.emotionIntensityStage2).toBe(7);
    expect(state.meta.kpi.emotionIntensityStage3).toBe(4);
    expect(Object.keys(state.meta.kpi).filter((k) => k.startsWith('emotionIntensity'))).toEqual([
      'emotionIntensityStage2',
      'emotionIntensityStage3',
    ]);
  });

  it('shows the board and closes on the decision stage, whatever its number', () => {
    expect(calls.filter((c) => c.mode === 'board').map((c) => c.stage)).toEqual([4, 4]);
    expect(state.coverage.stage4.board_presented).toBe(2);
    expect(state.meta.kpi.questionsPerStage.stage4).toBeGreaterThan(0);
    expect(state.coverage.stage7).toBeUndefined();
    expect(state.basket.map((b) => b.text)).toEqual(['לדבר איתו', 'לחכות', 'לכתוב לו מחר']);
  });

  it('frames the re-open with the collector’s own number', () => {
    const reopen = calls.find((c) => c.mode === 'opener' && c.sys.includes('חזרה לשלב החלופות'));
    expect(reopen.sys).toContain('חזרה לשלב החלופות (3)');
    expect(reopen.stage).toBe(3);
  });

  it('puts each stage’s own agent in the probe', () => {
    const stagesProbed = new Set(calls.filter((c) => c.mode === 'probe').map((c) => c.stage));
    expect([...stagesProbed].sort()).toEqual([1, 2, 3, 4]);
    for (const c of calls.filter((x) => x.mode === 'probe')) expect(c.sys).toContain(`[stage${c.stage}]`);
  });

  describe('the barred slot is the pack’s, under any name', () => {
    it('keeps it for the Router and the probe', () => {
      expect(state.coverage.stage2.hidden_hurt).toBe(2);
      expect(state.eventRecord.stances.hurt.text).toBe(HURT_TEXT);
      expect(interview.renderEvent(state, { full: true })).toContain(HURT_TEXT);
      expect(calls.filter((c) => c.mode === 'probe').at(-1).sys).toContain(HURT_TEXT);
    });

    it('refuses it at every display store', () => {
      expect(state.mapLabels.stage2?.hidden_hurt).toBeUndefined();
      expect(Object.values(state.nodes).map((n) => n.slot)).not.toContain('stage2.hidden_hurt');
      expect(Object.keys(state.edges).some((id) => id.includes('hidden_hurt'))).toBe(false);
      expect(state.groups.office.members).toEqual(['shout', 'stage1.when']);
      expect(state.groups.ground.members).toEqual(['stage1.event', 'stage1.when']);
      expect(JSON.stringify([state.mapLabels, state.nodes, state.edges, state.groups])).not.toContain(HURT_LABEL);
    });

    it('never draws it on the map', () => {
      expect(JSON.stringify(interview.buildMap(state))).not.toContain(HURT_LABEL);
    });

    it('never recites it — not in the account, the summary, the opener or the board', () => {
      expect(interview.renderEvent(state)).not.toContain(HURT_TEXT);
      for (const mode of ['summary', 'opener', 'board']) {
        const spoken = calls.filter((c) => c.mode === mode);
        expect(spoken.length).toBeGreaterThan(0);
        for (const c of spoken) expect(c.sys, mode).not.toContain(HURT_TEXT);
      }
    });
  });

  it('lets only the pack’s minds be about something', () => {
    expect(state.edges['stage2.reading→shout']).toMatchObject({ kind: 'about' });
    // A beat is not a mind in this pack, so its `about` was refused, not flipped.
    expect(state.edges['shout→stage1.when']).toBeUndefined();
  });

  it('draws the map in the pack’s narrative, and turns it into a journey on its timeline', () => {
    const map = interview.buildMap(state);
    expect(map.form).toBe('journey');
    expect(map.stations.find((n) => n.id === 'shout')).toMatchObject({ kind: 'fact' });
  });
});

// The barred slot, by the two routes the registrar gained on 8.12.2026: a key that
// is folded into its list (`stance_updates`), and a second try after a reply that
// was not a report. Both land in the same stores as before, which refuse a barred
// slot at every display — whatever the pack calls it (router-guard, 8.12.2026).
describe('a barred slot under a folded key, on the second try, with a record-drawn map', () => {
  const SECRET = 'אני לא שווה כלום';
  const LABEL = 'לא שווה';
  const drawn = { ...four, map: { ...four.map, source: 'record' } };
  const REPORT = JSON.stringify({
    actors: [{ id: 'self', label: 'אתה', clear: true }],
    beat_updates: [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'עזבת את הפגישה', label: 'עזבת', camera: true, phase: 'during' }],
    stance_updates: [{ id: 'hurt', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: SECRET, label: LABEL, source: 'stated' }],
    edge_changes: [{ from: 'stance:hurt', to: 'b1', kind: 'about', confirmed: true }],
    group_updates: [{ id: 'g', label: 'ברקע', kind: 'community', members: ['stage2.hidden_hurt', 'stage1.event'], confirmed: true }],
  });

  const OWN_KEYS = JSON.stringify({
    actors: JSON.parse(REPORT).actors,
    beats: JSON.parse(REPORT).beat_updates,
    stances: JSON.parse(REPORT).stance_updates,
    edges: JSON.parse(REPORT).edge_changes,
    groups: JSON.parse(REPORT).group_updates,
  });
  async function oneTurn(replies) {
    let n = 0;
    const complete = async (req) =>
      req.mode === 'registrar'
        ? { ok: true, raw: replies[Math.min(n++, replies.length - 1)] }
        : { ok: true, message: 'שאלה?', evaluation: { slots: { event: 2, when: 2 } } };
    const engine = createEngine({ pack: drawn, prompts, complete });
    const r = await engine.runTurn(engine.createState(), [{ role: 'assistant', content: 'מה קרה?' }], 'עזבתי');
    return { engine, r, state: r.nextState };
  }

  it('is kept for the probe, and reaches no drawing and no account a person reads', async () => {
    const { engine, r, state } = await oneTurn(['ומה הרגשת באותו רגע?', REPORT]);

    expect(r.registrar).toMatchObject({ error: null, attempts: 2, keys: { folded: ['beat_updates', 'stance_updates', 'edge_changes', 'group_updates'], other: 0 } });
    // Stored, for the Router's stage and the interviewer's next question.
    expect(state.eventRecord.stances.hurt.text).toBe(SECRET);
    expect(state.eventRecord.beats.b1.text).toBe('עזבת את הפגישה');
    expect(engine.renderEvent(state, { full: true })).toContain(SECRET);
    // Refused wherever a person could see it.
    const map = JSON.stringify(engine.buildMap(state));
    expect(map).toContain('עזבת');
    expect(map).not.toContain(SECRET);
    expect(map).not.toContain(LABEL);
    expect(engine.renderEvent(state)).not.toContain(SECRET);
    expect(state.groups.g?.members ?? []).not.toContain('stage2.hidden_hurt');
    expect(JSON.stringify([state.mapLabels, state.nodes, state.edges, state.groups])).not.toContain(LABEL);
  });

  it('is no new route: the same report under its own keys, read at the first try, leaves the same state', async () => {
    const folded = await oneTurn(['ומה הרגשת באותו רגע?', REPORT]);
    const own = await oneTurn([OWN_KEYS]);
    const view = ({ state, engine }) => ({
      record: state.eventRecord,
      cast: state.actorMap,
      edges: state.edges,
      groups: state.groups,
      forks: state.openForks,
      coverage: state.coverage,
      map: engine.buildMap(state),
    });
    expect(view(folded)).toEqual(view(own));
  });
});

// What the interviewer is shown of its own stage's topics (stagePicture.js,
// 22.12.2026) keeps the same two rules under other names: the pack's barred slot
// is a count and never its words, and the pack's cast slot is the code's to
// score. Think Twice's names for them are `wound` and `actors`; here they are
// `hidden_hurt` and `people`, on stage 2.
describe('the per-topic picture keeps the pack’s barred slot and cast slot, under any name', () => {
  const engine = createEngine({ pack: four, prompts, complete });
  const record = () => {
    let r = createEventRecord();
    r = mergeBeats(r, [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'עזבת את הפגישה', camera: true }], four);
    r = mergeStances(
      r,
      [
        { id: 'hurt', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: HURT_TEXT, label: HURT_LABEL, source: 'stated' },
        { id: 'read', slot: 'stage2.reading', type: 'reading', actor: 'self', text: 'הוא רצה להשפיל אותך', source: 'stated' },
      ],
      four
    );
    return r;
  };
  const inStage = (n, cov = {}) => {
    const s = engine.createState();
    const key = `stage${n}`;
    return {
      ...mergeActorMap(s, [{ id: 'boss', label: 'המנהל', clear: true }]),
      eventRecord: record(),
      coverage: { ...s.coverage, [key]: { ...s.coverage[key], ...cov } },
      meta: { ...s.meta, currentStage: n },
    };
  };

  it('the barred slot is a count on its own stage’s picture, and has no row where a person’s screen is written', () => {
    const s = inStage(2);
    expect(stagePicture(s, { stage: 2, pack: four, full: true }).find((row) => row.slot === 'hidden_hurt')).toEqual({
      slot: 'hidden_hurt', barred: true, count: 1,
    });
    const full = renderStagePicture(s, { stage: 2, pack: four, full: true });
    expect(full).toContain('- hidden_hurt: נאמר (1), הטקסט לא מוצג כאן');
    expect(full).not.toContain(HURT_TEXT);
    expect(full).not.toContain(HURT_LABEL);
    const redacted = renderStagePicture(s, { stage: 2, pack: four });
    expect(redacted).not.toContain('hidden_hurt');
    expect(redacted).not.toContain(HURT_TEXT);
  });

  it('what the last answer added names it in its own stage only, and never its words', () => {
    const before = engine.createState();
    expect(renderDelta(before, inStage(2), { pack: four })).toContain('- חדש · stage2.hidden_hurt: נאמר, הטקסט לא מוצג כאן');
    for (const n of [1, 3, 4]) {
      const text = renderDelta(before, inStage(n), { pack: four });
      expect(text).toContain('- חדש: נאמר (1), הטקסט לא מוצג כאן');
      expect(text).not.toContain('hidden_hurt');
    }
    for (const n of [1, 2, 3, 4]) {
      const text = renderDelta(before, inStage(n), { pack: four });
      expect(text).not.toContain(HURT_TEXT);
      expect(text).not.toContain(HURT_LABEL);
    }
  });

  // router-guard, 22.12.2026 (B3). The block the interviewer reads is built with
  // the interview's own pack: built with the default one, a slot named anything
  // but Think Twice's names does not parse, and everything this interview filed
  // comes out as "said, not shown" — the interviewer would be told nothing of
  // what the answer added. This case fails when `pack` is dropped from the call
  // in promptBuilder.js.
  it('the turn’s prompt lists what the answer added under this interview’s own topics', async () => {
    const s = engine.createState();
    const inTwo = { ...mergeActorMap(s, [{ id: 'boss', label: 'המנהל', clear: true }]), meta: { ...s.meta, currentStage: 2 } };
    next = {
      registrar: {
        stances: [
          { id: 'hurt', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: HURT_TEXT, label: HURT_LABEL, source: 'stated' },
          { id: 'read', slot: 'stage2.reading', type: 'reading', actor: 'self', text: 'הוא רצה להשפיל אותך', source: 'stated' },
        ],
      },
      probe: {},
    };
    const p = calls.length;
    await engine.runTurn(inTwo, [{ role: 'assistant', content: 'מה זה אמר לך?' }], 'שהוא רצה להשפיל אותי');
    next = { registrar: {}, probe: {} };
    const sys = calls.slice(p).find((c) => c.mode === 'probe').sys;
    const from = sys.indexOf('## מה התחדש מאז השאלה הקודמת שלך');
    expect(from).toBeGreaterThan(-1);
    const block = sys.slice(from).split('\n## ')[0];
    expect(block).toMatch(/- חדש · stage2\.reading: .*הוא רצה להשפיל אותך/);
    expect(block).toContain('- חדש · stage2.hidden_hurt: נאמר, הטקסט לא מוצג כאן');
    expect(block).not.toContain(HURT_TEXT);
    expect(block).not.toContain(HURT_LABEL);
  });

  it('neither is put to the interviewer as a slot to score from the record', () => {
    // `reading` is: the person said it. The hidden one is not, and the cast's
    // slot is not — the code derives it from the cast.
    const s = inStage(2);
    expect(stagePicture(s, { stage: 2, pack: four, full: true }).map((row) => row.slot)).toEqual(['people', 'reading', 'hidden_hurt']);
    expect(recordedUnscored(s, four)).toEqual(['reading']);
    const p = calls.length;
    return engine.runTurn(s, [{ role: 'assistant', content: 'מה קרה?' }], 'ככה זה היה').then(() => {
      const sys = calls.slice(p).find((c) => c.mode === 'probe').sys;
      expect(sys).toContain('\nrecorded_not_scored_this_stage: reading');
      expect(sys).not.toMatch(/recorded_not_scored_this_stage:.*(people|hidden_hurt)/);
      expect(sys).not.toMatch(/untouched_this_stage:.*hidden_hurt/);
    });
  });
});

// Transition Protocol §7: the session closes only after the board was presented
// in full. Until 22.12.2026 a reply that scored the choice and its test before
// any board ended the interview with no board (router-guard).
describe('the interview closes only after the board was shown', () => {
  it('a reply that scores the goal, the choice and its test at once is shown the board, and has decided nothing', async () => {
    const engine = createEngine({ pack: four, prompts, complete });
    let s = engine.createState();
    s = {
      ...s,
      basket: [{ text: 'לדבר איתו' }, { text: 'לחכות' }],
      coverage: { ...s.coverage, stage3: { ...s.coverage.stage3, options: 2 } },
      meta: { ...s.meta, currentStage: 4 },
    };
    next = {
      registrar: {},
      probe: { slots: { goal: 2, sharp_decision: 2, package_test: 2 }, decisionType: 'sharp', decision: { choice: 'לדבר איתו' } },
    };
    const said = 'אני רוצה שזה ייפתר, ואני אדבר איתו מחר';
    const r1 = await engine.runTurn(s, [{ role: 'assistant', content: 'מה אתה רוצה שיקרה?' }], said);
    expect(r1.decision).toBe(Decision.SHOW_BOARD);
    expect(r1.nextState.meta.sessionComplete).toBeFalsy();
    // the board is up; a choice made before it was shown is not the decision
    expect(r1.nextState.coverage.stage4).toMatchObject({ goal: 2, board_presented: 2, sharp_decision: 0, package_test: 0 });

    // facing the board, the same choice closes the interview
    const history = [{ role: 'assistant', content: 'מה אתה רוצה שיקרה?' }, { role: 'user', content: said }, { role: 'assistant', content: r1.reply }];
    next = { registrar: {}, probe: { slots: { sharp_decision: 2, package_test: 2 }, decisionType: 'sharp', decision: { choice: 'לדבר איתו' } } };
    const r2 = await engine.runTurn(r1.nextState, history, 'אדבר איתו מחר בבוקר');
    expect(r2.decision).toBe(Decision.SESSION_COMPLETE);
    expect(r2.nextState.meta.sessionComplete).toBe(true);
  });

  it('with no goal yet, the same reply decides nothing and shows nothing: the goal is asked first', async () => {
    const engine = createEngine({ pack: four, prompts, complete });
    let s = engine.createState();
    s = {
      ...s,
      basket: [{ text: 'לדבר איתו' }],
      coverage: { ...s.coverage, stage3: { ...s.coverage.stage3, options: 2 } },
      meta: { ...s.meta, currentStage: 4 },
    };
    next = { registrar: {}, probe: { slots: { sharp_decision: 2, package_test: 2 }, decisionType: 'sharp', decision: { choice: 'לדבר איתו' } } };
    const r = await engine.runTurn(s, [{ role: 'assistant', content: 'מה אתה רוצה שיקרה?' }], 'אני אדבר איתו מחר');
    expect(r.decision).toBe(Decision.STAY);
    expect(r.nextState.meta.sessionComplete).toBeFalsy();
    expect(r.nextState.coverage.stage4.board_presented).toBe(0);
  });
});
