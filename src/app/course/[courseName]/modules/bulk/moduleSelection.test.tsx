// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { ModuleSelectionProvider, useModuleSelection } from "./moduleSelection";

describe("the module list's counts follow its modules", () => {
  it("a module gone from the list (deleted or renamed) leaves the counts and what Select all selects", () => {
    const { result } = renderHook(() => useModuleSelection(), { wrapper: ModuleSelectionProvider });
    const day1 = { type: "page" as const, item: { name: "Day 1" }, moduleName: "01 - Intro" };
    act(() => result.current.report("01 - Intro", [day1] as never, ["notInCanvas"], ["page"], { name: 1, contents: 1 }));
    expect(result.current.typeCount("page")).toBe(1);
    expect(result.current.visible).toHaveLength(1);
    act(() => result.current.forget("01 - Intro"));
    expect(result.current.typeCount("page")).toBe(0);
    expect(result.current.visible).toHaveLength(0);
    expect(result.current.searchCount("name")).toBe(0);
  });
});
