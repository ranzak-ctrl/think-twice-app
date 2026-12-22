import { describe, it, expect } from 'vitest';
import { route } from '../../src/core/router.js';
import { createState, mergeActorMap } from '../../src/core/state.js';
import { applyRegistrar, parseRegistrarResponse } from '../../src/core/registrar.js';
import { createEngine } from '../../src/core/engine.js';
import { parseResponse } from '../../src/core/responseParser.js';
import { four, prompts as fourPrompts } from '../helpers/four-stage.js';

// The exit bar docs/event-model.md §8 states — "החלטות ה-Router זהות בית-בבית עם
// הרשם ובלעדיו" — with no test enforcing it. router-guard flagged that gap: the
// 34-case matrix exercises route() directly and never asks what the registrar does
// to it. This file is that guard, and it is the gate on REGISTRAR_ENABLED.
//
// The claim under test is NOT "the registrar changes nothing" — it writes exactly
// one Router-visible cell, `coverage.stage1.actors`, and does so through
// deriveActorsScore, i.e. the code deriving a score from the cast's clarity rather
// than a model reporting one. That is the pre-existing, CLAUDE.md-blessed contract
// that session.js already ran. The claim is that it writes NOTHING ELSE the Router
// can see, ever — no meta field, and no other coverage cell.
//
// Since 8.12.2026 there is a second documented exception, and it is session.js's,
// not applyRegistrar's: a turn the registrar commanded (a `clarifications` item the
// code hands the interviewer to ask) that brings the stage nothing does not count
// toward saturation — bounded by the streak cap, a delay and never a hastening
// (transition-protocol rule 3; the bound is pinned in session-registrar-ask.test.js).
// The last describe here says exactly what else that turn may differ in: nothing.

const CORES = {
  1: ['trigger', 'timeline', 'actors', 'status', 'auto_reaction'],
  2: ['causal', 'meaning', 'wound', 'adhd_pattern'],
  3: ['emotion', 'intensity', 'past_echo'],
  4: ['auto_reaction', 'planned_reaction'],
  5: ['perspective', 'intention', 'alt_formulation', 're_emotion'],
  6: ['alternatives', 'zero_action', 'alt_from_transform'],
  7: ['goal', 'board_presented', 'sharp_decision', 'package_test'],
};

function fill(state, stage, value) {
  const key = `stage${stage}`;
  const slots = Object.fromEntries(CORES[stage].map((k) => [k, value]));
  return { ...state, coverage: { ...state.coverage, [key]: { ...state.coverage[key], ...slots } } };
}

// A spread of states wide enough that a Router-visible side effect would have to
// hide in all of them to survive: every stage, at every coverage level, saturated
// and not, mid-confirmation, inside a rejection grace window, and at the guard.
function states() {
  const out = [];
  for (let stage = 1; stage <= 7; stage++) {
    for (const level of [0, 1, 2]) {
      for (const sat of [0, 2]) {
        let s = createState();
        s = { ...s, meta: { ...s.meta, currentStage: stage, saturationCount: sat } };
        for (let n = 1; n <= stage; n++) s = fill(s, n, n < stage ? 2 : level);
        out.push({ label: `stage${stage} lvl${level} sat${sat}`, state: s });
      }
    }
  }
  const base = createState();
  out.push({ label: 'full coverage, mid-stage', state: { ...fill(base, 1, 2), meta: { ...base.meta, questionCount: 4 } } });
  out.push({ label: 'at the load guard', state: { ...base, meta: { ...base.meta, questionCount: 25 } } });
  out.push({ label: 'safety stop', state: { ...base, meta: { ...base.meta, safetyFlag: true } } });
  out.push({ label: 'session complete', state: { ...base, meta: { ...base.meta, sessionComplete: true } } });
  return out;
}

