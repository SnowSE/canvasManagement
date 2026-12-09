import { describe, expect, it } from "vitest";
import { firstByName, modulesByName } from "./byName";

describe("firstByName", () => {
  it("finds what a search from the start would: the first of two with a name", () => {
    const items = [{ id: 1, name: "Lab 1" }, { id: 2, name: "Lab 2" }, { id: 3, name: "Lab 1" }];
    const table = firstByName(items, (i) => i.name);
    for (const name of ["Lab 1", "Lab 2", "Lab 3"]) expect(table.get(name)).toBe(items.find((i) => i.name === name));
  });
});

describe("modulesByName", () => {
  it("is the modules holding an item of the name, in the modules' order, each once", () => {
    const table = modulesByName(["01", "02", "03"], [[{ name: "Day 1" }, { name: "Day 1" }], undefined, [{ name: "Day 1" }, { name: "Day 2" }]]);
    expect(table.get("Day 1")).toEqual(["01", "03"]);
    expect(table.get("Day 2")).toEqual(["03"]);
    expect(table.get("Day 3")).toBeUndefined();
  });
});
