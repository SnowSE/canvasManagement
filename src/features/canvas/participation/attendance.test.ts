import { describe, it, expect } from "vitest";
import { together, rollCallAmong, asksAgainIn, asksPastDay, chosenAfterMark, attendanceLine, DayAttendance, isoDay, markRefusal, marksOverwritten, nearestLine, pickAt, picked, plotted, pointAt, smoothed, stretches, studentLines } from "./attendance";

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

describe("the discount for lateness", () => {
  const days: DayAttendance[] = [
    { day: "2026-09-02", marks: { "100201": "late", "100202": "present" } },
    { day: "2026-09-04", marks: { "100201": "present", "100202": "present" } },
  ];
  it("makes a late day count for that much less, in the class's line", () => {
    expect(attendanceLine(days, 0.2).map((p) => p.rate)).toEqual([0.9, 1]);
    expect(attendanceLine(days, 1)[0].rate).toBe(0.5);
  });
  it("and in a student's running average, the mix still telling late from here", () => {
    const [student] = studentLines(days, 2, 0.2);
    expect(student.days.map((d) => d.rate)).toEqual([0.8, 0.9]);
    expect(student.days[1].mix).toEqual({ present: 0.5, late: 0.5, arranged: 0, absent: 0 });
  });
});

describe("smoothed", () => {
  // days with 4 students: all here (one late); nobody marked; half here; none here (one of them by arrangement)
  const days: DayAttendance[] = [
    { day: "a", marks: { "1": "present", "2": "present", "3": "present", "4": "late" } },
    { day: "b", marks: {} },
    { day: "c", marks: { "1": "present", "2": "present", "3": "absent", "4": "absent" } },
    { day: "d", marks: { "1": "absent", "2": "absent", "3": "absent", "4": "absent" }, badges: { "4": ["ABSENT - SPORTS"] } },
  ];
  it("averages the last marked days' rates, an unmarked day staying a gap and not counting", () => {
    expect(smoothed(attendanceLine(days), 2).map((p) => p.rate)).toEqual([1, undefined, 0.75, 0.25]);
  });
  it("averages the days' mixes the same way", () => {
    expect(smoothed(attendanceLine(days), 2).at(-1)?.mix).toEqual({ present: 0.25, late: 0, arranged: 0.125, absent: 0.625 });
  });
  it("is the days' own rates over a window of one", () => {
    expect(smoothed(attendanceLine(days), 1).map((p) => p.rate)).toEqual([1, undefined, 0.5, 0]);
  });
  it("counts a late day for less by the discount", () => {
    expect(smoothed(attendanceLine(days), 1, 0.2)[0].rate).toBeCloseTo(0.95);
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

describe("nearestLine", () => {
  // two lines that run together along the top, then one falls away; a third along the bottom
  const lines = [
    { id: "a", marks: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }] },
    { id: "b", marks: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 100 }] },
    { id: "c", marks: [{ x: 0, y: 180 }, { x: 200, y: 180 }] },
  ];
  it("is the line passing nearest the pointer, between its days as well as on them", () => {
    expect(nearestLine(lines, { x: 150, y: 52 }, 8)).toBe("b");
    expect(nearestLine(lines, { x: 150, y: 176 }, 8)).toBe("c");
  });
  it("is none when no line passes within reach", () => {
    expect(nearestLine(lines, { x: 50, y: 90 }, 8)).toBeUndefined();
    expect(nearestLine(lines, { x: 230, y: 180 }, 8)).toBeUndefined();
  });
  it("stays with the line already picked where lines run together", () => {
    expect(nearestLine(lines, { x: 50, y: 2 }, 8)).toBe("a");
    expect(nearestLine(lines, { x: 50, y: 2 }, 8, "b")).toBe("b");
  });
  it("leaves the picked line for one that is clearly nearer", () => {
    expect(nearestLine(lines, { x: 190, y: 3 }, 8, "b")).toBe("a");
  });
  it("picks a line with a single day by that day", () => {
    expect(nearestLine([{ id: "d", marks: [{ x: 10, y: 10 }] }], { x: 12, y: 12 }, 8)).toBe("d");
  });
});

describe("marksOverwritten", () => {
  const day = (mark?: "present" | "late" | "absent", badges: string[] = []) => ({ day: "2026-09-02", mark, badges });
  it("is nothing for a day nobody is marked yet", () => {
    expect(marksOverwritten([day(), day()], "present", false)).toBe(0);
  });
  it("counts the marks already taken that would become something else", () => {
    expect(marksOverwritten([day("present"), day("late"), day("absent"), day()], "present", false)).toBe(2);
  });
  it("counts every mark taken when the day is cleared", () => {
    expect(marksOverwritten([day("present"), day()], null, false)).toBe(1);
  });
  it("tells an arranged absence from a plain one", () => {
    expect(marksOverwritten([day("absent", ["ABSENT - PREARRANGED"]), day("absent")], "absent", false)).toBe(1);
    expect(marksOverwritten([day("absent", ["ABSENT - PREARRANGED"]), day("absent")], "absent", true)).toBe(1);
  });
});

