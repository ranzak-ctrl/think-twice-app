// Every component file must compile.
//
// The suite tests the UI's pure modules and pins some of App.jsx's source as
// text, but nothing compiled App.jsx itself. So v1.14.0 passed all 1,564 tests
// and failed only in Vercel's build (16.12.2026): a JSX comment placed inside
// `{cond && ( … )}`, before the element, which is not valid JSX. The QA link
// kept serving v1.13.0. This compiles every .jsx file the way the build does.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformWithEsbuild } from 'vite';

const src = new URL('../../src/', import.meta.url);

function jsxFiles(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return jsxFiles(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`);
    }
    return entry.name.endsWith('.jsx') ? [`${prefix}${entry.name}`] : [];
  });
}

const compile = (code, name) =>
  transformWithEsbuild(code, name, { loader: 'jsx', jsx: 'automatic' });

const files = jsxFiles(src);

describe('every .jsx file under src/ compiles', () => {
  it('finds the component files', () => {
    expect(files).toContain('ui/App.jsx');
    expect(files).toContain('ui/Intake.jsx');
  });

  for (const file of files) {
    it(file, async () => {
      const path = fileURLToPath(new URL(file, src));
      await expect(compile(readFileSync(path, 'utf8'), path)).resolves.toBeTruthy();
    });
  }

  // Audit: the shape that broke v1.14.0 really fails here, so a pass above
  // means the files compile and not that the check is blind.
  it('rejects a comment inside a conditional before its element', async () => {
    const broken = [
      'export const A = ({ end }) => (',
      '  <div>',
      '    {!end && (',
      '      {/* a comment */}',
      '      <button>x</button>',
      '    )}',
      '  </div>',
      ');',
    ].join('\n');
    await expect(compile(broken, 'broken.jsx')).rejects.toThrow();
  });
});
