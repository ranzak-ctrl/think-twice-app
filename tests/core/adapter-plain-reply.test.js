import { describe, it, expect } from 'vitest';
import { plainReply } from '../../src/adapters/model.js';

// 16.12.2026: with Sonnet 5.5 as the interviewer, the opener came back in the
// turn's envelope, fenced, and the person was shown the JSON on five of six
// hand-overs of a whole live interview. A summary or an opener is plain text.
describe('a summary or an opener is plain text', () => {
  it('plain text stays as it is', () => {
    expect(plainReply('  אז הבנתי שזרקת את הארגזים.  ')).toBe('אז הבנתי שזרקת את הארגזים.');
  });

  it('the envelope, fenced or bare, gives its message', () => {
    const fenced = '```json\n{\n  "evaluation": { "stage": 2 },\n  "message": "מה אתה חושב שהיא רוצה להגיד לך?"\n}\n```';
    expect(plainReply(fenced)).toBe('מה אתה חושב שהיא רוצה להגיד לך?');
    const bare = '{"message": "ומה עשית מאז מול אורית?", "evaluation": {"stage": 4}}';
    expect(plainReply(bare)).toBe('ומה עשית מאז מול אורית?');
  });

  it('a text wrapped whole in a fence loses the fence; an envelope with no message is nothing', () => {
    expect(plainReply('```\nאז הבנתי שזרקת את הארגזים.\n```')).toBe('אז הבנתי שזרקת את הארגזים.');
    expect(plainReply('```text\nמה עשית אחר כך?\n```')).toBe('מה עשית אחר כך?');
    expect(plainReply('{"message": "", "evaluation": {}}')).toBe('');
    expect(plainReply('```json\n{"evaluation": {"stage": 2}}\n```')).toBe('');
  });

  it('a fence with no envelope in it is cut off; braces in plain words are left alone', () => {
    expect(plainReply('מה עשית אחר כך?\n\n```json\n{ not json')).toBe('מה עשית אחר כך?');
    expect(plainReply('הוא אמר {משהו} כזה. ומה ענית?')).toBe('הוא אמר {משהו} כזה. ומה ענית?');
  });
});
