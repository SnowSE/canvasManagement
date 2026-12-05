import { describe, it, expect } from "vitest";
import { attendanceLine, DayAttendance, isoDay, markRefusal, plotted, smoothed, stretches, studentLines } from "./attendance";

describe("attendanceLine", () => {
  it("is the share of marked students who came, a late one among them", () => {
    const [point] = attendanceLine([{ day: "2026-09-02", marks: { "100201": "present", "100202": "late", "100203": "absent", "100204": "absent" } }]);
    expect(point).toMatchObject({ day: "2026-09-02", present: 1, late: 1, absent: 2, arranged: 0, rate: 0.5 });
  });
  it("tells an absence with a badge, arranged, from the rest in the day's mix", () => {
    const [point] = attendanceLine([{ day: "2026-09-02", marks: { "100201": "present", "100202": "late", "100203": "absent", "100204": "absent" }, badges: { "100204": ["ABSENT - PREARRANGED"] } }]);
    expect(point).toMatchObject({ absent: 2, arranged: 1, mix: { present: 0.25, late: 0.25, arranged: 0.25, absent: 0.25 } });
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
  const point = (day: string, rate?: number) => ({ day, present: 0, late: 0, absent: 0, arranged: 0, rate });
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
  // days with 4 students: all here; nobody marked; half here; none here (one of them by arrangement)
  const line = attendanceLine([
    { day: "a", marks: { "1": "present", "2": "present", "3": "present", "4": "late" } },
    { day: "b", marks: {} },
    { day: "c", marks: { "1": "present", "2": "present", "3": "absent", "4": "absent" } },
    { day: "d", marks: { "1": "absent", "2": "absent", "3": "absent", "4": "absent" }, badges: { "4": ["ABSENT - SPORTS"] } },
  ]);
  it("averages the last marked days' rates, an unmarked day staying a gap and not counting", () => {
    expect(smoothed(line, 2).map((p) => p.rate)).toEqual([1, undefined, 0.75, 0.25]);
  });
  it("averages the days' mixes the same way", () => {
    expect(smoothed(line, 2).at(-1)?.mix).toEqual({ present: 0.25, late: 0, arranged: 0.125, absent: 0.625 });
  });
  it("is the days' own rates over a window of one", () => {
    expect(smoothed(line, 1).map((p) => p.rate)).toEqual([1, undefined, 0.5, 0]);
  });
});

describe("stretches", () => {
  const mix = (present: number, late: number, arranged: number, absent: number) => ({ mix: { present, late, arranged, absent } });
  const marks = [
    { x: 0, y: 0, point: mix(1, 0, 0, 0) },
    { x: 10, y: 20, point: mix(0.5, 0.25, 0, 0.25) },
    { x: 30, y: 20, point: mix(0, 0, 1, 0) },
  ];
  it("runs each day's stretch from halfway back to halfway on, the ends stopping at the first and last day", () => {
    expect(stretches(marks).map((s) => s.path)).toEqual([
      [{ x: 0, y: 0 }, { x: 5, y: 10 }],
      [{ x: 5, y: 10 }, { x: 10, y: 20 }, { x: 20, y: 20 }],
      [{ x: 20, y: 20 }, { x: 30, y: 20 }],
    ]);
  });
  it("divides a stretch among the kinds of day in its mix, one after another, leaving out the ones with no share", () => {
    expect(stretches(marks)[1].parts).toEqual([
      { kind: "present", start: 0, share: 0.5 },
      { kind: "late", start: 0.5, share: 0.25 },
      { kind: "absent", start: 0.75, share: 0.25 },
    ]);
    expect(stretches(marks)[2].parts).toEqual([{ kind: "arranged", start: 0, share: 1 }]);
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
