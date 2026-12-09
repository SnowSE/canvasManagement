import { CalendarItemsInterface } from "../context/calendarItemsContext";
import { getWeekNumber } from "../calendar/calendarMonthUtils";
import {
  CanvasItemLists,
  findCanvasItem,
} from "../calendar/day/findCanvasItem";
import { assignmentPoints } from "@/features/local/assignments/models/utils/assignmentPointsUtils";
import { quizPointTotal } from "@/features/local/quizzes/models/quizPoints";
import { LocalAssignmentGroup } from "@/features/local/assignments/models/localAssignmentGroup";
import {
  DayOfWeek,
  getDayOfWeek,
} from "@/features/local/course/localCourseSettings";
import { Lecture } from "@/features/local/lectures/lectureModel";
import { getLectureForDay } from "@/features/local/utils/lectureUtils";
import {
  getDateFromString,
  getDateOnlyMarkdownString,
} from "@/features/local/utils/timeUtils";

export type SemesterItemType = "assignment" | "quiz" | "page";

/** One assignment, quiz or page, by its due date (a page's is its ordering date). */
export interface SemesterItem {
  type: SemesterItemType;
  moduleName: string;
  name: string;
  due: Date;
  /** what it's out of; undefined for a page */
  points?: number;
  groupName?: string;
  description?: string;
}

export interface SemesterDay {
  date: Date;
  /** M/D/YYYY key, as the calendar and lecture files use */
  dateKey: string;
  isMeetingDay: boolean;
  lecture?: Lecture;
  holidays: string[];
}

export interface SemesterWeek {
  number: number;
  /** the Sunday the week starts on, at noon */
  start: Date;
  /** the Saturday it ends on, at noon */
  end: Date;
  /** class meetings within the term, plus any other day that has a lecture */
  days: SemesterDay[];
  /** due this week, in due order */
  items: SemesterItem[];
  /** every holiday that falls in the week, class day or not */
  holidays: string[];
}

export interface SemesterSchedule {
  weeks: SemesterWeek[];
  /** due before the first week or after the last */
  before: SemesterItem[];
  after: SemesterItem[];
}

const noonOf = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12, 0, 0);
const dateKeyOf = (date: Date) => getDateOnlyMarkdownString(date);

/** Every item in the calendar's items-by-day, once (an assignment's Schedule batches aren't repeated). */
export function flattenCalendarItems(
  itemsByDay: CalendarItemsInterface,
): SemesterItem[] {
  return Object.values(itemsByDay).flatMap((modules) =>
    Object.entries(modules).flatMap(([moduleName, bucket]) => [
      ...bucket.assignments.map((a) => ({
        type: "assignment" as const,
        moduleName,
        name: a.name,
        dueAt: a.dueAt,
        points: assignmentPoints(a.rubric),
        groupName: a.localAssignmentGroupName,
        description: a.description,
      })),
      ...bucket.quizzes.map((q) => ({
        type: "quiz" as const,
        moduleName,
        name: q.name,
        dueAt: q.dueAt,
        points: quizPointTotal(q.questions),
        groupName: q.localAssignmentGroupName,
        description: q.description,
      })),
      ...bucket.pages.map((p) => ({
        type: "page" as const,
        moduleName,
        name: p.name,
        dueAt: p.dueAt,
        points: undefined,
        groupName: undefined,
        description: undefined,
      })),
    ]).flatMap(({ dueAt, ...rest }) => {
      const due = getDateFromString(dueAt);
      return due ? [{ ...rest, due }] : [];
    }),
  );
}

const byDue = (a: SemesterItem, b: SemesterItem) =>
  a.due.getTime() - b.due.getTime() || a.name.localeCompare(b.name);

/**
 * The term as weeks, Sunday to Saturday, from the week holding the start date
 * through the week holding the end date, numbered the way the rest of the app
 * numbers them (getWeekNumber, the modules pane's "Wed Week 3").
 */
