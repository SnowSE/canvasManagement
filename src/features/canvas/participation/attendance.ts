export const attendanceStatuses = ["present", "late", "absent"] as const;
export type AttendanceStatus = (typeof attendanceStatuses)[number];

/** How each student was marked on a class day, by Canvas id; a student nobody marked is left out. */
export type Marks = Record<string, AttendanceStatus>;
/** A class day (YYYY-MM-DD), its marks, and the Roll Call badges given that day to students marked absent or late (by Canvas id). */
/** A class day: its marks, the badges with them, and the students Roll Call lists that day with no mark yet. */
export type DayAttendance = { day: string; marks: Marks; badges?: Record<string, string[]>; unmarked?: string[] };

/** A day as Roll Call names it, by the clock's own date. */
export const isoDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** How a student's day counts: its mark, an absence with a badge counting as arranged (Roll Call's "ABSENT - PREARRANGED" and its like). */
export const dayKinds = ["present", "late", "arranged", "absent"] as const;
export type DayKind = (typeof dayKinds)[number];
/** The share of each kind among some marked days, the shares adding up to 1. */
export type Mix = Record<DayKind, number>;

const mixOf = (count: (kind: DayKind) => number): Mix => ({ present: count("present"), late: count("late"), arranged: count("arranged"), absent: count("absent") });
/** The share who came: a late day counts as here, less the discount for lateness (0 to 1; 0.2 makes a late day four fifths of a day). */
const came = (mix: Mix, lateDiscount: number) => mix.present + mix.late * (1 - lateDiscount);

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

/** The class's attendance, day by day: the share of marked students who came (late ones too, less the discount); none for a day nobody was marked. */
export function attendanceLine(days: DayAttendance[], lateDiscount = 0): AttendancePoint[] {
  return days.map(({ day, marks, badges }) => {
    const count = (status: AttendanceStatus) => Object.values(marks).filter((mark) => mark === status).length;
    const [present, late, absent] = attendanceStatuses.map(count);
    const arranged = Object.keys(marks).filter((id) => marks[id] === "absent" && badges?.[id]?.length).length;
    const marked = present + late + absent;
    if (!marked) return { day, present, late, absent, arranged };
    const mix = mixOf((kind) => ({ present, late, arranged, absent: absent - arranged })[kind] / marked);
    return { day, present, late, absent, arranged, mix, rate: came(mix, lateDiscount) };
  });
}

/** Where a line's days that have a rate sit in a box: days spread evenly left to right (the others keep their place, empty), 100% at the top. */
export function plotted<P extends { rate?: number }>(line: P[], width: number, height: number) {
  const step = line.length > 1 ? width / (line.length - 1) : 0;
  return line.flatMap((point, i) => (point.rate === undefined ? [] : [{ point, x: i * step, y: (1 - point.rate) * height }]));
}

