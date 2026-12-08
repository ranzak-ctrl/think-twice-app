import React from 'react';
import ReactDOM from 'react-dom/client';
import './ui/styles.css';
import App from './ui/App.jsx';
import PasswordGate from './ui/PasswordGate.jsx';
import InterviewChoice from './ui/InterviewChoice.jsx';
import GateDemo from './ui/GateDemo.jsx';
import AboutPrototype from './ui/AboutPrototype.jsx';
import { aboutAsked } from './ui/aboutPrototype.js';
import { interviewChoiceNeeded, interview } from './ui/interview.js';
import { thinkTwiceAdult } from './packs/think-twice-adult/pack.js';

// The gate wraps the app, and the app can push it back open: a 401 from the proxy
// means the shared password is missing or wrong, and that is a locked door rather
// than a broken model. `locked` is lifted to here so a refusal mid-interview
// reopens the prompt over the conversation instead of leaving the person retrying
// a turn that will never go through.
// On the QA build an address that names no interview gets the choice of the two,
// behind the same password gate (interview.js). The choice is a link, so picking one
// is a new page load, and App is not mounted until an interview is named.
//
// Beside the first door, the entry animation (Ran, 8.12.2026). Its dialogue is
// the personal interview's, so the parents' interview (QA only) opens without it;
// the choice screen's door, which opens on the personal interview by default,
// keeps it.
//
// In front of that door, the popup that says what this prototype is (Ran,
// 8.12.2026, for the visitors his portfolio sends). It describes the personal
// interview too, so it follows the same rule. While it is up, the animation
// behind it waits.
//
// Only on the link that asks for it (`?about`; aboutPrototype.js): the plain link
// never shows it, and has no link that brings it back either. Two links to one
// deployment, so the address is the only difference between them.
const personal = interview.pack.id === thinkTwiceAdult.id;
const introduced = personal && aboutAsked(window.location.search);
const gateAside = personal ? ({ waiting }) => <GateDemo paused={waiting} /> : null;
const gateIntro = introduced ? ({ close }) => <AboutPrototype onClose={close} /> : null;

function Root() {
  const [locked, setLocked] = React.useState(false);
  const choosing = interviewChoiceNeeded(window.location.search);
  return (
    <PasswordGate locked={locked} onUnlock={() => setLocked(false)} aside={gateAside} intro={gateIntro}>
      {choosing ? <InterviewChoice search={window.location.search} /> : <App onUnauthorized={() => setLocked(true)} />}
    </PasswordGate>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
