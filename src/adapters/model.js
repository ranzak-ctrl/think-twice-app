// Model Adapter — single complete() interface.
// Runs the scripted mock when VITE_USE_MOCK=true; otherwise calls the serverless
// proxy at /api/anthropic/v1/messages, which injects ANTHROPIC_API_KEY server-side.
// No API key is ever exposed to the browser — there is no VITE_-prefixed secret.
// This is the ONLY file that touches the network.

import { parseResponse } from '../core/responseParser.js';
import { carriesWordsOf } from '../core/handedBack.js';
import { getAppPassword, clearAppPassword } from './appAuth.js';
import { onQaLink } from './deployment.js';

// Scripted mock responses keyed by stage:turn — used in dev (no key) and Vitest.
export const MOCK_RESPONSES = {
  // Stage 1 — Facts
  '1:0': {
    message: 'ספר לי — מה קרה?',
    evaluation: { slots: {}, new_info: false, exhausted: false },
  },
  '1:1': {
    message: 'מי עוד היה שם באותו רגע?',
    evaluation: {
      slots: { trigger: 2, timeline: 1 },
      // The strategy the interviewer chose for this question (Ran, 22.12.2026):
      // a new topic of the stage. Shown in guide mode only.
      strategy: 'broaden',
      // slot_findings flow the "meat" golden story (mock demo of the guide-mode
      // findings feature; the real API reports these per turn for all stages).
      slot_findings: {
        trigger: ['הבשר שהזמנת הגיע למטבח'],
        timeline: ['בתחילת המשמרת, כשהמשלוח הגיע'],
      },
      // The name of each cube on the story map — a word or two, the THING that
      // happened rather than a prefix of the finding. Ran, 4.9.2026.
      map_labels: { trigger: 'הבשר הגיע', timeline: 'תחילת המשמרת' },
      new_info: true,
      exhausted: false,
    },
  },
  '1:2': {
    message: 'ומה קרה מיד אחרי?',
    evaluation: {
      slots: { actors: 2, status: 1 },
      strategy: 'deepen',
      slot_findings: {
        status: ['יצאת מהמשמרת באמצע'],
      },
      map_labels: { status: 'יצאת באמצע' },
      // Resolved cast (מפת שחקנים) — every character clear → code derives actors=2.
      // Each actor carries their own actions (attribution keeps the user's slot clean).
      actor_map: [
        {
          id: 'user',
          label: 'המשתמש',
          role: 'הטבח שקיבל את הבשר',
          relation: 'עצמו',
          clear: true,
          actions: ['קיבל את משלוח הבשר', 'עזב את המשמרת באמצע'],
        },
        {
          id: 'manager',
          label: 'הממונה',
          role: 'אמר שהבשר לא איכותי',
          relation: 'הבוס במטבח',
          clear: true,
          actions: ['אמר שהבשר לא איכותי'],
        },
      ],
      new_info: true,
      exhausted: false,
    },
  },
  '1:3': {
    message: 'איפה זה עומד עכשיו?',
    evaluation: {
      slots: { timeline: 2, auto_reaction: 1 },
      slot_findings: {
        timeline: ['אחרי שנאמר שהבשר לא איכותי'],
        auto_reaction: ['יצאת בלי לומר מילה'],
      },
      map_labels: { timeline: 'אחרי ההערה', auto_reaction: 'יצאת בשתיקה' },
      // Edges he stated (Ran, 5.9.2026): the manager made the remark, and he left
      // BECAUSE of it — he said so, so both are confirmed. An edge nobody stated is
      // reported unconfirmed instead, and becomes the next clarification.
      edges: [
        { from: 'actor:manager', to: 'stage1.timeline', kind: 'agent', confirmed: true },
        { from: 'stage1.timeline', to: 'stage1.auto_reaction', kind: 'because', confirmed: true },
      ],
      // Containers (Ran, 5.9.2026): a community he belongs to, and the process that
      // holds the beats inside it. Both describe the world, not his mind.
      groups: [
        {
          id: 'kitchen',
          label: 'המטבח',
          kind: 'community',
          members: ['actor:user', 'actor:manager'],
          confirmed: true,
        },
        {
          id: 'shift',
          label: 'המשמרת',
          kind: 'process',
          members: ['stage1.trigger', 'stage1.timeline'],
        },
      ],
      new_info: true,
      exhausted: false,
    },
  },
  '1:4': {
    message: 'מה עשית ספונטנית באותו רגע, לפני שחשבת?',
    evaluation: {
      slots: { status: 2, auto_reaction: 2 },
      slot_findings: {
        status: ['מאז לא חזרתם לדבר על זה'],
        auto_reaction: ['עזבת את מקום העבודה'],
      },
      map_labels: { status: 'לא דיברתם', auto_reaction: 'עזבת' },
      // An open fork (פיצול לא-מוכרע) — Natali, 29.8.2026. He walked out mid-shift
      // and nobody has spoken since, so whether he still has the job is genuinely
      // undecided IN THE STORY. That is a fact of the case, not the model hedging,
      // and it is exactly the shape the ruling says must be drawable: the question
      // is settled (it really is open), the branches are not.
      open_forks: [
        {
          id: 'job_status',
          question: 'לא סוכם אם אתה חוזר למשמרת',
          options: ['אתה חוזר כרגיל', 'הוא כבר חיפש מחליף'],
          settled: false,
        },
      ],
      new_info: true,
      exhausted: false,
    },
  },
  '1:5': {
    message: 'אז הבנתי שהבשר הגיע, הוא אמר שהוא לא איכותי, ואתה עזבת.',
    evaluation: { slots: {}, new_info: false, exhausted: true },
  },

  // Stage 2 — Interpretation
  '2:0': {
    message: 'למה לדעתך הוא עשה את זה?',
    evaluation: {
      slots: { causal: 1 },
      slot_findings: { causal: ['הוא רצה להראות שהוא מבין באוכל'] },
      // Several cubes out of ONE slot, which is the point of `nodes` (Ran,
      // 5.9.2026: "you stopped creating cubes and only updated the existing
      // ones"). `map_labels` could only ever name one, so a second reading of the
      // same causality overwrote the first instead of standing beside it.
      nodes: [
        { id: 'show_off', label: 'רצה להראות', slot: 'stage2.causal', scale: 'episode' },
        // And the two clocks. This one is not a beat of that evening — it is how
        // the kitchen has been for a while, so it belongs on the ground lane and
        // never on the route.
        { id: 'kitchen_pressure', label: 'המטבח תמיד בלחץ', slot: 'stage2.causal', scale: 'ongoing' },
      ],
      new_info: true,
      exhausted: false,
    },
  },
  '2:1': {
    message: 'ואיך אתה מבין את זה — מה זה אומר עליך, בעיניך?',
    evaluation: {
      slots: { causal: 2, meaning: 1 },
      slot_findings: { meaning: ['שאני לא מקצועי מספיק'] },
      map_labels: { meaning: 'לא מקצועי' },
      nodes: [
        { id: 'not_pro', label: 'לא מקצועי מספיק', slot: 'stage2.meaning', scale: 'ongoing' },
      ],
      edges: [
        // Suspected but not stated by him, so unconfirmed: it does not redraw the
        // map, it queues the clarification.
        { from: 'stage2.meaning', to: 'stage3.emotion', kind: 'because' },
        // A beat pointing AT a character — the shape that used to be stored and
        // drawn nowhere (Ran, 5.9.2026: "the relation between my wife and the
        // description of her character traits"). He said the remark was about the
        // manager's own standard, so it is confirmed.
        { from: 'show_off', to: 'actor:manager', kind: 'because', confirmed: true },
        // And the arrow between the two clocks: the standing pressure is why he
        // read the remark the way he did in that moment.
        { from: 'kitchen_pressure', to: 'stage1.timeline', kind: 'because', confirmed: true },
      ],
      new_info: true,
      exhausted: false,
    },
  },
  '2:2': {
    message: 'נסה לנסח את זה במשפט שמתחיל ב"אני..."',
    evaluation: {
      slots: { meaning: 2, wound: 1 },
      // `wound` is seeded here ON PURPOSE. It must show in the guide panel and must
      // NEVER show in the story mirror — CLAUDE.md and Natali's 14.8 ruling: the
      // person reaches the מוגלה himself and it is never reflected back at him as
      // our reading of him. Keeping it in the mock means a dev running the app in
      // mock mode would SEE the leak if src/core/story.js ever stopped excluding it,
      // instead of trusting the unit test alone. Same for adhd_pattern below.
      slot_findings: { wound: ['אני לא שווה כלום'] },
      new_info: true,
      exhausted: false,
    },
  },
  '2:3': {
    message: 'זה מזכיר לך דפוס מוכר?',
    evaluation: {
      slots: { wound: 2, adhd_pattern: 2 },
      slot_findings: { adhd_pattern: ['קושי בוויסות בסערת רגע — מוכר לך מזמן'] },
      new_info: false,
      exhausted: true,
    },
  },

  // Stage 3 — Feel
  '3:0': {
    message: 'כשאתה מסתכל על התמונה הזו — איזה רגש זה מעורר?',
    evaluation: {
      slots: { emotion: 1 },
      slot_findings: { emotion: ['עלבון'] },
      map_labels: { emotion: 'עלבון' },
      // He confirmed it this turn — the same edge, raised. Reported as a delta.
      edges: [{ from: 'stage2.meaning', to: 'stage3.emotion', kind: 'because', confirmed: true }],
      new_info: true,
      exhausted: false,
    },
  },
  '3:1': {
    message: 'כמה חזק, מ-1 עד 10?',
    evaluation: {
      slots: { emotion: 2, intensity: 2 },
      new_info: true,
      exhausted: false,
      emotion_intensity: 8,
    },
  },
  '3:2': {
    message: 'מזכיר לך משהו מהעבר?',
    evaluation: {
      slots: { past_echo: 2 },
      slot_findings: { past_echo: ['ככה הרגשת כשהמורה העיר לך מול הכיתה'] },
      map_labels: { past_echo: 'המורה מול הכיתה' },
      new_info: false,
      exhausted: true,
    },
  },

  // Stage 4 — React
  '4:0': {
    message: 'באותו רגע — מה עשית, לפני שהספקת לחשוב?',
    evaluation: {
      slots: { auto_reaction: 2 },
      // The first line repeats stage 1's auto_reaction verbatim — the same fact,
      // collected twice, which is what actually happens when stage 4 revisits the
      // reaction stage 1 recorded. The mirror folds the two slots into one scene
      // and de-duplicates, so this exercises that live rather than only in a test.
      slot_findings: { auto_reaction: ['יצאת בלי לומר מילה', 'לא חזרת עד סוף המשמרת'] },
      map_labels: { auto_reaction: 'לא חזרת' },
      new_info: true,
      exhausted: false,
    },
  },
  '4:1': {
    message: 'ומה אתה שוקל לעשות עכשיו?',
    evaluation: {
      slots: { planned_reaction: 2 },
      slot_findings: { planned_reaction: ['לדבר איתו על מה שקרה'] },
      map_labels: { planned_reaction: 'לדבר איתו' },
      new_info: false,
      exhausted: true,
    },
  },

  // Stage 5 — Transform
  '5:0': {
    message: 'מה הוא ראה מהצד שלו באותו רגע?',
    evaluation: {
      slots: { perspective: 1 },
      slot_findings: { perspective: ['הוא היה בלחץ של שירות ערב'] },
      map_labels: { perspective: 'לחץ של ערב' },
      new_info: true,
      exhausted: false,
    },
  },
  '5:1': {
    message: 'מה לדעתך הוא ניסה להשיג?',
    evaluation: {
      slots: { perspective: 2, intention: 1 },
      slot_findings: { intention: ['שהמנה תצא כמו שצריך'] },
      map_labels: { intention: 'שהמנה תצא' },
      new_info: true,
      exhausted: false,
    },
  },
  '5:2': {
    message: 'נסה לנסח את זה במשפט שמתחיל ב"הוא..."',
    evaluation: {
      slots: { intention: 2, alt_formulation: 1 },
      slot_findings: { alt_formulation: ['הוא ניסה להציל את השירות, לא להעליב אותך'] },
      map_labels: { alt_formulation: 'להציל את השירות' },
      // Two perspectives, confirmed with him (Ran, 5.9.2026). Stage 5 is the move
      // out of his own view, and this is what makes the line visible: what he
      // could see from the kitchen floor, and what the manager was dealing with.
      groups: [
        {
          id: 'view-mine',
          label: 'מה שראית',
          kind: 'perspective',
          owner: 'self',
          members: ['stage1.trigger', 'stage1.timeline'],
          confirmed: true,
        },
        {
          id: 'view-his',
          label: 'מה שהוא ראה',
          kind: 'perspective',
          owner: 'actor:manager',
          members: ['stage5.perspective', 'stage5.intention'],
          confirmed: true,
        },
      ],
      new_info: true,
      exhausted: false,
    },
  },
  '5:3': {
    message: 'כשאתה מסתכל על זה ככה — כמה חזק הרגש עכשיו, מ-1 עד 10?',
    evaluation: {
      slots: { alt_formulation: 2, re_emotion: 2 },
      new_info: false,
      exhausted: true,
      emotion_intensity: 4,
    },
  },

  // Stage 6 — Alternatives. The options are reported as they are said, like a
  // real interviewer's: the basket is filled only from `alternatives`, and the
  // Router does not leave this stage on its scores while the basket is empty
  // (router.js, the basket gate — 22.12.2026).
  '6:0': {
    message: 'מה עוד אפשר לעשות?',
    evaluation: {
      slots: { alternatives: 1 },
      alternatives: ['לדבר איתו ישירות, להסביר מה הציפייה ולשמוע מה קרה אצלו'],
      new_info: true,
      exhausted: false,
    },
  },
  '6:1': {
    message: 'עוד?',
    evaluation: {
      slots: { alternatives: 2, zero_action: 1 },
      alternatives: ['לחפש ספק אחר'],
      new_info: true,
      exhausted: false,
    },
  },
  '6:2': {
    message: 'מה לגבי האפשרות של לא לעשות כלום?',
    evaluation: { slots: { zero_action: 2, alt_from_transform: 2 }, new_info: false, exhausted: true },
  },

  // Stage 7 — Decision
  '7:0': {
    message: 'לפני שנסתכל על האפשרויות — מה אתה בעצם רוצה שיקרה?',
    evaluation: { slots: { goal: 2 }, new_info: true, exhausted: false },
  },
  '7:1': {
    message: 'הנה האפשרויות שאספנו. מה מדבר אליך?',
    evaluation: { slots: { board_presented: 2 }, new_info: false, exhausted: false },
  },
  '7:2': {
    message: 'במה אתה בוחר?',
    evaluation: {
      slots: { sharp_decision: 2 },
      new_info: true,
      exhausted: false,
      decision_type: 'sharp',
      differs_from_automatic: true,
    },
  },
  '7:3': {
    message: 'מה אתה מרוויח מהבחירה הזו, ומה אתה מוותר עליו?',
    evaluation: { slots: { package_test: 2 }, new_info: false, exhausted: true },
  },
};

