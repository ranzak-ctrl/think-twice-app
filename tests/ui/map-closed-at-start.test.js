// The drawing beside the chat is closed when the app comes up (Ran, 8.12.2026:
// "the system should come up with the drawing beside the chat closed; it looks
// bad and does not represent the story correctly"). The button in the header
// opens it for the visit, and nothing is remembered, so the next load starts
// closed again whatever was clicked before.
//
// Since the intake (Ran, 16.12.2026: "בסוף ה intake הממשק של השיחה עובר ימינה
// והמסך המרכזי מתפנה לטובת הייצוג הויזואלי של הסיפור") the end of the intake
// opens it too, with the intake's answers already on it. It is still closed when
// the app comes up, and never drawn over an intake question.
//
// App.jsx cannot be mounted here (it composes the whole interview), so these
// hold the rule in its source. The behaviour in a browser — no drawing after the
// first answer, the button opening it, a reload closing it — was checked in
// Chromium against a mock build.

import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

const at = (path) => new URL(`../../${path}`, import.meta.url);
const app = readFileSync(at('src/ui/App.jsx'), 'utf8');

describe('the drawing beside the chat', () => {
  it('is closed when the app comes up', () => {
    expect(app).toMatch(/const MAP_OPEN_AT_START = false;/);
    expect(app).toMatch(/const \[mapOpen, setMapOpen\] = useState\(MAP_OPEN_AT_START\);/);
  });

  it('is drawn only while it is open, and the one button opens and closes it', () => {
    // (`stale` is a tester's note on the drawing in guide mode; it opens nothing.)
    expect(app).toContain('{mapOpen && !intakeQuestion && <StoryMap map={map} stale={guideOpen ? (lastRegistrar?.behind ?? 0) : 0} />}');
    expect(app.match(/<StoryMap\b/g)).toHaveLength(1);
    expect(app).toMatch(/onClick=\{\(\) => setMapOpen\(\(open\) => !open\)\}/);
    // Two things open it and nothing else: the button, and the end of the intake.
    expect(app.match(/setMapOpen\(/g)).toHaveLength(2);
    expect(app).toMatch(/if \(out\.nextState\.intake\?\.done\) \{[\s\S]{0,160}setMapOpen\(true\);/);
    // The button still says what a press will do.
    expect(app).toContain("title={mapOpen ? 'הסתר את האיור' : 'הצג את האיור'}");
  });

  it('remembers nothing between visits, so every load starts closed', () => {
    expect(app).not.toMatch(/getPref|setPref|uiPrefs/);
    expect(app).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    // The module that remembered the choice per browser is gone with its one use.
    expect(existsSync(at('src/adapters/uiPrefs.js'))).toBe(false);
  });
});
