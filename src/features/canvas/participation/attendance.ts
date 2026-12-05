export const attendanceStatuses = ["present", "late", "absent"] as const;
export type AttendanceStatus = (typeof attendanceStatuses)[number];

/** How each student was marked on a class day, by Canvas id; a student nobody marked is left out. */
export type Marks = Record<string, AttendanceStatus>;
/** A class day (YYYY-MM-DD), its marks, and the Roll Call badges given that day to students marked absent or late (by Canvas id). */
export type DayAttendance = { day: string; marks: Marks; badges?: Record<string, string[]> };

/** A day as Roll Call names it, by the clock's own date. */
export const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export type AttendancePoint = { day: string; rate?: number } & Record<AttendanceStatus, number>;

/** The class's attendance, day by day: the share of marked students who came (late ones too); none for a day nobody was marked. */
export function attendanceLine(days: DayAttendance[]): AttendancePoint[] {
  return days.map(({ day, marks }) => {
    const count = (status: AttendanceStatus) => Object.values(marks).filter((mark) => mark === status).length;
    const [present, late, absent] = attendanceStatuses.map(count);
    const marked = present + late + absent;
    return { day, present, late, absent, rate: marked ? (present + late) / marked : undefined };
  });
}

/** Where a line's days that have a rate sit in a box: days spread evenly left to right (the others keep their place, empty), 100% at the top. */
export function plotted<P extends { rate?: number }>(line: P[], width: number, height: number) {
  const step = line.length > 1 ? width / (line.length - 1) : 0;
  return line.flatMap((point, i) => (point.rate === undefined ? [] : [{ point, x: i * step, y: (1 - point.rate) * height }]));
}

/** Takes values one at a time and gives back the mean of the last `window` of them. */
function runningMean(window: number) {
  const values: number[] = [];
  return (value: number) => {
    values.push(value);
    const recent = values.slice(-Math.max(1, window));
    return recent.reduce((a, b) => a + b, 0) / recent.length;
  };
}

/** The class's line as a running average: each marked day's rate becomes the mean of the last `window` marked days' rates. */
export function smoothed(line: AttendancePoint[], window: number): AttendancePoint[] {
  const average = runningMean(window);
  return line.map((point) => (point.rate === undefined ? point : { ...point, rate: average(point.rate) }));
}

/** A student's class day: the mark, the badges with it, and the running average up to it; a day the student was not marked has none of them. */
export type StudentDay = { day: string; mark?: AttendanceStatus; badges: string[]; rate?: number };
/** The Roll Call badge for an absence arranged beforehand, as the school named it. */
export const prearrangedBadge = "ABSENT - PREARRANGED";
/** An absence with a badge was arranged (Roll Call's "ABSENT - PREARRANGED" and its like). */
export const arranged = ({ mark, badges }: StudentDay) => mark === "absent" && badges.length > 0;
export type StudentLine = { id: string; days: StudentDay[]; arranged: number } & Record<AttendanceStatus, number>;

/**
 * Each student's attendance, day by day, with a running average: the share
 * of the student's last `window` marked days they came to (late ones too).
 */
export function studentLines(days: DayAttendance[], window: number): StudentLine[] {
  const ids = [...new Set(days.flatMap(({ marks }) => Object.keys(marks)))];
  return ids.map((id) => {
    const average = runningMean(window);
    const line = days.map(({ day, marks, badges }): StudentDay => {
      const mark = marks[id];
      if (!mark) return { day, badges: [] };
      return { day, mark, badges: badges?.[id] ?? [], rate: average(mark === "absent" ? 0 : 1) };
    });
    const count = (status: AttendanceStatus) => line.filter(({ mark }) => mark === status).length;
    return { id, days: line, present: count("present"), late: count("late"), absent: count("absent"), arranged: line.filter(arranged).length };
  });
}

/**
 * Why a mark for `day` may not be changed, if it may not: only the course's
 * class days so far can be marked, and one before today only when the past
 * is asked for by name (so that a slip cannot rewrite an earlier day).
 */
export function markRefusal(classDaysSoFar: string[], today: string, day: string, pastDay: boolean): string | undefined {
  if (!classDaysSoFar.includes(day)) return `${day} is not one of the course's class days so far`;
  if (day !== today && !pastDay) return `${day} is a past day: unlock past days to change it`;
  if (day === today && pastDay) return `${day} is today, not a past day`;
  return undefined;
}
