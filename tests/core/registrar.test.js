import { describe, it, expect } from 'vitest';
import { parseRegistrarResponse, applyRegistrar, runRegistrar } from '../../src/core/registrar.js';
import { createState } from '../../src/core/state.js';
import { buildSystemPrompt } from '../helpers/engine.js';

const report = (o) => JSON.stringify(o);

describe('parseRegistrarResponse — its envelope has no message', () => {
  it('parses a bare object', () => {
    const r = parseRegistrarResponse(report({ beats: [{ id: 'b' }] }));
    expect(r.ok).toBe(true);
    expect(r.deltas.beats).toHaveLength(1);
  });

  it('strips code fences and leading prose', () => {
    expect(parseRegistrarResponse('```json\n{"beats":[]}\n```').ok).toBe(true);
    expect(parseRegistrarResponse('הנה:\n{"beats":[]}').ok).toBe(true);
  });

  it('reports no_json and invalid_json rather than throwing', () => {
    expect(parseRegistrarResponse('שום דבר')).toEqual({ ok: false, error: 'no_json' });
    expect(parseRegistrarResponse('{ברוקן')).toEqual({ ok: false, error: 'no_json' });
    expect(parseRegistrarResponse('{"a": }').error).toBe('invalid_json');
    expect(parseRegistrarResponse(undefined).ok).toBe(false);
  });

  it('defaults every list, so a partial report cannot crash the merge', () => {
    const { deltas } = parseRegistrarResponse('{}');
    for (const k of ['beats', 'stances', 'emotions', 'actors', 'edges', 'groups', 'openForks', 'gapObservations']) {
      expect(deltas[k]).toEqual([]);
    }
    expect(deltas.setting).toBeNull();
  });
});

describe('applyRegistrar folds a report into the document', () => {
  it('writes every entity store', () => {
    const s = applyRegistrar(createState(), parseRegistrarResponse(report({
      setting: { place: 'בסלון', conditions: ['גב תפוס'] },
      beats: [{ id: 'b1', slot: 'stage1.trigger', actor: 'self', text: 'עברת', camera: true }],
      stances: [{ id: 's1', slot: 'stage2.causal', type: 'reading', actor: 'self', text: 'בלעדיי', source: 'stated' }],
      emotions: [{ id: 'e1', slot: 'stage3.emotion', actor: 'self', name: 'עלבון', intensity: 8 }],
      open_forks: [{ id: 'f1', question: 'מי מחליט', options: ['אתה', 'היא'] }],
    })).deltas);

    expect(s.eventRecord.setting.place).toBe('בסלון');
    expect(s.eventRecord.beats.b1.camera).toBe(true);
    expect(s.eventRecord.stances.s1.source).toBe('stated');
    expect(s.eventRecord.emotions.e1.intensity).toBe(8);
    expect(s.openForks.f1.question).toBe('מי מחליט');
  });

  it('records a contradiction against past versions into the hidden gap store', () => {
    const s = applyRegistrar(createState(), parseRegistrarResponse(report({
      gap_observations: [{ target: 'stage1.timeline', dimension: 'factual', level: 2, note: 'שתי גרסאות לתאריך' }],
    })).deltas, 4);
    expect(s.gaps.byTarget['stage1.timeline'].status).toBe('starred');
    expect(s.gaps.byTarget['stage1.timeline'].firstTurn).toBe(4);
  });

  it('leaves the state alone on an empty report', () => {
    const s = createState();
    expect(applyRegistrar(s, parseRegistrarResponse('{}').deltas)).toEqual(s);
    expect(applyRegistrar(s, null)).toBe(s);
  });
});

describe('the cast stops freezing at the end of stage 1', () => {
  const cast = (actors) => parseRegistrarResponse(report({ actors })).deltas;

  it('merges the cast at any stage — the seam that stranded stage 5', () => {
    const late = { ...createState(), meta: { ...createState().meta, currentStage: 5 } };
    const s = applyRegistrar(late, cast([{ id: 'wife', label: 'אשתך', clear: true }]));
    expect(s.actorMap.wife.label).toBe('אשתך');
  });

  it('the CODE derives the actors score from clarity, never the model', () => {
    let s = applyRegistrar(createState(), cast([{ id: 'wife', label: 'אשתך', clear: false }]));
    expect(s.coverage.stage1.actors).toBe(1); // unclear cast keeps stage 1 shut
    s = applyRegistrar(s, cast([{ id: 'wife', clear: true }]));
    expect(s.coverage.stage1.actors).toBe(2);
  });
});

