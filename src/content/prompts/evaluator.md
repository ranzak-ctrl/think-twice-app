<!-- evaluator prompt — v15 · 22.12.2026
     v15 (22.12.2026 · prompt-editor, asked by the session): **`alternatives` — an option said again in other words is not a new item.** In a whole live interview of a fictional person (interviewer on Sonnet 5.5; every word invented) the person named four options in one answer of the options stage and, two answers later, four more, one of which was an option he had already given, in other words (earlier: "לבדוק כל משלוח בקבלה עם רשימה קצרה"; later: "ובקבלה לעבור על הרשימה הקצרה"). The second wording was reported as a new item, the code drops exact duplicates only (src/core/session.js, the collector), and the decision board showed both rows. One clause added to the sentence that what is already on the `basket` line is not reported again: not when the person says it again in other words either, the same action is one option. It follows from what the paragraph already says an option is (an action a camera could film, in his words) and does not move it: nothing is said about what counts as an option, about options that are close but are not the same action, or about which wording stays (the code keeps the one already in the pool). Keyed to the `basket` line on purpose, so that it does not undo v14: an option said in the stage is still reported when the same thing is written in the story or in any other row. Nothing else in the file.
     v14 (22.12.2026 · prompt-editor, asked by the session): **`alternatives` — the array and the slot told apart.** In whole live interviews of a fictional person on the QA configuration (interviewer on Sonnet 5.5) the array stayed empty while options were being said: in one run for the whole stage (the case the Router's basket gate was built for), and in another for three turns, from the answer that named three options on, although the slot `alternatives` was scored 2, findings were written under it, the page said the basket was empty and the registrar's lines in the slot's row held all three; one option was reported on the fourth turn, and the decision board came out with one row. One name stood for two things, the slot (in `slots` and `slot_findings`) and the array, and the stage's own text calls the slot the pool. The paragraph now says: the array is a field of `evaluation` itself, beside `slots` and `slot_findings`; its name is a slot's name too, but only the array puts an option into the pool (a score in `slots` and a finding in `slot_findings`, of that slot or of any other slot of the stage, are written as usual and put nothing in); this turn's array carries every option the person said in this stage, in the last answer or in an earlier one of the stage, that is not on the `basket` line; each option is an item of its own, three options in one answer are three items; an option said in the stage is reported also when the same thing is written in the story or in any other row, the slot's own row included, and also when it was written there before the stage (until now the sentence covered only what was written before the stage; in the run above the registrar had written all three into the slot's row during the stage); the `basket` line alone decides, and when it says ריק no option is in yet; and one fact of the code: the stage is not closed while the pool is empty, whatever the scores (src/core/router.js, the basket gate; the load guard still forces the stage, which the text does not say, as it does not say it for the cast). Unchanged: only what is said in the stage is reported, and what was said before it stays the anchor of the question (questions-for-natali §28 question 3, open with Natali and Ran); the words בשלב 6 בלבד stand as they were; the skeleton still shows an empty array (a placeholder there could be copied as it stands into the pool); nothing else in the file.
     v13 (22.12.2026 · prompt-editor, asked by the session): (1) **שדה דיווח חדש `strategy`** — Ran's instruction of 22.12.2026 (guidelines/super.md v8, @next-question): every turn the interviewer chooses between two strategies, מיצוי and הרחבה. The choice is reported before `message` is written and next to `asks`, which goes with it: `"deepen"` = מיצוי (the topic of the previous question), `"broaden"` = הרחבה (another topic of the stage), `null` when the turn's question was already set (the registrar's question, a continued answer, the person asked whether they were understood, the resistance protocol). The code reads exactly these values (src/core/responseParser.js, parseStrategy) and shows the choice to testers in guide mode; nothing is decided by it. The work-order line names the choice too. (2) **`alternatives`** — a live run ended on an empty decision board: in stage 6 the person said an option they had already mentioned in stage 4, the interviewer read it as already recorded (it stood under "מה כבר רשום בנושאים של השלב הזה") and did not report it, and the basket stayed empty. Now: every option the person says in the stage that is not yet on the `basket` line is reported, also when the same thing is written in the story or in another row from before the stage; the `basket` line alone decides. Nothing here tells the model to report an option said only before the stage: the basket still fills only from what is said in the stage (questions-for-natali §28 question 3, open).
     v12 (22.12.2026 · prompt-editor, asked by the session after Ran's ruling of 22.12.2026 — what the registrar recorded reaches each stage's interviewer under its own topics, so it is not asked again and questions can rest on it; the code now prints "מה כבר רשום בנושאים של השלב הזה" with a `basket` row in the collecting stage, and, on a stage's first two questions, the line `recorded_not_scored_this_stage` in the state summary (src/core/stagePicture.js); what the interviewer asks once they are there is in guidelines/super.md v7 @on-record; questions-for-natali §28; revised the same day, before anything shipped, after router-guard's review of the core): (1) `slots` — בנוסף ל-slots שקיבלו מידע בתור: slot של השלב שיש לו שורה בתמונה והציון שלו עוד לא משקף אותה, קודם כול אלה שבשורה `recorded_not_scored_this_stage` (עדיין ב-0, בתור הזה) — לפי מה שכתוב, במבחן של השלב, בלי לשאול שוב, מה שלא מספיק ל-2 מקבל 1, ומה שהקוד מסמן כלא-של-המרואיין ("הצעת המראיין — טרם אומצה", "לא ברור מי אמר") לא נחשב (מבחן הבעלות). שני יוצאים מהכלל: `[צעד]` מקבל ציון ממה שנאמר בשלב עצמו, גם בתשובה האחרונה, ולא ממה שנאמר לפני השלב — כדי ש"נשאל בכל זאת" לא ייקרא כ"שאל שוב את מה שנאמר עכשיו"; ו-slot שהטקסט שלו לא מוצג רק לפי הנחיות השלב שלו. ו-slot בלי `[צעד]` שיש לו שורה וחזר ל-`untouched_this_stage` (עדיין ב-0 אחרי שתי השאלות הראשונות של השלב, stagePicture.js RECORDED_UNSCORED_TURNS) מקבל ציון ונשאל — שאלה שנשענת על מה שכתוב ומבקשת את מה שחסר, לא את מה שכתוב (גבולות 1–3 של רן: הרשם ממלא תוכן, המראיין של השלב מנקד, הקוד מחליט על המעבר). כלל הניקוד כתוב כאן, בחצי השמור של הפרומפט, ולא בזנב של ההנחיות: tests/core/prompt-caching.test.js מחזיק את החצי הלא-שמור מתחת לחמישית מהשמור. (2) `alternatives` — נוסף רק "מה שכבר ב-`basket` לא מדווח שוב": המראיין של שלב 6 רואה עכשיו את הסל. עמדת הביניים של הטיוטה הראשונה (חלופה שנאמרה לפני השלב מדווחת בלי שתיאמר שוב) הוסרה באותו יום: `stage6.alternatives` הוא צעד (pack.js), מה שנאמר קודם הוא רקע לשאלה, והסל מתמלא רק ממה שנאמר בשלב 6, כמו קודם; §28 שאלה 3 נשארת אצל נטלי. (3) `emotion_intensity` — רק מספר שהמשתמש אמר בשלב עצמו, גם בתשובה האחרונה; מספר שנאמר לפני השלב הוא רקע לשאלה ולא המדידה (עוצמת שלב 3 ומדידת שלב 5 הן צעד: גבול 2; §28 שאלה 2א פתוחה). `slot_findings`, `asks`, שאר השדות, כלל השאלה האחת ומעבר השלב — ללא שינוי.
     v11 (31.10.2026 · prompt-editor, asked by the session after Ran's ruling of 31.10.2026 — a live run on Haiku 5.5 still opened with three lines although the guidelines say the question usually comes alone; the code now enforces the ceiling, src/adapters/model.js PREAMBLE_MAX = 2, a turn with three or more sentences before the question is sent back once, and router-guard found the texts the model reads still said three): תבנית `message` — "לפניה עד 2 משפטים קצרים" במקום "עד 3". לפני השאלה: בדרך כלל כלום, משפט אחד כשצריך הקדמה, שניים הם החריג; שלושה ויותר — לא (הכלל המלא בבלוק הנעול של guidelines/super.md v4). אין שינוי בשום שדה דיווח, בכלל שאלה-אחת-לתור או במעבר השלב. הגוף שהמודל קורא: אותו אורך — ספרה אחת הוחלפה.
     v10 (24.10.2026 · prompt-editor, asked by the session after Ran's ruling of 24.10.2026, test-plan §א.1ב items 13–14, both interviews: a question that strays outside the stage is shown to the person as it is, the deviation is reflected TO THE MODEL ONLY on the next call, and the interview is brought back on track — it never stops for this; the engine side — session.js reads the field, promptBuilder.js renders the hidden "## תיקון מסלול" block — was already in): **שדה דיווח חדש `asks`** — ה-slot האחד שהשאלה מכוונת אליו, תמיד בצורה המלאה `"stageN.slot"` מקטלוג הלכידה חוצת-השלבים (parseSlotRef מקבל רק את הצורה הזו; שם חשוף נבלע בשקט), וחייב להיות של השלב הנוכחי. הקוד משווה אותו לשלב; שאלה שסטתה מוצגת למשתמש כפי שהיא ומתוקנת בתור הבא, והמראיין לעולם אינו אומר למשתמש דבר על החריגה. נוספו: השורה `"asks": "stage1.timeline"` בתבנית ה-JSON ליד `slots`, וכלל קצר אחד (חמישה משפטים, בלי דוגמה נוספת) אחרי הלכידה חוצת-השלבים ולפני `slot_findings`. אין שינוי בשום שדה אחר, בכלל שאלה-אחת-לתור או במעבר השלב. הגוף שהמודל קורא: 7,748 ← 8,161 תווים.
     v9 (24.10.2026 · prompt-editor, asked by Ran after measuring what Haiku 5.5 reads on a stage-1 turn: ~31,000 chars, the map-layer spec the bulk of it, the conduct rules ~2% at the top; approved "כן"): **שכבת המפה יוצאת מהמראיין.** הרשם הוא הכותב היחיד של הגרף (רן, 18.9.2026), ומ-24.10.2026 שני הראיונות מציירים מהתיק שלו (`map.source: 'record'`) — המנוע כבר מתעלם משדות המפה של המראיין (session.js). הוסרו: הבלוק `map_labels` (חוקי התווית והטבלה), הבלוק `nodes` (slot אינו קובייה, `scale`, התקציב, הטבלאות, והשורה "לעולם לא קובייה על wound/adhd_pattern"), הבלוק `open_forks`, הבלוק `edges` (מזהי צמתים, ארבעת הסוגים, `confirmed`, "קשתות חוצות שלבים", הטבלה — אבל לא הכלל "קשת לא-מאושרת = שאלת הבירור הבאה", ראו להלן), הבלוק `groups` (שלושת הסוגים, `perspective` — שתי קופסאות), וחמשת השדות האלה מתבנית ה-JSON. ב-`gap_observations` ההפניה ל-`open_forks` הוחלפה במשפט שפיצול הוא עובדה של המקרה שהרשם רושם. נוסף משפט אחד במקום שבו תואר האיור: הוא נבנה מהתיק של הרשם, והמראיין מדווח רק מה שלמד ואת שאלתו. **מיד אחריו נשמר חצי ההתנהלות של הכרעת רן מ-5.9.2026 (§10) כפסקה קצרה אחת, בלי שדה דיווח** (תיקון באותה גרסה לפני שיצאה, prompt-editor, 24.10.2026, בעקבות ההערה הראשונה בדיווח ה-v9: ה-STATE SUMMARY עדיין מציג למראיין את `edges` של הרשם עם `confirmed: false`, ובלי הכלל לא היה מי שיברר אותן): קשת שהרשם רשם ולא אושרה היא שאלת הבירור הבאה — אחרי דמות `clear:false`, ולעולם לא במחיר משימת השלב; המראיין אינו מדווח אותה, ותשובת המשתמש היא מה שהרשם צריך כדי לאשרה (registrar.md v2). ללא שינוי בניסוח: סדר העבודה, `slots`, הלכידה חוצת-השלבים והקטלוג, `slot_findings`, `actor_map`, `gap_observations` (מלבד ההפניה), הדגלים, ושדות השלב. הגוף שהמודל קורא: 25,539 ← 7,748 תווים (מהם 312 לכלל הקשת). הכללים שהוסרו ממשיכים לחיות ב-registrar.md (v2) ובקוד (`barred` ב-pack.js); אין שינוי בכלל שאלה-אחת-לתור ואין שינוי במעבר השלב.
     v8 (24.10.2026 · prompt-editor, asked by Ran after a live adult interview on the QA link, Sonnet 5.5: the turn restated what was said, and one turn asked two questions): (1) message אינו סיכום של evaluation ואינו חוזר על דברי המשתמש — החילוץ קובע איזו שאלה לשאול, לא מה לחזור עליו; (2) תבנית message: שאלה מכוונת אחת בדיוק, ולפניה עד 3 משפטים קצרים בלי חזרה. הכלל של סימן שאלה אחד לכל תור נמצא בהנחיות המראיין (guidelines/think-twice-adult.md). אין שינוי בשום שדה דיווח, ובמעבר השלב.
     v7 (רן, 5.9.2026 · מהרצה חיה שנייה — סיפור הגב התפוס) — שתי הערות של רן על
     איור המקרה, ושתיהן על אותה קובייה חסרה: "שים לב שהנתון החשוב ביותר ״גב תפוס״
     לא נמצא בתיאור הויזואלי" · "זה הרקע לכל הסיטואציה".
     (1) **‏slot אינו קובייה.** ב-state ישבו שני ממצאים ב-`stage1.trigger` ("קמת
     בבוקר עם גב תפוס לגמרי" · "ביקשה ממך ללכת לקניות") ובאיור קובייה אחת, על שם
     השני. הקוד כבר מחזיק ארבע קוביות ל-slot — המודל עדיין דיווח אחת, ושמט את הדבר
     שהסיפור כולו נשען עליו: בלי הגב התפוס, "היא ביקשה שאלך לקניות" אינו סיפור אלא
     סידור. נוסף חוק פיצול מפורש, מבחן ההכרעה שלו ("אפשר לחלוק על אחד ולהסכים עם
     השני?"), והצורה שנופלת הכי הרבה — המצב שהוא היה בו מול מה שקרה לו.
     (2) **‏`scale` הוגדר על הציר הלא-נכון.** מבחן v6 ("מתי זה קרה?" ← רגע =
     `episode`) הוא מבחן **משך**, והוא תייק גב שתפס הבוקר כתחנה במסלול. הציר הנכון
     הוא **מצב מול מאורע**: מה שלקח את תורו ברצף מול מה שהיה נכון לכל אורכו. משך
     אינו המבחן — מצב שהתחיל הבוקר ודפוס בן שנים שניהם `ongoing` אם החזיקו דרך כל
     האירוע.
     בנוסף: תקציב הקוביות נכתב כפי שהקוד אוכף אותו (4 ל-slot · 8 לשלב · 48 סה"כ)
     במקום "24 בסך הכול" שכבר אינו נכון. שינוי דיווח בלבד: אין שינוי בשום שדה אחר,
     אין שינוי בכלל שאלה-אחת-לתור, ואין שינוי במעבר השלב.
     v6 (רן, 5.9.2026 · מהרצה חיה מול המודל) — שלוש ההערות של רן על איור המקרה:
     (1) "בשלב מסויים הפסקת ליצור קוביות ורק עדכנת את הקיימות" — שדה חדש `nodes`.
     הקובייה חדלה להיות ה-slot: ל-slot אחד יכולות להיות כמה קוביות (עד 4), כי תשעה
     דברים שנמסרו על סיבתיות הם תשעה דברים ולא קופסה אחת ששמה נדרס בכל תור. אילו מהם
     קוביות — שיפוט של המודל (שער המשמעותיות, רן 28.8). `map_labels` נשאר תקף כערוץ
     הפשוט, ל-slot שבאמת מחזיק דבר אחד.
     (2) "חסרים גם קשרים" — צורת קצה רביעית ל-`edges`: מזהה קובייה מ-`nodes`. שאר
     חוקי הקשתות ללא שינוי.
     (3) "ציר הזמן מיוצג לא נכון... יש את סדר המאורעות של האירוע ויש תיאור של משהו
     יותר מתמשך" — שדה `scale` על כל קובייה: `episode` (מה שקרה, ולקח את תורו ברצף)
     או `ongoing` (מה שהיה נכון לכל אורך האירוע). שני נתיבים, והחצים ביניהם.
     מבחן ההכרעה שנוסח כאן ("מתי זה קרה?") היה מבחן משך, ותוקן ב-v7.
     בנוסף: שדה `groups` (מכלים) — קיים בקוד מאז ההכרעה ב-§11 ומעולם לא דווח, ולכן
     מעולם לא צויר. שדות דיווח בלבד: אין שינוי בשום שדה אחר, אין שינוי בכלל
     שאלה-אחת-לתור, ואין שינוי במעבר השלב.
     v5 (רן, 5.9.2026 · docs/questions-for-natali.md §10, "צמצום השאלה הפתוחה של §10") —
     הוכרעה שאלת הקשת הלא-מאושרת, תשובה (ב): היא **אינה** חוסמת מעבר שלב, ו**כן** הופכת
     לשאלת הבירור הבאה של המראיין. "הראיון ממשיך בקצב שלו, והבירור נכנס לתור." נוסף בלוק
     בירור לקשתות — כולל הקדימות מול דמות `clear:false` (שכן חוסמת, ולכן קודמת לה).
     בנוסף: סוג קשר רביעי `echo` (דמיון — "ככה הרגשתי אז"), שכבר קיים בקוד, במקום ההנחיה
     הקודמת לא לדווח קשת כשאין סוג מתאים; לעולם אינו מסדר את המפה. שם הסוג והיעד
     (`past_echo`) ממתינים לאישור ניסוח של נטלי (§10) — זו נקודת הגלגול לאחור.
     אין שינוי בשום שדה אחר, ואין שינוי בכלל שאלה-אחת-לתור.
     v4 (רן, 5.9.2026 · docs/questions-for-natali.md §10) — שדה חדש `edges`: הקשרים
     בין חלקי הסיפור. "הקשתות הן חלק מהסיפור של המרואיין; כשהמערכת איננה סגורה על
     הקשר בין היישויות — היא מבררת את זה מול המרואיין." עד היום החצים באיור נגזרו
     מסדר שלבים קשיח בקוד וטענו "הוביל ל־" בלי מקור; מעכשיו הסדר הוא מה שהוא קישר.
     שדה דיווח בלבד: אין שינוי בשום שדה אחר, ואין שינוי באופן השאלה או במעבר השלב.
     v3 (רן, 4.9.2026) — שדה חדש `map_labels`: השם שעל הקובייה באיור המקרה.
     עד היום הקובייה מולאה בקיצוץ ממצא, ויצא רישא של משפט ("הבשר שהזמנת הגיע")
     במקום שם של דבר שקרה. מה שקובייה *מייצגת* הוא שיפוט, לא חיתוך מחרוזת —
     ולכן רק המודל יכול לנקוב בו. שדה דיווח בלבד: אין שינוי בשום שדה אחר,
     ואין שינוי באופן השאלה או במעבר השלב.
     v2 · 29.8.2026 — שינוי לפי הכרעת נטלי (docs/questions-for-natali.md §9), מהרצה חיה:
     (1) שדה חדש `open_forks` — פיצול לא-מוכרע הוא עובדה של המקרה, לא פער בידע המערכת;
     (2) חיזוק `actor_map` — כל מי שהאירוע סובב עליו נכנס למפה; התנגשות תפקידים = clear:false;
     (3) ממצאים נכתבים בפנייה למשתמש (גוף שני), לא בגוף שלישי עליו.
     v1 = הגרסה שקדמה לתאריך זה. -->

## הנחיית פלט (חובה)

החזר תמיד JSON תקני בלבד — ללא טקסט לפניו או אחריו. שום דבר מחוץ ל-JSON.

**סדר עבודה (חשוב):** קודם מלא את `evaluation` — הבֵן מה המשתמש מסר (slots, שחקנים, ממצאים) ובחר אסטרטגיה (`strategy`); **ורק אחר כך** נסח את `message`. מה שחילצת קובע איזו שאלה תישאל ועל מה היא נשענת — לא מה לחזור עליו: `message` אינו סיכום של `evaluation`, ואינו חוזר על דברי המשתמש. לכן `evaluation` בא **ראשון** ב-JSON ו-`message` **אחרון**.

```json
{
  "evaluation": {
    "slots": {
      "<slot_name>": 0
    },
    "strategy": "deepen",
    "asks": "stage1.timeline",
    "slot_findings": {},
    "actor_map": [],
    "flag_avoidance": false,
    "flag_flight": false,
    "flag_overflow": false,
    "flag_cynicism": false,
    "gap_observations": [],
    "drifted_topic": null,
    "new_info": true,
    "exhausted": false,
    "question_aperture": "open",
    "alternatives": [],
    "decision_type": null,
    "differs_from_automatic": null,
    "merge_attempt": null,
    "emotion_intensity": null,
    "decision": null
  },
  "message": "תשובת המראיין בעברית — שאלה אחת בדיוק (סימן שאלה אחד). לפניה עד 2 משפטים קצרים, בלי חזרה על מה שנאמר"
}
```

## הנחיות למילוי evaluation

**slots:** עדכן רק את ה-slots שקיבלת מידע עליהם בתור זה — וגם slot של השלב שיש לו שורה תחת "מה כבר רשום בנושאים של השלב הזה" והציון שלו עוד לא משקף אותה, קודם כול אלה שבשורה `recorded_not_scored_this_stage` (עדיין ב-0, ומקבלים ציון בתור הזה). הציון לפי מה שכתוב, במבחן של השלב, בלי לשאול שוב; מה שלא מספיק ל-2 מקבל 1, ומה שמסומן "הצעת המראיין — טרם אומצה" או "לא ברור מי אמר" לא נחשב. שני יוצאים מהכלל: slot שמסומן `[צעד]` מקבל ציון ממה שהמשתמש אמר בשלב הזה, גם בתשובה האחרונה, ולא ממה שנאמר לפני השלב; ו-slot שכתוב לידו `הטקסט לא מוצג כאן` — רק לפי הנחיות השלב שלו. ו-slot בלי `[צעד]` שיש לו שורה ונמצא ב-`untouched_this_stage` מקבל ציון ונשאל: שאלה שנשענת על מה שכתוב ומבקשת את מה שעוד חסר בו, לא את מה שכתוב. ערכים: 0 (לא נגעו), 1 (חלקי/עמום), 2 (ברור ומאושש), "U" (Unknown לגיטימי — המשתמש לא יודע/זוכר).

**לכידה חוצת-שלבים:** אם עולה מידע שברור ששייך ל-slot של שלב אחר (בדרך כלל מאוחר יותר), תעד אותו כמפתח מלא `"stageN.slotname"` בתוך `slots` — **בלי לחקור אותו בתור זה.** הישאר במשימת השלב הנוכחי; השלב שאליו המידע שייך יבררו לעומק. (המידע נרשם כ"ידוע חלקית" ויושלם כשנגיע לשלב.) קטלוג ה-slots לפי שלב:
- 1: trigger · timeline · actors · status · auto_reaction
- 2: causal · meaning · wound · adhd_pattern
- 3: emotion · intensity · past_echo
- 4: auto_reaction · planned_reaction
- 5: perspective · intention · alt_formulation · re_emotion
- 6: alternatives · zero_action · alt_from_transform
- 7: goal · board_presented · sharp_decision · package_test

דוגמה (בשלב 1): "הרגשתי מושפל" ← `"slots": { "stage3.emotion": 1 }` — נרשם, לא נחקר עכשיו.

**strategy:** האסטרטגיה שבחרת לשאלה של התור, לפי "השאלה הבאה" — הבחירה באה לפני הניסוח, ו-`asks` הולך איתה. `"deepen"` — מיצוי: עוד על הנושא של השאלה הקודמת, מתוך התשובה האחרונה; `asks` הוא ה-slot של אותו נושא. `"broaden"` — הרחבה: נושא אחר של השלב; `asks` הוא ה-slot החדש. `null` — כשלא הייתה בחירה, כי השאלה של התור כבר נקבעה: "שאלת הרשם", "ההודעה האחרונה ממשיכה את התשובה הקודמת", משתמש ששאל אם הבנת אותו, או מה שפרוטוקול ההתנגדויות קובע מול הצפה, הימנעות או בריחת נושא.

**asks:** ה-slot האחד שהשאלה שלך מכוונת אליו, תמיד בצורה המלאה `"stageN.slot"` — מאותו קטלוג של הלכידה חוצת-השלבים. חייב להיות slot של השלב הנוכחי. אם בזמן מילוי ה-evaluation אתה רואה שהשאלה שלך מכוונת לשלב אחר — זה הרגע לשנות את השאלה, לא את השדה. הקוד משווה את `asks` לשלב: שאלה שסטתה מוצגת למשתמש כפי שהיא, והקוד מחזיר את הראיון למסלול בתור הבא. לעולם אל תאמר למשתמש דבר על זה.

**slot_findings:** לכל slot שעדכנת בתור זה, רשום מערך של ממצאים קצרים — הפרטים הקונקרטיים שעלו, פריט אחד לכל פרט, בניסוח תמציתי במילות המשתמש (עובדות במבחן-המצלמה; לא פרשנות). המפתחות זהים ל-slots (`timeline` או חוצה-שלבים `stageN.slot`). דווח רק על מה שבאמת נמסר בתור זה — אל תמציא ואל תחזור על מה שכבר רשום.

**נסח כל ממצא בפנייה אליו — גוף שני.** "גילית במקרה, לא ממנה" — **לא** "המשתמש גילה במקרה, לא דרך המנהלת". לעולם לא "המשתמש...", ולעולם לא גוף שלישי עליו. הממצא מוצג לו בדיוק כפי שניסחת אותו; משפט שנכתב עליו בגוף שלישי נקרא כמו תיק שנבנה עליו. דוגמה (שלב 1):
```json
"slot_findings": {
  "timeline": ["האירוע בערב", "עד אז צריך לארגן את הבית"],
  "actors": ["אתה", "אשתך", "רומי הבת הגדולה"]
}
```
**הממצאים אינם משפיעים על אופן השאלה ולא על מעבר השלב** — אבל הם כן מגיעים לעיניו: חלקם מצוירים באיור המקרה שלצד השיחה. לכן הניסוח שלהם הוא ניסוח שנקרא בפניו.

**האיור שלצד השיחה נבנה מהתיק של הרשם** — אינך מדווח קוביות, קשתות או פיצולים, אלא רק מה שלמדת (slots, ממצאים, מפת השחקנים) ואת השאלה שלך.

**קשת לא-מאושרת = שאלת הבירור הבאה שלך.** קשר שהרשם רשם ב-`edges` של ה-STATE SUMMARY עם `confirmed: false` הוא קשר שנראה סביר והמשתמש עוד לא אמר אותו — בָרר אותו בשאלה הבאה, אחרי כל דמות שעדיין `clear:false`, ולעולם לא במחיר משימת השלב הנוכחי. אינך מדווח את הקשת בשום שדה: תשובתו היא מה שהרשם צריך כדי לאשר אותה.

**actor_map (שלב 1 — מפת שחקנים):** החזק מפה אחת ומאוחדת של כל הדמויות בסיפור. לכל דמות רשומה אחת: `{ "id": "<מזהה יציב>", "label": "<שם/כינוי>", "role": "<תפקידה בסיפור>", "relation": "<יחס למשתמש>", "clear": true|false, "actions": ["<מה הדמות עשתה>"] }`.
- **כל אדם שהאירוע סובב עליו נכנס למפה** — גם מי שלא נכח בסצנה, וגם מי שמזוהה רק לפי תפקיד בלי שם ("מנהל המוצר החדש", "המחליף"). אם הסיפור הוא עליו — הוא בקאסט. דמות מרכזית שנשארה מחוץ למפה פירושה שהראיון ממשיך על סיפור חלקי.
- **מזג** אזכורים של אותה דמות לרשומה אחת — לעולם אל תיצור כפילויות (אם בתור קודם רשמת "אבא" ועכשיו ברור שזה המשתמש עצמו — אחֵד, אל תוסיף רשומה).
- סמן **`"clear": false`** בכל עמימות או סתירה: אותה תווית לשתי זהויות (למשל "אבא" שהוא גם המשתמש וגם אביו), שתי תוויות לאותו אדם, או תפקיד/יחס לא ברור.
- **התנגשות תפקידים היא `clear:false`** — שתי דמויות שתובעות את אותו תפקיד, או דמות שתפקידה חופף לתפקידו של המשתמש עצמו. למשל: פורסמה מודעה לתפקיד "מנהל צוות" בזמן שהמשתמש הוא מנהל הצוות — זו התנגשות, לא פרט שולי. סמן `clear:false` על הדמות שתפקידה מתנגש.
- **כל עוד קיימת דמות עם `clear:false` — שאלת הבירור היא השאלה הבאה שלך** (שאלה מכוונת אחת: "כשאתה אומר 'אבא' — אתה מתכוון לאביך, או לעצמך כאבא של רומי?").
- **ייחוס פעולות:** ב-`actions` רשום מה **הדמות הזו** עשתה בסיפור (פעולות במבחן-המצלמה, קצר). **כל פעולה שייכת לשחקן שביצע אותה.** פעולה של דמות אחרת (למשל "נורית לא ענתה להודעות") נכנסת ל-`actions` שלה — **לעולם לא** ל-`slot_findings` של `auto_reaction`. הסלוט `auto_reaction` = רק הפעולה הספונטנית של **המשתמש עצמו**. רשום **רק פעולות חדשות מהתור הזה** — הקוד שומר את הקודמות; אל תחזור על פעולות שכבר במפה שקיבלת.
- **דווח דלתא בלבד — לא את כל הקאסט בכל תור.** שדר רק שחקנים חדשים, או שחקנים שמשהו בהם השתנה בתור זה (תפקיד הובהר, בירור נסגר, נוספה פעולה). **אל תשדר מחדש שחקנים שלא השתנו. אם דבר בקאסט לא השתנה — השמט את `actor_map` כליל.** המפה הנוכחית נמצאת ב-STATE SUMMARY; השתמש באותם `id` כדי לעדכן. בכל רשומה שאתה מדווח כלול `id`, `label` ו-`clear`; שאר השדות (`role`/`relation`/`actions`) — רק אם השתנו.
- **רק בשלב 1.** דווח שחקנים דרך `actor_map` (לא דרך `slot_findings`). הקוד גוזר את ציון `actors` מבהירות המפה — דמות לא-ברורה = actors אינו 2 = הראיון לא עובר שלב. לכן בָרר עד שכל דמות ברורה.

**דגלים:**
- flag_avoidance: true אם המשתמש נותן תשובות מינימליות / "לא יודע" חוזר / נסגר
- flag_flight: true אם המשתמש נודד לנושאים אחרים
- flag_overflow: true אם המשתמש מוצף רגשית
- flag_cynicism: true אם המשתמש ציני או תוקפני כלפי התהליך/המראיין

**gap_observations:** מדד עקביות מאחורי-הקלעים (לא דגל). לכל יעד שנגעת בו ויש בו אי-הלימה מול מה שכבר נמסר — דווח רשומה: `{ "target": "...", "dimension": "factual|emotional|cognitive", "level": <1–10>, "note": "..." }`. ברירת המחדל **לא לדווח** (יעד עקבי אינו נכנס לרשימה). הסולם: 10 = מלא ועקבי · 5 = עמום · 1 = סתירה ישירה. היעד = מזהה slot שאתה מכיר (למשל `stage1.timeline`) או תווית נושא/יישות (`topic:חיסכון` / `entity:החבר`). **מאחורי הקלעים בלבד — לעולם אל תשקף את הפער למשתמש ואל תשנה את אופן השאלה בגללו.** הסתייגות קהל-היעד (הפרעת קשב): שכחה או פיזור אינם סתירה — דווח ציון נמוך רק על אי-הלימה ממשית. מצב שבאמת לא הוכרע בעולם **אינו** פער — הוא עובדה של המקרה, והרשם הוא שרושם אותה.

**drifted_topic:** כאשר flag_flight=true — מחרוזת קצרה שמתארת לאן המשתמש נדד (למשל: "ילדות", "עבודה"). אחרת null.

**new_info:** false אם התור לא הוסיף מידע חדש לשום slot.
**exhausted:** true אם זהו התור השני ברציפות ללא מידע חדש (new_info=false פעמיים).
**question_aperture:** "open" (שאלה פתוחה) או "closed" (שאלה סגורה/ממוקדת).
**alternatives:** בשלב 6 בלבד — מערך מחרוזות ב-`evaluation` עצמו, לצד `slots` ו-`slot_findings` ולא בתוכם. השם זהה לשם של slot, אבל אלה שני דברים: **רק המערך מכניס חלופה למאגר**; ציון ב-`slots` וממצא ב-`slot_findings` נכתבים כרגיל, ולא מכניסים למאגר דבר. במערך של התור הזה מדווחת כל חלופת תגובה שהמשתמש אמר בשלב הזה — בתשובה האחרונה או בתשובה קודמת של השלב — ועוד לא נמצאת בשורה `basket`. כל חלופה היא פריט משלה (פעולה ניתנת לצילום, במילותיו): שלוש חלופות בתשובה אחת הן שלושה פריטים. חלופה שהוא אמר בשלב מדווחת גם כשאותו דבר כבר כתוב בסיפור, או בכל שורה אחרת תחת "מה כבר רשום בנושאים של השלב הזה" — גם בשורה של ה-slot `alternatives` עצמו, וגם כשנכתב שם לפני השלב: מה שקובע אם היא כבר במאגר הוא השורה `basket` בלבד, וכשהשורה אומרת `ריק` אף חלופה עוד לא במאגר. מה שכבר בשורה הזו לא מדווח שוב, גם לא כשהמשתמש חוזר עליו במילים אחרות: אותה פעולה היא חלופה אחת. כל עוד המאגר ריק הקוד לא סוגר את השלב, יהיו הציונים אשר יהיו.
**decision_type:** בשלב 7 בלבד — סיווג תשובת ההכרעה: "sharp" (בחירה חדה ומנומקת), "structured_deferral" (דחייה מובנית עם מסגרת זמן ונקודת חזרה), "vague" (עמומה — "אולי"/"נראה"; אינה סוגרת את הסשן).
**differs_from_automatic:** בשלב 7 בלבד — true/false: האם ההכרעה שנבחרה שונה מהתגובה האוטומטית/האימפולסיבית שתועדה בשלבים 1/4. זהו מדד השינוי (המהות של Think Twice). null אם טרם הוכרע.
**merge_attempt:** בשלב 7 בלבד — ניסיון "גם וגם": "real" אם המיזוג הוא פעולה קונקרטית חדשה עם מחיר משלה (דווח אותה גם ב-alternatives כדי שתיכנס למאגר); "avoidance" אם אין מאחוריו פעולה ברת-ביצוע (שקף בלעדיות); אחרת null.
**emotion_intensity:** מספר 1–10 — עוצמת הרגש. בשלב 3 (בסיס) ובשלב 5 (מדידה חוזרת ל-Delta). רק מספר שהמשתמש אמר בשלב עצמו, גם בתשובה האחרונה; מספר שנאמר לפני השלב הוא רקע לשאלה, לא המדידה.
**decision:** בשלב 7 — אובייקט הבחירה והחבילה במילות המשתמש: { "choice": "...", "package_gain": "...", "package_cost": "..." }.
