import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuizUpdateCalls, quizUpdateSteps, savedAndReadBack, updateQuizInSteps } from "./quizUpdate";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// every call answers after a fixed time on a faked clock, and says when it started and ended
const run = async (over: Partial<QuizUpdateCalls<string>> = {}, published = true) => {
  const log: string[] = [];
  const began = Date.now();
  const taking = <T,>(name: string, ms: number, value: T) => () => {
    log.push(`${name} at ${Date.now() - began}`);
    return new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
  };
  const calls: QuizUpdateCalls<string> = {
    check: taking("check", 200, "checked"),
    update: taking("update", 3000, { needsSaveInCanvas: published, changes: "1 question replaced" }),
    saveItNow: taking("save", 2000, { saved: true as const }),
    rereadQuestions: taking("questions", 1800, undefined),
    rereadQuiz: taking("quiz", 300, undefined),
    place: taking("place", 100, "Moved it."),
    commit: taking("commit", 500, { message: "Committed abc.", failed: false }),
    ...over,
  };
  const steps: string[] = [];
  const updating = updateQuizInSteps("Quiz 1", calls, (name) => steps.push(name)).then((report) => ({ report, took: Date.now() - began }));
  await vi.runAllTimersAsync();
  return { ...(await updating), log, steps };
};

describe("updating a quiz in Canvas", () => {
  it("says its five steps in order and ends in one report of all of it", async () => {
    const { report, steps } = await run();
    expect(steps).toEqual([...quizUpdateSteps]);
    expect(report).toEqual({ text: 'Updated "Quiz 1" in Canvas: settings, and 1 question replaced. Students get the new questions from now on. Moved it. Committed abc.' });
  });
  it("reads the questions back while Save it now runs, and the quiz only after the save", async () => {
    const { log, took } = await run();
    expect(log).toEqual(["check at 0", "update at 200", "save at 3200", "questions at 3200", "place at 5200", "quiz at 5200", "commit at 5500"]);
    expect(took).toBe(6000);
  });
  it("does not press Save it now on an unpublished quiz, and says students get the questions on publishing", async () => {
    const { log, report } = await run({}, false);
    expect(log.some((l) => l.startsWith("save"))).toBe(false);
    expect(report?.text).toContain("Students will get them when you publish.");
  });
  it("still reports an update that went through when reading it back fails, with the save's outcome and the commit", async () => {
    const down = () => Promise.reject(new Error("network down"));
    const { report, log } = await run({ rereadQuestions: down, saveItNow: async () => ({ saved: false, stopped: "Canvas took too long" }) });
    expect(report?.text).toContain('Updated "Quiz 1" in Canvas');
    expect(report?.text).toContain("Students still get the old questions");
    expect(report?.text).toContain("Reading the questions back from Canvas failed (network down).");
    expect(report?.text).toContain("Committed abc.");
    expect(report?.left).toBe("save it now");
    expect(log.at(-1)).toMatch(/^commit/);
  });
  it("and when placing it or reading the quiz fails: a report that stays, saying which, after the commit", async () => {
    const { report, log } = await run({ place: () => Promise.reject(new Error("no such module")), rereadQuiz: () => Promise.reject("refused") });
    expect(report?.text).toContain("Students get the new questions from now on.");
    expect(report?.text).toContain("Placing it in its module failed (no such module).");
    expect(report?.text).toContain("Reading the quiz back from Canvas failed (refused).");
    expect(report?.left).toBe("a step");
    expect(log.at(-1)).toMatch(/^commit/);
  });
  it("stops with nothing sent and no report when the check says not to go on", async () => {
    const { report, log, steps } = await run({ check: async () => undefined });
    expect(report).toBeUndefined();
    expect(log).toEqual([]);
    expect(steps).toEqual([quizUpdateSteps[0]]);
  });
});

describe("after a quiz's questions changed in Canvas", () => {
  const after = <T,>(ms: number, value: T) => () => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
  const timed = async (published: boolean, rereadQuestions: () => Promise<unknown> = after(1800, undefined)) => {
    const began = Date.now();
    const both = savedAndReadBack(published, { saveItNow: after(2000, { saved: true as const }), rereadQuestions }).then((got) => ({ got, took: Date.now() - began }));
    await vi.runAllTimersAsync();
    return both;
  };
  it("a published quiz is saved for students while its questions are read back: the wait is the longer of the two", async () => {
    expect(await timed(true)).toEqual({ got: [{ saved: true }, { value: undefined, failed: undefined }], took: 2000 });
  });
  it("an unpublished one is only read back", async () => {
    expect(await timed(false)).toEqual({ got: [undefined, { value: undefined, failed: undefined }], took: 1800 });
  });
  it("a read back that fails is a sentence beside the save's outcome, not an error", async () => {
    expect((await timed(true, () => Promise.reject(new Error("Canvas is down")))).got).toEqual([{ saved: true }, { value: undefined, failed: "Reading the questions back from Canvas failed (Canvas is down)." }]);
  });
});