export function buildSemesterWeeks({
  startDate,
  endDate,
  daysOfWeek,
  holidays,
  lectureWeeks,
  items,
}: {
  startDate: Date;
  endDate: Date;
  daysOfWeek: DayOfWeek[];
  holidays: { name: string; days: string[] }[];
  lectureWeeks: { weekName: string; lectures: Lecture[] }[];
  items: SemesterItem[];
}): SemesterSchedule {
  const holidaysByDay = new Map<string, string[]>();
  for (const holiday of holidays)
    for (const day of holiday.days) {
      const date = getDateFromString(day);
      if (!date) continue;
      const key = dateKeyOf(date);
      holidaysByDay.set(key, [...(holidaysByDay.get(key) ?? []), holiday.name]);
    }

  const firstSunday = addDays(noonOf(startDate), -startDate.getDay());
  const firstDay = noonOf(startDate);
  const lastDay = noonOf(endDate);
  const weeks: SemesterWeek[] = [];
  const weekIndexByDay = new Map<string, number>();
  for (let sunday = firstSunday; sunday <= lastDay; sunday = addDays(sunday, 7)) {
    const allDays = Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
    allDays.forEach((d) => weekIndexByDay.set(dateKeyOf(d), weeks.length));
    const days = allDays.flatMap((date): SemesterDay[] => {
      // a class day before the first day or after the last isn't a meeting
      const inTerm = date >= firstDay && date <= lastDay;
      const isMeetingDay = inTerm && daysOfWeek.includes(getDayOfWeek(date));
      const lecture = getLectureForDay(lectureWeeks, date);
      if (!isMeetingDay && !lecture) return [];
      return [
        {
          date,
          dateKey: dateKeyOf(date),
          isMeetingDay,
          lecture,
          holidays: holidaysByDay.get(dateKeyOf(date)) ?? [],
        },
      ];
    });
    weeks.push({
      // midweek, so a daylight saving change can't tip it into a neighbour
      number: getWeekNumber(startDate, addDays(sunday, 3)),
      start: sunday,
      end: allDays[6],
      days,
      items: [],
      holidays: [
        ...new Set(allDays.flatMap((d) => holidaysByDay.get(dateKeyOf(d)) ?? [])),
      ],
    });
  }

  const before: SemesterItem[] = [];
  const after: SemesterItem[] = [];
  for (const item of [...items].sort(byDue)) {
    const index = weekIndexByDay.get(dateKeyOf(item.due));
    if (index !== undefined) weeks[index].items.push(item);
    else if (item.due < firstSunday) before.push(item);
    else after.push(item);
  }
  return { weeks, before, after };
}

/** The week holding `today`, as an index into `weeks`; -1 outside the term. */
export function currentWeekIndex(weeks: SemesterWeek[], today: Date) {
  const key = dateKeyOf(today);
  return weeks.findIndex((w) =>
    Array.from({ length: 7 }, (_, i) => dateKeyOf(addDays(w.start, i))).includes(key),
  );
}

export interface ModuleSpan {
  moduleName: string;
  /** indexes into the weeks, inclusive */
  firstWeek: number;
  lastWeek: number;
  itemCount: number;
}

