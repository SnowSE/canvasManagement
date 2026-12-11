import type { ItemKind } from "@/features/local/course/courseItemTypes";
import type { Kind } from "./rules";
import { describe, it, expect, vi } from "vitest";
import { contentsOf, matches, passesContents, searchContents, onlyShown, kindsOf, ofItsCourse, sendEach, settled, toggleAll, updateEach } from "./rules";

const status = (s: {
  status?: "localOnly" | "incomplete" | "published";
  differences?: number;
  unpublished?: boolean;
  problem?: string;
}) => ({
  status: s.status ?? "published",
  differences: Array(s.differences ?? 0).fill({}),
  unpublished: s.unpublished,
  problem: s.problem,
});

describe("kindsOf", () => {
  it("says which filters an item matches", () => {
    expect(kindsOf(status({ status: "localOnly" }))).toEqual(["notInCanvas"]);
    expect(kindsOf(status({ status: "incomplete", differences: 2, unpublished: true }))).toEqual(["needsSync", "unpublished"]);
    expect(kindsOf(status({ status: "localOnly", problem: "DueAt is after LockAt" }))).toEqual(["notInCanvas", "withErrors"]);
    expect(kindsOf(status({}))).toEqual([]);
  });
});

describe("settled", () => {
  it("waits for Canvas's answer and for every module to have counted", () => {
    const one = (ready: boolean, moduleNames: string[], reported: string[]) => settled(["A"], { A: { ready, moduleNames } }, reported);
    expect(one(false, ["01", "02"], ["A/01", "A/02"])).toBe(false);
    expect(one(true, ["01", "02"], ["A/01"])).toBe(false);
    expect(one(true, ["01", "02"], ["A/01", "A/02"])).toBe(true);
    expect(one(true, [], [])).toBe(true);
  });
  it("waits for every course of a term, each with its own modules of the same names", () => {
    const term = { A: { ready: true, moduleNames: ["01"] }, B: { ready: true, moduleNames: ["01"] } };
    expect(settled(["A", "B"], term, ["A/01"])).toBe(false);
    expect(settled(["A", "B"], term, ["A/01", "B/01"])).toBe(true);
    expect(settled(["A", "B"], { ...term, B: { ready: false, moduleNames: ["01"] } }, ["A/01", "B/01"])).toBe(false);
    // a course still loading hasn't joined the list yet
    expect(settled(["A", "B"], { A: term.A }, ["A/01"])).toBe(false);
  });
});

describe("what the list shows: any type on, any status on, and each search when it's on", () => {
  const filter = (types: ItemKind[] = [], kinds: Kind[] = [], name = true, contents = true) => ({ types, kinds, name, contents });
  const file = { type: "file" as const, kinds: ["notInCanvas" as const], matchesName: false, matchesContents: true };
  it("nothing on but the searches: what both boxes find (everything when they're empty)", () => {
    expect(matches(filter(), { ...file, matchesName: true })).toBe(true);
    expect(matches(filter(), file)).toBe(false);
    expect(matches(filter(), { ...file, matchesName: true, matchesContents: false })).toBe(false);
  });
  it("a group's choices on are ORed, the groups ANDed", () => {
    expect(matches(filter(["file", "page"], ["notInCanvas"], false), file)).toBe(true);
    expect(matches(filter(["file"], ["needsSync"], false), file)).toBe(false);
  });
  it("a search off doesn't narrow", () => {
    expect(matches(filter(["file"], [], false), file)).toBe(true);
    expect(matches(filter([], [], false, false), { ...file, matchesContents: false })).toBe(true);
  });
  it("a file that can't be read shows with no status on or With errors on, not with a type on", () => {
    const unreadable = { kinds: ["withErrors" as const], matchesName: true, matchesContents: true };
    expect(matches(filter(), unreadable)).toBe(true);
    expect(matches(filter([], ["needsSync", "withErrors"]), unreadable)).toBe(true);
    expect(matches(filter([], ["needsSync"]), unreadable)).toBe(false);
    expect(matches(filter(["file"]), unreadable)).toBe(false);
  });
});

describe("an item's contents, for the contents search", () => {
  it("every text in it but its name and dates, however deep", () => {
    const quiz = { name: "Quiz 3", dueAt: "01/02/2026 23:59:00", description: "Loops", questions: [{ text: "What is a FOR loop?", answers: [{ text: "Recursion" }] }], points: 4 };
    const text = contentsOf(quiz);
    expect(text).toContain("loops");
    expect(text).toContain("what is a for loop?");
    expect(text).toContain("recursion");
    expect(text).not.toContain("quiz 3");
    expect(text).not.toContain("2026");
  });
});

describe("nothing stays checked while it is hidden", () => {
  it("a filter or search that hides a checked item unchecks it", () => {
    expect(onlyShown({ a: 1, b: 2 }, ["b", "c"])).toEqual({ b: 2 });
  });
  it("is the same object when nothing checked is hidden (no re-render)", () => {
    const checked = { b: 2 };
    expect(onlyShown(checked, ["b"])).toBe(checked);
  });
});