describe('a registrar failure never costs the person their turn', () => {
  const base = { state: createState(), messages: [{ role: 'user', content: 'x' }], systemPrompt: 'p' };

  it('is inert with no prompt, no messages, or no implementation', async () => {
    for (const patch of [{ systemPrompt: '' }, { messages: [] }, { completeImpl: undefined }]) {
      const r = await runRegistrar({ ...base, completeImpl: async () => ({ ok: true, raw: '{}' }), ...patch });
      expect(r.error).toBe('not_configured');
      expect(r.state).toBe(base.state);
    }
  });

  it('returns the state untouched when the call throws, fails, or replies with junk', async () => {
    const cases = [
      async () => { throw new Error('network'); },
      async () => ({ ok: false, error: 'unauthorized' }),
      async () => ({ ok: true, raw: 'לא JSON' }),
    ];
    for (const completeImpl of cases) {
      const r = await runRegistrar({ ...base, completeImpl });
      expect(r.error).toBeTruthy();
      expect(r.state).toBe(base.state);
    }
  });

  it('still tallies usage from calls that parsed badly — both of them', async () => {
    const r = await runRegistrar({
      ...base,
      completeImpl: async () => ({ ok: true, raw: 'junk', usage: { input_tokens: 7 } }),
    });
    // The reply is asked for once more, so two calls were paid for.
    expect(r.usage).toEqual({ input_tokens: 14 });
    expect(r.calls).toBe(2);
  });
});

describe('a reply that is not a report is asked for once more', () => {
  const base = { state: createState(), messages: [{ role: 'user', content: '<transcript>…</transcript>' }], systemPrompt: 'p', stage: 2 };
  const scripted = (replies) => {
    const seen = [];
    let i = 0;
    return { seen, completeImpl: async (req) => { seen.push(req); return replies[Math.min(i++, replies.length - 1)]; } };
  };
  const GOOD = { ok: true, raw: report({ beats: [{ id: 'b1', slot: 'stage1.trigger', actor: 'self', text: 'עברת', camera: true }] }), usage: { input_tokens: 3 }, requestId: 'r-good' };
  const PROSE = { ok: true, raw: 'ואיך הוא הגיב כשאמרת לו את זה?', usage: { input_tokens: 3 }, requestId: 'r-prose' };

  it('prose, then a report: the report is recorded and nothing is reported as failed', async () => {
    const { seen, completeImpl } = scripted([PROSE, GOOD]);
    const r = await runRegistrar({ ...base, completeImpl });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(seen[0]); // the same request, nothing added
    expect(r.error).toBeNull();
    expect(r.failure).toBeNull();
    expect(r.attempts).toBe(2);
    expect(r.calls).toBe(2);
    expect(r.usage).toEqual({ input_tokens: 6 });
    expect(r.state.eventRecord.beats.b1.text).toBe('עברת');
    // What it said the first time is kept — beside the failure, never in it.
    expect(r.failedReplies).toEqual([{ attempt: 1, error: 'no_json', raw: 'ואיך הוא הגיב כשאמרת לו את זה?' }]);
  });

  it('prose twice: a failure that says how many times it was asked, and holds no reply', async () => {
    const { seen, completeImpl } = scripted([PROSE]);
    const r = await runRegistrar({ ...base, completeImpl });
    expect(seen).toHaveLength(2);
    expect(r.state).toBe(base.state);
    expect(r.error).toBe('no_json');
    expect(r.failure).toEqual({
      kind: 'registrar_parse',
      status: null,
      requestId: 'r-prose',
      stage: 2,
      mode: 'registrar',
      attempt: 2,
      detail: 'registrar reply: no_json (after 2 attempts)',
    });
    expect(r.failedReplies.map((f) => f.attempt)).toEqual([1, 2]);
    expect(JSON.stringify(r.failure)).not.toContain('הגיב');
  });

  it('a call that failed is not asked for again — the adapter already said why', async () => {
    const failure = { kind: 'truncated', status: 200, requestId: 'r1', stage: 2, mode: 'registrar', attempt: 1, detail: 'registrar reply hit max_tokens' };
    for (const reply of [{ ok: false, error: 'registrar_truncated', failure }, { ok: false, error: 'unauthorized' }]) {
      const { seen, completeImpl } = scripted([reply]);
      const r = await runRegistrar({ ...base, completeImpl });
      expect(seen).toHaveLength(1);
      expect(r.attempts).toBe(1);
      expect(r.failedReplies).toEqual([]);
    }
    let thrown = 0;
    const r = await runRegistrar({ ...base, completeImpl: async () => { thrown++; throw new Error('network'); } });
    expect(thrown).toBe(1);
    expect(r.error).toBe('call_failed');
  });

  it('a good first reply is one call', async () => {
    const { seen, completeImpl } = scripted([GOOD]);
    const r = await runRegistrar({ ...base, completeImpl });
    expect(seen).toHaveLength(1);
    expect(r).toMatchObject({ attempts: 1, calls: 1, error: null, failure: null, notice: null, failedReplies: [] });
  });
});