// Everything the registrar can report EXCEPT the cast — the material that must be
// invisible to the Router no matter how much of it arrives.
const FULL_REPORT = parseRegistrarResponse(JSON.stringify({
  setting: { place: 'בסלון', time: 'בערב', precedent: 'פעם שלישית', conditions: ['גב תפוס', 'אין שותפות'] },
  beats: [
    { id: 'b1', slot: 'stage1.trigger', actor: 'self', text: 'עברת בסלון', label: 'עברת', camera: true, phase: 'during' },
    { id: 'b2', slot: 'stage4.auto_reaction', actor: 'self', text: 'יצאת מהחדר', label: 'יצאת', camera: true, phase: 'after' },
    { id: 'b3', slot: 'stage2.wound', actor: 'self', text: 'אני לא שווה', label: 'לא שווה', camera: false },
  ],
  stances: [
    { id: 's1', slot: 'stage2.causal', type: 'reading', actor: 'self', text: 'החליטו בלעדיי', source: 'stated' },
    { id: 's2', slot: 'stage5.intention', type: 'want', actor: 'wife', text: 'רגע נעים', source: 'attributed', third_person: true },
    { id: 's3', slot: 'stage7.goal', type: 'goal', actor: 'self', text: 'שיראו בי שותף', source: 'stated' },
  ],
  emotions: [{ id: 'e1', slot: 'stage3.emotion', actor: 'self', name: 'עלבון', granular: true, intensity: 8 }],
  edges: [{ from: 'stage1.trigger', to: 'stage2.causal', kind: 'because', confirmed: true }],
  groups: [{ id: 'g1', label: 'המשפחה', kind: 'community', members: ['actor:wife', 'actor:romi'], confirmed: true }],
  open_forks: [{ id: 'f1', question: 'מי מחליט על חופשות', options: ['אתה', 'היא'] }],
  gap_observations: [
    { target: 'stage1.timeline', dimension: 'factual', level: 1, note: 'שתי גרסאות לתאריך' },
    { target: 'stage2.causal', dimension: 'cognitive', level: 2, note: 'סתירה' },
  ],
})).deltas;

describe('the registrar is invisible to the Router — everything except the cast', () => {
  for (const { label, state } of states()) {
    it(`decides identically · ${label}`, () => {
      expect(route(applyRegistrar(state, FULL_REPORT, 3))).toEqual(route(state));
    });
  }

  it('writes no meta field at all — the Router reads meta and coverage only', () => {
    for (const { state } of states()) {
      expect(applyRegistrar(state, FULL_REPORT, 3).meta).toEqual(state.meta);
    }
  });

  it('leaves every coverage cell untouched', () => {
    for (const { state } of states()) {
      expect(applyRegistrar(state, FULL_REPORT, 3).coverage).toEqual(state.coverage);
    }
  });

  it('records the contradictions it found, and the Router still cannot see them', () => {
    const s = createState();
    const after = applyRegistrar(s, FULL_REPORT, 3);
    expect(Object.keys(after.gaps.byTarget)).toHaveLength(2); // it really did record them
    expect(route(after)).toEqual(route(s));                   // and they reach nothing
  });
});

