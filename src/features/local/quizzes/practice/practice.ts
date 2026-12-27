import { LocalQuizQuestion, QuestionType } from "../models/localQuizQuestion";

/** How the quiz preview shows a quiz: its answer key, as a student takes it, or taken with each answer checked. */
export const practiceModes = ["key", "take", "check"] as const;
export type PracticeMode = (typeof practiceModes)[number];

/**
 * What has been answered in a quiz's preview: for a choice question, "x" under each answer picked; for a matching or
 * dropdown question, the option chosen under each prompt; for a question that is typed, what was typed, under each
 * blank's name (or under nothing, where there is one box). Keyed by the question's and the answer's text, so an answer
 * stays with its question while the file is edited around it, and goes when either text changes. A question
 * whose text an earlier one also has is kept under its own `key` (see questionKeys).
 */
export type Picks = Record<string, string>;
export const pickKey = (question: LocalQuizQuestion, answerText: string, key = question.text) => `${key}\n${answerText}`;

/** Each question's key for its answers: its text; for one whose text an earlier question also has, with its count among them. */
export function questionKeys(questions: LocalQuizQuestion[]): string[] {
  const seen = new Map<string, number>();
  return questions.map(({ text }) => {
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    return count === 1 ? text : `${text}\u0000${count}`;
  });
}

const choice = (q: LocalQuizQuestion) => q.questionType === QuestionType.MULTIPLE_CHOICE || q.questionType === QuestionType.MULTIPLE_ANSWERS;
const paired = (q: LocalQuizQuestion) => q.questionType === QuestionType.MATCHING || q.questionType === QuestionType.MULTIPLE_DROPDOWNS;
const typedTypes: string[] = [QuestionType.SHORT_ANSWER_WITH_ANSWERS, QuestionType.NUMERICAL, QuestionType.FILL_IN_MULTIPLE_BLANKS];
/** Whether an answer to the question can be judged here, as Canvas grades it by itself (an essay, a short answer without answers and an upload can't). */
export const answerable = (q: LocalQuizQuestion) => choice(q) || paired(q) || typedTypes.includes(q.questionType);

/** The boxes a typed question is answered in: one for each blank of a fill in multiple blanks, named for it; otherwise one, with no name. None for the other kinds. */
export function blanks(question: LocalQuizQuestion): string[] {
  if (choice(question) || paired(question) || question.questionType === QuestionType.FILE_UPLOAD) return [];
  return question.questionType === QuestionType.FILL_IN_MULTIPLE_BLANKS ? [...new Set(question.answers.map((a) => a.blankId ?? ""))] : [""];
}

// as Canvas compares typed text: without regard to case or the spaces around it
const same = (typed: string, accepted: string) => typed.trim().toLowerCase() === accepted.trim().toLowerCase();
function numberIsRight(question: LocalQuizQuestion, typed: string) {
  const value = Number(typed.trim());
  if (typed.trim() === "" || Number.isNaN(value)) return false;
  return question.answers.some((a) =>
    a.numericalAnswerType === "range_answer"
      ? value >= (a.numericAnswerRangeMin ?? NaN) && value <= (a.numericAnswerRangeMax ?? NaN)
      : Math.abs(value - (a.numericAnswer ?? NaN)) <= (a.numericAnswerMargin ?? 0) + 1e-9,
  );
}

/** The prompts of a matching or dropdown question, each with the options offered for it in alphabetical order (the file's order would give the key away). */
export function prompts(question: LocalQuizQuestion) {
  const matching = question.questionType === QuestionType.MATCHING;
  return question.answers
    .filter((a) => a.text)
    .map((a) => ({
      text: a.text,
      correct: a.matchedText ?? "",
      options: [...new Set([...question.answers.filter((o) => matching || o.dropdownGroup === a.dropdownGroup).map((o) => o.matchedText ?? ""), ...(matching ? question.matchDistractors : [])])].sort((x, y) => x.localeCompare(y)),
    }));
}

/**
 * A choice question's answers as they are offered: in the file's order, or, when the quiz shuffles answers, in an
 * order made from the question's text, so it is the same each time the question is shown.
 */