describe('a key the record does not have', () => {
  it('is counted and never named: a key is the model’s own word, written while reading the person', () => {
    // router-guard, 8.12.2026: a filter on the SHAPE of a key let these through to
    // the error report and the server log, by name.
    const r = parseRegistrarResponse(report({ beats: [], notes: ['x'], dana_left_the_room: [1], boss_john_humiliated_me: {}, 'הערה שלי': 1 }));
    expect(r.ok).toBe(true);
    expect(r.unknown).toEqual({ folded: [], other: 4 });
    expect(JSON.stringify(r.unknown)).not.toMatch(/dana|john|notes|הערה/);
    expect(parseRegistrarResponse(report({ beats: [], setting: {} })).unknown).toEqual({ folded: [], other: 0 });
    expect(parseRegistrarResponse('{}').unknown).toEqual({ folded: [], other: 0 });
  });

  it('that plainly means a list the record has is folded into it — seen live as stance_updates', () => {
    // The live reply of 8.12.2026, shortened: a whole, well-formed stance under a
    // key nothing read. It was dropped without a word.
    const r = parseRegistrarResponse(report({
      stance_updates: [{ id: 'not_taken_seriously', slot: 'stage2.meaning', type: 'reading', actor: 'self', text: 'שלא לוקחים אותי ברצינות', source: 'stated' }],
      stances: [{ id: 'other', slot: 'stage2.causal', type: 'reading', actor: 'self', text: 'חשב שלא אשים לב', source: 'stated' }],
      beat_corrections: [{ id: 'b1', text: 'עברת בסלון' }],
    }));
    expect(r.deltas.stances.map((s) => s.id)).toEqual(['other', 'not_taken_seriously']);
    expect(r.deltas.beats).toEqual([{ id: 'b1', text: 'עברת בסלון' }]);
    // Named — these are this file's own words, a closed list — so that how often
    // the model does this stays visible.
    expect(r.unknown).toEqual({ folded: ['stance_updates', 'beat_corrections'], other: 0 });

    const s = applyRegistrar(createState(), r.deltas);
    expect(s.eventRecord.stances.not_taken_seriously.text).toBe('שלא לוקחים אותי ברצינות');
  });

  it('only the closed list is ever named, whatever the model writes', () => {
    const kinds = ['beat', 'stance', 'emotion', 'actor', 'edge', 'group', 'open_fork', 'gap_observation'];
    const tails = ['update', 'updates', 'correction', 'corrections', 'change', 'changes'];
    const closed = new Set(kinds.flatMap((k) => tails.map((t) => `${k}_${t}`)));
    const odd = ['stance_updates_about_dana', 'my_stance_updates', 'stance_update_', 'STANCE_UPDATES', 'beats_updates', 'stance updates'];
    const r = parseRegistrarResponse(report(Object.fromEntries([...closed, ...odd].map((k) => [k, []]))));
    expect(new Set(r.unknown.folded)).toEqual(closed);
    expect(r.unknown.other).toBe(odd.length);
  });

  it('an object with none of the report’s keys is not a report', () => {
    // The registrar answering the person, in JSON this time. It used to count as
    // a pass that recorded nothing, and whatever was waiting to be caught up was
    // dropped with it.
    expect(parseRegistrarResponse('{"evaluation":{"slots":{"trigger":2}},"message":"ומה הרגשת?"}')).toEqual({ ok: false, error: 'not_a_report' });
    expect(parseRegistrarResponse('{"message":"ומה הרגשת?"}')).toEqual({ ok: false, error: 'not_a_report' });
    // One real key makes it a report, with the stray one counted.
    expect(parseRegistrarResponse('{"beats":[],"message":"x"}')).toMatchObject({ ok: true, unknown: { folded: [], other: 1 } });
    expect(parseRegistrarResponse('{"stance_updates":[],"message":"x"}')).toMatchObject({ ok: true, unknown: { folded: ['stance_updates'], other: 1 } });
    // And nothing at all is a report: nothing new to record.
    expect(parseRegistrarResponse('{}').ok).toBe(true);
  });

  it('so it takes the second try, and fails as a reply that is not a report', async () => {
    const replies = ['{"message":"ומה הרגשת באותו רגע?"}', '{"message":"ספר לי עוד."}'];
    let i = 0;
    const r = await runRegistrar({
      state: createState(),
      messages: [{ role: 'user', content: 'x' }],
      systemPrompt: 'p',
      stage: 1,
      completeImpl: async () => ({ ok: true, raw: replies[i++] }),
    });
    expect(r.error).toBe('not_a_report');
    expect(r.attempts).toBe(2);
    expect(r.failure).toMatchObject({ kind: 'registrar_parse', detail: 'registrar reply: not_a_report (after 2 attempts)' });
    expect(r.failedReplies.map((f) => f.raw)).toEqual(replies);
    // The failure is metadata; what the model wrote is beside it, never in it.
    expect(JSON.stringify(r.failure)).not.toContain('הרגשת');
  });

  it('is a note on a pass that succeeded — never a failure, and nothing in it is model output', async () => {
    const r = await runRegistrar({
      state: createState(),
      messages: [{ role: 'user', content: 'x' }],
      systemPrompt: 'p',
      stage: 3,
      completeImpl: async () => ({
        ok: true,
        requestId: 'r9',
        raw: report({
          stance_updates: [{ id: 's', slot: 'stage2.meaning', type: 'reading', actor: 'self', text: 'לא לוקחים אותי ברצינות', source: 'stated' }],
          boss_john_humiliated_me: { x: 1 },
        }),
      }),
    });
    expect(r.error).toBeNull();
    expect(r.failure).toBeNull();
    expect(r.state.eventRecord.stances.s).toBeDefined();
    expect(r.notice).toEqual({ folded: ['stance_updates'], other: 1, attempt: 1 });
    expect(JSON.stringify(r.notice)).not.toMatch(/ברצינות|john/);
  });

  it('a report with only its own keys carries no notice', async () => {
    const r = await runRegistrar({
      state: createState(),
      messages: [{ role: 'user', content: 'x' }],
      systemPrompt: 'p',
      completeImpl: async () => ({ ok: true, raw: report({ beats: [] }) }),
    });
    expect(r.notice).toBeNull();
  });

  it('still reads the object inside surrounding text, as before', () => {
    expect(parseRegistrarResponse('הנה הדיווח: {"beats":[{"id":"b"}]} זה הכול').deltas.beats).toEqual([{ id: 'b' }]);
  });
});

