import type { Saved } from "../services/saveItNow";
import { Committed, sendReport, SendReport } from "./sendReport";

export const quizUpdateSteps = [
  "checking what students have taken",
  "settings and questions",
  "reading it back, saved for students if published",
  "its place in its module",
  "committing the course's files",
] as const;

/** What updating a quiz in Canvas asks of the rest of the app. `Checked` is whatever the check hands to the update. */
export type QuizUpdateCalls<Checked> = {
  /** Nothing when the user, asked, said not to go on. */
  check: () => Promise<Checked | undefined>;
  /** `changes`: what was done to the questions, in words; empty when they were left alone. */
  update: (checked: Checked) => Promise<{ needsSaveInCanvas: boolean; changes: string }>;
  saveItNow: () => Promise<Saved>;
  rereadQuestions: () => Promise<unknown>;
  rereadQuiz: () => Promise<unknown>;
  /** What placing it changed in Canvas, in words, if anything. */
  place: () => Promise<string | undefined>;
  commit: () => Promise<Committed>;
};

/** A step after the update, which went through whatever comes of this one: its value, or, failed, a sentence for the report. */
const afterwards = <T,>(what: string, step: Promise<T>) =>
  step.then(
    (value) => ({ value, failed: undefined }),
    (error: unknown) => ({ value: undefined, failed: `${what} failed (${error instanceof Error ? error.message : String(error)}).` }),
  );

/** After a quiz's questions changed in Canvas: saved for students if published, and read back, together (the save leaves the questions as they read back). */
export const savedAndReadBack = (published: boolean, calls: Pick<QuizUpdateCalls<unknown>, "saveItNow" | "rereadQuestions">) =>
  Promise.all([published ? calls.saveItNow() : undefined, afterwards("Reading the questions back from Canvas", calls.rereadQuestions())]);

/** Update in Canvas for a quiz, in order, saying each step as it starts. Its report, or nothing when cancelled at the check. */
export async function updateQuizInSteps<Checked>(quizName: string, calls: QuizUpdateCalls<Checked>, step: (name: (typeof quizUpdateSteps)[number]) => void): Promise<SendReport | undefined> {
  step("checking what students have taken");
  const checked = await calls.check();
  if (checked === undefined) return undefined;

  step("settings and questions");
  const { needsSaveInCanvas, changes } = await calls.update(checked);

  step("reading it back, saved for students if published");
  const [saved, questions] = await savedAndReadBack(needsSaveInCanvas, calls);

  step("its place in its module");
  // the quiz read after the save, for the counts and points the save set
  const [placed, quiz] = await Promise.all([afterwards("Placing it in its module", calls.place()), afterwards("Reading the quiz back from Canvas", calls.rereadQuiz())]);

  step("committing the course's files");
  const committed = await calls.commit();

  const updated = changes
    ? `Updated "${quizName}" in Canvas: settings, and ${changes}.`
    : `Updated "${quizName}" in Canvas: settings. Its questions already matched the file, so they were left alone.`;
  return sendReport(updated, { saved, also: [!saved && changes && "Students will get them when you publish.", placed.value], failed: [questions.failed, placed.failed, quiz.failed], committed });
}