describe("picking a student", () => {
  it("shows the one pointed at, else the one kept by a click", () => {
    const kept = pickAt({}, "a");
    expect(picked(kept)).toBe("a");
    expect(picked(pointAt(kept, "b"))).toBe("b");
    expect(picked(pointAt(pointAt(kept, "b"), undefined))).toBe("a");
  });
  it("shows nobody once the kept one is clicked again, though the pointer is still on them", () => {
    const off = pickAt(pointAt(pickAt(pointAt({}, "a"), "a"), "a"), "a");
    expect(picked(off)).toBeUndefined();
    // the pointer stirring on the same student does not light them again
    expect(picked(pointAt(off, "a"))).toBeUndefined();
  });
  it("points again once the pointer has been elsewhere", () => {
    const off = pickAt(pickAt({}, "a"), "a");
    expect(picked(pointAt(off, "b"))).toBe("b");
    expect(picked(pointAt(pointAt(off, undefined), "a"))).toBe("a");
  });
  it("keeps nobody after a click on no student", () => {
    expect(picked(pickAt(pickAt({}, "a"), undefined))).toBeUndefined();
  });
});

describe("the cell chosen after a mark is saved", () => {
  const ids = ["100201", "100202", "100203"];
  const sent = { studentId: "100201", day: "2026-09-02" };
  it("is the next student's, the same day", () => {
    expect(chosenAfterMark(sent, sent, ids, true)).toEqual({ studentId: "100202", day: "2026-09-02" });
  });
  it("stays where the user chose while the mark was saving", () => {
    const other = { studentId: "100203", day: "2026-09-02" };
    expect(chosenAfterMark(other, sent, ids, true)).toBe(other);
    expect(chosenAfterMark(undefined, sent, ids, true)).toBeUndefined();
  });
  it("stays put with moving on unticked, after the last student, and after a mark for everyone", () => {
    expect(chosenAfterMark(sent, sent, ids, false)).toBe(sent);
    const last = { studentId: "100203", day: "2026-09-02" };
    expect(chosenAfterMark(last, last, ids, true)).toBe(last);
    const everyone = { studentId: null, day: "2026-09-02" };
    expect(chosenAfterMark(everyone, everyone, ids, true)).toBe(everyone);
  });
});

describe("a mark left on the screen overnight", () => {
  const classDays = ["2026-09-02", "2026-09-04"];
  it("is refused for a past day that isn't said to be one", () => {
    expect(markRefusal(classDays, "2026-09-04", "2026-09-02", false)).toMatch(/past day/);
  });
  it("goes through for a past day, which the pane says is one, and for today", () => {
    expect(asksPastDay("2026-09-02", "2026-09-04")).toBe(true);
    expect(asksPastDay("2026-09-04", "2026-09-04")).toBe(false);
    expect(markRefusal(classDays, "2026-09-04", "2026-09-02", asksPastDay("2026-09-02", "2026-09-04"))).toBeUndefined();
    expect(markRefusal(classDays, "2026-09-04", "2026-09-04", asksPastDay("2026-09-04", "2026-09-04"))).toBeUndefined();
  });
});

describe("students with no mark yet", () => {
  it("have a row all the same, so that they can be marked", () => {
    const lines = studentLines([{ day: "2026-09-02", marks: { "100201": "present" }, unmarked: ["100202"] }], 5);
    expect(lines.map((l) => l.id)).toEqual(["100201", "100202"]);
    expect(lines[1].days).toEqual([{ day: "2026-09-02", badges: [] }]);
  });
});

describe("pointing", () => {
  it("is the same picking when nothing changed, so nothing is drawn again", () => {
    const at = pointAt({}, "a");
    expect(pointAt(at, "a")).toBe(at);
  });
});

describe("together", () => {
  it("is every course's class days in order, the same student in two courses kept apart", () => {
    const days = together([
      { course: "A", days: [{ day: "2026-09-03", marks: { "100201": "present" }, badges: { "100201": [] }, unmarked: ["100202"] }] },
      { course: "B", days: [{ day: "2026-09-02", marks: { "100201": "absent" } }, { day: "2026-09-03", marks: { "100201": "late" } }] },
    ]);
    expect(days).toEqual([
      { day: "2026-09-02", marks: { "B/100201": "absent" }, badges: {}, unmarked: [] },
      { day: "2026-09-03", marks: { "A/100201": "present", "B/100201": "late" }, badges: { "A/100201": [] }, unmarked: ["A/100202"] },
    ]);
    expect(studentLines(days, 1).map((s) => s.id)).toEqual(["B/100201", "A/100201", "A/100202"]);
  });
});

describe("Roll Call's assignment among a course's", () => {
  it("is the one that opens Roll Call, whatever it is called; none when no assignment does", () => {
    const others = [{ id: 1 }, { id: 2, external_tool_tag_attributes: { url: "https://rollcall.instructure.com.example.com/launch" } }];
    expect(rollCallAmong([...others, { id: 3, external_tool_tag_attributes: { url: "https://rollcall.instructure.com/launch" } }])?.id).toBe(3);
    expect(rollCallAmong(others)).toBeUndefined();
  });
});

describe("asking Roll Call again for its assignment, unasked", () => {
  it("is every three minutes for half an hour, then stops until Set up attendance is clicked", () => {
    expect(asksAgainIn(0)).toBe(180000);
    expect(asksAgainIn(9)).toBe(180000);
    expect(asksAgainIn(10)).toBeUndefined();
  });
});
