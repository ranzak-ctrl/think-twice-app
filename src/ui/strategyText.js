// The two strategies of the next question, in the words Ran gave them
// (22.12.2026). For guide mode only: the name beside each question in the chat,
// and the row under the stage's title in the panel. Nothing here is shown to the
// person being interviewed, who never hears the names.
export const STRATEGY_NAME = {
  deepen: 'מיצוי',
  broaden: 'הרחבה',
};

export const STRATEGY_TEXT = {
  deepen: 'מיצוי — עוד על ההקשר הנוכחי, מתוך מה שנאמר בתשובה האחרונה',
  broaden: 'הרחבה — מעבר לנושא חדש של השלב, מתוך הסיפור המלא',
};

// The name of a reported strategy, or null for anything the list does not hold:
// a question that was set for the interviewer, a word outside the list, or the
// name of an inherited property ("toString").
export const strategyName = (strategy) =>
  Object.prototype.hasOwnProperty.call(STRATEGY_NAME, strategy ?? '') ? STRATEGY_NAME[strategy] : null;
