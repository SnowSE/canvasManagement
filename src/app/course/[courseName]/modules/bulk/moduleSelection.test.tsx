// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { ModuleSelectionProvider, useModuleList, useModuleSelection } from "./moduleSelection";

describe("the module list's counts follow its modules", () => {
  it("a module gone from the list (deleted or renamed) leaves the counts and what Select all selects", () => {
    const { result } = renderHook(() => useModuleSelection(), { wrapper: ModuleSelectionProvider });
    const day1 = { courseName: "A", type: "page" as const, item: { name: "Day 1" }, moduleName: "01 - Intro" };
    act(() => result.current.report("01 - Intro", [day1] as never, ["notInCanvas"], ["page"], { name: 1, contents: 1 }));
    expect(result.current.typeCount("page")).toBe(1);
    expect(result.current.visible).toHaveLength(1);
    act(() => result.current.forget("01 - Intro"));
    expect(result.current.typeCount("page")).toBe(0);
    expect(result.current.visible).toHaveLength(0);
    expect(result.current.searchCount("name")).toBe(0);
  });
  it("two courses' items of the same module and name are checked apart", () => {
    const { result } = renderHook(() => useModuleSelection(), { wrapper: ModuleSelectionProvider });
    const day1 = (courseName: string) => ({ courseName, type: "page" as const, item: { name: "Day 1" }, moduleName: "01 - Intro" }) as never;
    act(() => result.current.report("A/01 - Intro", [day1("A")], [], ["page"], { name: 1, contents: 1 }));
    act(() => result.current.report("B/01 - Intro", [day1("B")], [], ["page"], { name: 1, contents: 1 }));
    act(() => result.current.toggle(day1("B")));
    expect(result.current.isSelected(day1("A"))).toBe(false);
    expect(result.current.selected).toEqual([day1("B")]);
    expect(result.current.typeCount("page")).toBe(2);
  });
  it("a module is not redrawn by another module's report or a course joining, only by what it is asked to show or what is checked", () => {
    let draws = 0;
    const { result } = renderHook(
      () => {
        draws++;
        return useModuleList();
      },
      { wrapper: ModuleSelectionProvider },
    );
    const all = renderHook(() => ({ list: useModuleList(), bar: useModuleSelection() }), { wrapper: ModuleSelectionProvider }).result;
    const day1 = { courseName: "A", type: "page" as const, item: { name: "Day 1" }, moduleName: "01 - Intro" } as never;
    const before = draws;
    act(() => result.current.report("A/01 - Intro", [day1], ["needsSync"], ["page"], { name: 1, contents: 1 }));
    act(() => result.current.join("A", { ready: true, moduleNames: ["01 - Intro"] } as never));
    expect(draws).toBe(before);
    act(() => result.current.toggle(day1));
    expect(draws).toBe(before + 1);
    expect(result.current.isSelected(day1)).toBe(true);
    // and the bar, reading all of it, hears of a report
    act(() => all.current.list.report("A/01 - Intro", [day1], ["needsSync"], ["page"], { name: 1, contents: 1 }));
    expect(all.current.bar.typeCount("page")).toBe(1);
    const asked = all.current.list;
    act(() => all.current.bar.toggleKind("needsSync"));
    expect(all.current.list).not.toBe(asked);
    expect(all.current.list.filter.kinds).toEqual(["needsSync"]);
  });
});
