export const attendanceStatuses = ["present", "late", "absent"] as const;
export type AttendanceStatus = (typeof attendanceStatuses)[number];

/** How each student was marked on a class day, by Canvas id; a student nobody marked is left out. */
export type Marks = Record<string, AttendanceStatus>;
/** A class day (YYYY-MM-DD), its marks, and the Roll Call badges given that day to students marked absent or late (by Canvas id). */
export type DayAttendance = { day: string; marks: Marks; badges?: Record<string, string[]> };

/** A day as Roll Call names it, by the clock's own date. */
export const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** How a student's day counts: its mark, an absence with a badge counting as arranged (Roll Call's "ABSENT - PREARRANGED" and its like). */
export const dayKinds = ["present", "late", "arranged", "absent"] as const;
export type DayKind = (typeof dayKinds)[number];
/** The share of each kind among some marked days, the shares adding up to 1. */
export type Mix = Record<DayKind, number>;

const mixOf = (count: (kind: DayKind) => number): Mix => ({ present: count("present"), late: count("late"), arranged: count("arranged"), absent: count("absent") });
const came = (mix: Mix) => mix.present + mix.late;

/** Takes mixes one at a time and gives back the mean of the last `window` of them. */
function runningMix(window: number) {
  const kept: Mix[] = [];
  return (mix: Mix) => {
    kept.push(mix);
    const recent = kept.slice(-Math.max(1, window));
    return mixOf((kind) => recent.reduce((sum, one) => sum + one[kind], 0) / recent.length);
  };
}

/** A class day for the class: how many were marked each way (arranged absences are among the absent), their mix, and the share who came; a day nobody was marked has no mix or rate. */
export type AttendancePoint = { day: string; rate?: number; mix?: Mix; arranged: number } & Record<AttendanceStatus, number>;

/** The class's attendance, day by day: the share of marked students who came (late ones too); none for a day nobody was marked. */
export function attendanceLine(days: DayAttendance[]): AttendancePoint[] {
  return days.map(({ day, marks, badges }) => {
    const count = (status: AttendanceStatus) => Object.values(marks).filter((mark) => mark === status).length;
    const [present, late, absent] = attendanceStatuses.map(count);
    const arranged = Object.keys(marks).filter((id) => marks[id] === "absent" && badges?.[id]?.length).length;
    const marked = present + late + absent;
    if (!marked) return { day, present, late, absent, arranged };
    const mix = mixOf((kind) => ({ present, late, arranged, absent: absent - arranged })[kind] / marked);
    return { day, present, late, absent, arranged, mix, rate: came(mix) };
  });
}

/** Where a line's days that have a rate sit in a box: days spread evenly left to right (the others keep their place, empty), 100% at the top. */
export function plotted<P extends { rate?: number }>(line: P[], width: number, height: number) {
  const step = line.length > 1 ? width / (line.length - 1) : 0;
  return line.flatMap((point, i) => (point.rate === undefined ? [] : [{ point, x: i * step, y: (1 - point.rate) * height }]));
}

/** The class's line as a running average: each marked day's mix becomes the mean of the last `window` marked days' mixes, and its rate the share who came in that. */
export function smoothed(line: AttendancePoint[], window: number): AttendancePoint[] {
  const average = runningMix(window);
  return line.map((point) => {
    if (!point.mix) return point;
    const mix = average(point.mix);
    return { ...point, mix, rate: came(mix) };
  });
}

/** A student's class day: the mark, the badges with it, and the running average up to it (the mix of the student's last marked days, and the share of them they came to); a day the student was not marked has none of them. */
export type StudentDay = { day: string; mark?: AttendanceStatus; badges: string[]; rate?: number; mix?: Mix };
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
    const average = runningMix(window);
    const line = days.map(({ day, marks, badges }): StudentDay => {
      const mark = marks[id];
      if (!mark) return { day, badges: [] };
      const given = badges?.[id] ?? [];
      const kind: DayKind = mark === "absent" && given.length ? "arranged" : mark;
      const mix = average(mixOf((one) => (one === kind ? 1 : 0)));
      return { day, mark, badges: given, mix, rate: came(mix) };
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

type Spot = { x: number; y: number };
/**
 * A plotted line cut into a stretch for each of its days: from halfway back to
 * the day before, through the day, to halfway on to the day after. Each
 * stretch is divided among the kinds of day in its mix, in proportion: where
 * along it (0 to 1) each kind's part starts, and how much of it the part takes.
 */
export function stretches<P extends { mix?: Mix }>(marks: ({ point: P } & Spot)[]) {
  const between = (a: Spot, b: Spot): Spot => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  return marks.map((mark, i) => {
    const before = marks[i - 1];
    const after = marks[i + 1];
    const path: Spot[] = [...(before ? [between(before, mark)] : []), { x: mark.x, y: mark.y }, ...(after ? [between(mark, after)] : [])];
    let start = 0;
    const parts = dayKinds.flatMap((kind) => {
      const share = mark.point.mix?.[kind] ?? 0;
      const part = { kind, start, share };
      start += share;
      return share > 0 ? [part] : [];
    });
    return { point: mark.point, path, parts };
  });
}
