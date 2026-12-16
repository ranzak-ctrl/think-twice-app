import { describe, it, expect } from 'vitest';
import { MOCK_RESPONSES, MOCK_SUMMARIES, SCENARIOS, preambleSentences, PREAMBLE_MAX } from '../../src/adapters/model.js';
import { FORBIDDEN_PATTERNS } from '../../src/content/forbidden.js';

// --- Lint utilities ---

function questionCount(text) {
  return (text.match(/\?/g) ?? []).length;
}

// Extract human-readable triggers from FORBIDDEN_PATTERNS (the part after "אסור: ")
const FORBIDDEN_TERMS = [
  'פרשנות חלופית',
  'תגובה אדפטיבית',
  'שלב 1', 'שלב 2', 'שלב 3', 'שלב 4', 'שלב 5', 'שלב 6', 'שלב 7',
  'כדאי לך',
  'אני ממליץ',
  'הייתי עושה',
  'אפשר לדבר על',
  'רוצה שנמשיך',
  // Natali §6 (16.12.2026, ADULT_FORBIDDEN): the model's words, never the person's.
  'מוגלה',
  'הפרעת קשב',
  'על מה תרצה לדבר',
];

function containsForbiddenJargon(text) {
  return FORBIDDEN_TERMS.some((term) => text.includes(term));
}

function sentenceCountBeforeQuestion(text) {
  const lastQ = text.lastIndexOf('?');
  if (lastQ === -1) return 0;
  const before = text.slice(0, lastQ);
  return (before.match(/[.!]/g) ?? []).length;
}

// Is this a placeholder / board display turn that is exempt from one-question rule?
function isExemptTurn(key) {
  return key === '7:1'; // board presentation — no question expected
}

// --- Lint rule unit tests ---

describe('questionCount', () => {
  it('counts one question mark', () => {
    expect(questionCount('מה קרה?')).toBe(1);
  });

  it('counts two question marks', () => {
    expect(questionCount('מה קרה? ואיפה?')).toBe(2);
  });

  it('returns 0 when no question mark', () => {
    expect(questionCount('בוא נדבר.')).toBe(0);
  });
});

describe('containsForbiddenJargon', () => {
  it('catches פרשנות חלופית', () => {
    expect(containsForbiddenJargon('נדבר על פרשנות חלופית')).toBe(true);
  });

  it('catches stage label jargon', () => {
    expect(containsForbiddenJargon('אנחנו עכשיו בשלב 3')).toBe(true);
  });

  it('catches recommendation jargon', () => {
    expect(containsForbiddenJargon('אני ממליץ שתבחר')).toBe(true);
  });

  it('passes on normal Hebrew', () => {
    expect(containsForbiddenJargon('ספר לי מה קרה?')).toBe(false);
  });
});

describe('sentenceCountBeforeQuestion', () => {
  it('counts 2 sentences before question', () => {
    expect(sentenceCountBeforeQuestion('בוא נדבר. הסיפור שלך מעניין. מה קרה?')).toBe(2);
  });

  it('counts 0 when only question', () => {
    expect(sentenceCountBeforeQuestion('מה קרה?')).toBe(0);
  });

  it('counts 4 sentences — over limit', () => {
    expect(sentenceCountBeforeQuestion('א. ב. ג. ד. מה קרה?')).toBe(4);
  });
});

// --- Mock response lint sweep ---

describe('mock responses pass lint rules', () => {
  for (const [key, response] of Object.entries(MOCK_RESPONSES)) {
    const { message } = response;

    it(`${key}: no forbidden jargon`, () => {
      expect(containsForbiddenJargon(message)).toBe(false);
    });

    it(`${key}: at most one question mark`, () => {
      expect(questionCount(message)).toBeLessThanOrEqual(1);
    });

    if (!isExemptTurn(key)) {
      // Ran, 31.10.2026: nothing before the question by default, one sentence when
      // needed, two the exception. Three or more is what the adapter sends back.
      it(`${key}: at most ${PREAMBLE_MAX} sentences before the question`, () => {
        expect(preambleSentences(message)).toBeLessThanOrEqual(PREAMBLE_MAX);
      });
    }
  }
});

// --- Summary mock lint sweep (Router-driven stage recaps) ---
// Since 24.10.2026 (Ran) a summary ends as a statement: no question mark and no
// request for confirmation. The message that carries it also carries the next
// stage's opener, and THAT holds the turn's one question.

describe('mock summaries pass lint rules', () => {
  for (const [stage, message] of Object.entries(MOCK_SUMMARIES)) {
    it(`stage ${stage}: no forbidden jargon`, () => {
      expect(containsForbiddenJargon(message)).toBe(false);
    });

    it(`stage ${stage}: no question mark, no request for confirmation`, () => {
      expect(questionCount(message)).toBe(0);
      expect(message).not.toContain('מדויק');
    });

    it(`stage ${stage}: opens with "אז הבנתי ש" and stays short`, () => {
      expect(message.startsWith('אז הבנתי ש')).toBe(true);
      expect((message.match(/[.!]/g) ?? []).length).toBeLessThanOrEqual(3);
    });
  }
});

// --- Other golden scripts: lint their distinct shown content (recaps + tails) ---

describe('golden-script scenarios pass lint rules', () => {
  for (const [name, sc] of Object.entries(SCENARIOS)) {
    if (name === 'meat') continue; // covered above

    for (const [stage, message] of Object.entries(sc.summaries)) {
      it(`${name} summary ${stage}: no jargon, no question, ≤3 sentences`, () => {
        expect(containsForbiddenJargon(message)).toBe(false);
        expect(questionCount(message)).toBe(0);
        expect((message.match(/[.!]/g) ?? []).length).toBeLessThanOrEqual(3);
      });
    }

    // Turns that override meat's message (extras like a vague→sharp tail).
    for (const [key, response] of Object.entries(sc.responses)) {
      if (response === MOCK_RESPONSES[key]) continue; // unchanged from meat
      it(`${name} ${key}: no jargon, ≤1 question`, () => {
        expect(containsForbiddenJargon(response.message)).toBe(false);
        expect(questionCount(response.message)).toBeLessThanOrEqual(1);
      });
    }
  }
});
