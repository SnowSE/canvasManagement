import { describe, expect, it } from "vitest";
import { quizMarkdownUtils } from "../models/utils/quizMarkdownUtils";
import { QuestionType } from "../models/localQuizQuestion";
import { answerable, blanks, offered, ownAnswers, pickKey, practiceIn, prompts, questionKeys, verdict, withChoice, withTyped } from "./practice";

const header = "LockAt: \nDueAt: 09/04/2026 23:59:00\nShuffleAnswers: true\nShowCorrectAnswers: false\nOneQuestionAtATime: false\nAssignmentGroup: Quizzes\nAllowedAttempts: 1\nDescription: \n---\n";
const [one, several, matching, essay] = quizMarkdownUtils.parseMarkdown(
  `${header}Points: 1\nWhat is 2 + 4?\n*a) 6\nb) 8\n---\nPoints: 1\nWhich are even?\n[*] 2\n[ ] 3\n[*] 4\n---\nPoints: 1\nMatch each.\n^ sun - star\n^ earth - planet\n^ - moon\n---\nPoints: 1\nSay why.\nessay\n`,
  "Quiz 1",
).questions;

describe("taking a quiz in its preview", () => {
  it("takes answers to choice, matching and dropdown questions; the others only hide their key", () => {
    expect([one, several, matching, essay].map(answerable)).toEqual([true, true, true, false]);
  });
  it("a multiple choice holds one answer, picked again to clear it", () => {
    const six = withChoice({}, one, "6");
    expect(verdict(one, six)).toBe(true);
    const eight = withChoice(six, one, "8");
    expect(Object.keys(eight)).toEqual([pickKey(one, "8")]);
    expect(verdict(one, eight)).toBe(false);
    expect(verdict(one, withChoice(eight, one, "8"))).toBeUndefined();
  });
  it("a multiple answers is right only with every right answer and no other", () => {
    const two = withChoice({}, several, "2");
    expect(verdict(several, two)).toBe(false);
    const both = withChoice(two, several, "4");
    expect(verdict(several, both)).toBe(true);
    expect(verdict(several, withChoice(both, several, "3"))).toBe(false);
    expect(verdict(several, {})).toBeUndefined();
  });
  it("a matching question offers every match and distractor in alphabetical order, and is judged once every prompt has one", () => {
    expect(prompts(matching)).toEqual([
      { text: "sun", correct: "star", options: ["moon", "planet", "star"] },
      { text: "earth", correct: "planet", options: ["moon", "planet", "star"] },
    ]);
    const sun = { [pickKey(matching, "sun")]: "star" };
    expect(verdict(matching, sun)).toBeUndefined();
    expect(verdict(matching, { ...sun, [pickKey(matching, "earth")]: "planet" })).toBe(true);
    expect(verdict(matching, { ...sun, [pickKey(matching, "earth")]: "moon" })).toBe(false);
  });
  it("a dropdown question offers each prompt its own group's options only, and is judged once every prompt has one", () => {
    const answer = (text: string, matchedText: string, dropdownGroup: number) => ({ correct: text !== "", text, matchedText, dropdownGroup });
    const dropdown = { ...matching, questionType: QuestionType.MULTIPLE_DROPDOWNS, matchDistractors: [], answers: [answer("First", "plan", 0), answer("", "guess", 0), answer("Then", "test", 1), answer("", "ship", 1)] };
    expect(prompts(dropdown)).toEqual([
      { text: "First", correct: "plan", options: ["guess", "plan"] },
      { text: "Then", correct: "test", options: ["ship", "test"] },
    ]);
    expect([answerable(dropdown), blanks(dropdown)]).toEqual([true, []]);
    const first = withTyped({}, pickKey(dropdown, "First"), "plan");
    expect(verdict(dropdown, first)).toBeUndefined();
    expect(verdict(dropdown, withTyped(first, pickKey(dropdown, "Then"), "test"))).toBe(true);
  });
  it("answers stay with their question's text, so another question's are untouched and an edited question starts unanswered", () => {
    const picks = withChoice(withChoice({}, one, "6"), several, "2");
    expect(verdict({ ...one, text: "What is 3 + 3?" }, picks)).toBeUndefined();
    expect(verdict(several, picks)).toBe(false);
    expect(verdict(essay, picks)).toBeUndefined();
  });
});

