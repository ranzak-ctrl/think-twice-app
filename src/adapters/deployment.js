// Where this bundle is running — the two facts that anything behaving differently
// on the QA link reads, kept in one place so they cannot drift apart:
//
//   · PREVIEW_BUILD — the bundle was built by Vercel as a Preview deployment (the
//     QA link). Set at build time (vite.config.js, __PREVIEW_DEPLOYMENT__): a
//     boolean, never the environment's name, so a local production build and
//     Vercel's production build carry the same `false` and share a bundle name
//     (ship-check gate 6).
//   · onProductionHost() — the page's own address is the production one. Belt and
//     braces: a Preview bundle that were ever promoted without being rebuilt
//     still behaves as production there.
//
// What reads them: which interviews are offered (src/ui/interview.js — the
// parents' interview opens only on the QA link) and which model a call goes to
// (model.js, chooseModel — Ran, 22.12.2026).

export const PRODUCTION_HOSTS = ['think-twice-nine.vercel.app'];

export const onProductionHost = () =>
  typeof window !== 'undefined' && PRODUCTION_HOSTS.includes(window.location?.hostname);

export const PREVIEW_BUILD = typeof __PREVIEW_DEPLOYMENT__ !== 'undefined' && __PREVIEW_DEPLOYMENT__ === true;

// The QA link: a Preview build, anywhere but the production address.
export const onQaLink = () => PREVIEW_BUILD && !onProductionHost();