describe('the cast is the one documented exception, and it behaves exactly as before', () => {
  const cast = (actors) => parseRegistrarResponse(JSON.stringify({ actors })).deltas;

  it('moves stage1.actors and nothing else in coverage', () => {
    const s = createState();
    const after = applyRegistrar(s, cast([{ id: 'wife', label: 'אשתך', clear: false }]));
    expect(after.coverage.stage1.actors).toBe(1);
    expect({ ...after.coverage, stage1: { ...after.coverage.stage1, actors: s.coverage.stage1.actors } })
      .toEqual(s.coverage);
    expect(after.meta).toEqual(s.meta);
  });

  it('produces the same gate session.js already produced from the same cast', () => {
    const viaRegistrar = applyRegistrar(createState(), cast([{ id: 'w', label: 'אשתך', clear: false }]));
    // What the pre-registrar path did: merge the cast, derive the score. Same input,
    // same code, so the Router must not be able to tell which path wrote it.
    let viaSession = mergeActorMap(createState(), [{ id: 'w', label: 'אשתך', clear: false }]);
    viaSession = {
      ...viaSession,
      coverage: { ...viaSession.coverage, stage1: { ...viaSession.coverage.stage1, actors: 1 } },
    };
    expect(route(viaRegistrar)).toEqual(route(viaSession));
    expect(viaRegistrar.actorMap).toEqual(viaSession.actorMap);
  });

  it('a clear cast reaches 2 and an unclear one holds stage 1 shut', () => {
    let s = fill(createState(), 1, 2);
    s = applyRegistrar(s, cast([{ id: 'a', label: 'אשתך', clear: true }, { id: 'b', label: 'רומי', clear: false }]));
    expect(route({ ...s, meta: { ...s.meta, saturationCount: 2 } }).reason).toBe('actors_unclear');
    s = applyRegistrar(s, cast([{ id: 'b', clear: true }]));
    expect(route({ ...s, meta: { ...s.meta, saturationCount: 2 } }).decision).toBe('requestConfirmation');
  });

  it('a cast change outside stage 1 cannot move the current stage decision', () => {
    let s = createState();
    s = { ...s, meta: { ...s.meta, currentStage: 5, saturationCount: 2 } };
    for (const n of [1, 2, 3, 4]) s = fill(s, n, 2);
    s = fill(s, 5, 2);
    const after = applyRegistrar(s, cast([{ id: 'late', label: 'דמות חדשה', clear: false }]));
    expect(after.coverage.stage1.actors).toBe(1); // it did write
    expect(route(after)).toEqual(route(s));       // and stage 5 did not notice
  });
});