describe("questions answered by typing", () => {
  const [short, number, range, filled, open] = quizMarkdownUtils.parseMarkdown(
    `${header}Points: 1\nCapital of France?\n*a) Paris\n*b) paris, france\nshort_answer=\n---\nPoints: 1\nWhat is 10 / 4?\n= 2.5 +- 0.1\n---\nPoints: 1\nA number from 3 to 5?\n= [3, 5]\n---\nPoints: 1\nRoses are [color] and violets are [other].\n[color] = red\n[other] = blue\n        = violet\n---\nPoints: 1\nName one.\nshort_answer\n`,
    "Quiz 2",
  ).questions;
  const typed = (q: typeof short, text: string, blank = "") => ({ [pickKey(q, blank)]: text });
  it("are judged as Canvas grades them by itself; an open one takes an answer and is never judged", () => {
    expect([short, number, range, filled, open, essay].map(answerable)).toEqual([true, true, true, true, false, false]);
    expect([short, filled, open, essay, one, matching].map(blanks)).toEqual([[""], ["color", "other"], [""], [""], [], []]);
    expect(verdict(open, typed(open, "anything"))).toBeUndefined();
  });
  it("a short answer is right when it is one of the accepted answers, whatever its case and the spaces around it", () => {
    expect(verdict(short, typed(short, "  PARIS "))).toBe(true);
    expect(verdict(short, typed(short, "Lyon"))).toBe(false);
    expect(verdict(short, typed(short, "  "))).toBeUndefined();
  });
  it("a number is right within the margin of an exact answer, or inside a range, ends included", () => {
    expect(["2.5", "2.6", "2.41", "2.7", "two"].map((t) => verdict(number, typed(number, t)))).toEqual([true, true, true, false, false]);
    expect(["2.99", "3", " 5 ", "5.01"].map((t) => verdict(range, typed(range, t)))).toEqual([false, true, true, false]);
  });
  it("blanks are judged once each is filled, every one against its own accepted answers", () => {
    const color = typed(filled, "Red", "color");
    expect(verdict(filled, color)).toBeUndefined();
    expect(verdict(filled, { ...color, ...typed(filled, "violet", "other") })).toBe(true);
    expect(verdict(filled, { ...color, ...typed(filled, "red", "other") })).toBe(false);
  });
});

describe("a choice question's answers as offered", () => {
  const questions = quizMarkdownUtils.parseMarkdown(
    `${header}${["Which is a fruit?", "Which is a colour?", "Which is a number?"].map((text) => `Points: 1\n${text}\n*a) one\nb) two\nc) three\nd) four\ne) five\n`).join("---\n")}`,
    "Quiz 2",
  ).questions;
  const texts = (shuffle: boolean) => questions.map((q) => offered(q, shuffle).map((a) => a.text));
  it("are in the file's order when the quiz does not shuffle answers", () => {
    expect(texts(false)).toEqual(questions.map((q) => q.answers.map((a) => a.text)));
  });
  it("are shuffled when it does: every answer once, in the same order each time, an order of each question's own", () => {
    const shuffled = texts(true);
    expect(shuffled).toEqual(texts(true));
    for (const order of shuffled) expect([...order].sort()).toEqual(["five", "four", "one", "three", "two"]);
    expect(shuffled.every((order) => order.join() !== "one,two,three,four,five")).toBe(true);
    expect(new Set(shuffled.map((order) => order.join())).size).toBe(3);
    expect(questions[0].answers.map((a) => a.text)).toEqual(["one", "two", "three", "four", "five"]);
  });
});