/** The class's line as a running average: each marked day's mix becomes the mean of the last `window` marked days' mixes, and its rate the share who came in that. */
export function smoothed(line: AttendancePoint[], window: number, lateDiscount = 0): AttendancePoint[] {
  const average = runningMix(window);
  return line.map((point) => {
    if (!point.mix) return point;
    const mix = average(point.mix);
    return { ...point, mix, rate: came(mix, lateDiscount) };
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
 * of the student's last `window` marked days they came to (late ones too, less the discount).
 */
export function studentLines(days: DayAttendance[], window: number, lateDiscount = 0): StudentLine[] {
  // everyone Roll Call lists on any day, marked or not: a student never marked still has a row to mark
  const ids = [...new Set(days.flatMap(({ marks, unmarked }) => [...Object.keys(marks), ...(unmarked ?? [])]))];
  return ids.map((id) => {
    const average = runningMix(window);
    const line = days.map(({ day, marks, badges }): StudentDay => {
      const mark = marks[id];
      if (!mark) return { day, badges: [] };
      const given = badges?.[id] ?? [];
      const kind: DayKind = mark === "absent" && given.length ? "arranged" : mark;
      const mix = average(mixOf((one) => (one === kind ? 1 : 0)));
      return { day, mark, badges: given, mix, rate: came(mix, lateDiscount) };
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

/** How many of these students' marks for a day, already taken, a mark for everyone would change (a first mark changes nothing already there). */
export function marksOverwritten(days: StudentDay[], attendance: AttendanceStatus | null, prearranged: boolean): number {
  return days.filter((day) => day.mark && (day.mark !== attendance || day.badges.includes(prearrangedBadge) !== prearranged)).length;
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

/**
 * The line the pointer is on: the one passing nearest to `at`, if any passes
 * within `reach` of it. Where lines run together the one already picked
 * (`held`) keeps the pointer, so that it does not flit between them.
 */
export function nearestLine(lines: { id: string; marks: Spot[] }[], at: Spot, reach: number, held?: string): string | undefined {
  const toStretch = (a: Spot, b: Spot) => {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = dx || dy ? Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(at.x - (a.x + along * dx), at.y - (a.y + along * dy));
  };
  const far = (marks: Spot[]) => Math.min(...marks.map((mark, i) => toStretch(mark, marks[i + 1] ?? mark)));
  let best: { id: string; distance: number } | undefined;
  for (const { id, marks } of lines) {
    if (!marks.length) continue;
    const distance = far(marks);
    if (distance > reach) continue;
    // nearer by more than a hair, or as near and the one already held
    if (!best || distance < best.distance - 0.5 || (id === held && distance <= best.distance + 0.5)) best = { id, distance };
  }
  return best?.id;
}

/** The student the pointer is on, the one kept by a click, and the one just let go by a second click. */
export type Picking = { pointed?: string; kept?: string; left?: string };

/** The student to show: the one pointed at, else the one kept. */
export const picked = (picking: Picking) => picking.pointed ?? picking.kept;

/** The pointer on a student, or on none. One just let go stays unlit until the pointer has been elsewhere, so letting go shows. */
export const pointAt = (picking: Picking, id?: string): Picking =>
  (id !== undefined && id === picking.left) || (id === picking.pointed && !picking.left) ? picking : { kept: picking.kept, pointed: id };

/** A click: on another student keeps them; on the kept one, or on no student, keeps nobody. */
export const pickAt = (picking: Picking, id?: string): Picking => (id === undefined || id === picking.kept ? { left: id } : { ...picking, kept: id });

/** A cell of the table: a student's day, or everyone's (no student). */
export type Cell = { studentId: string | null; day: string };

/**
 * The cell chosen once a mark for `sent` is saved: the next student's on that day when marks move on,
 * but only if `sent` is still the cell chosen. A cell chosen while the mark was saving stays chosen,
 * so that the next mark goes where the user last pointed.
 */
export function chosenAfterMark(chosen: Cell | undefined, sent: Cell, ids: string[], movesOn: boolean): Cell | undefined {
  if (!chosen || chosen.studentId !== sent.studentId || chosen.day !== sent.day) return chosen;
  const next = sent.studentId === null ? undefined : ids[ids.indexOf(sent.studentId) + 1];
  return movesOn && next ? { studentId: next, day: sent.day } : chosen;
}


/**
 * Whether a change to `day` is one to a past day, which the server takes only when told so
 * (see markRefusal): the pane says "a past day" beside what it is about to change.
 */
export const asksPastDay = (day: string, today: string) => day !== today;

/** A student of one course among several shown together: the same person in two courses is two students. */
export const studentIn = (course: string, id: string | number) => `${course}/${id}`;

/**
 * Several courses' attendance as one: every class day any of them had, in
 * order, each holding the students of the courses that met that day (see studentIn).
 */
export function together(courses: { course: string; days: DayAttendance[] }[]): DayAttendance[] {
  const byDay = new Map<string, DayAttendance>();
  for (const { course, days } of courses)
    for (const { day, marks, badges, unmarked } of days) {
      const all = byDay.get(day) ?? { day, marks: {}, badges: {}, unmarked: [] };
      const named = <T,>(by: Record<string, T> = {}) => Object.fromEntries(Object.entries(by).map(([id, value]) => [studentIn(course, id), value]));
      byDay.set(day, {
        day,
        marks: { ...all.marks, ...named(marks) },
        badges: { ...all.badges, ...named(badges) },
        unmarked: [...(all.unmarked ?? []), ...(unmarked ?? []).map((id) => studentIn(course, id))],
      });
    }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * How long until Roll Call is asked for its assignment again by itself, after `asked` such askings found none: every
 * three minutes for half an hour (it has made none for some twenty minutes after its assignment was deleted), then
 * no more until Set up attendance is clicked again.
 */
export const asksAgainIn = (asked: number): number | undefined => (asked < 10 ? 3 * 60 * 1000 : undefined);

export const rollCallOrigin = "https://rollcall.instructure.com";
/** Roll Call's own assignment among a course's in Canvas: known by the tool it opens, not by its name. */
export const rollCallAmong = <A extends { external_tool_tag_attributes?: { url?: string } }>(assignments: A[]) =>
  assignments.find((a) => a.external_tool_tag_attributes?.url?.startsWith(rollCallOrigin + "/"));
