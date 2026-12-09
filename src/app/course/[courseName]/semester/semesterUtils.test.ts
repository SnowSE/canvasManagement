import { describe, expect, it } from "vitest";
import {
  buildSemesterWeeks,
  currentWeekIndex,
  flattenCalendarItems,
  gradingSummary,
  isNotPublishedInCanvas,
  moduleSpans,
  selectMajorAssignments,
  SemesterItem,
  summarizeDescription,
} from "./semesterUtils";
import { DayOfWeek } from "@/features/local/course/localCourseSettings";
import { LocalAssignment } from "@/features/local/assignments/models/localAssignment";
import { LocalQuiz } from "@/features/local/quizzes/models/localQuiz";
import { CanvasAssignment } from "@/features/canvas/models/assignments/canvasAssignment";
import { CanvasQuiz } from "@/features/canvas/models/quizzes/canvasQuizModel";
import { CanvasPage } from "@/features/canvas/models/pages/canvasPageModel";
import { CalendarItemsInterface } from "../context/calendarItemsContext";

const item = (
  name: string,
  due: Date,
  extra: Partial<SemesterItem> = {},
): SemesterItem => ({
  type: "assignment",
  moduleName: "01 Intro",
  name,
  due,
  points: 10,
  ...extra,
});

// a Wednesday start, MWF, two holidays: Labor Day (a Monday) and a Thursday
const startDate = new Date(2026, 7, 26, 0, 0, 0); // Wed Aug 26
const endDate = new Date(2026, 8, 18, 23, 59, 59); // Fri Sep 18
const base = {
  startDate,
  endDate,
  daysOfWeek: [DayOfWeek.Monday, DayOfWeek.Wednesday, DayOfWeek.Friday],
  holidays: [
    { name: "Labor Day", days: ["09/07/2026"] },
    { name: "Founders Day", days: ["09/10/2026"] },
  ],
  lectureWeeks: [
    {
      weekName: "week-01",
      lectures: [
        { name: "Welcome", date: "08/26/2026", content: "" },
        { name: "Saturday review", date: "08/29/2026", content: "" },
      ],
    },
  ],
};