// Stage recaps returned in summary mode (mode: 'summary'). The Router decides
// when a transition is due; this is the recap that closes the stage (nobody
// confirms it since 24.10.2026). Flavoured to
// the "meat" golden script, consistent with MOCK_RESPONSES.
export const MOCK_SUMMARIES = {
  1: 'אז הבנתי שהבשר הגיע, הוא אמר שהוא לא איכותי, ואתה עזבת את העבודה.',
  2: 'אז הבנתי שהבנת את זה כאילו אתה לא מספיק טוב, וזה נגע במשהו מוכר.',
  3: 'אז הבנתי שמה שעלה היה עלבון חזק, בעוצמה גבוהה, והוא הזכיר לך משהו מהעבר.',
  4: 'אז הבנתי שבאותו רגע עזבת בלי לומר מילה, ועכשיו אתה שוקל איך להגיב.',
  5: 'אז הבנתי שניסחת איך זה נראה מהצד שלו, והרגש ירד קצת כשהסתכלת ככה.',
  6: 'אז הבנתי שאספנו כמה דרכים אפשריות להגיב, כולל לא לעשות כלום.',
};

// Decision board rows returned in board mode (mode: 'board'). The Router decides
// when to show the board; the code owns and renders it. Meat golden script.
export const MOCK_BOARD = [
  { option: 'לדבר איתו ישירות על מה שקרה', pro: 'מנקה את האוויר', con: 'עלול להסלים' },
  { option: 'לכתוב לו הודעה מנוסחת', pro: 'שליטה בניסוח', con: 'פחות אישי' },
  { option: 'לא לעשות כלום ולהמשיך הלאה', pro: 'חוסך עימות', con: 'משאיר את זה פתוח בפנים' },
];

// --- Additional golden scripts (dev-plan §131: 4 scripts reach a sharp close) ---
// The probing questions above are story-agnostic, so each extra scenario REUSES
// meat's proven slot mechanics and only swaps the shown content (stage recaps +
// board), the closure type, and KPI flavour. This guards the pipeline against
// regressions for differently-shaped interviews; true clinical golden transcripts
// are validated against the live API (LLM-judge + Natali), not the mock.

// Clone meat's responses, merging per-key evaluation overrides; `extras` adds
// turns beyond meat's keys (e.g., a vague→sharp stage-7 tail).
function buildResponses(evalOverrides = {}, extras = {}) {
  const responses = {};
  for (const [key, base] of Object.entries(MOCK_RESPONSES)) {
    responses[key] = evalOverrides[key]
      ? { message: base.message, evaluation: { ...base.evaluation, ...evalOverrides[key] } }
      : base;
  }
  return { ...responses, ...extras };
}

// "חבר בא להתייעץ" — friend consults; user jumps in to fix. Sharp close.
const FRIEND_SUMMARIES = {
  1: 'אז הבנתי שחבר בא להתייעץ, ואתה קפצת מיד לתת פתרון.',
  2: 'אז הבנתי שהבנת את זה כאילו אתה חייב לתקן הכול בשבילו.',
  3: 'אז הבנתי שעלתה אי-נוחות כשלא היה לך מה לתת.',
  4: 'אז הבנתי שלקחת פיקוד על השיחה במקום להקשיב.',
  5: 'אז הבנתי שניסחת מה הוא בעצם ביקש, וזה ריכך את הלחץ.',
  6: 'אז הבנתי שאספנו כמה דרכים להיות שם בשבילו, כולל פשוט להקשיב.',
};
const FRIEND_BOARD = [
  { option: 'להקשיב בלי לתת פתרון', pro: 'נותן לו מקום', con: 'דורש ריסון' },
  { option: 'לשאול אותו מה הוא צריך ממך', pro: 'מדויק לצורך שלו', con: 'פחות אינטואיטיבי לך' },
  { option: 'לשתף מניסיון שלך בקצרה', pro: 'אותנטי', con: 'עלול להחזיר את הפוקוס אליך' },
];

// "המורה אמר שאני בעייתי" — identity wound. Structured-deferral close.
const TEACHER_SUMMARIES = {
  1: 'אז הבנתי שהמורה אמר שאתה בעייתי, וזה תפס אותך לא מוכן.',
  2: 'אז הבנתי שהבנת את זה כאילו יש בך משהו פגום.',
  3: 'אז הבנתי שעלתה בושה חזקה, שהזכירה הערות מהעבר.',
  4: 'אז הבנתי שנסגרת ולא הגבת באותו רגע.',
  5: 'אז הבנתי שניסחת מה אולי המורה ניסה לומר, והבושה התרככה מעט.',
  6: 'אז הבנתי שאספנו כמה דרכים להגיב, כולל לא להגיב מיד.',
};
const TEACHER_BOARD = [
  { option: 'לבקש שיחה עם המורה', pro: 'מברר ישירות', con: 'חושף אותך' },
  { option: 'לכתוב מה שאתה מרגיש ולחכות יומיים', pro: 'זמן להתבהר', con: 'דוחה את העימות' },
  { option: 'לשתף מישהו קרוב לפני שתחליט', pro: 'פרספקטיבה נוספת', con: 'תלוי בזמינות שלו' },
];

// "חברה אמרה שאין לה זמן" — rejection sensitivity. Vague→sharp close (proves the
// vague guard end to end: the session does NOT close on a vague answer even when
// both closing slots are at 2).
const BUSY_SUMMARIES = {
  1: 'אז הבנתי שחברה אמרה שאין לה זמן, וזה צרב.',
  2: 'אז הבנתי שהבנת את זה כאילו אתה לא מספיק חשוב לה.',
  3: 'אז הבנתי שעלתה דחייה חזקה, מוכרת ממקומות אחרים.',
  4: 'אז הבנתי שהגבת בריחוק פתאומי ממנה.',
  5: 'אז הבנתי שניסחת מה אולי עבר עליה, והעקיצה פחתה.',
  6: 'אז הבנתי שאספנו כמה דרכים להגיב, כולל לתת לזה לנוח.',
};
const BUSY_BOARD = [
  { option: 'לומר לה ישירות שזה פגע', pro: 'כן ופתוח', con: 'חושף פגיעוּת' },
  { option: 'להציע זמן אחר להיפגש', pro: 'מעשי', con: 'לא נוגע ברגש' },
  { option: 'לתת לזה לנוח כמה ימים', pro: 'מצנן', con: 'משאיר אי-ודאות' },
];

// The registrar's scripted record for the meat story — what the probe above reports
// as `nodes`, `edges` and `groups`, written as the registrar writes it: beats with
// their phase in the incident, stances and feelings, a cast, and the links. Same keys
// as the probe turns, since the registrar runs right before each one. The wound and
// the ADHD pattern are seeded ON PURPOSE, as in the probe script: a dev running the
// app in mock mode would see the leak if the display guard ever stopped excluding
// them. Invented, like the rest of the mock.
const MOCK_REGISTRAR = {
  '1:0': {
    setting: { place: 'המטבח', time: 'תחילת המשמרת', precedent: '', conditions: [] },
    beats: [
      { id: 'meat_arrived', slot: 'stage1.trigger', actor: 'self', text: 'הבשר שהזמנת הגיע למטבח', label: 'הבשר הגיע', camera: true, phase: 'before', scale: 'episode' },
    ],
  },
  '1:2': {
    actors: [{ id: 'manager', label: 'הממונה', role: 'הבוס במטבח', relation: 'הבוס שלך', clear: true, actions: ['אמר שהבשר לא איכותי'] }],
    beats: [
      { id: 'remark', slot: 'stage1.timeline', actor: 'manager', text: 'אמר שהבשר לא איכותי', label: 'ההערה על הבשר', camera: true, phase: 'during', scale: 'episode' },
    ],
    edges: [{ from: 'actor:manager', to: 'beat:remark', kind: 'agent', confirmed: true }],
  },
  '1:3': {
    beats: [
      { id: 'left', slot: 'stage1.auto_reaction', actor: 'self', text: 'יצאת בלי לומר מילה', label: 'יצאת בשתיקה', camera: true, phase: 'during', scale: 'episode' },
    ],
    // He said he left BECAUSE of the remark — stated, so confirmed.
    edges: [{ from: 'beat:remark', to: 'beat:left', kind: 'because', confirmed: true }],
    groups: [
      { id: 'kitchen', label: 'המטבח', kind: 'community', members: ['actor:user', 'actor:manager'], confirmed: true },
      { id: 'shift', label: 'המשמרת', kind: 'process', members: ['beat:meat_arrived', 'beat:remark'] },
    ],
  },
  '1:4': {
    beats: [
      { id: 'not_spoken', slot: 'stage1.status', actor: 'self', text: 'מאז לא חזרתם לדבר על זה', label: 'לא דיברתם', camera: true, phase: 'after', scale: 'episode' },
    ],
    open_forks: [{ id: 'job_status', question: 'לא סוכם אם אתה חוזר למשמרת', options: ['אתה חוזר כרגיל', 'הוא כבר חיפש מחליף'], settled: false }],
  },
  '2:0': {
    stances: [
      // Two readings out of one slot — and the two clocks: the second is how the
      // kitchen has been for a while, so it belongs on the ground lane.
      { id: 'show_off', slot: 'stage2.causal', type: 'reading', actor: 'self', text: 'הוא רצה להראות שהוא מבין באוכל', label: 'רצה להראות', source: 'stated', scale: 'episode' },
      { id: 'kitchen_pressure', slot: 'stage2.causal', type: 'reading', actor: 'self', text: 'המטבח תמיד בלחץ', label: 'המטבח תמיד בלחץ', source: 'stated', scale: 'ongoing' },
    ],
  },
  '2:1': {
    stances: [{ id: 'not_pro', slot: 'stage2.meaning', type: 'reading', actor: 'self', text: 'שאתה לא מקצועי מספיק', label: 'לא מקצועי מספיק', source: 'stated', scale: 'ongoing' }],
    edges: [
      // Suspected, not stated — unconfirmed, so it is not drawn.
      { from: 'stance:not_pro', to: 'stage3.emotion', kind: 'because' },
      // A reading pointing AT a character: the remark was about the manager's own standard.
      { from: 'stance:show_off', to: 'actor:manager', kind: 'because', confirmed: true },
      // The arrow between the two clocks: the standing pressure is why he read the remark that way.
      { from: 'stance:kitchen_pressure', to: 'beat:remark', kind: 'because', confirmed: true },
    ],
  },
  '2:2': {
    stances: [{ id: 'worthless', slot: 'stage2.wound', type: 'reading', actor: 'self', text: 'אני לא שווה כלום', label: 'לא שווה כלום', source: 'stated', scale: 'ongoing' }],
  },
  '2:3': {
    stances: [{ id: 'dysregulation', slot: 'stage2.adhd_pattern', type: 'reading', actor: 'self', text: 'קושי בוויסות בסערת רגע', label: 'קושי בוויסות', source: 'inferred', scale: 'ongoing' }],
  },
};