describe('a call that failed with a reply in hand', () => {
  it('keeps what the adapter kept — a reply cut at its ceiling — beside the failure', async () => {
    const failure = { kind: 'truncated', status: 200, requestId: 'r1', stage: 1, mode: 'registrar', attempt: 1, detail: 'registrar reply hit max_tokens — the graph delta did not fit' };
    let calls = 0;
    const r = await runRegistrar({
      state: createState(),
      messages: [{ role: 'user', content: 'x' }],
      systemPrompt: 'p',
      stage: 1,
      completeImpl: async () => {
        calls += 1;
        return { ok: false, error: 'truncated', failure, rawReplies: [{ attempt: 1, error: 'truncated', raw: '{"beats":[{"id":"left","text":"עזבת באמצע' }] };
      },
    });
    // Not asked again: the adapter said why, and the same request is cut the same way.
    expect(calls).toBe(1);
    expect(r.error).toBe('truncated');
    expect(r.failure).toBe(failure);
    expect(r.failedReplies).toEqual([{ attempt: 1, error: 'truncated', raw: '{"beats":[{"id":"left","text":"עזבת באמצע' }]);
    expect(JSON.stringify(r.failure)).not.toContain('עזבת');
  });

  it('a call that failed with nothing in hand keeps nothing', async () => {
    const r = await runRegistrar({
      state: createState(),
      messages: [{ role: 'user', content: 'x' }],
      systemPrompt: 'p',
      completeImpl: async () => ({ ok: false, error: 'http_500', failure: { kind: 'http', status: 500 } }),
    });
    expect(r.failedReplies).toEqual([]);
  });
});

describe('the registrar reaches the interviewer', () => {
  // The whole pipeline in one assertion: a report folds into the record, the record
  // renders as an account, and the account leads the interviewer's prompt.
  it('what the registrar wrote this turn is in the next prompt the interviewer reads', async () => {
    const { state } = await runRegistrar({
      state: createState(),
      messages: [{ role: 'user', content: 'עברתי בסלון ושמעתי אותן' }],
      systemPrompt: 'p',
      completeImpl: async () => ({ ok: true, raw: report({
        setting: { place: 'בסלון', time: 'בערב' },
        beats: [{ id: 'b1', slot: 'stage1.trigger', actor: 'self', text: 'עברת בסלון ושמעת', camera: true, phase: 'during' }],
        actors: [{ id: 'wife', label: 'אשתך', relation: 'בת זוג', clear: true }],
      }) }),
    });

    const prompt = buildSystemPrompt({ stage: 1, state });
    expect(prompt).toContain('## המאורע כפי שנאסף עד כה');
    expect(prompt).toContain('בסלון · בערב');
    expect(prompt).toContain('עברת בסלון ושמעת');
    expect(prompt).toContain('— אשתך (בת זוג)');
  });
});