export function offered(question: LocalQuizQuestion, shuffle: boolean) {
  if (!shuffle) return question.answers;
  const order = [...question.answers];
  let seed = [...question.text].reduce((hash, c) => Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  for (let last = order.length - 1; last > 0; last--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const other = Math.floor((seed / 2 ** 32) * (last + 1));
    [order[last], order[other]] = [order[other], order[last]];
  }
  return order;
}

/** The picks after an answer of a choice question is clicked: the one answer of a multiple choice, one more or one fewer of a multiple answers. */
export function withChoice(picks: Picks, question: LocalQuizQuestion, answerText: string, questionKey = question.text): Picks {
  const key = pickKey(question, answerText, questionKey);
  const others = question.questionType === QuestionType.MULTIPLE_CHOICE ? question.answers.map((a) => pickKey(question, a.text, questionKey)) : [key];
  const rest = Object.fromEntries(Object.entries(picks).filter(([k]) => !others.includes(k)));
  return picks[key] ? rest : { ...rest, [key]: "x" };
}

/** The picks with what was chosen or typed under one key; nothing chosen or typed removes it. */
export function withTyped(picks: Picks, key: string, value: string): Picks {
  const { [key]: _, ...rest } = picks;
  return value ? { ...rest, [key]: value } : rest;
}

/** The answers given to one question, as text: a question is drawn again only when these change. */
export const ownAnswers = (question: LocalQuizQuestion, picks: Picks, key = question.text) =>
  JSON.stringify(Object.entries(picks).filter(([k]) => k.startsWith(`${key}\n`)).sort(([a], [b]) => a.localeCompare(b)));

/** Whether the question is answered rightly; undefined while it isn't answered (every prompt of a matching question chosen), or can't be here. */
export function verdict(question: LocalQuizQuestion, picks: Picks, key = question.text): boolean | undefined {
  if (choice(question)) {
    const picked = question.answers.map((a) => !!picks[pickKey(question, a.text, key)]);
    return picked.some(Boolean) ? question.answers.every((a, i) => a.correct === picked[i]) : undefined;
  }
  if (typedTypes.includes(question.questionType)) {
    const typed = blanks(question).map((blank) => ({ blank, text: picks[pickKey(question, blank, key)] ?? "" }));
    if (typed.length === 0 || typed.some((t) => !t.text.trim())) return undefined;
    if (question.questionType === QuestionType.NUMERICAL) return numberIsRight(question, typed[0].text);
    return typed.every((t) => question.answers.some((a) => (a.blankId ?? "") === t.blank && same(t.text, a.text)));
  }
  if (!paired(question)) return undefined;
  const asked = prompts(question);
  const chosen = asked.map((p) => picks[pickKey(question, p.text, key)]);
  return asked.length > 0 && chosen.every((c) => c !== undefined) ? asked.every((p, i) => p.correct === chosen[i]) : undefined;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** The picks of one quiz and the mode last used, kept in this browser. */
export const practiceIn = (store: () => Store) => ({
  mode(): PracticeMode {
    try {
      const kept = store().getItem("quizPreviewMode");
      return practiceModes.find((m) => m === kept) ?? "key";
    } catch {
      return "key";
    }
  },
  setMode(mode: PracticeMode) {
    try {
      store().setItem("quizPreviewMode", mode);
    } catch {
      // storage blocked: the mode lasts as long as the page
    }
  },
  picks(quiz: string): Picks {
    try {
      const kept: unknown = JSON.parse(store().getItem(`quizPractice/${quiz}`) ?? "{}");
      return kept && typeof kept === "object" ? Object.fromEntries(Object.entries(kept).filter(([, v]) => typeof v === "string")) : {};
    } catch {
      return {};
    }
  },
  setPicks(quiz: string, picks: Picks) {
    try {
      if (Object.keys(picks).length) store().setItem(`quizPractice/${quiz}`, JSON.stringify(picks));
      else store().removeItem(`quizPractice/${quiz}`);
    } catch {
      // storage full or blocked: the answers last as long as the page
    }
  },
});
export const practice = practiceIn(() => localStorage);