const SCENARIOS = {
  meat: { responses: MOCK_RESPONSES, summaries: MOCK_SUMMARIES, board: MOCK_BOARD, registrar: MOCK_REGISTRAR },
  friend: {
    responses: buildResponses({
      '3:1': { emotion_intensity: 6 },
      '5:3': { emotion_intensity: 3 },
      '7:2': { differs_from_automatic: true },
    }),
    summaries: FRIEND_SUMMARIES,
    board: FRIEND_BOARD,
  },
  teacher: {
    responses: buildResponses({
      '7:2': { decision_type: 'structured_deferral', differs_from_automatic: true },
    }),
    summaries: TEACHER_SUMMARIES,
    board: TEACHER_BOARD,
  },
  busyFriend: {
    responses: buildResponses(
      {
        '3:1': { emotion_intensity: 9 },
        '5:3': { emotion_intensity: 5 },
        '7:2': { decision_type: 'vague', differs_from_automatic: null },
        '7:3': { decision_type: 'vague' },
      },
      {
        // Tail turn: the user finally sharpens, so the session can close.
        '7:4': {
          message: 'אז כשאתה אומר את זה ברור — במה אתה בוחר?',
          evaluation: {
            slots: {},
            new_info: false,
            decision_type: 'sharp',
            differs_from_automatic: true,
          },
        },
      }
    ),
    summaries: BUSY_SUMMARIES,
    board: BUSY_BOARD,
  },
};

let activeScenario = 'meat';

// Test-only: select which golden script the mock plays (default 'meat').
export function setMockScenario(name) {
  activeScenario = SCENARIOS[name] ? name : 'meat';
}

// Test-only: force summary-mode generation to fail (simulates a rate-limit / API
// error) so the summary-resilience path is testable. (docs/test-plan.md §א.3)
let mockSummaryFails = false;
export function setMockSummaryFailure(fails) {
  mockSummaryFails = !!fails;
}

export { SCENARIOS };

const turnCounters = {};

// A development build that answers slowly (VITE_MOCK_DELAY_MS, mock mode only):
// true when the shell called the call off while it waited. No delay is the
// default, and the tests never set one.
const MOCK_DELAY_MS = Math.max(0, Number(import.meta.env.VITE_MOCK_DELAY_MS) || 0);
function mockWait(signal) {
  if (signal?.aborted) return Promise.resolve(true);
  if (!MOCK_DELAY_MS) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', done);
      resolve(false);
    }, MOCK_DELAY_MS);
    signal?.addEventListener?.('abort', done, { once: true });
  });
}

function mockComplete({ stage, mode }) {
  const sc = SCENARIOS[activeScenario] ?? SCENARIOS.meat;

  // Opener mode — stage transition. The mock has no live story to anchor to, so
  // signal failure and let the caller fall back to the static signpost (keeps dev
  // and tests deterministic; the anchored opener is a real-API behavior).
  if (mode === 'opener') {
    return { ok: false, error: 'mock_no_opener', message: null, evaluation: null };
  }

  // Summary mode — Router decided to transition; return the stage recap and
  // do NOT advance the turn counter (no probing turn was consumed).
  if (mode === 'summary') {
    if (mockSummaryFails) {
      return { ok: false, error: 'mock_summary_failure', message: 'שגיאה בחיבור למודל. נסה שוב.', evaluation: null };
    }
    const message =
      sc.summaries[stage] ??
      'אז הבנתי שעברנו על עיקרי הדברים בשלב הזה.';
    return { ok: true, message, evaluation: null }; // summary mode = plain text (no JSON)
  }

  // Registrar mode — assembles the event, never speaks. The "meat" scenario carries
  // a scripted record (MOCK_REGISTRAR), keyed by the same turn as the probe it
  // precedes, because the drawing is the record now (Ran, 24.10.2026) and the
  // end-to-end map tests have to reach the map through the path the app uses. The
  // other scenarios report nothing, and the registrar's own logic is exercised in
  // tests/core/registrar.test.js against an injected completeImpl. It does NOT
  // advance the turn counter — no probing turn was spent.
  if (mode === 'registrar') {
    const delta = sc.registrar?.[`${stage}:${turnCounters[stage] ?? 0}`] ?? {};
    return { ok: true, raw: JSON.stringify(delta), message: null, evaluation: null };
  }

  // The check for a continued answer (src/core/continuation.js). The mock reads
  // every message as an answer, as the app did before the check existed.
  if (mode === 'continuation') {
    return { ok: true, raw: JSON.stringify({ continuation: false }), message: null, evaluation: null };
  }

  // Intake mode — the intake agent reads one background answer (src/core/intake.js).
  // The mock reads every answer as background, never as the story: the intake goes
  // on without the redirect line, as it does when the call fails.
  if (mode === 'intake') {
    return { ok: true, raw: JSON.stringify({ details: false, point: '' }), message: null, evaluation: null };
  }

  // Board mode — Router returned SHOW_BOARD; return the synthesised board.
  if (mode === 'board') {
    const raw = JSON.stringify({
      message: 'הנה האפשרויות שאספנו, במילים שלך. במה אתה בוחר?',
      evaluation: { board: sc.board },
    });
    return { ...parseResponse(raw), raw };
  }

  const key = `${stage}:${turnCounters[stage] ?? 0}`;
  const response = sc.responses[key] ?? {
    message: '[Mock: no scripted response for this turn]',
    evaluation: { slots: {}, new_info: false, exhausted: false },
  };
  turnCounters[stage] = (turnCounters[stage] ?? 0) + 1;
  const raw = JSON.stringify(response);
  // Run through parseResponse so mock and real API share the same output shape.
  return { ...parseResponse(raw), raw };
}

// JSON-stability retry (dev-plan §148): the model occasionally returns prose or a
// broken object. On a parse failure we show the model its own raw output and ask
// for a clean object, up to MAX_ATTEMPTS total. HTTP/network errors fail fast — a
// 4xx won't fix itself on resend. Token usage is summed across attempts so the
// cost meter stays accurate even when a turn took more than one call.
const MAX_ATTEMPTS = 3;

// Every note below goes to the model as a user turn, the seat the person speaks
// from. On the live run of 8.12.2026 the model answered two of them INSIDE the
// message it wrote for the person: "לא, אני לא מחזיר JSON עכשיו. אני כאן כדי לשמוע
// אותך" and "לא הבנתי שהפלט הקודם לא היה בפורמט הנכון, ולכן אני מחזיר עכשיו רק את
// אובייקט ה-JSON" — both on turns whose first reply had not parsed, both shown on
// screen. So each note says who it is from and that the message is the person's to
// read as written (NOTE_FROM_SYSTEM), and what still slips through is cut before
// it is shown (withoutInstrumentTalk, below).
const NOTE_FROM_SYSTEM =
  ' (הודעה טכנית מהמערכת, לא מהמרואיין. שדה message מוצג למרואיין כפי שהוא: ' +
  'אל תזכיר בו את ההודעה הזו, את הפלט הקודם או את הפורמט.)';
const REPAIR_NUDGE =
  'הפלט הקודם לא היה JSON תקין. החזר אך ורק אובייקט JSON יחיד בפורמט ' +
  '{"message": "...", "evaluation": {...}} — בלי טקסט נוסף ובלי code fences.' + NOTE_FROM_SYSTEM;

// One question per turn (Ran, 24.10.2026). A reply with more than one question mark
// is sent back ONCE with this nudge: the first question stays, the rest wait for the
// next turn. Counted on the message only, in a turn; summary, opener and board
// replies are not turns. A question mark that closes quoted speech ("כשאמרה 'מה
// אתה רוצה?'") is the person's words, not a question of ours, and is not counted.
const ONE_QUESTION_NUDGE =
  'בתשובה הקודמת יש יותר משאלה אחת. החזר את אותו תוכן, אבל עם שאלה אחת בלבד — ' +
  'הראשונה מביניהן. השאלה השנייה תישאר לתור הבא. גם משפט אחד שמחבר שתי שאלות ' +
  'ב-ו\' ("מתי זה היה, ומי היה שם?") הוא שתי שאלות. אותו פורמט JSON.' + NOTE_FROM_SYSTEM;
