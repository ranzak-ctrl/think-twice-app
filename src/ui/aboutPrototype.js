// The words of the popup that stands in front of the first door (Ran, 8.12.2026).
//
// Ran put a link to Think Twice in his portfolio, and whoever follows it has
// never heard of the product. Before the login they are told what they are
// looking at, how to get in and what to do. The messages are Ran's; the form
// follows the popup of his other prototype: a label, a title, numbered points, a
// tinted box of what to do, and a note that the interface is in Hebrew.
//
// IT CALLS THINK TWICE AN ALPHA, NOT A PROTOTYPE (Ran, 8.12.2026): "Think Twice
// is an alpha version that went up to production. It is not a prototype." So the
// label says alpha, the first point says it is live in production, and the word
// prototype is nowhere in what a visitor reads. (This file and its component
// keep the names they were given the same morning.)
//
// IT IS IN ENGLISH, and it is the only English in the product. Its readers are
// the portfolio's, and the note at its foot exists because the rest is Hebrew.
// These are words, not code: a change of wording is a change to this file alone.
//
// THE PASSWORD IS SHOWN, ON PURPOSE (Ran, 8.12.2026). It is the shared access
// password, written here in the open, served to every browser and readable in a
// public repository. So from this version on the door does not keep anyone out:
// it only tells a visitor from a crawler. That is the condition /ship-check
// (gate 8) names for reopening the question of a spending ceiling, and the
// question is Ran's.
//
// It has to be the password the server holds (APP_PASSWORD, in Vercel): shown
// wrong, the popup sends every visitor to a door that refuses them. /deploy asks
// the door with this value after every deployment. Changing the password is two
// changes, there and here.
export const SHOWN_PASSWORD = 'John2024!';

// TWO LINKS, ONE APP (Ran, 8.12.2026). The popup stands only where the address
// asks for it:
//
//   https://<the app>/         never shows it. The testers' link, as it was.
//   https://<the app>/?about   shows it at every entry. The portfolio's link.
//
// Both open the same deployment, so a change to the app is in both at once.
// Nothing is remembered between visits: the address alone decides, every time.
// `?about=0` (or false, no, off) reads as the plain link, for whoever edits an
// address by hand.
export const ABOUT_PARAM = 'about';
const SAYS_NO = ['0', 'false', 'no', 'off'];

export function aboutAsked(search) {
  try {
    const params = new URLSearchParams(search ?? '');
    if (!params.has(ABOUT_PARAM)) return false;
    return !SAYS_NO.includes(params.get(ABOUT_PARAM).trim().toLowerCase());
  } catch {
    return false;
  }
}

// The guide button's label in the interview's header (App.jsx), as the popup
// names it.
export const GUIDE_LABEL = 'מדריך';

export const ABOUT = {
  eyebrow: 'Alpha version',
  title: 'What you are looking at',
  points: [
    {
      text: 'Think Twice is an AI interviewer for adults with ADHD. This is its alpha version, live in production. It takes one event that recently stirred you up and works through it with you, from the heat of the moment to a clear decision.',
    },
    {
      // The sentence about the template stood in the third item until Ran gave
      // that item to the human-like interview (8.12.2026); it is his message from
      // the first brief, so it moved up here and was not dropped.
      text: 'It works like an interviewer, not like a script. Nothing is scripted in advance: there is only an interview template, what professionals call a semi-structured interview.',
      items: [
        { lead: 'Goals for every part', text: 'each part of the interview has defined goals.' },
        {
          lead: 'An agent for every part',
          text: 'a dedicated agent steers the conversation and assesses how fully those goals are covered.',
        },
        {
          lead: 'A human-like interview',
          text: 'the system is trained to listen, to build on the interviewee’s own words, and to ask a question that builds trust and serves a clear informational goal.',
        },
      ],
    },
    {
      // Whose model it is comes first (Ran, 8.12.2026): it was defined by the
      // partners in the venture who are therapists in the field, and is not
      // something Ran made up.
      text: 'The agents’ goals follow a clinical model defined by partners in the venture who are therapists in the ADHD field. The model is built for coping with impulsivity, which characterizes most people with ADHD.',
    },
    // The point about the Registrar and the knowledge graph stood here until
    // Ran took it out the same day: not needed in front of the door.
    {
      text: 'Where it stands:',
      items: [
        { lead: 'Clinical validation', text: 'the system is being validated by professionals who treat ADHD.' },
        {
          lead: 'UX',
          text: 'not finished. It will be completed only after the clinical flow is validated and designed in full.',
        },
      ],
    },
  ],
  howTo: {
    title: 'How to use it',
    passwordLabel: 'Password',
    copy: 'Copy',
    copied: 'Copied',
    steps: [
      'Share an event that stirred you up recently. The system does the rest.',
      // The third thing to do (Ran, 8.12.2026). The button is the one in the
      // interview's header, and its label there is in Hebrew: GUIDE_LABEL below,
      // which a test holds to the label App.jsx draws. On a phone the header
      // shows the icon alone, so the step also says where the button is.
      'To see the system behind the scenes, press the Guide button (מדריך) at the top of the screen.',
      // The fourth (Ran, 8.12.2026). It says what the end screen says, in the
      // interview's own words: when the screen closes everything said is erased
      // from the browser, and nothing of it is kept with us (EndScreen.jsx). It
      // promises nothing about anyone else: the answers pass through the model's
      // provider on their way (docs/privacy-security-research.md).
      'Feel at ease: when the session ends, everything you shared is erased. We keep none of it.',
    ],
  },
  note: 'The interface is in Hebrew.',
  dismiss: 'Got it',
  // The link on the door that brings the popup back, for whoever closed it and
  // wants the password again.
  reopen: 'About Think Twice',
};
