export const attendanceStatuses = ["present", "late", "absent"] as const;
export type AttendanceStatus = (typeof attendanceStatuses)[number];

/** How each student was marked on a class day, by Canvas id; a student nobody marked is left out. */
export type Marks = Record<string, AttendanceStatus>;
/** A class day (YYYY-MM-DD) and its marks. */
export type DayAttendance = { day: string; marks: Marks };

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

/** Where the line's marked days sit in a box: days spread evenly left to right (unmarked ones keep their place, empty), 100% at the top. */
export function plotted(line: AttendancePoint[], width: number, height: number) {
  const step = line.length > 1 ? width / (line.length - 1) : 0;
  return line.flatMap((point, i) => (point.rate === undefined ? [] : [{ point, x: i * step, y: (1 - point.rate) * height }]));
}