// ── The same claim, asked of the whole turn loop (router-guard, 8.12.2026) ──
//
// Since 8.12.2026 the registrar can fail, be asked again, be handed turns it
// missed, have a reply cut, and report under keys that are folded into its lists.
// None of that may reach anything the Router reads. So: ten turns of the
// four-stage interview, the interviewer's evaluations scripted, once with the
// registrar off and once under each way it can behave — and the decision, the
// coverage, the meta (but for the token tally and the registrar's own count), the
// cast, the basket and the reply must be the same on every turn.
describe('whatever the registrar does in a turn, the Router decides the same', () => {
  const TURNS = [
    { slots: { event: 1 } },
    { slots: { event: 2, when: 1 } },
    { slots: { event: 2, when: 2 } },
    { slots: { people: 1, reading: 1 }, actor_map: [{ id: 'boss', label: 'המנהל', clear: false }] },
    { slots: { people: 2, reading: 2, hidden_hurt: 1 }, actor_map: [{ id: 'boss', label: 'המנהל', clear: true }] },
    { slots: { reading: 2, hidden_hurt: 1 } },
    { slots: { reading: 2, hidden_hurt: 1 } },
    { slots: { reading: 2, hidden_hurt: 2 } },
    { slots: { options: 1 }, alternatives: ['לדבר איתו'] },
    { slots: { options: 2 }, alternatives: ['לחכות'] },
  ];
  const PROSE = 'ומה הרגשת כשזה קרה?';
  const ok = (raw) => ({ ok: true, raw, usage: { input_tokens: 1, output_tokens: 1 } });
  // Everything but the cast, under the report's own keys and under folded ones.
  const BODY = {
    beats: [{ id: 'b1', slot: 'stage1.event', actor: 'self', text: 'עזבת', label: 'עזבת', camera: true, phase: 'during' }],
    stance_updates: [{ id: 's1', slot: 'stage2.reading', type: 'reading', actor: 'self', text: 'לא רואים אותי', source: 'stated' }],
    emotion_corrections: [{ id: 'e1', slot: 'stage2.reading', actor: 'self', name: 'עלבון', intensity: 9, source: 'stated' }],
    edge_changes: [{ from: 'stance:s1', to: 'b1', kind: 'about', confirmed: true }],
    gap_observation_updates: [{ target: 'stage1.event', level: 2 }],
  };
  const BEHAVIOURS = {
    'an empty report': () => ok('{}'),
    'prose, every time': () => ok(PROSE),
    'a reply that is JSON and not a report': () => ok('{"evaluation":{"slots":{"event":2,"when":2,"people":2}},"message":"שאלה?"}'),
    'a thrown call': () => { throw new Error('net'); },
    'an HTTP failure': () => ({ ok: false, error: 'boom', failure: { kind: 'http', status: 529 } }),
    'a reply cut at its ceiling, every time': () => ({ ok: false, error: 'truncated', failure: { kind: 'truncated' }, rawReplies: [{ attempt: 1, error: 'truncated', raw: '{"beats":[' }] }),
    'eight failed calls, then caught up': (n) => ok(n <= 8 ? PROSE : JSON.stringify(BODY)),
    'prose first and a report on the second try, each turn': (n) => ok(n % 2 ? PROSE : JSON.stringify(BODY)),
    'a full report under folded keys, with a slot score smuggled in': () => ok(JSON.stringify({ ...BODY, evaluation: { slots: { event: 2, when: 2, people: 2 } }, coverage: { stage1: { event: 2 } } })),
  };

  async function run(behaviour) {
    let calls = 0;
    let t = 0;
    const complete = async (req) => {
      if (req.mode === 'registrar') return behaviour((calls += 1));
      if (req.mode === 'turn' || req.mode === undefined) return { ok: true, message: 'שאלה?', evaluation: TURNS[t] };
      return { ok: true, message: 'טקסט.', evaluation: { board: [] } };
    };
    const engine = createEngine({ pack: four, prompts: behaviour ? fourPrompts : { ...fourPrompts, registrar: null }, complete });
    let state = engine.createState();
    let history = [{ role: 'assistant', content: 'מה קרה?' }];
    const trail = [];
    for (t = 0; t < TURNS.length; t += 1) {
      const said = `תשובה ${t + 1}`;
      const r = await engine.runTurn(state, history, said);
      history = [...history, { role: 'user', content: said }, { role: 'assistant', content: r.reply }];
      state = r.nextState;
      const { usage: _usage, recordedThroughTurn: _count, ...meta } = state.meta;
      trail.push({ decision: r.decision, coverage: state.coverage, meta, actorMap: state.actorMap, basket: state.basket, reply: r.reply });
    }
    return { trail, state, calls };
  }

  it('the script itself moves through the stages (or this would prove nothing)', async () => {
    const { state, trail } = await run(null);
    expect(state.meta.currentStage).toBeGreaterThan(2);
    expect(new Set(trail.map((x) => x.decision)).size).toBeGreaterThan(1);
  });

  for (const [name, behaviour] of Object.entries(BEHAVIOURS)) {
    it(`${name}: identical to an interview with no registrar, turn by turn`, async () => {
      const base = await run(null);
      const withIt = await run(behaviour);
      expect(withIt.calls).toBeGreaterThan(0);
      for (let i = 0; i < TURNS.length; i += 1) expect(withIt.trail[i], `turn ${i + 1}`).toEqual(base.trail[i]);
    });
  }

  // The second exception, bounded: a clarification every turn changes the four
  // fields the channel owns and the saturation count — and nothing else the Router
  // reads. The decision is the same on every turn of this script, because no stage
  // in the four-stage pack moves on saturation (its soft threshold is full
  // coverage); the count may only ever be lower than without the registrar.
  it('a clarification every turn: the same decisions, coverage, cast and reply; only the channel’s own fields and a frozen count differ', async () => {
    const base = await run(null);
    const withIt = await run((n) => ok(JSON.stringify({ ...BODY, clarifications: [{ id: `hole${n}`, question: `מתי זה היה, ${n}?`, about: 'order' }] })));
    expect(withIt.calls).toBeGreaterThan(0);
    const strip = ({ registrarAsk: _a, registrarAskStreak: _s, saturationCount: _c, ...rest }) => rest;
    let commandedTurns = 0;
    for (let i = 0; i < TURNS.length; i += 1) {
      const a = base.trail[i];
      const b = withIt.trail[i];
      expect(b.decision, `turn ${i + 1}`).toBe(a.decision);
      expect(b.coverage, `turn ${i + 1}`).toEqual(a.coverage);
      expect(b.actorMap, `turn ${i + 1}`).toEqual(a.actorMap);
      expect(b.basket, `turn ${i + 1}`).toEqual(a.basket);
      expect(b.reply, `turn ${i + 1}`).toBe(a.reply);
      expect(strip(b.meta), `turn ${i + 1}`).toEqual(strip(a.meta));
      expect(b.meta.saturationCount, `turn ${i + 1}`).toBeLessThanOrEqual(a.meta.saturationCount);
      if (b.meta.registrarAsk) commandedTurns += 1;
    }
    expect(commandedTurns).toBeGreaterThan(0);                  // the channel really was exercised
    expect(withIt.state.meta.currentStage).toBe(base.state.meta.currentStage);
  });

  // One more thing the channel follows (router-guard, 22.12.2026). A question of
  // the registrar's that carries a sentence held under a barred slot is never
  // this turn's question (session.js; handedBack.js), and one place such a
  // sentence is held is the interviewer's own notes of the slot. So a field of
  // the interviewer's report decides whether a registrar's question is asked —
  // and with it whose turn it is, and whether the turn counts toward saturation.
  // The range is the channel's own: with the note, the interview reads exactly
  // as one where the question was never raised.
  it('a question that carries a barred slot’s note is passed over: the Router reads what it reads with no such question', async () => {
    const SENTENCE = 'אני תמיד זה שמפשל מול כולם';
    const QUOTING = { id: 'q_hurt', question: 'כשאמרת שאתה תמיד זה שמפשל מול כולם, למה התכוונת?', about: 'said' };
    // Stage 2 of the four-stage pack, never ready: only the counters can move.
    const STEPS = [{ slots: { people: 2, reading: 1, hidden_hurt: 1 } }, { slots: {} }, { slots: {} }, { slots: {} }];
    async function walk({ note, question }) {
      let t = 0;
      const complete = async (req) => {
        if (req.mode === 'registrar') return ok(JSON.stringify(question && t >= 1 ? { clarifications: [QUOTING] } : {}));
        if (req.mode === 'continuation') return ok('{"continuation": false}');
        if (req.mode === 'turn' || req.mode === undefined) {
          const evaluation = { new_info: t === 0, ...STEPS[t], ...(note && t === 0 ? { slot_findings: { hidden_hurt: [SENTENCE] } } : {}) };
          return { ...parseResponse(JSON.stringify({ evaluation, message: 'ומה עוד?' })), usage: null };
        }
        return { ok: true, message: 'טקסט.', evaluation: { board: [] } };
      };
      const engine = createEngine({ pack: four, prompts: fourPrompts, complete });
      const first = engine.createState();
      let state = { ...first, meta: { ...first.meta, currentStage: 2 } };
      let history = [{ role: 'assistant', content: 'מה חשבת?' }];
      const trail = [];
      for (t = 0; t < STEPS.length; t += 1) {
        const said = t === 0 ? `כי ${SENTENCE}` : `תשובה ${t + 1}`;
        const r = await engine.runTurn(state, history, said);
        history = [...history, { role: 'user', content: said }, { role: 'assistant', content: r.reply }];
        state = r.nextState;
        const { usage: _usage, recordedThroughTurn: _count, ...meta } = state.meta;
        trail.push({ decision: r.decision, coverage: state.coverage, meta, actorMap: state.actorMap, basket: state.basket });
      }
      return { trail, state };
    }
    const never = await walk({ note: false, question: false });
    const asked = await walk({ note: false, question: true });
    const passedOver = await walk({ note: true, question: true });

    // Without the note the question is this turn's, and the turn is not counted…
    expect(asked.trail.some((x) => x.meta.registrarAsk)).toBe(true);
    expect(asked.trail.at(-1).meta.saturationCount).toBeLessThan(never.trail.at(-1).meta.saturationCount);
    // …with the note it is held: the note is there, the question stays open and unasked…
    expect(passedOver.state.findings.stage2.hidden_hurt).toEqual([SENTENCE]);
    expect(Object.values(passedOver.state.clarifications).map((c) => [c.id, c.askedTurn ?? null])).toEqual([['q_hurt', null]]);
    // …and every field the Router reads is what it is with no registrar's question at all.
    expect(passedOver.trail).toEqual(never.trail);
  });

  it('the answer to the address question moves nothing the Router reads: a man, a woman and no address walk the same', async () => {
    // "את" is the person only for a woman — but that is for a reply. Whether a
    // registrar's question is asked moves whose turn it is, so it is read the same
    // whoever is addressed: until this was pinned, a woman's interview held a
    // question a man's asked, and the saturation count ran 1·2·3·4 against 1·1·2·3
    // (router-guard, 22.12.2026).
    const gender = {
      id: 'gender', kind: 'choice', label: 'מגדר', ask: 'מה המין שלך?', address: true,
      options: [
        { id: 'male', text: 'זכר', address: 'male' },
        { id: 'female', text: 'נקבה', address: 'female' },
        { id: 'undisclosed', text: 'לא מעוניין/ת לענות', address: 'neutral' },
      ],
    };
    const asking = { ...four, intake: { questions: [gender], redirect: 'קודם קצת רקע.' } };
    const HELD = { id: 'h1', slot: 'stage2.hidden_hurt', type: 'reading', actor: 'self', text: 'אני הבעיה', source: 'stated' };
    const OBJECT = { id: 'q_obj', question: 'איך ניסית לפתור את הבעיה?', about: 'done' };
    const STEPS = [{ slots: { people: 2, reading: 1, hidden_hurt: 1 } }, { slots: {} }, { slots: {} }, { slots: {} }];
    async function walk(address) {
      let t = 0;
      const complete = async (req) => {
        if (req.mode === 'registrar') return ok(JSON.stringify(t === 0 ? { stances: [HELD] } : t === 1 ? { clarifications: [OBJECT] } : {}));
        if (req.mode === 'continuation') return ok('{"continuation": false}');
        if (req.mode === 'turn' || req.mode === undefined) {
          return { ...parseResponse(JSON.stringify({ evaluation: { new_info: t === 0, ...STEPS[t] }, message: 'ומה עוד?' })), usage: null };
        }
        return { ok: true, message: 'טקסט.', evaluation: { board: [] } };
      };
      const engine = createEngine({ pack: asking, prompts: { ...fourPrompts, intake: '[intake]' }, complete });
      const first = engine.createState();
      let state = { ...first, intake: { step: 1, answers: { gender: { value: address } }, done: true }, meta: { ...first.meta, currentStage: 2 } };
      let history = [{ role: 'assistant', content: 'מה חשבת?' }];
      const trail = [];
      for (t = 0; t < STEPS.length; t += 1) {
        const said = `תשובה ${t + 1}`;
        const r = await engine.runTurn(state, history, said);
        history = [...history, { role: 'user', content: said }, { role: 'assistant', content: r.reply }];
        state = r.nextState;
        const { usage: _usage, recordedThroughTurn: _count, ...meta } = state.meta;
        trail.push({ decision: r.decision, coverage: state.coverage, meta, actorMap: state.actorMap, basket: state.basket });
      }
      return { trail, state };
    }
    const his = await walk('male');
    const hers = await walk('female');
    const undisclosed = await walk('undisclosed');
    expect(hers.trail).toEqual(his.trail);
    expect(undisclosed.trail).toEqual(his.trail);
    // …and the question was passed over for all three, not asked for all three.
    for (const w of [his, hers, undisclosed]) {
      expect(Object.values(w.state.clarifications).map((c) => [c.id, c.askedTurn ?? null])).toEqual([['q_obj', null]]);
    }
  });

  it('a folded cast key is the cast and nothing more: `actor_updates` lands exactly where `actors` does', () => {
    const cast = [{ id: 'boss', label: 'המנהל', role: 'מנהל', clear: true }];
    const viaOwnKey = applyRegistrar(createState(), parseRegistrarResponse(JSON.stringify({ actors: cast })).deltas, 1);
    for (const key of ['actor_updates', 'actor_corrections', 'actor_changes']) {
      const viaFolded = applyRegistrar(createState(), parseRegistrarResponse(JSON.stringify({ [key]: cast })).deltas, 1);
      expect(viaFolded, key).toEqual(viaOwnKey);
    }
  });
});