describe("toggleAll", () => {
  it("checks the rest when not all of them are checked", () => {
    expect(toggleAll({ a: 1, x: 9 }, { a: 1, b: 2 })).toEqual({ a: 1, b: 2, x: 9 });
  });

  it("unchecks exactly them when all are checked, leaving the others", () => {
    expect(toggleAll({ a: 1, b: 2, x: 9 }, { a: 1, b: 2 })).toEqual({ x: 9 });
  });

  it("changes nothing when there are none", () => {
    expect(toggleAll({ x: 9 }, {})).toEqual({ x: 9 });
  });
});

describe("updateEach", () => {
  it("updates the items one at a time, reporting progress", async () => {
    const order: string[] = [];
    const progress = vi.fn();

    await updateEach(["a", "b"], async (item) => void order.push(item), progress);

    expect(order).toEqual(["a", "b"]);
    expect(progress.mock.calls).toEqual([[1], [2]]);
  });

  it("goes on past an item that is refused outright, before any request, and says it failed", async () => {
    const done: string[] = [];
    const refuseB = (item: string) => {
      if (item === "b") throw new Error("b isn't unpublished in Canvas, so it stays");
      done.push(item);
      return Promise.resolve();
    };
    expect(await updateEach(["a", "b", "c"], refuseB, () => {})).toEqual(["b"]);
    expect(done).toEqual(["a", "c"]);
  });

  it("goes on past an item that fails, and says which failed", async () => {
    const failed = await updateEach(
      ["a", "b", "c"],
      async (item) => {
        if (item === "b") throw new Error("Canvas said no");
      },
      () => {},
    );

    expect(failed).toEqual(["b"]);
  });
});

describe("a bulk add/update (teichert#26)", () => {
  const problemOf = (item: string) => (item.startsWith("twin") ? "two files share this name" : undefined);
  const send = async (items: string[]) => {
    const sent: string[] = [];
    const notSent = await sendEach(items, problemOf, async (item) => void sent.push(item), () => {});
    return { sent, notSent };
  };
  it("doesn't send an item that has a problem, and says it wasn't sent", async () => {
    expect(await send(["lab 1", "twin a", "twin b"])).toEqual({ sent: ["lab 1"], notSent: ["twin a", "twin b"] });
  });
  it("sends every item without one", async () => {
    expect(await send(["lab 1", "lab 2"])).toEqual({ sent: ["lab 1", "lab 2"], notSent: [] });
  });
});

describe("the contents search, run when asked rather than on every edit", () => {
  const items = [
    { type: "page", item: { name: "Day 1", text: "loops and recursion" } },
    { type: "assignment", item: { name: "Day 1", description: "arrays" } },
  ];
  const search = searchContents(items, "recursion");
  it("passes what it found and not what it looked at without finding, by type and name", () => {
    expect(passesContents(search, "page", "Day 1")).toBe(true);
    expect(passesContents(search, "assignment", "Day 1")).toBe(false);
  });
  it("passes an item it hasn't looked at yet (created or renamed since), until it runs again", () => {
    expect(passesContents(search, "page", "Day 2")).toBe(true);
  });
  it("passes everything when there is no search", () => {
    expect(passesContents(undefined, "assignment", "Day 1")).toBe(true);
  });
});

describe("a checked item's course", () => {
  it("is the one that acts on it, whichever other courses share the list", async () => {
    const A = { send: vi.fn(async () => "A") };
    const B = { send: vi.fn(async () => "B") };
    const day1 = (courseName: string) => ({ courseName, moduleName: "01 - Intro", item: { name: "Day 1" } });
    // sent as the bar sends: one at a time, each by its own course
    const refs = [day1("B"), day1("A"), day1("B")];
    await updateEach(refs, (ref) => ofItsCourse({ A, B }, ref).send(), () => {});
    expect(A.send).toHaveBeenCalledTimes(1);
    expect(B.send).toHaveBeenCalledTimes(2);
  });
  it("is never another course when its own has left the list", () => {
    expect(() => ofItsCourse({ A: {} }, { courseName: "B" })).toThrow("B is not in the list");
    expect(() => ofItsCourse({ A: {} }, { courseName: "toString" })).toThrow();
  });
});

describe("an item whose changes are held for later", () => {
  it("is counted as held, not as to add or to sync, so the lines still add up", () => {
    expect(kindsOf(status({ differences: 2 }))).toEqual(["needsSync"]);
    expect(kindsOf({ ...status({ differences: 2 }), held: "01/11/2027" })).toEqual(["held"]);
    expect(kindsOf({ ...status({ status: "localOnly" }), held: "01/11/2027" })).toEqual(["held"]);
  });
  it("is not counted as held when nothing differs, and its errors and being unpublished still show", () => {
    expect(kindsOf({ ...status({}), held: "01/11/2027" })).toEqual([]);
    expect(kindsOf({ ...status({ differences: 1, unpublished: true, problem: "dates" }), held: "01/11/2027" })).toEqual(["held", "unpublished", "withErrors"]);
  });
});
