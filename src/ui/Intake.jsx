// The intake — a few lines of background before the story (Ran, 16.12.2026).
//
// "כל הסשיין של ה intake יתרחש כאשר המסך נראה כמו בצילום מסך שצרפתי — שאלה אחת
// בתוך הריבוע האפור וממש תחתיה ממשק התשובה — שדה טקסט או ממשק בחירה. השאלות
// מוצגות בזו אחר זו אבל אין צאט."
//
// So: one grey box, one question in it, the answer right under it — a text field,
// or the options of a single choice — and nothing scrolls, nothing accumulates.
// The interview's own preamble (src/ui/interview.js) opens the first box, so it
// is read before anything is asked. When the intake agent read an answer as the
// start of the story (src/core/intake.js), the pack's redirect line sits above
// the next question. The questions, their wording and their order are the pack's
// (src/packs/think-twice-adult/pack.js); this only places them.
//
// What is typed here is interview content: it lives in the tab's memory with the
// rest of the interview, and the engine checks it for acute distress before
// anything else reads it.

import { useEffect, useRef, useState } from 'react';
import { Send } from './icons.jsx';

export default function Intake({ question, preamble = '', redirect = null, busy = false, onAnswer }) {
  const [text, setText] = useState('');
  const [other, setOther] = useState(false);
  const inputRef = useRef(null);

  // A new question starts clean, with the caret in its field.
  useEffect(() => {
    setText('');
    setOther(false);
  }, [question?.id]);
  useEffect(() => {
    if (question?.kind === 'text' || other) inputRef.current?.focus();
  }, [question?.id, question?.kind, other]);

  if (!question) return null;
  const canSend = !busy && text.trim().length > 0;

  const sendText = () => {
    if (!canSend) return;
    onAnswer(question.kind === 'text' ? { value: text } : { value: other, other: text });
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendText();
    }
  };
  const choose = (option) => {
    if (busy) return;
    if (option.other) {
      setOther(option.id);
      return;
    }
    onAnswer({ value: option.id });
  };

  const field = (
    <div className="composer-inner intake-field">
      <input
        ref={inputRef}
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        inputMode={question.numeric ? 'numeric' : undefined}
        autoComplete="off"
        placeholder="התשובה שלך…"
        aria-label={question.ask}
        disabled={busy}
      />
      <button className="send" onClick={sendText} disabled={!canSend} aria-label="שלח" title="שלח">
        <Send />
      </button>
    </div>
  );

  return (
    <div className="intake" aria-live="polite">
      <div className="intake-card">
        {question.index === 0 && preamble && <p className="intake-preamble">{preamble}</p>}
        {redirect && <p className="intake-redirect">{redirect}</p>}
        <p className="intake-ask">{question.ask}</p>
      </div>

      {question.kind === 'text' ? (
        field
      ) : (
        <div className="intake-answer">
          <div className="intake-options" role="radiogroup" aria-label={question.ask}>
            {question.options.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={other === o.id}
                className={`intake-option${other === o.id ? ' is-on' : ''}`}
                onClick={() => choose(o)}
                disabled={busy}
              >
                {o.text}
              </button>
            ))}
          </div>
          {other && field}
        </div>
      )}

      {busy && <p className="intake-busy" role="status">רגע…</p>}
    </div>
  );
}