// ── The per-topic picture (22.12.2026) ──
// Since Ran's rule of that day, what the registrar files reaches the interviewer
// twice more: under the topics of its own stage, and as what the last answer
// added (core/stagePicture.js). Both are text in the interviewer's prompt and
// nothing else. So: Think Twice's own seven stages, from the first turn to the
// decision, the interviewer's evaluations scripted — once with a registrar that
// reports nothing, and once with one that files something under every topic of
// every stage on the very first turn, the hidden ones included. Every field the
// Router reads must be the same on every turn.
describe('a registrar that files under every topic of all seven stages: the Router reads the same, turn by turn', async () => {
  const { pack, prompts } = await import('../helpers/engine.js');
  const { parseResponse } = await import('../../src/core/responseParser.js');
  const { Decision } = await import('../../src/core/router.js');

  const TURNS = [
    // stage 1: one slot, then most of it, then two turns that bring nothing (exhausted)
    { slots: { trigger: 1 } },
    { slots: { trigger: 2, timeline: 2, status: 1, auto_reaction: 2 }, actor_map: [{ id: 'boss', label: 'המנהל', role: 'מנהל', clear: true }] },
    { new_info: false },
    { new_info: false },
    // stage 2: full coverage
    { slots: { causal: 2, meaning: 2, wound: 2, adhd_pattern: 2 } },
    // stage 3
    { slots: { emotion: 2, intensity: 2, past_echo: 2 }, emotion_intensity: 8 },
    // stage 4, in two turns
    { slots: { auto_reaction: 2 } },
    { slots: { planned_reaction: 2 } },
    // stage 5
    { slots: { perspective: 2, intention: 2, alt_formulation: 2, re_emotion: 2 }, emotion_intensity: 5 },
    // stage 6
    { slots: { alternatives: 2, zero_action: 2, alt_from_transform: 2 }, alternatives: ['לדבר איתו מחר', 'לא לעשות כלום'] },
    // stage 7: the goal, the board, the decision
    { slots: { goal: 2 } },
    { slots: { sharp_decision: 2, package_test: 2 }, decision_type: 'sharp', decision: { choice: 'לדבר איתו מחר' }, differs_from_automatic: true },
  ];
  // Something under every slot of every stage but the board's, in the first report.
  const EVERYTHING = {
    beats: pack.stages.flatMap((st) =>
      st.slots.filter((sl) => sl.id !== 'board_presented').map((sl) => ({
        id: `b_${st.key}_${sl.id}`, slot: `${st.key}.${sl.id}`, actor: 'self', text: `נאמר על ${sl.id}`, label: sl.id, camera: true, phase: 'during',
      }))
    ),
    stances: [
      { id: 's_plan', slot: 'stage4.planned_reaction', type: 'want', actor: 'self', text: 'לדבר איתו מחר', source: 'stated' },
      { id: 's_wound', slot: 'stage2.wound', type: 'reading', actor: 'self', text: 'אני לא שווה כלום', source: 'stated' },
      { id: 's_goal', slot: 'stage7.goal', type: 'goal', actor: 'self', text: 'שיתנצל', source: 'stated' },
    ],
    emotions: [{ id: 'e1', slot: 'stage3.emotion', actor: 'self', name: 'עלבון', intensity: 8, source: 'stated' }],
  };

  async function run(registrarReports) {
    let t = 0;
    let calls = 0;
    const prompts_ = [];
    const complete = async (req) => {
      if (req.mode === 'registrar') {
        const report = registrarReports(calls);
        calls += 1;
        return { ok: true, raw: JSON.stringify(report), message: null, evaluation: null, usage: null };
      }
      if (req.mode === 'continuation') return { ok: true, raw: '{"continuation": false}', message: null, evaluation: null, usage: null };
      if (req.mode === 'summary') return { ok: true, message: 'אז הבנתי ש…', evaluation: null, usage: null };
      if (req.mode === 'opener') return { ok: true, message: 'ומה חשבת באותו רגע?', evaluation: null, usage: null };
      if (req.mode === 'board') return { ok: true, message: 'הנה האפשרויות. במה אתה בוחר?', evaluation: { board: [{ option: 'לדבר איתו מחר' }] }, usage: null };
      prompts_.push(typeof req.systemPrompt === 'string' ? req.systemPrompt : req.systemPrompt.volatile);
      return { ...parseResponse(JSON.stringify({ message: `ומה קרה אחרי זה, ${t}?`, evaluation: { new_info: true, ...TURNS[t] } })), usage: null };
    };
    const engine = createEngine({ pack, prompts, complete });
    let state = engine.createState();
    // past the intake, as a file from before it opens: straight to the conversation
    state = { ...state, intake: null };
    let history = [{ role: 'assistant', content: 'מה קרה?' }];
    const trail = [];
    for (t = 0; t < TURNS.length; t += 1) {
      const said = `תשובה ${t + 1}`;
      const r = await engine.runTurn(state, history, said);
      history = [...history, { role: 'user', content: said }, { role: 'assistant', content: r.reply }];
      state = r.nextState;
      const { usage: _usage, recordedThroughTurn: _count, ...meta } = state.meta;
      trail.push({ decision: r.decision, coverage: state.coverage, meta, actorMap: state.actorMap, basket: state.basket, reply: r.reply });
    }
    return { trail, state, prompts: prompts_ };
  }

  it('the script walks all seven stages to a decision (or this would prove nothing)', async () => {
    const { state, trail } = await run(() => ({}));
    expect(state.meta.sessionComplete).toBe(true);
    expect(trail.map((x) => x.decision)).toContain(Decision.SHOW_BOARD);
    expect(trail.at(-1).decision).toBe(Decision.SESSION_COMPLETE);
    expect(trail.find((x) => x.meta.decisionLog?.some((d) => d.reason === 'exhausted'))).toBeTruthy();
  });

  it('identical with a registrar that filed everything on the first turn', async () => {
    const empty = await run(() => ({}));
    const full = await run((n) => (n === 0 ? EVERYTHING : {}));
    // the record really was written, and really reached the interviewer's prompt
    expect(Object.keys(full.state.eventRecord.beats).length).toBeGreaterThan(20);
    expect(full.prompts[0]).toContain('## מה התחדש מאז השאלה הקודמת שלך');
    expect(full.prompts.some((p) => p.includes('recorded_not_scored_this_stage:'))).toBe(true);
    expect(full.prompts.some((p) => p.includes('[צעד]'))).toBe(true);
    expect(empty.prompts.some((p) => p.includes('recorded_not_scored_this_stage:'))).toBe(false);
    for (let i = 0; i < TURNS.length; i += 1) expect(full.trail[i], `turn ${i + 1}`).toEqual(empty.trail[i]);
  });

  it('and with one that files something new on every turn', async () => {
    const empty = await run(() => ({}));
    const drip = await run((n) => ({
      beats: [{ id: `d${n}`, slot: `stage${(n % 7) + 1}.${pack.stages[n % 7].slots[0].id}`, actor: 'self', text: `עוד פרט ${n}`, camera: true }],
    }));
    for (let i = 0; i < TURNS.length; i += 1) expect(drip.trail[i], `turn ${i + 1}`).toEqual(empty.trail[i]);
  });
});
