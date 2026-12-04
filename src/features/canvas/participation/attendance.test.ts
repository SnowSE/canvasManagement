import { describe, it, expect } from "vitest";
import { attendanceLine, isoDay, plotted } from "./attendance";

describe("attendanceLine", () => {
  it("is the share of marked students who came, a late one among them", () => {
    const [point] = attendanceLine([{ day: "2026-09-02", marks: { "100201": "present", "100202": "late", "100203": "absent", "100204": "absent" } }]);
    expect(point).toEqual({ day: "2026-09-02", present: 1, late: 1, absent: 2, rate: 0.5 });
  });
  it("has no rate for a day nobody was marked: a gap, not a zero", () => {
    const [point] = attendanceLine([{ day: "2026-09-04", marks: {} }]);
    expect(point.rate).toBeUndefined();
  });
});

describe("isoDay", () => {
  it("names a day as Roll Call does, by the clock's own date", () => {
    expect(isoDay(new Date(2026, 8, 2, 23, 30))).toBe("2026-09-02");
  });
});

describe("plotted", () => {
  const point = (day: string, rate?: number) => ({ day, present: 0, late: 0, absent: 0, rate });
  it("spreads the days across the box and leaves an unmarked day's place empty", () => {
    const marks = plotted([point("a", 1), point("b"), point("c", 0.5)], 200, 100);
    expect(marks.map(({ x, y }) => [x, y])).toEqual([[0, 0], [200, 50]]);
  });
  it("puts a lone day at the left edge", () => {
    expect(plotted([point("a", 0)], 200, 100)).toMatchObject([{ x: 0, y: 100 }]);
  });
});
