import { useEffect, useRef, useState } from 'react';
import { ABOUT, SHOWN_PASSWORD } from './aboutPrototype.js';

// The popup in front of the first door (Ran, 8.12.2026): what this prototype is,
// the password, and what to do. The words are in aboutPrototype.js; this draws
// them and closes.
//
// A modal <dialog>, so the browser does the parts that are easy to get wrong: the
// door behind it cannot be clicked or reached with the keyboard, Escape closes,
// and the backdrop is drawn above everything else on the page. It closes on
// "Got it" and on Escape, and not on a click beside it: it carries the password,
// and a stray click should not take that away.
//
// THE PASSWORD IS IN VIEW WHEREVER THERE IS ROOM. The points are long, and on a
// laptop or a phone they scroll. The box of what to do stays at the bottom of
// the scrolling part while they pass behind it, so nobody has to find the
// password by scrolling. On a screen too short for both (a short window, and
// any phone but a tall one) it scrolls with the rest, after the points, and the
// link on the door brings the popup back for whoever closed it too soon.
//
// Left to right and in English, on a page that is right to left and in Hebrew.
const COPIED_MS = 2000;

export default function AboutPrototype({ onClose }) {
  const dialogRef = useRef(null);
  const dismissRef = useRef(null);
  const passwordRef = useRef(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // Already open on a strict-mode remount; showModal would throw.
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      // A browser without modal dialogs still shows it, over the door.
      else dialog.setAttribute('open', '');
    }
    // The browser would put the keyboard on the first thing that takes it.
    // Enter should close.
    dismissRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SHOWN_PASSWORD);
      setCopied(true);
    } catch {
      // No clipboard to write to (an old browser, a refused permission): select
      // the password, so the keyboard's own copy takes it.
      const el = passwordRef.current;
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null;
      if (!el || !selection) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  };

  // Escape. The dialog is not left to close itself: closing is the door's to
  // know about, and it takes the dialog off the page.
  const cancel = (e) => {
    e.preventDefault();
    onClose?.();
  };

  const how = ABOUT.howTo;
  return (
    <dialog ref={dialogRef} className="about" dir="ltr" lang="en" aria-labelledby="about-title" onCancel={cancel}>
      {/* It takes the keyboard so that the arrow keys can scroll it. */}
      <div className="about-scroll" tabIndex={0} role="group" aria-labelledby="about-title">
        <div className="about-body">
          <p className="about-eyebrow">{ABOUT.eyebrow}</p>
          <h2 id="about-title" className="about-title">
            {ABOUT.title}
          </h2>
          <ol className="about-points">
            {ABOUT.points.map((point) => (
              <li key={point.text}>
                <p>{point.text}</p>
                {point.items && (
                  <ul>
                    {point.items.map((item) => (
                      <li key={item.lead}>
                        <strong>{item.lead}:</strong> {item.text}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </div>
        <div className="about-how-wrap">
          <section className="about-how" aria-labelledby="about-how-title">
            <h3 id="about-how-title">{how.title}</h3>
            <ul>
              <li className="about-pw-row">
                <strong>{how.passwordLabel}:</strong>
                <code ref={passwordRef} className="about-pw">
                  {SHOWN_PASSWORD}
                </code>
                <button type="button" className="btn about-copy" onClick={copy} aria-live="polite">
                  {copied ? how.copied : how.copy}
                </button>
              </li>
              {how.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <div className="about-foot">
        <span className="about-note">{ABOUT.note}</span>
        <button ref={dismissRef} type="button" className="btn btn-primary about-dismiss" onClick={() => onClose?.()}>
          {ABOUT.dismiss}
        </button>
      </div>
    </dialog>
  );
}
