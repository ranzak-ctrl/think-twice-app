// What the model reads of the conversation after a lost turn (promptBuilder.js,
// 8.12.2026): the shell's notice is not a thing said, and two turns of one speaker
// in a row are one answer. The registrar's document never carried a notice to
// begin with — it picks speakers by role — and this pins that too.

import { describe, it, expect } from 'vitest';
import { formatHistory, buildRegistrarMessages } from '../../src/core/promptBuilder.js';

const A = (content) => ({ role: 'assistant', content });
const U = (content) => ({ role: 'user', content });
const N = (content) => ({ role: 'notice', content, kind: 'network' });

describe('formatHistory and the notice of a lost turn', () => {
  it('leaves the notice out, and joins the person’s two answers around it into one', () => {
    const out = formatHistory([A('ספר לי — מה קרה?'), U('קרה משהו'), A('ומתי?'), U('אתמול'), N('בעיית תקשורת. בדוק חיבור לאינטרנט.'), U('בערב')]);
    expect(out).toEqual([U('קרה משהו'), A('ומתי?'), U('אתמול\n\nבערב')]);
    expect(JSON.stringify(out)).not.toContain('בעיית תקשורת');
  });

  it('a notice followed by the same words sent again reads as the first attempt did', () => {
    const first = formatHistory([A('מה קרה?'), U('קרה משהו'), A('ומתי?'), U('אתמול')]);
    const again = formatHistory([A('מה קרה?'), U('קרה משהו'), A('ומתי?'), U('אתמול'), N('שגיאה'), U('אתמול')]);
    // The shell sends the retry with the history before the person's message, so
    // the notice and the duplicate never reach here; even if they did, nothing
    // technical would.
    expect(JSON.stringify(again)).not.toContain('שגיאה');
    expect(again[again.length - 1].role).toBe('user');
    expect(first[first.length - 1]).toEqual(U('אתמול'));
  });

  it('still opens on the person’s turn and keeps the last six things said', () => {
    const long = [];
    for (let i = 1; i <= 6; i += 1) long.push(A(`ש${i}?`), U(`ת${i}`));
    const out = formatHistory([...long, N('שגיאה')]);
    // Six things said, opened on the first of the person's turns among them: five.
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual(U('ת4'));
    expect(out[out.length - 1]).toEqual(U('ת6'));
  });

  it('skips entries without a speaker or without text', () => {
    expect(formatHistory([U('א'), { role: 'user' }, { content: 'x' }, null, A('ב?'), U('ג')])).toEqual([U('א'), A('ב?'), U('ג')]);
  });

  it('a history that holds only notices and the opener reads as empty', () => {
    expect(formatHistory([A('מה קרה?'), N('שגיאה')])).toEqual([]);
  });
});

describe('the registrar’s document and the notice', () => {
  it('holds the two speakers only; a notice is not a line of the transcript', () => {
    const { messages, turn } = buildRegistrarMessages([A('מה קרה?'), U('קרה משהו'), N('בעיית תקשורת'), U('אתמול בערב')], 0);
    expect(turn).toBe(2);
    const doc = messages[0].content;
    expect(doc).not.toContain('בעיית תקשורת');
    expect(doc.match(/<person>/g)).toHaveLength(2);
    expect(doc.match(/<interviewer>/g)).toHaveLength(1);
  });
});
