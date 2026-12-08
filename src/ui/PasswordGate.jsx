import { useEffect, useRef, useState } from 'react';
import { requiresPassword, getAppPassword, tidyPassword, enterWith } from '../adapters/appAuth.js';
import { APP_VERSION } from '../adapters/appVersion.js';
import { Logo } from './icons.jsx';
import { ABOUT } from './aboutPrototype.js';

// Wraps the app and asks for the shared access password.
//
// THE SERVER DECIDES WHETHER THE DOOR IS LOCKED, not a build-time flag. This used
// to hang entirely on VITE_REQUIRE_PASSWORD, and that broke a live preview in a
// way nobody could see from the outside: the variable was stored as a Vercel
// SECRET, secrets are not exposed to the build, so Vite inlined nothing, the gate
// never rendered, no password was ever stored, the client sent no
// `x-app-password`, and the proxy — which DID have APP_PASSWORD — answered 401 on
// every turn. The person saw "model error" on a door that was merely locked.
//
// So the flag now only decides whether to ask UP FRONT, which is nicer when it is
// there and harmless when it is not. The real trigger is a 401 from the proxy:
// model.js turns that into `unauthorized`, App re-opens this gate, and the next
// call carries the password. An environment that forgets the flag still works.
//
// THE DOOR ASKS BEFORE IT LETS ANYONE IN (Ran, 8.12.2026). It used to store
// whatever was typed and open, so a wrong password surfaced only on the first
// real call, after the person had written a whole answer. Now it asks the server
// (appAuth.js `enterWith` -> api/door.js) and says what came back:
//   - the server refused: the same note the mid-interview refusal shows
//   - the password cannot travel to the server at all, which in practice is one
//     typed with the keyboard on Hebrew: refused here, with that reason
//   - no answer: a network note, and what was typed stays in the field, so one
//     more press asks again
// Where the door cannot be asked (no such function in this environment), it opens
// as it always did, and the 401 above remains the real trigger.
//
// `aside` is drawn beside the form on the first door only (Ran, 8.12.2026: the
// entry animation, GateDemo.jsx). Never over a live interview: that door is a
// re-prompt, not an entrance.
//
// `intro` stands IN FRONT of the first door (Ran, 8.12.2026: the popup that says
// what this prototype is, AboutPrototype.jsx). It is there when the door first
// appears and goes when it is dismissed; a small link under the door brings it
// back, because it is where the password is written. Like the aside, never over
// a live interview. While it is up the aside is told to wait (`waiting`), so
// the animation behind it does not play out unseen.
//
// Both are an element, or a function of the door's state that returns one:
// `aside({ waiting })`, `intro({ close })`.
const NOTES = {
  refused: 'הסיסמה לא התקבלה. נסה שוב.',
  unsendable: 'הסיסמה לא התקבלה. בדוק שהמקלדת באנגלית ונסה שוב.',
  unreachable: 'בעיית תקשורת. בדוק את החיבור לאינטרנט ונסה שוב.',
};

export default function PasswordGate({ children, locked, onUnlock, aside = null, intro = null }) {
  const [unlocked, setUnlocked] = useState(!requiresPassword() || !!getAppPassword());
  const [pw, setPw] = useState('');
  // What the door last said about a password typed here: one of NOTES, or null.
  const [note, setNote] = useState(null);
  // The server is being asked.
  const [checking, setChecking] = useState(false);
  const inputRef = useRef(null);
  // The introduction is up until it is dismissed, and again when it is asked for.
  const [introOpen, setIntroOpen] = useState(true);
  // Only the first door has one: `unlocked` here means a door reopened over a
  // session that was already through.
  const introShown = !unlocked && !!intro && introOpen;

  // The password field is the next thing they need once the introduction goes.
  // (While it is up the browser keeps the keyboard inside it.)
  const introWasShown = useRef(introShown);
  useEffect(() => {
    if (introWasShown.current && !introShown) inputRef.current?.focus();
    introWasShown.current = introShown;
  }, [introShown]);

  // `locked` is the server having just refused; it reopens the gate over a
  // session that thought it was already through.
  if (unlocked && !locked) return children;

  const submit = async (e) => {
    e.preventDefault();
    if (checking || !tidyPassword(pw)) return;
    setChecking(true);
    let outcome;
    try {
      outcome = await enterWith(pw);
    } finally {
      setChecking(false);
    }
    if (outcome === 'entered') {
      setPw('');
      setNote(null);
      setUnlocked(true);
      onUnlock?.();
      return;
    }
    if (outcome === 'empty') return;
    // No answer is not a refusal: what was typed stays, and one more press asks
    // again. A refused password is cleared, to be typed anew.
    if (outcome !== 'unreachable') setPw('');
    setNote(outcome);
    // The field is the next thing they need, wherever the click landed.
    inputRef.current?.focus();
  };

  // The server's refusal of a real call (`locked`) reads the same as its refusal
  // at the door.
  const shown = note ?? (locked ? 'refused' : null);

  const draw = (part, door) => (typeof part === 'function' ? part(door) : part);
  const besideForm = unlocked ? null : draw(aside, { waiting: introShown });
  const form = (
    <form onSubmit={submit} aria-busy={checking}>
      {/* The gate is the first thing anyone sees, so it carries the whole
          lockup in the board's own stacked composition rather than a heading
          that happens to say the product's name. The h1 is only a wrapper —
          the mark and the wordmark are .brand, the same component the header
          renders, so the two screens cannot drift apart. */}
      <h1>
        <span className="brand is-stacked">
          <Logo stacked />
        </span>
      </h1>
      <input
        ref={inputRef}
        type="password"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        readOnly={checking}
        autoFocus
        placeholder="סיסמה"
        aria-label="סיסמת גישה"
      />
      {shown && (
        <p className="gate-note" role="alert">
          {NOTES[shown]}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={checking}>
        {checking ? 'בודק…' : 'כניסה'}
      </button>
      {/* Ran, 24.10.2026: a number on every QA build, so whoever opens the link
          can say which one is live, and a rollback has a name to go back to.
          Outside a Vite build the version is unknown and the line is omitted. */}
      {APP_VERSION !== 'unknown' && <p className="gate-version">גרסה {APP_VERSION}</p>}
    </form>
  );

  // With an aside, the form and it are one pair, centred together, the aside as
  // tall as the form (styles.css, .gate-pair). The aside comes after the form in
  // the markup, so in a right-to-left row it sits to the form's left, and the
  // keyboard reaches the password first.
  const gate = (
    <div className={`gate${unlocked ? ' is-over' : ''}${besideForm ? ' has-aside' : ''}`} dir="rtl">
      {besideForm ? (
        <div className="gate-pair">
          {form}
          {besideForm}
        </div>
      ) : (
        form
      )}
      {!unlocked && intro && !introOpen && (
        <button type="button" className="gate-about" dir="ltr" lang="en" onClick={() => setIntroOpen(true)}>
          {ABOUT.reopen}
        </button>
      )}
    </div>
  );

  // Refused mid-interview: the gate covers the app, it does not replace it. The
  // interview lives only in this tab's memory (principle 8), so unmounting the
  // app here would erase it — on a door that only needed the password again.
  if (unlocked) {
    return (
      <>
        {children}
        {gate}
      </>
    );
  }
  return (
    <>
      {gate}
      {introShown && draw(intro, { close: () => setIntroOpen(false) })}
    </>
  );
}
