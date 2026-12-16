// The adult interview's own intake, pinned (router-guard, 16.12.2026: without
// this, dropping `address: true` or flipping a `probe` passed the whole suite).
// Ran's decision of 16.12.2026 is the specification: six questions, in his order,
// two of them single choices, the gender question setting the form of address,
// the event and "when" read by the intake agent, and his redirect line. A change
// here is a change to that decision — and the words wait on Natali.

import { describe, it, expect } from 'vitest';
import { thinkTwiceAdult as pack } from '../../src/packs/think-twice-adult/pack.js';
import { thinkTwiceParents } from '../../src/packs/think-twice-parents/pack.js';

const q = (id) => pack.intake.questions.find((x) => x.id === id);

describe('the adult intake (Ran, 16.12.2026)', () => {
  it('six questions, in Ran’s order, with his kinds', () => {
    expect(pack.intake.questions.map((x) => [x.id, x.kind])).toEqual([
      ['name', 'text'],
      ['gender', 'choice'],
      ['age', 'text'],
      ['event', 'text'],
      ['when', 'text'],
      ['reacted', 'choice'],
    ]);
  });

  it('the wording as Ran wrote it', () => {
    expect(q('name').ask).toBe('איך קוראים לך?');
    expect(q('gender').ask).toBe('מה המין שלך?');
    expect(q('age').ask).toEqual({ male: 'בן כמה אתה?', female: 'בת כמה את?', neutral: 'מה הגיל שלך?' });
    expect(q('event').ask).toBe('על איזה אירוע אנחנו מדברים? (בשורה אחת)');
    expect(q('when').ask).toBe('מתי הוא התרחש?');
    expect(q('reacted').ask).toBe('האם כבר הגבת?');
    expect(pack.intake.redirect).toBe('אני רוצה לשמוע הכל, אבל לפני שנתחיל אני רוצה קצת רקע.');
  });

  it('the gender question sets the form of address, and only it', () => {
    expect(pack.intake.questions.filter((x) => x.address).map((x) => x.id)).toEqual(['gender']);
    expect(q('gender').options.map((o) => [o.id, o.text, o.address, o.other === true])).toEqual([
      ['male', 'זכר', 'male', false],
      ['female', 'נקבה', 'female', false],
      ['other', 'אחר', 'neutral', true],
      ['undisclosed', 'לא מעוניין/ת לענות', 'neutral', false],
    ]);
  });

  it('"האם כבר הגבת?" has Ran’s three answers', () => {
    expect(q('reacted').options.map((o) => [o.id, o.text])).toEqual([
      ['yes', 'כן'],
      ['no', 'לא'],
      ['followup', 'כן, אבל נדרשת תגובת המשך'],
    ]);
  });

  it('the intake agent reads the event and "when", nothing else', () => {
    expect(pack.intake.questions.filter((x) => x.probe).map((x) => x.id)).toEqual(['event', 'when']);
  });

  it('the drawing: the event as its title, "when" and "reacted" as facts, name and age beside the person', () => {
    expect(pack.intake.questions.map((x) => [x.id, x.map ?? null, x.mapLabel ?? null])).toEqual([
      ['name', 'self', null],
      ['gender', null, null],
      ['age', 'self', null],
      ['event', 'title', null],
      ['when', 'fact', 'מתי'],
      ['reacted', 'fact', 'כבר הגבת?'],
    ]);
  });

  it('the parents’ interview has no intake', () => {
    expect(thinkTwiceParents.intake).toBeUndefined();
  });
});

describe('the name (Ran, 16.12.2026: "נשמר רק בקובץ המוצפן ולא בשום מקום אחר")', () => {
  it('is the one private answer', () => {
    expect(pack.intake.questions.filter((x) => x.private).map((x) => x.id)).toEqual(['name']);
  });
});
