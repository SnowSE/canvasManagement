import { describe, expect, it } from "vitest";
import { dropped } from "./draggingContext";

describe("what a drop carries", () => {
  const dragged = (courseName?: string) => JSON.stringify({ courseName, type: "page", item: { name: "Day 1", dueAt: "" }, sourceModuleName: "01 - Intro" });
  it("is the item dragged, within its own course", () => {
    expect(dropped(dragged("A"), "A")).toMatchObject({ type: "page", sourceModuleName: "01 - Intro" });
  });
  it("is nothing when the item came from another course: it is not moved there", () => {
    expect(dropped(dragged("A"), "B")).toBeUndefined();
  });
  it("is the item when no course is said (a lecture), and nothing when nothing was dragged", () => {
    expect(dropped(dragged(), "B")).toMatchObject({ type: "page" });
    expect(dropped("", "B")).toBeUndefined();
  });
});