describe("buildSemesterWeeks", () => {
  it("covers the start week through the end week, numbered like the rest of the app", () => {
    const { weeks } = buildSemesterWeeks({ ...base, items: [] });
    expect(weeks.map((w) => w.number)).toEqual([1, 2, 3, 4]);
    expect(weeks[0].start.getDay()).toBe(0);
    expect(weeks[0].start.getDate()).toBe(23); // Sunday Aug 23
    expect(weeks[3].end.getDate()).toBe(19); // Saturday Sep 19
  });

  it("lists meeting days with their lecture or holiday, plus a lecture on another day", () => {
    const { weeks } = buildSemesterWeeks({ ...base, items: [] });
    const first = weeks[0].days;
    // Monday 8/24 is before the first day, so not a meeting
    expect(first.map((d) => d.dateKey)).toEqual([
      "08/26/2026",
      "08/28/2026",
      "08/29/2026",
    ]);
    expect(first[0].lecture?.name).toBe("Welcome");
    expect(first[2]).toMatchObject({ isMeetingDay: false });
    expect(first[2].lecture?.name).toBe("Saturday review");
    // nor is Monday 9/21, after the last day (Fri 9/18 is the last meeting)
    expect(weeks[3].days.map((d) => d.dateKey).at(-1)).toBe("09/18/2026");
    const third = weeks[2];
    expect(third.days[0].holidays).toEqual(["Labor Day"]);
    // a holiday on a non-meeting day still marks the week
    expect(third.holidays).toEqual(["Labor Day", "Founders Day"]);
  });

  it("puts each item in the week it is due, in due order, and keeps the rest aside", () => {
    const { weeks, before, after } = buildSemesterWeeks({
      ...base,
      items: [
        item("late in week 2", new Date(2026, 8, 5, 23, 59)),
        item("early in week 2", new Date(2026, 7, 30, 0, 0)),
        item("too early", new Date(2026, 7, 1)),
        item("too late", new Date(2026, 9, 1)),
      ],
    });
    expect(weeks[1].items.map((i) => i.name)).toEqual([
      "early in week 2",
      "late in week 2",
    ]);
    expect(before.map((i) => i.name)).toEqual(["too early"]);
    expect(after.map((i) => i.name)).toEqual(["too late"]);
  });

  it("keeps week numbers across a daylight saving change", () => {
    const { weeks } = buildSemesterWeeks({
      ...base,
      startDate: new Date(2026, 9, 21),
      endDate: new Date(2026, 10, 20),
      items: [],
    });
    expect(weeks.map((w) => w.number)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("currentWeekIndex", () => {
  const { weeks } = buildSemesterWeeks({ ...base, items: [] });
  it("finds the week holding today, Sunday and Saturday included", () => {
    expect(currentWeekIndex(weeks, new Date(2026, 7, 30, 8))).toBe(1);
    expect(currentWeekIndex(weeks, new Date(2026, 8, 5, 23))).toBe(1);
  });
  it("is -1 outside the term", () => {
    expect(currentWeekIndex(weeks, new Date(2026, 11, 25))).toBe(-1);
  });
});

describe("moduleSpans", () => {
  it("spans each module from its first item's week to its last, in start order", () => {
    const { weeks } = buildSemesterWeeks({
      ...base,
      items: [
        item("b1", new Date(2026, 8, 9), { moduleName: "02 Later" }),
        item("a1", new Date(2026, 7, 26)),
        item("a2", new Date(2026, 8, 2)),
        item("a3", new Date(2026, 8, 16)),
      ],
    });
    expect(moduleSpans(weeks)).toEqual([
      { moduleName: "01 Intro", firstWeek: 0, lastWeek: 3, itemCount: 3 },
      { moduleName: "02 Later", firstWeek: 2, lastWeek: 2, itemCount: 1 },
    ]);
  });
});

describe("selectMajorAssignments", () => {
  const d = (day: number) => new Date(2026, 8, day);
  it("keeps assignments worth at least twice the median, in due order", () => {
    const items = [
      item("small 1", d(1), { points: 10 }),
      item("small 2", d(2), { points: 10 }),
      item("small 3", d(3), { points: 10 }),
      item("final", d(20), { points: 100 }),
      item("midterm", d(10), { points: 20 }),
      item("quiz", d(4), { type: "quiz", points: 500 }),
      item("extra credit", d(5), { points: 0 }),
    ];
    expect(selectMajorAssignments(items).map((i) => i.name)).toEqual([
      "midterm",
      "final",
    ]);
  });

  it("falls back to the ones worth most when none stands out", () => {
    const items = Array.from({ length: 10 }, (_, i) =>
      item(`a${i}`, d(i + 1), { points: 10 + i }),
    );
    const chosen = selectMajorAssignments(items, 3);
    expect(chosen.map((i) => i.name)).toEqual(["a7", "a8", "a9"]);
  });

  it("is empty with no scored assignments", () => {
    expect(selectMajorAssignments([item("x", d(1), { points: 0 })])).toEqual([]);
  });
});

describe("summarizeDescription", () => {
  it("skips headings, lone links and code to the first prose paragraph", () => {
    const md = [
      "# Big Project",
      "",
      "[Accept the assignment](insert_classroom_url)",
      "",
      "```bash",
      "echo not this one either at all here",
      "```",
      "",
      "Build a **key-value** store with [etcd](https://etcd.io) in mind,",
      "using `PUT` and _GET_.",
      "",
      "Second paragraph.",
    ].join("\n");
    expect(summarizeDescription(md)).toBe(
      "Build a key-value store with etcd in mind, using PUT and GET.",
    );
  });

  it("cuts long text at a word with an ellipsis", () => {
    const md = "word ".repeat(100);
    const summary = summarizeDescription(md, 50);
    expect(summary.length).toBeLessThanOrEqual(51);
    expect(summary.endsWith("word…")).toBe(true);
  });

  it("is empty when there is no prose", () => {
    expect(summarizeDescription("## Rubric\n\n- 10pts: done")).toBe("");
  });
});

describe("isNotPublishedInCanvas", () => {
  const canvas = {
    assignments: [
      { name: "Live", published: true },
      { name: "Hidden", published: false },
    ] as CanvasAssignment[],
    quizzes: [{ title: "Quiz 1" }] as CanvasQuiz[],
    pages: [{ title: "Syllabus", published: true }] as CanvasPage[],
  };

  it("is false when published and true when unpublished or missing", () => {
    expect(isNotPublishedInCanvas("assignment", "Live", canvas)).toBe(false);
    expect(isNotPublishedInCanvas("assignment", "Hidden", canvas)).toBe(true);
    expect(isNotPublishedInCanvas("assignment", "Nowhere", canvas)).toBe(true);
    expect(isNotPublishedInCanvas("page", "Syllabus", canvas)).toBe(false);
    // a quiz with no published flag counts as unpublished, as the calendar has it
    expect(isNotPublishedInCanvas("quiz", "Quiz 1", canvas)).toBe(true);
  });

  it("claims nothing while that list hasn't loaded", () => {
    expect(isNotPublishedInCanvas("assignment", "Live", {})).toBeUndefined();
    expect(
      isNotPublishedInCanvas("quiz", "Quiz 1", { assignments: canvas.assignments }),
    ).toBeUndefined();
  });
});

describe("gradingSummary", () => {
  it("counts and totals each group's assignments and quizzes, with a row for the ungrouped", () => {
    const groups = [
      { id: "1", name: "Assignments", weight: 60 },
      { id: "2", name: "Quizzes", weight: 40 },
    ];
    const d = new Date(2026, 8, 1);
    const rows = gradingSummary(groups, [
      item("a", d, { groupName: "Assignments", points: 10 }),
      item("b", d, { groupName: "Assignments", points: 15 }),
      item("q", d, { type: "quiz", groupName: "Quizzes", points: 5 }),
      item("p", d, { type: "page", points: undefined }),
      item("stray", d, { groupName: "Gone", points: 3 }),
    ]);
    expect(rows).toEqual([
      { name: "Assignments", weight: 60, itemCount: 2, totalPoints: 25 },
      { name: "Quizzes", weight: 40, itemCount: 1, totalPoints: 5 },
      { name: "No assignment group", itemCount: 1, totalPoints: 3 },
    ]);
  });
});

describe("flattenCalendarItems", () => {
  it("lists each item once with its points, skipping schedule batches", () => {
    const assignment = {
      name: "Essay",
      description: "Write it.",
      dueAt: "09/04/2026 23:59:00",
      localAssignmentGroupName: "Assignments",
      submissionTypes: [],
      allowedFileUploadExtensions: [],
      rubric: [
        { label: "Content", points: 8 },
        { label: "Style", points: 2 },
        { label: "Bonus (Extra Credit)", points: 5 },
      ],
    } as LocalAssignment;
    const quiz = {
      name: "Quiz 1",
      description: "",
      dueAt: "09/04/2026 23:59:00",
      questions: [{ points: 2 }, { points: 3 }],
    } as unknown as LocalQuiz;
    const days: CalendarItemsInterface = {
      "09/04/2026": {
        "01 Intro": {
          assignments: [assignment],
          quizzes: [quiz],
          pages: [{ name: "Notes", text: "", dueAt: "09/04/2026 12:00:00" }],
        },
      },
      "09/09/2026": {
        "01 Intro": {
          assignments: [],
          quizzes: [],
          pages: [],
          scheduledAssignments: [
            { assignment, entry: { date: "09/09/2026", students: ["1"] } },
          ],
        },
      },
    };
    const items = flattenCalendarItems(days);
    expect(items.map((i) => [i.type, i.name, i.points])).toEqual([
      ["assignment", "Essay", 10],
      ["quiz", "Quiz 1", 5],
      ["page", "Notes", undefined],
    ]);
    expect(items[0].groupName).toBe("Assignments");
    expect(items[0].due.getDate()).toBe(4);
  });
});
