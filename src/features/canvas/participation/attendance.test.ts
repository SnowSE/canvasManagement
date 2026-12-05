import { describe, it, expect } from "vitest";
import { attendanceLine, DayAttendance, isoDay, markRefusal, plotted, smoothed, studentLines } from "./attendance";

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

describe("studentLines", () => {
  const days: DayAttendance[] = [
    { day: "2026-09-02", marks: { "100201": "present", "100202": "absent" }, badges: { "100202": ["ABSENT - PREARRANGED"] } },
    { day: "2026-09-04", marks: {} },
    { day: "2026-09-09", marks: { "100201": "absent", "100202": "late" } },
    { day: "2026-09-11", marks: { "100201": "late" } },
  ];
  it("averages each student's last marked days, a late one counting as there", () => {
    const [priya] = studentLines(days, 2);
    expect(priya.days.map((d) => d.rate)).toEqual([1, undefined, 0.5, 0.5]);
    expect(studentLines(days, 3)[0].days.at(-1)?.rate).toBeCloseTo(2 / 3);
  });
  it("leaves a gap where the student was not marked, and averages past it", () => {
    const owen = studentLines(days, 5)[1];
    expect(owen.days.map((d) => d.rate)).toEqual([0, undefined, 0.5, undefined]);
  });
  it("counts each kind of day, an absence with a badge as arranged", () => {
    expect(studentLines(days, 5)).toMatchObject([
      { id: "100201", present: 1, late: 1, absent: 1, arranged: 0 },
      { id: "100202", present: 0, late: 1, absent: 1, arranged: 1 },
    ]);
  });
});

describe("smoothed", () => {
  const point = (rate?: number) => ({ day: "d", present: 0, late: 0, absent: 0, rate });
  it("averages the last marked days' rates, an unmarked day staying a gap and not counting", () => {
    expect(smoothed([point(1), point(), point(0.5), point(0)], 2).map((p) => p.rate)).toEqual([1, undefined, 0.75, 0.25]);
  });
  it("is the days' own rates over a window of one", () => {
    expect(smoothed([point(1), point(0.5)], 1).map((p) => p.rate)).toEqual([1, 0.5]);
  });
});

describe("markRefusal", () => {
  const days = ["2026-09-02", "2026-09-04"];
  it("lets today's class be marked", () => {
    expect(markRefusal(days, "2026-09-04", "2026-09-04", false)).toBeUndefined();
  });
  it("refuses an earlier day unless the past is asked for by name", () => {
    expect(markRefusal(days, "2026-09-04", "2026-09-02", false)).toContain("past day");
    expect(markRefusal(days, "2026-09-04", "2026-09-02", true)).toBeUndefined();
  });
  it("refuses a day that is not a class day so far, however it is asked", () => {
    expect(markRefusal(days, "2026-09-04", "2026-09-03", true)).toContain("not one of the course's class days");
    expect(markRefusal(days, "2026-09-04", "2026-09-09", false)).toContain("not one of the course's class days");
  });
  it("refuses today asked for as a past day: the two must agree", () => {
    expect(markRefusal(days, "2026-09-04", "2026-09-04", true)).toContain("is today");
  });
});