describe("a question the file was edited around", () => {
  const fruit = "Points: 1\nWhich is a fruit?\n*a) one\nb) two\nc) three\nd) four\ne) five\n";
  const parsed = (body: string) => quizMarkdownUtils.parseMarkdown(`${header}${body}`, "Quiz 3").questions;
  const [before] = parsed(fruit);
  const after = parsed(`Points: 1\nA new question?\n*a) yes\nb) no\n---\n${fruit}---\nPoints: 2\nAnother, reworded?\n*a) yes\nb) no\n`)[1];
  it("offers its answers in the order it did, and is still answered as it was", () => {
    const picks = withChoice({}, before, "one");
    expect(offered(after, true).map((a) => a.text)).toEqual(offered(before, true).map((a) => a.text));
    expect(verdict(after, picks)).toBe(true);
    expect(ownAnswers(after, picks)).toBe(ownAnswers(before, picks));
  });
});

describe("one question's answers", () => {
  it("are set or cleared by what is typed or chosen under a key", () => {
    expect(withTyped({ a: "1", b: "2" }, "a", "3")).toEqual({ a: "3", b: "2" });
    expect(withTyped({ a: "1", b: "2" }, "a", "")).toEqual({ b: "2" });
  });
  it("change, as text, only when that question's do: another question's answers leave it as it was", () => {
    const six = withChoice({}, one, "6");
    const before = ownAnswers(one, six);
    expect(ownAnswers(one, withChoice(six, several, "2"))).toBe(before);
    expect(ownAnswers(one, withChoice(six, one, "8"))).not.toBe(before);
    expect(ownAnswers(several, six)).toBe("[]");
  });
});

describe("questions with the same text", () => {
  const twins = quizMarkdownUtils.parseMarkdown(
    `${header}Points: 1\nTrue or false?\n*a) True\nb) False\n---\nPoints: 1\nTrue or false?\na) True\n*b) False\n---\nPoints: 1\nHow many?\n= 3\n---\nPoints: 1\nHow many?\n= 4\n---\nPoints: 1\nWhat is 2 + 4?\n*a) 6\nb) 8\n`,
    "Quiz 2",
  ).questions;
  const keys = questionKeys(twins);

  it("keep their own answers: the first under its text as any question, each later one told apart by its count", () => {
    expect(keys[0]).toBe(twins[0].text);
    expect(keys[4]).toBe(twins[4].text);
    expect(new Set(keys).size).toBe(5);
    const first = withChoice({}, twins[0], "True", keys[0]);
    expect(verdict(twins[0], first, keys[0])).toBe(true);
    expect(verdict(twins[1], first, keys[1])).toBeUndefined();
    const both = withChoice(first, twins[1], "True", keys[1]);
    expect(verdict(twins[0], both, keys[0])).toBe(true);
    expect(verdict(twins[1], both, keys[1])).toBe(false);
    expect(ownAnswers(twins[0], both, keys[0])).toBe(ownAnswers(twins[0], first, keys[0]));
  });

  it("typed into, each has its own box", () => {
    const typed = withTyped({}, pickKey(twins[2], "", keys[2]), "3");
    expect(verdict(twins[2], typed, keys[2])).toBe(true);
    expect(verdict(twins[3], typed, keys[3])).toBeUndefined();
    expect(ownAnswers(twins[3], typed, keys[3])).toBe("[]");
  });
});

describe("what the browser keeps of it", () => {
  const stored = () => {
    const kept = new Map<string, string>();
    return { kept, store: practiceIn(() => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) })) };
  };
  it("is each quiz's answers, gone when they are reset, and the mode last used", () => {
    const { kept, store } = stored();
    expect(store.mode()).toBe("key");
    store.setMode("check");
    expect(store.mode()).toBe("check");
    store.setPicks("Course/Quiz 1", { a: "x" });
    expect(store.picks("Course/Quiz 1")).toEqual({ a: "x" });
    expect(store.picks("Course/Quiz 2")).toEqual({});
    store.setPicks("Course/Quiz 1", {});
    expect([...kept.keys()]).toEqual(["quizPreviewMode"]);
  });
  it("reads anything else there as nothing answered, and an unknown mode as the key", () => {
    const { kept, store } = stored();
    kept.set("quizPractice/Q", "not json").set("quizPreviewMode", "exam");
    expect(store.picks("Q")).toEqual({});
    expect(store.mode()).toBe("key");
    kept.set("quizPractice/Q", '{"a":"x","b":3}');
    expect(store.picks("Q")).toEqual({ a: "x" });
  });
});