const QUESTION_MARK = /[?؟](?!["'”’»])/g;
const countMarks = (text) => (String(text ?? '').match(QUESTION_MARK) ?? []).length;

// ── TWO QUESTIONS UNDER ONE QUESTION MARK (16.12.2026) ──
// "מתי זה היה, ומי היה שם?" ends in one mark and asks two things; the count of
// marks passed it as one (the orange card after v1.11.0). On the live run of
// 8.12.2026 a dozen of seventy turns were shaped like that: "מה קרה בבוקר ההוא,
// מתי הגיעה המשלוח ומה ראית בבשר?". So inside each sentence that ends in a
// counted mark, a question word JOINED to an earlier one — by ו', or after "ואז"
// / "ואחר כך" — is one more question. What it does not count:
//   · a question word after a comma or a dash alone ("ומה קרה עם הבשר בסוף, איפה
//     הוא עומד עכשיו?", "ואיך אתה מבין את זה — מה זה אומר עליך?"): the same
//     question said again, narrower. The live run of 16.12.2026 sent that shape
//     back three times in one persona, and the model kept it each time, rightly;
//   · a frame and then one question ("כשהוא צעק, מה הרגשת?");
//   · a question word inside a clause ("מה עשית אחרי שהבנת מה קרה?");
//   · a relative "ומה ש…" / "ומי ש…" ("ספר לי על הוויכוח ומה שקרה אחריו"):
//     a thing to tell, not a question;
//   · alternatives ("לפני שזרקת, או אחרי?"): one question with two answers.
// Two shapes the count read as one until 22.12.2026, on a whole live interview:
//   · a question word behind a one-letter preposition ("באיזה גיל זה היה, ואיפה
//     זה קרה?", "מה אתה מרגיש עכשיו, ובאיזו עוצמה?") — "באיזה" was not a question
//     word, so the one joined to it was the first the count saw;
//   · the joining ו on the preposition before the question word ("מה אתה מרוויח,
//     ועל מה אתה מוותר?"). The same pair with "ומה" was always two.
const QUESTION_WORDS = new Set(['מה', 'מי', 'מתי', 'איפה', 'היכן', 'איך', 'כיצד', 'למה', 'מדוע', 'כמה', 'לאן', 'מאיפה', 'האם', 'איזה', 'איזו', 'אילו']);
// Not behind כ: "כאילו" is a word of its own ("הרגשת כאילו הכול קורס, ומה עשית
// אז?" is one question). And not "כמה" behind a letter: "בכמה הזדמנויות", "לכמה
// ימים" are quantities, and read as question words they made two questions of
// one in ten of sixty ordinary sentences (router-guard, 22.12.2026). The price:
// "מה קנית, ובכמה?" counts as one.
const BEHIND_A_PREPOSITION = new Set(['מה', 'מי', 'איזה', 'איזו', 'אילו']);
const isQuestionWord = (w) => QUESTION_WORDS.has(w) || (w.length > 2 && 'בלמ'.indexOf(w[0]) >= 0 && BEHIND_A_PREPOSITION.has(w.slice(1)));
const JOINED_PREPOSITIONS = new Set(['ועל', 'ועם', 'ואת', 'ואל', 'ושל', 'ואצל', 'ומול', 'ובשביל', 'ולגבי', 'וכלפי', 'ועד', 'ומתוך', 'ובגלל']);
const bareWord = (w) => w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
function questionsInSentence(sentence) {
  const words = sentence.split(/\s+/).filter(Boolean);
  let seen = false;
  let extra = 0;
  for (let i = 0; i < words.length; i += 1) {
    const w = bareWord(words[i]);
    const joinedByVav = w.length > 1 && w[0] === 'ו' && isQuestionWord(w.slice(1));
    if (!isQuestionWord(w) && !joinedByVav) continue;
    // "מה ש…", "ומי ש…": relative, not asked.
    if (/^ש/.test(bareWord(words[i + 1] ?? ''))) continue;
    const prev = bareWord(words[i - 1] ?? '');
    const afterThen = prev === 'ואז' || (prev === 'כך' && /^ו?אחר$/.test(bareWord(words[i - 2] ?? '')));
    if (seen && (joinedByVav || afterThen || JOINED_PREPOSITIONS.has(prev))) extra += 1;
    seen = true;
  }
  return 1 + extra;
}
export const countQuestions = (text) => {
  const s = String(text ?? '');
  let count = 0;
  let from = 0;
  for (const m of s.matchAll(QUESTION_MARK)) {
    const piece = s.slice(from, m.index);
    const boundary = Math.max(piece.lastIndexOf('.'), piece.lastIndexOf('!'), piece.lastIndexOf('…'), piece.lastIndexOf('\n'), piece.lastIndexOf('?'), piece.lastIndexOf('؟'));
    count += questionsInSentence(piece.slice(boundary + 1));
    from = m.index + 1;
  }
  return count;
};

// ── THE INSTRUMENT NEVER SPEAKS TO THE PERSON (16.12.2026) ──
// A sentence of the message that talks about the format, the output or the JSON
// is the model answering a note of ours (above), not the person. It is cut before
// the reply is shown, when what remains still asks its question; otherwise the
// reply goes back once, like a second question. Matched on words no interview
// about a person's day uses.
// A word the person said is theirs to be asked about: "המנהל צעק עליי על הפרומפט"
// makes "הפרומפט" part of the story, and an anchored question that repeats it is
// not the instrument talking (router-guard, 16.12.2026). So a sentence is cut only
// for a word the person's own messages in this request do not carry. The repair
// notes are not the person's words and are never counted as such.
// No lookbehind: older Safari cannot parse it (tests/core/browser-support.test.js),
// so a bare "פלט" is found after the start or a non-letter, captured on its own.
// And talk about its own messages failing (production, 16.12.2026: answering the
// note that sent its reply back, the interviewer told the person "ההודעה הקודמת
// שלי לא נשלחה בצורה הנכונה, אז נמשיך מאותה נקודה"). Only phrases an interviewer
// says about its own output — not "בצורה הנכונה" alone, which a reflection may
// carry ("לוודא שהבנתי אותך בצורה הנכונה").
const INSTRUMENT_TALK = () => /(JSON|ג['׳]ייסון|פורמט|אובייקט|הפלט|evaluation|code fence|פרומפט|prompt|ההודעה הקודמת שלי|התשובה הקודמת שלי|לא נשלחה|הודעה טכנית|תקלה טכנית)|(?:^|[^\p{L}])(פלט)(?!\p{L})/giu;
// "נרשם/נרשמה/נרשמו" as whole words, in a sentence that does not ask: the
// interviewer saying that what the person added was recorded (production,
// 16.12.2026, on a continued answer: "הבושה נרשמה לצד העלבון") — the record is the
// registrar's, never something said to the person. Never in the sentence that
// carries a question: "מתי היא נרשמה לחוג?" is the story (router-guard, 16.12.2026:
// cut there, the reply was nothing, and the turn was lost). Not "רושם", which is
// also an impression.
const RECORD_TALK = () => /(?:^|[^\p{L}])(נרשם|נרשמה|נרשמו)(?!\p{L})/giu;
export function withoutInstrumentTalk(text, said = '') {
  const s = String(text ?? '');
  const theirs = String(said ?? '').toLowerCase();
  const hits = (x, re) => [...x.matchAll(re())].some((m) => !theirs.includes((m[1] ?? m[2]).toLowerCase()));
  const talks = (x) => hits(x, INSTRUMENT_TALK) || (!/[?؟]/.test(x) && hits(x, RECORD_TALK));
  if (!talks(s) && ![...s.matchAll(RECORD_TALK())].length) return { text: s, cut: 0 };
  const sentences = s.match(/[^.!?؟…\n]+[.!?؟…]*["'”’»]?\s*|\n+/g) ?? [s];
  const kept = sentences.filter((x) => !talks(x));
  return { text: kept.join('').trim(), cut: sentences.length - kept.length };
}
const INSTRUMENT_NUDGE =
  'בתשובה הקודמת שדה message מדבר על הפורמט או על הפלט. המרואיין לא רואה את הפורמט ולא ' +
  'שואל עליו. החזר את אותה שאלה למרואיין, בלי שום אזכור כזה. אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;

// No question at all (8.12.2026, Ran's "return to track" mechanism): a turn that
// ends without a question hands the lead to the person, who does not know what to
// say next — the interview stalls on screen with nothing broken underneath. Sent
// back ONCE, like the second question; a reply still without one is kept, with the
// fact on record. Only where the loop says a question is required
// (`requireQuestion`, session.js): the stage that decides and a closing stage may
// end the interview on a reply that is not a question.
const NO_QUESTION_NUDGE =
  'בתשובה הקודמת אין שאלה. החזר את אותו תוכן, ובסופו שאלה מכוונת אחת — ' +
  'אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;

// ── THE LAST RESORT BEFORE A LOST TURN: READ THE REPLY AS A PLAIN QUESTION ──
// Three replies in a row that did not parse used to end the turn with "שגיאה
// בעיבוד התשובה" — and on 23.11.2026 twenty-five replies failed to parse while most
// of them were, in fact, the interviewer's next question written as prose. The
// person had an answer and saw an error. So when every attempt failed and one of
// the replies reads as one plain question — no JSON in it, exactly one question
// mark, short enough to be a turn — that reply IS the turn: the person is asked,
// the interview goes on, and the loop knows nothing was scored (`salvaged`, so the
// saturation count stays, session.js). The failure is still on record, under its
// own name, so a prompt that keeps producing prose is found. Never in any other
// mode: the registrar's reply is a report, a summary is prose by design.
const SALVAGE_MAX_CHARS = 700;
export const plainQuestion = (raw) => {
  const text = String(raw ?? '').trim();
  if (!text || text.length > SALVAGE_MAX_CHARS) return null;
  if (/[{}\[\]]/.test(text) || /```/.test(text)) return null;
  // Marks, not joined questions: "מתי זה היה, ומי היה שם?" is still a question
  // the person can answer, and a better turn than a lost one.
  if (countMarks(text) !== 1) return null;
  if (!/\p{L}/u.test(text)) return null;
  return text;
};

// A question from the person, left without an answer (Ran, 16.12.2026: "אי אפשר
// להשאיר את המרואיין בלי מענה"). The texts say to answer it first, by its kind
// (super.md @person-asks), and on Haiku 5.5 the interviewer still answered 8 of 16
// live; 7 of the 8 misses were its previous question again, word for word, with
// nothing before it. So when the person's last message ends in a question
// (`answerFirst`, session.js), a reply with no sentence before its question is
// sent back once; a reply still bare after that is kept, with the fact on record.
// Worded as what to write, not as what went wrong: told that its reply "did not
// answer", the model once told the person its message had not been sent.
const ANSWER_FIRST_NUDGE =
  'המרואיין שאל אותך שאלה. כתוב את ה-message כך: קודם משפט אחד שעונה על השאלה שלו, ' +
  'לפי הסוג שלה כמו ב"כשהמרואיין שואל אותך", ואחריו שאלה אחת. אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;
// The question returned to, asked again in the very words already said (16.12.2026).
// On a turn whose message continued the person's previous answer, the interviewer
// is handed the question it asked and told to return to it in new words
// (continuation-note.md); on Haiku 5.5 it copied the question word for word on 9
// of 13 such live returns, whatever the text said — which reads to the person as
// "you didn't answer". So the turn loop passes that question (`notSameAs`), and a
// reply whose question is the same words is sent back once, like a second
// question; the same words after that are returned, with the fact on record.
const SAME_QUESTION_NUDGE =
  'השאלה בתשובה הקודמת זהה מילה במילה לשאלה ששאלת קודם, והמרואיין כבר שמע אותה. ' +
  'שאל על אותו דבר בניסוח חדש — שאלה אחת. אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;
// The last question of a message, as words: from the end of the sentence before it
// to its question mark, without niqqud, punctuation or a leading ו.
export const lastQuestionWords = (text) => {
  const s = String(text ?? '');
  const marks = [...s.matchAll(QUESTION_MARK)];
  if (!marks.length) return '';
  // Not `.at(-1)`: Safari before 15.4 has no Array.prototype.at (router-guard,
  // 16.12.2026; tests/core/browser-support.test.js).
  const end = marks[marks.length - 1].index;
  const before = s.slice(0, end);
  const start = Math.max(...['.', '!', '?', '؟', '…', '\n'].map((c) => before.lastIndexOf(c))) + 1;
  return before
    .slice(start)
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[\p{P}\p{S}\s]+/gu, ' ')
    .trim()
    .replace(/^ו(?=\S)/, '');
};
const sameQuestion = (reply, asked) => {
  const a = lastQuestionWords(reply);
  return Boolean(a) && a === lastQuestionWords(asked);
};
// The person asked something AND the reply's question is one already said: one
// note for both, so the answer is asked for first (router-guard, 16.12.2026).
const ANSWER_FIRST_NEW_WORDS_NUDGE =
  'המרואיין שאל אותך שאלה. כתוב את ה-message כך: קודם משפט אחד שעונה על השאלה שלו, ' +
  'לפי הסוג שלה כמו ב"כשהמרואיין שואל אותך", ואחריו שאלה אחת — לא במילים של שאלה שכבר שאלת. ' +
  'אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;
// A stage's opener is a framing sentence and ONE question (Ran, 24.10.2026), and
// the summary before it asks nothing: together they are one turn, and the person
// reads them as one. Neither went through the turn's shape repair, and a whole
// live interview on Sonnet 5.5 (16.12.2026) opened one stage with two questions
// and another with three sentences before its question; its board asked twice.
// Each is sent back once, in its own form — plain text for the summary and the
// opener, the board's JSON for the board.
const PLAIN_NOTE =
  ' (הודעה טכנית מהמערכת, לא מהמרואיין. הטקסט מוצג למרואיין כפי שהוא: אל תזכיר בו את ההודעה הזו.)';
const OPENER_SHAPE_NUDGE =
  'כתוב את הפתיח שוב: לכל היותר משפט מסגור אחד קצר, ואחריו שאלה אחת בלבד — סימן שאלה אחד, ' +
  'בלי שתי שאלות מחוברות ב-ו. טקסט בלבד, בלי JSON.' + PLAIN_NOTE;
const SUMMARY_SHAPE_NUDGE =
  'כתוב את הסיכום שוב בלי שום שאלה: רק מה שהבנת, במשפטים קצרים. טקסט בלבד, בלי JSON.' + PLAIN_NOTE;
const BOARD_SHAPE_NUDGE =
  'בהודעה של הלוח יש יותר משאלה אחת. כתוב אותה שוב עם שאלה אחת בלבד, בסוף. אותו לוח, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;

// ── WORDS THAT ARE NOT HANDED BACK (22.12.2026; src/core/handedBack.js) ──
// What the person said under a slot the pack bars from display is not quoted back
// to them outside that slot's own stage — the guidelines say so, and on whole live
// interviews of a fictional person the opener of the next stage, and a question
// the registrar dictated, quoted it word for word. So the loop passes the words
// (`neverQuote`, session.js), and a turn, an opener or a summary that carries a
// run of them is sent back ONCE.
//   · An opener that still carries them is not shown at all: the call fails, and
//     the loop's static opener takes its place.
//   · A turn and a summary have no such stand-in — a stage whose summary fails
//     does not close (session.js), and one that kept failing would never close —
//     so one that still carries them after its repair is shown, with the fact on
//     record (`handed_back`).
//   · A turn that could not be repaired at all is lost rather than shown: the
//     repair call failed, no repair could be read, or there was no attempt left
//     for one. A lost turn can be sent again, a sentence handed back cannot be
//     taken back. The last resort is held to the same: a first reply read as a
//     plain question is not the turn when it carries the words. A summary in
//     the same case is not shown either: the stage stays for one more turn.
//   · A repair asked for another fault that comes back carrying the words is
//     never used: the first reply did not carry them.
// The note names no word: the model has them in front of it, and the note is
// never a second place they are written.
const HANDED_BACK_NUDGE =
  'בשדה message חזרו, מילה במילה, דברים שהמרואיין אמר על עצמו ושלא מחזירים אליו: לא מצטטים אותם ולא רומזים אליהם. ' +
  'נסח את התור מחדש בלי המילים האלה — שאלה אחת, שנשענת על פרט אחר ממה שנמסר. אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;
const OPENER_HANDED_BACK_NUDGE =
  'בפתיח חזרו, מילה במילה, דברים שהמרואיין אמר על עצמו ושלא מחזירים אליו: לא מצטטים אותם ולא רומזים אליהם. ' +
  'כתוב את הפתיח שוב בלי המילים האלה: לכל היותר משפט מסגור אחד קצר, ואחריו שאלה אחת בלבד, שנשענת על פרט אחר ממה שנמסר. ' +
  'טקסט בלבד, בלי JSON.' + PLAIN_NOTE;
const SUMMARY_HANDED_BACK_NUDGE =
  'בסיכום חזרו, מילה במילה, דברים שהמרואיין אמר על עצמו ושלא מחזירים אליו: לא מצטטים אותם ולא רומזים אליהם. ' +
  'כתוב את הסיכום שוב בלי המילים האלה: רק מה שנאמר בשלב שמסתיים עכשיו, במשפטים קצרים ובלי שום שאלה. ' +
  'טקסט בלבד, בלי JSON.' + PLAIN_NOTE;

// A question already asked in this interview, word for word (16.12.2026). A whole
// live interview (tests/sim/live-full-interview.test.js) asked four questions again
// in exactly the words of three and four turns before — "כשאתה אומר 'אי אפשר לסמוך
// עליי', איפה אתה מרגיש את זה עכשיו, בגוף או במחשבה?" twice — each time after the
// person said again what they had said; the judge scored the listening 2 of 5 for
// it. So the loop passes every question asked so far (`askedBefore`), and a reply
// whose question is one of them, word for word, is sent back once: in new words if
// the answer to it is still missing (a person who slipped past it), else the next
// thing. The same words after that are returned, with the fact on record.
const ASKED_BEFORE_NUDGE =
  'השאלה בתשובה הקודמת זהה מילה במילה לשאלה ששאלת קודם בראיון, והמרואיין כבר שמע אותה. ' +
  'אל תחזור עליה באותן מילים: אם עוד חסרה לך תשובה עליה, שאל אותה בניסוח חדש; אחרת שאל את הדבר הבא. ' +
  'שאלה אחת. אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;

// The chat shows text as it is written, so markdown's marks reach the person as
// asterisks. A pair of them around words ("**סיכום קצר:**") is taken off and the
// words stay; a heading's hashes at the start of a line go the same way. Seen
// once in some 150 live replies (22.12.2026, a hand-over on Sonnet 5.5). Only the
// marks: what the words say is not this function's business. A lone pair of
// asterisks with nothing to close it is left alone.
export function withoutEmphasisMarks(text) {
  return String(text ?? '')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
}

// A summary or an opener is plain text. A model that answers one in the turn's
// envelope — {"message": …, "evaluation": …}, fenced or not — has still said it in
// `message`; the rest is not for the person (16.12.2026: with Sonnet 5.5 as the
// interviewer, a whole live interview showed the person the envelope, fence and
// all, on five of its six hand-overs). A fence with no envelope in it is cut off.
// An envelope with no usable message is nothing to show: '' (the call then fails as
// an empty reply). A text wrapped whole in a fence loses the fence (router-guard,
// 16.12.2026).
export function plainReply(raw) {
  return withoutEmphasisMarks(replyText(raw)).trim();
}

function replyText(raw) {
  const t = String(raw ?? '').trim();
  const obj = t.match(/\{[\s\S]*\}/);
  if (obj) {
    let j = null;
    try {
      j = JSON.parse(obj[0]);
    } catch {
      // not the envelope: what is around it stands
    }
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      return typeof j.message === 'string' ? j.message.trim() : '';
    }
  }
  if (t.startsWith('```')) return t.replace(/^```[^\n]*\n?/, '').replace(/\n?```\s*$/, '').trim();
  const fence = t.indexOf('```');
  return fence > 0 ? t.slice(0, fence).trim() : t;
}

// A long preamble (Ran, 31.10.2026, after a live run on Haiku 5.5 still opened
// with three lines although super.md says otherwise): the default is the question
// alone, one sentence before it when needed, two the exception. Three or more
// sentences before the question are sent back ONCE with this nudge, exactly like
// the second question above; a reply still long after that is kept, with the fact
// on record. Counted on a turn's message only. A sentence is what ends in a
// period, an exclamation mark, an ellipsis or a line break, before the sentence
// that carries the question itself.
// It asks for two sentences at most, the limit itself, and keeps the one that
// answers the person (router-guard, 16.12.2026: "one at most — or nothing" made
// dropping that answer a correct repair, which Ran ruled out the same day).
const PREAMBLE_NUDGE =
  'בתשובה הקודמת יש הקדמה ארוכה לפני השאלה. החזר את אותה שאלה בדיוק, ולפניה שני משפטים ' +
  'לכל היותר. אם המרואיין שאל אותך משהו, המשפט שעונה לו נשאר. אותו evaluation, אותו פורמט JSON.' + NOTE_FROM_SYSTEM;
// Every technical note the code can send back to the interviewer when a reply
// breaks a rule of the turn, by the fault it answers — the turn's notes only (the
// summary, the opener and the board have their own above). Read by the page that
// shows what the interviewer is sent (scripts/build-turn-prompt-page.mjs);
// nothing reads it at run time.
export const TURN_REPAIR_NOTES = {
  not_json: REPAIR_NUDGE,
  second_question: ONE_QUESTION_NUDGE,
  long_preamble: PREAMBLE_NUDGE,
  no_question: NO_QUESTION_NUDGE,
  instrument_talk: INSTRUMENT_NUDGE,
  unanswered_question: ANSWER_FIRST_NUDGE,
  same_question: SAME_QUESTION_NUDGE,
  unanswered_same_question: ANSWER_FIRST_NEW_WORDS_NUDGE,
  asked_before: ASKED_BEFORE_NUDGE,
  handed_back: HANDED_BACK_NUDGE,
};
export const PREAMBLE_MAX = 2;
export const preambleSentences = (text) => {
  const s = String(text ?? '');
  let last = -1;
  for (const m of s.matchAll(QUESTION_MARK)) last = m.index;
  if (last < 0) return 0;
  const before = s.slice(0, last);
  // The question's own sentence starts after the last boundary before the mark.
  const boundary = Math.max(before.lastIndexOf('.'), before.lastIndexOf('!'), before.lastIndexOf('…'), before.lastIndexOf('\n'));
  if (boundary < 0) return 0;
  return before.slice(0, boundary + 1).split(/[.!…\n]+/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;
};

// Carries all four token buckets, not just input/output. With prompt caching on,
// `input_tokens` is only the UNCACHED remainder — the full prompt is
// input + cache_creation + cache_read. Dropping the cache fields would make the
// meter under-report cost and, worse, hide the one signal that tells you caching
// is working at all: cache_read staying at 0 means something is invalidating the
// prefix. These are absent from the response until caching is enabled, so they
// default to 0 and change nothing today.
// A system prompt arrives either as one string or as { stable, volatile } — the two
// halves promptBuilder separates so the unchanging part can be cached.
//
// WHY THIS LIVES IN THE ADAPTER. The core says WHICH half never changes; only this
// file knows that Anthropic expresses that as a `cache_control` marker on a content
// block. Putting the marker in the core would tie the portable half to one
// provider's wire format (principle 4).
//
// The marker goes on the FIRST block, so everything up to and including it is the
// cached prefix. The volatile half follows uncached, which is the whole point: a
// prefix that changes every turn is a prefix that is never reused.
//
// Whether it is working is visible, not assumed: mergeUsage already carries
// cache_creation_input_tokens and cache_read_input_tokens, and the guide panel
// shows the cost. cache_read staying at 0 means the prefix is being invalidated.
function systemField(sp) {
  if (typeof sp === 'string') return sp;
  const blocks = [];
  if (sp?.stable) blocks.push({ type: 'text', text: sp.stable, cache_control: { type: 'ephemeral' } });
  if (sp?.volatile) blocks.push({ type: 'text', text: sp.volatile });
  return blocks;
}

function mergeUsage(acc, u) {
  if (!u) return acc;
  const pick = (o) => ({
    input_tokens: o.input_tokens ?? 0,
    output_tokens: o.output_tokens ?? 0,
    cache_creation_input_tokens: o.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: o.cache_read_input_tokens ?? 0,
  });
  if (!acc) return pick(u);
  const a = pick(acc);
  const b = pick(u);
  return {
    input_tokens: a.input_tokens + b.input_tokens,
    output_tokens: a.output_tokens + b.output_tokens,
    cache_creation_input_tokens:
      a.cache_creation_input_tokens + b.cache_creation_input_tokens,
    cache_read_input_tokens: a.cache_read_input_tokens + b.cache_read_input_tokens,
  };
}

// Technical description of a failed turn, for the downloadable error report.
// Metadata ONLY — no prompt, no messages, no user text, no model output. The
// upstream error body is deliberately not carried through: Anthropic's message
// field can echo the request, and that would be interview content leaving the
// browser (principle 6). Only the machine-readable `error.type` is kept.
function describeUpstream(text) {
  try {
    return JSON.parse(text)?.error?.type ?? 'unknown';
  } catch {
    return 'unparseable_error_body';
  }
}

// `fetchImpl` and `apiUrl` are injectable so the live request path can be
// exercised outside a browser (principle 4; judge.js sets the pattern). The
// defaults are the deployed path, so no caller in the app passes either.
//
// Deliberately NOT injectable: the API key. Removing `x-api-key` from the client
// is the fix in 96ec371, and a key parameter here would reopen it. A Node caller
// that must reach the API directly supplies a `fetchImpl` that attaches its own
// key — standing in for the serverless proxy, which is exactly what the proxy
// does in production. The key never enters this module.
// Ran, 28.9.2026: run the testers on Haiku to cut what a session costs; Ran,
// 24.10.2026: Haiku 5.5, for both interviews. $0.10/$0.50 per million tokens on a
// prompt up to 100K (a fifth of Sonnet 5.5's $2/$10 is $0.40/$2 — this is a
// twentieth), 1M context, 128K output. Haiku 4.5, the model until 24.10, was
// $1/$5 with a 200K window.
//
// What the request body has to respect on this model: thinking is ON by default
// and counts against max_tokens, so it is switched off below (see thinkingField);
// `temperature` / `top_p` / `top_k` are a 400, and none is sent; an assistant
// prefill is a 400, and every attempt here ends with a user turn (the repair
// nudges below keep that shape); a refusal is a normal 200 with
// stop_reason 'refusal', handled below as `failure.kind: 'refusal'`, and this
// model has no server-side fallback for it. Its tokenizer counts the same Hebrew
// as roughly 30% more tokens than Haiku 4.5 did; the meter in guide mode reads
// the usage the API reports, so nothing here converts.
export const DEFAULT_MODEL = 'claude-haiku-5-5';

// ── ONE MODEL FOR THE INTERVIEWER, ANOTHER FOR THE REST — ON THE QA LINK ──
// Ran, 22.12.2026: "בוא תראה לי תחילה מהלך ראיון שעובד גם אם עולה 1$ אחכ נחשוב
// איך לייעל … יהיה משהו שאפשר להראות לנטלי. נבדוק את האיכות ונמשיך משם."
// Whole live interviews of one fictional person (tests/sim/live-full-interview):
// with every call on Haiku 5.5 the interview had not reached its decision after
// 90 turns; with the interviewer's calls on Sonnet 5.5 and the rest on Haiku 5.5
// it closed on a sharp decision in 15. Every call on Sonnet 5.5 costs about
// $1.6 an interview, which Ran ruled out.
//
// So on the QA link (deployment.js) the calls whose words the person reads — the
// turn, the stage's summary, the next stage's opener, the decision board — go to
// Sonnet 5.5, and the registrar, the check for a continued answer and the intake
// agent stay on Haiku 5.5. PRODUCTION IS UNCHANGED: every call on Haiku 5.5, as
// Ran set on 24.10.2026, until he says otherwise.
export const QA_INTERVIEWER_MODEL = 'claude-sonnet-5-5';
const INTERVIEWER_CALLS = new Set(['turn', 'summary', 'opener', 'board']);
// A call with no mode is the turn itself (session.js).
export const isInterviewerCall = (mode) => INTERVIEWER_CALLS.has(mode ?? 'turn');

// The model one call goes to. VITE_MODEL, when set, wins for every call.
// One key, read by name: Vite writes `import.meta.env.VITE_MODEL` as its value,
// while a bare `import.meta.env` inlines the whole build environment — Vercel's
// deployment id and commit among it — and no two builds then share a bundle name
// (ship-check gate 6, 16.12.2026). `env` and `qa` are for tests.
export function chooseModel({ env, mode, qa } = {}) {
  const set = env ? env.VITE_MODEL : import.meta.env.VITE_MODEL;
  if (set != null) return set;
  return (qa ?? onQaLink()) && isInterviewerCall(mode) ? QA_INTERVIEWER_MODEL : DEFAULT_MODEL;
}

// Thinking has to be asked for, or not, per model family — sending the wrong
// shape is a 400, and this call is a person's turn.
//
// Sonnet 5, Haiku 5.5 and the 4.6-and-later families run adaptive thinking by
// DEFAULT, so they need an explicit opt-out: thinking tokens count against
// max_tokens and buy nothing here, because this flow wants a compact JSON
// envelope and not reasoning. On Haiku 5.5 `disabled` is accepted at effort
// `high` or below, and no effort is sent (the default is `medium`); if a turn
// ever needs the model to think, the lever is `thinking: {type:'adaptive'}` plus
// `output_config.effort` AND a larger max_tokens, never `budget_tokens`, which is
// a 400 there. Haiku 4.5 is the other shape — thinking is off unless asked for
// with `{type:'enabled', budget_tokens}` — so omitting the field IS the opt-out.
// Sonnet 5.5 is a third shape: `disabled` is a 400 there, and its thinking-off
// setting is `between_tools`, which takes no other field and needs effort
// `high` or below — the default, and nothing here sends another.
function thinkingField(model) {
  if (model === 'claude-haiku-4-5') return {};
  if (model === 'claude-sonnet-5-5') return { thinking: { type: 'between_tools' } };
  return { thinking: { type: 'disabled' } };
}

// ── WHAT A CALL LEAVES BEHIND FOR THE ONE WHO DEBUGS IT ──
// Two things ride on a result beside the reply, and neither is in `failure`:
//
//   model       the model id the API says answered. The export's header records
//               it, so a run can be read knowing what produced it — the session of
//               23.11.2026 could only say what the code's default was.
//   rawReplies  the text of each reply that could not be used: one that did not
//               parse, one cut at its ceiling. On 23.11.2026 twenty-five replies
//               failed to parse and nothing kept what the model had said instead.
//
// `rawReplies` IS INTERVIEW CONTENT — the model was answering the person's own
// words. So it never enters `failure` (the error report and the Runtime Log carry
// metadata only, principle 6), is never logged here, and leaves the tab only in
// the readable export a tester takes by hand in guide mode (App.jsx).
//
// And one thing rides on `usage`: `model`, the id the call was SENT to. Calls of
// one interview may go to different models (chooseModel), each at its own price,
// so the tally keeps tokens per model (session.js, addUsage) and guide mode
// prices each at its own rate. The id asked for, not the one the API reports: the
// rate table is keyed by the names this file sends.
export async function complete(args) {
  const trace = { model: null, replies: [], sentTo: null };
  const out = await call(args, trace);
  return {
    ...out,
    ...(out.usage && trace.sentTo ? { usage: { ...out.usage, model: trace.sentTo } } : {}),
    ...(trace.model ? { model: trace.model } : {}),
    ...(trace.replies.length ? { rawReplies: trace.replies } : {}),
  };
}

async function call(
  {
    stage,
    systemPrompt,
    messages,
    mode,
    model: asked,
    // A turn that must end in one question (session.js says which stages). Off by
    // default: a reply without a question is then kept as it is.
    requireQuestion = false,
    // The question a turn returns to after a continued answer (session.js): a
    // reply that asks it again in the same words is sent back once.
    notSameAs = null,
    // Every question the interviewer already asked (session.js): a reply that asks
    // one of them again, word for word, is sent back once.
    askedBefore = null,
    // The person's last message asked something (session.js): a reply with no
    // sentence before its question is sent back once, to answer it first.
    answerFirst = false,
    // Words that are not said back to the person here (session.js; handedBack.js):
    // a turn or an opener that carries a run of them is sent back once.
    neverQuote = null,
    // …and the person is addressed in the feminine, so "את" in a reply is the
    // person too (handedBack.js).
    neverQuoteShe = false,
    // An AbortSignal: the shell called the turn off (a message sent while the model
    // was working replaces it — src/ui/gather.js). An aborted call answers
    // `aborted: true` and nothing else: it is not a failure of the model, it goes
    // to no log, and the shell drops the turn it belonged to.
    signal = null,
    fetchImpl = fetch,
    apiUrl = '/api/anthropic/v1/messages',
  },
  trace
) {
  // A caller may name the model (the live test harness does); absent, the one
  // this kind of call goes to on this build.
  const model = asked ?? chooseModel({ mode });
  trace.sentTo = model;
  // A text, or `{ text, whole: true }` for a source that counts only whole
  // (handedBack.js: the interviewer's own notes).
  const quotes = Array.isArray(neverQuote)
    ? neverQuote.filter((q) => (typeof q === 'string' ? q.trim() : q && typeof q === 'object' && typeof q.text === 'string' && q.text.trim()))
    : [];
  const asQuoted = { she: neverQuoteShe === true };
  // Mock mode is explicit: VITE_USE_MOCK=true (local dev + tests). Anything else
  // runs live against the serverless proxy, which holds the key server-side.
  const live = import.meta.env.VITE_USE_MOCK !== 'true';

  const hasSystem = typeof systemPrompt === 'string' ? Boolean(systemPrompt) : Boolean(systemPrompt?.stable || systemPrompt?.volatile);
  const aborted = (attempt, spent = null) => ({
    ok: false,
    aborted: true,
    error: 'aborted',
    message: null,
    evaluation: null,
    usage: spent,
    failure: { kind: 'aborted', status: null, requestId: null, stage, mode: mode ?? 'turn', attempt, detail: 'called off by the shell' },
  });

  if (!live || !hasSystem || !messages?.length) {
    // A development build can be told to answer slowly (VITE_MOCK_DELAY_MS), so a
    // message sent while "the model" works can be tried in a browser.
    if (await mockWait(signal)) return aborted(1);
    return mockComplete({ stage, mode });
  }

  let usage = null;
  let attemptMessages = messages;
  let lastFailure = null;
  let overflow = null;
  // The first summary or opener that came back off its shape, while it is repaired.
  let plainFirst = null;
  // Set when this attempt's message had a sentence about the format cut from it.
  let cutInstrument = false;
  // The person's own words in this request: a word they said is never cut as the
  // instrument's (withoutInstrumentTalk). Only the request's own messages — the
  // repair notes added below are the system's, not the person's.
  const personSaid = (messages ?? []).filter((m) => m?.role === 'user' && typeof m.content === 'string').map((m) => m.content).join('\n');
  // The reply kept while a shape repair was tried (two questions, or a long
  // preamble). If the repair call itself fails — network, HTTP, a refusal, a cut
  // reply — the turn is that kept reply, with the fact on record: a usable reply
  // in hand is never traded for an error message (router-guard, 31.10.2026).
  // A usable first reply is never traded for an error (31.10.2026): when its repair
  // call fails, the first is the reply — a turn's, or (since 16.12.2026) a summary's
  // or an opener's that was off its shape (router-guard: a failed repair of a usable
  // summary otherwise cost the transition, and of an opener the anchored question).
  // What was kept as the fallback handed words back: it is never the fallback.
  // A turn is lost (and can be sent again); an opener fails, and the loop's static
  // opener takes its place.
  const handedBack = (why, status, at) => ({
    ok: false,
    error: 'handed_back',
    message: 'שגיאה בעיבוד התשובה. נסה שוב.',
    evaluation: null,
    usage,
    failure: {
      kind: 'handed_back',
      status,
      requestId: lastRequestId,
      stage,
      mode: mode ?? 'turn',
      attempt: at,
      detail: `the reply carried words that are not handed back; ${why}; it was not shown`,
    },
  });
  const kept = (why, status, at) =>
    (overflow ?? plainFirst)?.kind === 'handed_back'
      ? handedBack(why, status, at)
      : overflow
      ? {
          ...overflow.parsed,
          usage,
          failure: { kind: overflow.kind, status, requestId: lastRequestId, stage, mode: mode ?? 'turn', attempt: at, detail: `${overflow.what}; ${why}` },
        }
      : {
          ok: true,
          message: plainFirst.message,
          evaluation: null,
          usage,
          failure: { kind: plainFirst.kind, status, requestId: lastRequestId, stage, mode, attempt: at, detail: `the ${mode} was off its shape; ${why}; the first was kept` },
        };
  // A repair for the person's question or for the words keeps the first reply's
  // reading: its note asks for "אותו evaluation", and what the turn learned is the
  // first reply's reading of the person's words. Only the message, and what names
  // its question — the slot it aims at, and which of the two strategies it follows
  // when the repair says (guide mode's label is of the question on screen) — are
  // the repair's (router-guard, 16.12.2026: a kept repair with empty slots lost
  // the turn's progress and moved the saturation count).
  const SOFT = new Set(['unanswered_question', 'same_question', 'asked_before', 'handed_back']);
  const withFirstReading = (p) => {
    if (!overflow || !SOFT.has(overflow.kind) || !overflow.parsed.evaluation) return p;
    const asks = p.evaluation?.asks;
    const strategy = p.evaluation?.strategy;
    return {
      ...p,
      evaluation: { ...overflow.parsed.evaluation, ...(asks !== undefined ? { asks } : {}), ...(strategy ? { strategy } : {}) },
    };
  };
  // Kept across retries so a parse failure can still name the request the proxy
  // logged, even though the last attempt returned HTTP 200.
  let lastRequestId = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (signal?.aborted) return aborted(attempt, usage);
    let res;
    try {
      // The client sends NO key, in any environment — the serverless proxy
      // injects ANTHROPIC_API_KEY. Only the shared app password travels here.
      const headers = {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      };
      const appPw = getAppPassword();
      if (appPw) headers['x-app-password'] = appPw;

      res = await fetchImpl(apiUrl, {
        method: 'POST',
        headers,
        ...(signal ? { signal } : {}),
        body: JSON.stringify({
          model,
          // An interviewer turn is a question with a sentence or two before it; 1024 is ample.
          // THE REGISTRAR IS NOT THAT SHAPE. It returns a whole graph delta —
          // beats, stances, emotions, actors, edges, groups, forks, gap
          // observations — as Hebrew JSON, and Hebrew costs more tokens per
          // character than English. A four-line transcript already produced
          // 3 beats · 3 actors · 2 edges in the live test; a rich turn late in an
          // interview is far bigger.
          //
          // Truncation here is the WORST failure this system has, because it is
          // invisible twice over: the reply is cut mid-JSON, parseRegistrarResponse
          // returns invalid_json, and runRegistrar deliberately returns the state
          // untouched so a bad turn never costs the person their turn. (Since
          // 16.10.2026 guide mode says so and the error report records it.) The graph
          // just stops growing — and it would degrade exactly as the
          // interview gets richer, which is when the registrar matters most.
          //
          // The interviewer's turn is the same shape one size down: a JSON envelope
          // with the evaluation (findings, cast, cubes, edges, gap observations)
          // before a three-sentence message. 1024 held it on Haiku 4.5. Haiku 5.5
          // counts the same Hebrew as ~30% more tokens, and the first live run on
          // it (Ran, 24.10.2026, third turn) came back "שגיאה בעיבוד התשובה": the
          // envelope no longer fit, the cut JSON failed to parse, and the two
          // repairs were cut at the same ceiling. The cap only bounds a runaway;
          // the model stops when the envelope is closed, so a larger one costs
          // nothing on an ordinary turn.
          // The intake agent answers two fields (src/core/intake.js).
          // The check for a continued answer (src/core/continuation.js) answers one field.
          max_tokens: mode === 'registrar' ? 8192 : mode === 'intake' ? 512 : mode === 'continuation' ? 256 : 4096,
          ...thinkingField(model),
          system: systemField(systemPrompt),
          messages: attemptMessages,
        }),
      });
    } catch (err) {
      // Only the shell's own signal makes a call "called off": any other abort is
      // the network's, and is reported as one.
      if (signal?.aborted) return aborted(attempt, usage);
      console.error('Network error:', err);
      if (overflow || plainFirst) return kept(`the repair call failed (network: ${String(err?.message ?? err)})`, null, attempt);
      return {
        ok: false,
        error: err.message,
        message: 'בעיית תקשורת. בדוק חיבור לאינטרנט.',
        evaluation: null,
        usage,
        failure: { kind: 'network', status: null, requestId: null, stage, mode: mode ?? 'turn', attempt, detail: String(err?.message ?? err) },
      };
    }

    // 401 is the proxy rejecting the shared access password, not the model
    // failing. It gets its own outcome so the UI can ask for the password
    // instead of showing "model error" over a door that is simply locked.
    if (res.status === 401) {
      clearAppPassword();
      return {
        ok: false,
        error: 'unauthorized',
        unauthorized: true,
        message: 'צריך סיסמת גישה כדי להמשיך.',
        evaluation: null,
        usage,
        failure: { kind: 'unauthorized', status: 401, requestId: res.headers?.get?.('x-request-id') ?? null, stage, mode: mode ?? 'turn', attempt, detail: 'app password rejected by proxy' },
      };
    }

    if (!res.ok) {
      let err;
      try {
        err = await res.text();
      } catch (readErr) {
        if (signal?.aborted) return aborted(attempt, usage);
        throw readErr;
      }
      console.error('Anthropic API error:', err);
      if (overflow || plainFirst) return kept(`the repair call failed (http ${res.status}: ${describeUpstream(err)})`, res.status, attempt);
      return {
        ok: false,
        error: err,
        message: 'שגיאה בחיבור למודל. נסה שוב.',
        evaluation: null,
        usage,
        failure: { kind: 'http', status: res.status, requestId: res.headers?.get?.('x-request-id') ?? null, stage, mode: mode ?? 'turn', attempt, detail: describeUpstream(err) },
      };
    }

    lastRequestId = res.headers?.get?.('x-request-id') ?? lastRequestId;

    let data;
    try {
      data = await res.json();
    } catch (err) {
      if (signal?.aborted) return aborted(attempt, usage);
      throw err;
    }
    usage = mergeUsage(usage, data.usage);
    if (typeof data.model === 'string' && data.model) trace.model = data.model;
    // A model with safety classifiers (Sonnet 5.5) can decline a turn: HTTP 200,
    // stop_reason "refusal", and no usable reply. That is not a malformed reply —
    // feeding it back behind REPAIR_NUDGE would only ask for the same decline twice
    // more — so it ends here, under its own name. The category holds no interview
    // content, so the report may carry it.
    if (data.stop_reason === 'refusal') {
      if (overflow || plainFirst) return kept(`the repair call was declined (${data.stop_details?.category ?? 'no category'})`, res.status, attempt);
      return {
        ok: false,
        error: 'refusal',
        message: mode === 'registrar' || mode === 'intake' || mode === 'continuation' ? null : 'שגיאה בעיבוד התשובה. נסה שוב.',
        evaluation: null,
        usage,
        failure: { kind: 'refusal', status: res.status, requestId: lastRequestId, stage, mode: mode ?? 'turn', attempt, detail: `model declined (${data.stop_details?.category ?? 'no category'})` },
      };
    }
    // Pick the first block that carries text — never assume content[0]. Models
    // with thinking on (sonnet-5 default) lead with a `thinking` block, which
    // has no `text`; reading content[0].text there yields '' -> no_json.
    const raw = data.content?.find((b) => typeof b?.text === 'string')?.text ?? '';
    // Summary / opener modes are plain prose — no JSON to parse (the model's natural
    // text can't fail a JSON parse; live symptom of forcing JSON here was no_json).
    // The registrar returns JSON with NO `message` field — that absence is the
    // structural guarantee it cannot address anyone (registrar.js). parseResponse
    // requires `message` and would reject every well-formed registrar reply, then
    // retry it twice more behind REPAIR_NUDGE: three serial API calls per turn, in
    // front of a waiting person, for nothing. Hand the text back unparsed and let
    // parseRegistrarResponse read it.
    // The intake agent's reply is read the same way: raw, by its own reader.
    // And the check for a continued answer, the same way (continuation.js).
    if (mode === 'intake' || mode === 'continuation') return { ok: true, raw, message: null, evaluation: null, usage, requestId: lastRequestId };
    if (mode === 'registrar') {
      // A truncated reply is not a malformed one, and calling it invalid_json
      // sends the reader hunting for a prompt bug that is not there. The API says
      // which happened; say it too.
      if (data.stop_reason === 'max_tokens') {
        trace.replies.push({ attempt, error: 'truncated', raw });
        return {
          ok: false,
          error: 'registrar_truncated',
          message: null,
          evaluation: null,
          usage,
          failure: { kind: 'truncated', status: res.status, requestId: lastRequestId, stage, mode, attempt, detail: 'registrar reply hit max_tokens — the graph delta did not fit' },
        };
      }
      // The request id travels with a good reply too, so a reply that then fails
      // to parse can still be matched to the proxy's log line (registrar.js).
      return { ok: true, raw, message: null, evaluation: null, usage, requestId: lastRequestId };
    }
    if (mode === 'summary' || mode === 'opener') {
      const message = plainReply(raw);
      if (message) {
        const q = countQuestions(message);
        // The loop hands the list to an opener, and to a summary without the
        // words of the stage it closes: what a summary says back of its own stage
        // is its own (session.js).
        const echoed = quotes.length > 0 && carriesWordsOf(message, quotes, asQuoted);
        const off = echoed
          ? 'handed_back'
          : mode === 'opener' ? (q !== 1 ? (q === 0 ? 'no_question' : 'two_questions') : preambleSentences(message) > PREAMBLE_MAX ? 'long_preamble' : null) : q > 0 ? 'two_questions' : null;
        if (off && !plainFirst && attempt < MAX_ATTEMPTS) {
          plainFirst = { message, kind: off };
          attemptMessages = [
            ...attemptMessages,
            { role: 'assistant', content: raw },
            {
              role: 'user',
              content: echoed
                ? mode === 'opener' ? OPENER_HANDED_BACK_NUDGE : SUMMARY_HANDED_BACK_NUDGE
                : mode === 'opener' ? OPENER_SHAPE_NUDGE : SUMMARY_SHAPE_NUDGE,
            },
          ];
          continue;
        }
        if (echoed) {
          // The first reply did not carry them and was only off its shape: it is
          // the better of the two, and is kept (router-guard, 22.12.2026 — until
          // then a usable opener was dropped for the static one).
          if (plainFirst && plainFirst.kind !== 'handed_back') {
            return {
              ok: true,
              message: plainFirst.message,
              evaluation: null,
              usage,
              failure: { kind: plainFirst.kind, status: res.status, requestId: lastRequestId, stage, mode, attempt, detail: `the ${mode} was off its shape; the repair carried words that are not handed back, the first was kept` },
            };
          }
          // An opener, after its one repair: not shown, whichever reply it is —
          // the stage's static opener stands in (session.js). (A first reply
          // that carries the words always gets that repair: nothing else
          // retries a summary or an opener, so `plainFirst` is set by here.)
          if (mode === 'opener') return handedBack('still there after repair', res.status, attempt);
          // A summary that still carries them after its one repair has no
          // stand-in, and a stage whose summary keeps failing never closes: it is
          // shown, with the fact on record — like a turn (above).
          return {
            ok: true,
            message,
            evaluation: null,
            usage,
            failure: {
              kind: 'handed_back',
              status: res.status,
              requestId: lastRequestId,
              stage,
              mode,
              attempt,
              detail: 'the summary carried words that are not handed back after repair; it was shown',
            },
          };
        }
        // The repair for handed-back words came back clean of them but off its
        // shape: it is the opener — the first is never the fallback here.
        if (off && plainFirst?.kind === 'handed_back') {
          return {
            ok: true,
            message,
            evaluation: null,
            usage,
            failure: { kind: off, status: res.status, requestId: lastRequestId, stage, mode, attempt, detail: `the ${mode} was off its shape after a repair for handed-back words; the repair was kept` },
          };
        }
        if (off && plainFirst) {
          // Still off after its one repair: the first is kept, with the fact on record.
          return {
            ok: true,
            message: plainFirst.message,
            evaluation: null,
            usage,
            failure: { kind: plainFirst.kind, status: res.status, requestId: lastRequestId, stage, mode, attempt, detail: `the ${mode} was off its shape after repair; the first was kept` },
          };
        }
      }
      if (!message && plainFirst) return kept('the repair came back empty', res.status, attempt);
      return message
        ? { ok: true, message, evaluation: null, usage }
        : {
            ok: false,
            error: `empty_${mode}`,
            message: 'שגיאה בעיבוד התשובה. נסה שוב.',
            evaluation: null,
            usage,
            failure: { kind: 'empty_response', status: res.status, requestId: res.headers?.get?.('x-request-id') ?? null, stage, mode, attempt, detail: `model returned no text in ${mode} mode` },
          };
    }
    // A turn cut at max_tokens is not a malformed one either: feeding it back
    // behind REPAIR_NUDGE asks for the same envelope under the same ceiling, twice
    // more, in front of a waiting person — and the report then names a prompt bug
    // that is not there. Said under its own name, as for the registrar above.
    if (data.stop_reason === 'max_tokens') {
      trace.replies.push({ attempt, error: 'truncated', raw });
      if (overflow || plainFirst) return kept('the repair call hit max_tokens', res.status, attempt);
      return {
        ok: false,
        error: 'turn_truncated',
        message: 'שגיאה בעיבוד התשובה. נסה שוב.',
        evaluation: null,
        usage,
        failure: { kind: 'truncated', status: res.status, requestId: lastRequestId, stage, mode: mode ?? 'turn', attempt, detail: 'turn reply hit max_tokens — the evaluation and the message did not fit' },
      };
    }
    let parsed = parseResponse(raw);
    if (parsed.ok && typeof parsed.message === 'string') {
      parsed = { ...parsed, message: withoutEmphasisMarks(parsed.message) };
    }
    // Talk about the instrument is cut first, so the shape is judged on what the
    // person would read. Cut only where a question is left, or none is required;
    // a reply whose question itself talks about the format goes back once, and
    // what is kept meanwhile as its fallback is the cut text, when there is any.
    let leak = false;
    cutInstrument = false;
    if (parsed.ok && (mode ?? 'turn') === 'turn') {
      const clean = withoutInstrumentTalk(parsed.message, personSaid);
      if (clean.cut && !clean.text) {
        // Nothing but talk about the format: there is no reply here to show, not
        // even as the fallback of a repair (router-guard, 16.12.2026). It is an
        // unusable reply, like one that did not parse — asked for once more, and
        // at the end salvaged from the first reply or lost, never shown.
        lastFailure = { ok: false, error: 'instrument_leak' };
        trace.replies.push({ attempt, error: 'instrument_leak', raw });
        attemptMessages = [
          ...attemptMessages,
          { role: 'assistant', content: raw },
          { role: 'user', content: INSTRUMENT_NUDGE },
        ];
        continue;
      }
      if (clean.cut) {
        parsed = { ...parsed, message: clean.text };
        if (countMarks(clean.text) > 0 || !requireQuestion) cutInstrument = true;
        else leak = true;
      }
    }
    if (parsed.ok && (mode ?? 'turn') === 'turn') {
      const questions = countQuestions(parsed.message);
      const twoQuestions = questions > 1;
      const noQuestion = requireQuestion && questions === 0;
      const longPreamble = preambleSentences(parsed.message) > PREAMBLE_MAX;
      const repeated = typeof notSameAs === 'string' && questions > 0 && sameQuestion(parsed.message, notSameAs);
      const askedAgain =
        !repeated && Array.isArray(askedBefore) && questions > 0 && askedBefore.some((q) => sameQuestion(parsed.message, q));
      const unanswered = answerFirst && questions > 0 && preambleSentences(parsed.message) === 0;
      // Words that are not handed back (above, HANDED_BACK_NUDGE).
      const echoed = quotes.length > 0 && carriesWordsOf(parsed.message, quotes, asQuoted);
      // The shape of a turn: what lint fails it on — and what must not be said. The
      // rest are repairs of a reply that already has that shape.
      const hard = echoed || leak || twoQuestions || noQuestion || longPreamble;
      if (hard || unanswered || repeated || askedAgain) {
        // Two questions in one turn, none at all, or three sentences before the one
        // question: the reply is kept as the fallback, and the model is asked once
        // more — once — to fix the shape. A reply still off after that, or one that
        // arrives with no attempt left, is returned with the fact on record: an
        // interviewer that talks too much, or forgot to ask, is not a reason to
        // lose the turn.
        // After the shape, the person's question comes first (Ran, 16.12.2026: "אי
        // אפשר להשאיר את המרואיין בלי מענה"): a reply that leaves it unanswered is
        // sent back for that, also when its question is one already asked — the
        // note then asks for both (router-guard, 16.12.2026: with the repeat first,
        // the answer was never asked for). Then the same words.
        const kind = echoed
          ? 'handed_back'
          : leak
          ? 'instrument_leak'
          : twoQuestions
            ? 'two_questions'
            : noQuestion
              ? 'no_question'
              : longPreamble
                ? 'long_preamble'
                : unanswered
                  ? 'unanswered_question'
                  : repeated
                    ? 'same_question'
                    : 'asked_before';
        const what = {
          handed_back: 'turn carried words that are not handed back',
          instrument_leak: 'turn spoke about the format to the person',
          two_questions: 'turn asked more than one question',
          no_question: 'turn asked no question',
          long_preamble: 'turn opened with a long preamble',
          unanswered_question: "turn left the person's question without an answer",
          same_question: 'turn asked the question it returned to in the same words',
          asked_before: 'turn asked a question already asked, in the same words',
        }[kind];
        const nudge = {
          handed_back: HANDED_BACK_NUDGE,
          instrument_leak: INSTRUMENT_NUDGE,
          two_questions: ONE_QUESTION_NUDGE,
          no_question: NO_QUESTION_NUDGE,
          long_preamble: PREAMBLE_NUDGE,
          unanswered_question: repeated || askedAgain ? ANSWER_FIRST_NEW_WORDS_NUDGE : ANSWER_FIRST_NUDGE,
          same_question: SAME_QUESTION_NUDGE,
          asked_before: ASKED_BEFORE_NUDGE,
        }[kind];
        // The repairs that fire on a reply that already has the turn's shape (the
        // person's question, the same words) never make the turn worse (router-
        // guard, 16.12.2026): if what comes back breaks the shape — two questions,
        // none, a long preamble, a leak — or, on a repair for the words, leaves the
        // person's question it had answered unanswered, the first reply is the
        // turn, its evaluation with it. A repair that answers the person is better
        // than the first reply whatever its wording, so the words alone never send
        // it back.
        // A repair asked for anything else that comes back carrying words that
        // are not handed back is never the turn: the first reply did not carry
        // them, and its fault — a second question, a long preamble — is the
        // lesser one.
        if (overflow && overflow.kind !== 'handed_back' && echoed) {
          return {
            ...overflow.parsed,
            usage,
            failure: { kind: overflow.kind, status: res.status, requestId: lastRequestId, stage, mode: mode ?? 'turn', attempt, detail: `${overflow.what}; the repair carried words that are not handed back, the first reply was kept` },
          };
        }
        const soft = overflow && ['unanswered_question', 'same_question', 'asked_before'].includes(overflow.kind);
        if (soft && (hard || (overflow.kind !== 'unanswered_question' && unanswered))) {
          return {
            ...overflow.parsed,
            usage,
            failure: { kind: overflow.kind, status: res.status, requestId: lastRequestId, stage, mode: mode ?? 'turn', attempt, detail: `${overflow.what}; the repair came back worse, the first reply was kept` },
          };
        }
        if (!overflow && attempt < MAX_ATTEMPTS) {
          overflow = { parsed, kind, what };
          attemptMessages = [
            ...attemptMessages,
            { role: 'assistant', content: raw },
            { role: 'user', content: nudge },
          ];
          continue;
        }
        // Words that are not handed back, on a reply no repair was ever asked
        // for (the attempts before it did not parse): lost, like a repair call
        // that failed — it can be sent again.
        if (kind === 'handed_back' && !overflow) return handedBack('no attempt left to repair', res.status, attempt);
        return {
          ...withFirstReading(parsed),
          usage,
          failure: {
            kind,
            status: res.status,
            requestId: lastRequestId,
            stage,
            mode: mode ?? 'turn',
            attempt,
            detail: overflow ? `${what} after repair` : `${what}; no attempt left to repair`,
          },
        };
      }
    }
    // The board asks one question, at its end (above, BOARD_SHAPE_NUDGE): sent back
    // once; still two after that, it is the board, with the fact on record.
    if (parsed.ok && mode === 'board' && countQuestions(parsed.message) > 1) {
      if (!overflow && attempt < MAX_ATTEMPTS) {
        overflow = { parsed, kind: 'two_questions', what: 'board asked more than one question' };
        attemptMessages = [
          ...attemptMessages,
          { role: 'assistant', content: raw },
          { role: 'user', content: BOARD_SHAPE_NUDGE },
        ];
        continue;
      }
      return {
        ...parsed,
        usage,
        failure: { kind: 'two_questions', status: res.status, requestId: lastRequestId, stage, mode, attempt, detail: 'board asked more than one question after repair' },
      };
    }
    if (parsed.ok) {
      // A sentence about the format was cut and the rest is a clean turn: shown
      // without it, with the fact on record, so a prompt that keeps doing it is found.
      if (cutInstrument) {
        return {
          ...withFirstReading(parsed),
          usage,
          failure: { kind: 'instrument_leak', status: res.status, requestId: lastRequestId, stage, mode: mode ?? 'turn', attempt, detail: 'a sentence about the format was cut from the message' },
        };
      }
      return { ...withFirstReading(parsed), usage };
    }

    // Parse failed — feed the broken turn back with a repair nudge and retry.
    lastFailure = parsed;
    trace.replies.push({ attempt, error: parsed.error ?? 'parse_failed', raw });
    attemptMessages = [
      ...attemptMessages,
      { role: 'assistant', content: raw },
      { role: 'user', content: REPAIR_NUDGE },
    ];
  }

  // A later attempt failed to parse after an earlier reply had the wrong shape
  // (two questions, or a long preamble): that reply is the turn, with the fact on
  // record, rather than a lost turn.
  if (overflow) {
    // …unless what that reply did was hand the words back: then it is lost, not
    // shown (above, HANDED_BACK_NUDGE).
    if (overflow.kind === 'handed_back') return handedBack('a later repair did not parse', 200, MAX_ATTEMPTS);
    return {
      ...overflow.parsed,
      usage,
      failure: { kind: overflow.kind, status: 200, requestId: lastRequestId, stage, mode: mode ?? 'turn', attempt: MAX_ATTEMPTS, detail: `${overflow.what}; a later repair did not parse` },
    };
  }

  console.error('JSON parse failed after', MAX_ATTEMPTS, 'attempts:', lastFailure?.error);
  const failure = {
    kind: 'parse_failed',
    status: 200,
    requestId: lastRequestId,
    stage,
    mode: mode ?? 'turn',
    attempt: MAX_ATTEMPTS,
    detail: lastFailure?.error ?? 'parse_failed',
  };
  // The last resort (plainQuestion, above): the FIRST reply, when it reads as one
  // plain question, is the turn. Only the first — it is the model's answer to the
  // person; the later ones answered a repair nudge, and a question in them
  // ("לנסח שוב?") may be addressed to the nudge, not to the person (router-guard,
  // 8.12.2026).
  if ((mode ?? 'turn') === 'turn') {
    const salvaged = trace.replies.filter((r) => r.attempt === 1).map((r) => plainQuestion(withoutEmphasisMarks(r.raw))).find(Boolean);
    // A plain question that carries words that are not handed back is not the
    // turn either: nothing checked it, and nothing can repair it now.
    if (salvaged && quotes.length > 0 && carriesWordsOf(salvaged, quotes, asQuoted)) {
      return handedBack('no reply could be read, and the first, read as a plain question, carried them', 200, MAX_ATTEMPTS);
    }
    if (salvaged) {
      return {
        ok: true,
        salvaged: true,
        message: salvaged,
        evaluation: null,
        usage,
        failure: { ...failure, detail: `${failure.detail}; the reply was read as a plain question (salvaged), nothing was scored` },
      };
    }
  }
  return {
    ok: false,
    error: lastFailure?.error ?? 'parse_failed',
    message: 'שגיאה בעיבוד התשובה. נסה שוב.',
    evaluation: null,
    usage,
    failure,
  };
}

export function resetMockCounters() {
  Object.keys(turnCounters).forEach((k) => delete turnCounters[k]);
}
