// The words of the popup that stands in front of the first door (Ran, 8.12.2026).
//
// Ran put the link to Think Twice in his portfolio, and whoever follows it has
// never heard of the product. Before the login they are told what they are
// looking at, how to get in and what to do. The messages are Ran's; the form
// follows the popup of his other prototype: a label, a title, numbered points, a
// tinted box of what to do, and a note that the interface is in Hebrew.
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

export const ABOUT = {
  eyebrow: 'Prototype',
  title: 'What you are looking at',
  points: [
    {
      text: 'A prototype of Think Twice: an AI interviewer for adults with ADHD. It takes one event that recently stirred you up and works through it with you, from the heat of the moment to a clear decision.',
    },
    {
      text: 'It works like an interviewer, not like a script:',
      items: [
        { lead: 'Goals for every part', text: 'each part of the interview has defined goals.' },
        {
          lead: 'An agent for every part',
          text: 'a dedicated agent steers the conversation and assesses how fully those goals are covered.',
        },
        {
          lead: 'A live interview',
          text: 'nothing is scripted in advance. There is only an interview template: what professionals call a semi-structured interview.',
        },
      ],
    },
    {
      text: 'The agents’ goals follow a clinical model built for coping with impulsivity, which characterizes most people with ADHD.',
    },
    {
      text: 'Alongside the interviewing agents, one more agent, the Registrar, documents the whole event. The system follows the story and represents it as a graph: a conversational knowledge graph.',
    },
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
    steps: ['Share an event that stirred you up recently. The system does the rest.'],
  },
  note: 'The interface is in Hebrew.',
  dismiss: 'Got it',
  // The link on the door that brings the popup back, for whoever closed it and
  // wants the password again.
  reopen: 'About this prototype',
};