/** Each module as a band from the week of its earliest item to the week of its latest, in start order. */
export function moduleSpans(weeks: SemesterWeek[]): ModuleSpan[] {
  const spans = new Map<string, ModuleSpan>();
  weeks.forEach((week, index) =>
    week.items.forEach((item) => {
      const span = spans.get(item.moduleName);
      if (!span)
        spans.set(item.moduleName, {
          moduleName: item.moduleName,
          firstWeek: index,
          lastWeek: index,
          itemCount: 1,
        });
      else {
        span.lastWeek = index;
        span.itemCount += 1;
      }
    }),
  );
  return [...spans.values()].sort(
    (a, b) =>
      a.firstWeek - b.firstWeek ||
      a.lastWeek - b.lastWeek ||
      a.moduleName.localeCompare(b.moduleName),
  );
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * The assignments that carry the term: worth at least twice the median
 * assignment (of those worth anything), or, when none is, the eight worth
 * most. In due order.
 */
export function selectMajorAssignments(
  items: SemesterItem[],
  fallbackCount = 8,
): SemesterItem[] {
  const scored = items.filter(
    (i) => i.type === "assignment" && (i.points ?? 0) > 0,
  );
  if (scored.length === 0) return [];
  const threshold = 2 * median(scored.map((i) => i.points!));
  const major = scored.filter((i) => i.points! >= threshold);
  const chosen =
    major.length > 0
      ? major
      : [...scored]
          .sort((a, b) => b.points! - a.points! || byDue(a, b))
          .slice(0, fallbackCount);
  return [...chosen].sort(byDue);
}

/** Markdown to plain text: links and images to their text, no emphasis, code or html. */
function stripMarkdown(text: string) {
  return text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, "$1$2")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The description's first paragraph of prose, as plain text, cut to `max`
 * characters at a word. Headings, lists, tables, code and paragraphs that are
 * only a link or an image (an "Accept the assignment" line) are passed over.
 */
export function summarizeDescription(markdown: string, max = 300): string {
  const withoutCode = markdown
    .replace(/<!--[\s\S]*?-->/g, "\n\n")
    .replace(/^\s*(```|~~~)[\s\S]*?^\s*\1.*$/gm, "\n\n");
  const paragraphs = withoutCode.split(/\n\s*\n/);
  const prose = paragraphs.find((p) => {
    const trimmed = p.trim();
    if (!trimmed) return false;
    if (/^(#{1,6}\s|[-*+]\s|\d+[.)]\s|\||<(h\d|table|ul|ol|pre|img|iframe)\b|---|\*\*\*)/i.test(trimmed))
      return false;
    const text = stripMarkdown(trimmed);
    // a lone link or label isn't a summary
    return text.split(" ").length >= 6;
  });
  if (!prose) return "";
  const text = stripMarkdown(prose);
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const atWord = cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6));
  return atWord.replace(/[\s,;:.—-]+$/, "") + "…";
}

/**
 * Whether students can't see the item in Canvas yet: true when Canvas has it
 * unpublished or doesn't have it at all, false when it's published, and
 * undefined while Canvas hasn't answered (or failed), so nothing is claimed.
 */
export function isNotPublishedInCanvas(
  type: SemesterItemType,
  name: string,
  canvas: CanvasItemLists,
): boolean | undefined {
  const list =
    type === "assignment"
      ? canvas.assignments
      : type === "quiz"
        ? canvas.quizzes
        : canvas.pages;
  if (!list) return undefined;
  return !findCanvasItem(type, name, canvas)?.published;
}

export interface GradingGroupSummary {
  name: string;
  /** undefined for items in no (known) group */
  weight?: number;
  itemCount: number;
  totalPoints: number;
}

/** Each assignment group with its weight, how many assignments and quizzes are in it and what they add up to. */
export function gradingSummary(
  groups: LocalAssignmentGroup[],
  items: SemesterItem[],
): GradingGroupSummary[] {
  const graded = items.filter((i) => i.type !== "page");
  const groupNames = new Set(groups.map((g) => g.name));
  const summaries: GradingGroupSummary[] = groups.map((group) => {
    const inGroup = graded.filter((i) => i.groupName === group.name);
    return {
      name: group.name,
      weight: group.weight,
      itemCount: inGroup.length,
      totalPoints: inGroup.reduce((sum, i) => sum + (i.points ?? 0), 0),
    };
  });
  const ungrouped = graded.filter(
    (i) => !i.groupName || !groupNames.has(i.groupName),
  );
  if (ungrouped.length > 0)
    summaries.push({
      name: "No assignment group",
      itemCount: ungrouped.length,
      totalPoints: ungrouped.reduce((sum, i) => sum + (i.points ?? 0), 0),
    });
  return summaries;
}
