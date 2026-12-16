// The browsers the app must run on.
//
// router-guard, 9.10.2026: a regex lookbehind (`(?<=…)`, `(?<!…)`) is a syntax
// error in Safari before 16.4 — every iPhone stuck on iOS 15 and earlier. Vite's
// default target includes safari14 and does not rewrite it, and the first one
// arrived in code that runs while the app loads: on those phones the interview
// would never have started, and no test would have said so. This keeps it out of
// everything that ships to the browser.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

const ROOT = resolve(__dirname, '../..');

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(js|jsx)$/.test(name) ? [p] : [];
  });
}

// Code without its comments — a comment explaining why a lookbehind left is fine.
const code = (file) =>
  readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');

describe('no regex lookbehind in anything the browser runs', () => {
  for (const file of walk(join(ROOT, 'src'))) {
    it(relative(ROOT, file), () => {
      expect(code(file)).not.toMatch(/\(\?<[=!]/);
    });
  }
});

// router-guard, 16.12.2026: the first `.at(-1)` in shipped code would have thrown on
// every iPhone before iOS 15.4, on the one turn that used it — a continued answer —
// with no reply and no "נסה שוב". These have the same floor (Safari 15.4, Chrome
// 92–98, Firefox 90–104), above Vite's default target, and nothing polyfills them.
describe('no method newer than the browsers the app supports', () => {
  // And regex Unicode properties added after ES2018's first set: one unknown to the
  // browser is a SyntaxError when the module parses, and the app never loads.
  const NEWER = [/\.at\(/, /\.findLast(Index)?\(/, /Object\.hasOwn\(/, /\.to(Sorted|Reversed|Spliced)\(/, /structuredClone\(/, /\\p\{(Extended_Pictographic|RGI_|Basic_Emoji)/];
  for (const file of walk(join(ROOT, 'src'))) {
    it(relative(ROOT, file), () => {
      for (const re of NEWER) expect(code(file)).not.toMatch(re);
    });
  }
});

// ship-check gate 6, 16.12.2026: a bare `import.meta.env` (or `import.meta.env?.`)
// makes Vite inline the whole build environment — on Vercel that is the
// deployment id, the commit and its message — so no two builds share a bundle
// name, and the fingerprint that proves production's configuration can never
// match. Every key is read by name.
describe('the build environment is read one key at a time', () => {
  for (const file of walk(join(ROOT, 'src'))) {
    it(relative(ROOT, file), () => {
      expect(code(file)).not.toMatch(/import\.meta\.env(?!\.[A-Z_])/);
    });
  }
});
