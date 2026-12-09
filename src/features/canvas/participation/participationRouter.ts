import { z } from "zod";
import publicProcedure from "@/services/serverFunctions/publicProcedure";
import { router } from "@/services/serverFunctions/trpcSetup";
import { fileStorageService } from "@/features/local/utils/fileStorageService";
import { classDays } from "@/features/local/course/classDays";
import { attendanceStatuses, isoDay, markRefusal } from "./attendance";
import { changeRollCall, courseAttendance, deleteRollCall, markDay, setUpRollCall } from "./attendanceReader";

const isDay = /^\d{4}-\d\d-\d\d$/;

/** The course's Canvas id and its class days up to today (the browser's today: the server's clock may already be on tomorrow). */
async function settingsOf(courseName: string) {
  const settings = (await fileStorageService.settings.getAllCoursesSettings()).find((s) => s.name === courseName);
  if (!settings) throw new Error(`Could not find settings for course ${courseName}`);
  return settings;
}
async function classDaysSoFar(courseName: string, today: string) {
  const settings = await settingsOf(courseName);
  const days = classDays(settings).map(isoDay).filter((day) => day <= today && day <= isoDay(new Date()));
  return { canvasId: settings.canvasId, days };
}

// a course whose Roll Call has no assignment yet is opened only when the request says it is being set up
const setUp = z.boolean().default(false);

export const participationRouter = router({
  /** The course's attendance on each class day so far, as Roll Call has it. */
  attendance: publicProcedure.input(z.object({ courseName: z.string(), today: z.string().regex(isDay), setUp })).query(async ({ input: { courseName, today, setUp } }) => {
    const { canvasId, days } = await classDaysSoFar(courseName, today);
    return courseAttendance(canvasId, days, setUp);
  }),
  /** Puts Roll Call's assignment in one of the course's categories, named as the course's settings name it. */
  setCategory: publicProcedure.input(z.object({ courseName: z.string(), groupName: z.string() })).mutation(async ({ input: { courseName, groupName } }) => {
    const settings = await settingsOf(courseName);
    const group = settings.assignmentGroups.find((g) => g.name === groupName);
    if (group?.canvasId === undefined) throw new Error(`The course has no category "${groupName}" in Canvas`);
    await changeRollCall(settings.canvasId, { assignment_group_id: group.canvasId });
  }),
  /**
   * Sets the course's attendance up: has Roll Call make its assignment, with no mark changed, in the category and
   * worth the points asked for. Answers whether the assignment is there.
   */
  setUpAttendance: publicProcedure
    .input(z.object({ courseName: z.string(), groupName: z.string().optional(), points: z.number().min(0).max(100000).optional() }))
    .mutation(async ({ input: { courseName, groupName, points } }) => {
      const settings = await settingsOf(courseName);
      const group = groupName === undefined ? undefined : settings.assignmentGroups.find((g) => g.name === groupName);
      if (groupName !== undefined && group?.canvasId === undefined) throw new Error(`The course has no category "${groupName}" in Canvas`);
      return { made: await setUpRollCall(settings.canvasId, { ...(group && { assignment_group_id: group.canvasId }), ...(points !== undefined && { points_possible: points }) }) };
    }),
  /** What Roll Call's assignment is worth. */
  setPoints: publicProcedure.input(z.object({ courseName: z.string(), points: z.number().min(0).max(100000) })).mutation(async ({ input: { courseName, points } }) => {
    await changeRollCall((await settingsOf(courseName)).canvasId, { points_possible: points });
  }),
  /** Deletes Roll Call's assignment, and its grades, from Canvas. */
  removeAssignment: publicProcedure.input(z.object({ courseName: z.string() })).mutation(async ({ input: { courseName } }) => {
    await deleteRollCall((await settingsOf(courseName)).canvasId);
  }),
  /**
   * Changes one student's mark in Roll Call, or every student's (null clears it), and answers with
   * the day as Roll Call then has it. For today's class; an earlier class day
   * only when the request says, apart from naming the day, that a past day is meant.
   */
  mark: publicProcedure
    .input(
      z.object({
        courseName: z.string(),
        today: z.string().regex(isDay),
        day: z.string().regex(isDay),
        pastDay: z.boolean(),
        // null: every student Roll Call lists that day
        studentId: z.string().regex(/^\d+$/).nullable(),
        attendance: z.enum(attendanceStatuses).nullable(),
        // absent, with the badge that says the absence was arranged beforehand
        prearranged: z.boolean(),
        setUp,
      })
        // refused here, before anything is asked of Roll Call
        .refine((mark) => !mark.prearranged || mark.attendance === "absent", "only an absence can be prearranged"),
    )
    .mutation(async ({ input: { courseName, today, day, pastDay, studentId, attendance, prearranged, setUp } }) => {
      // the browser's today can trail the server's by its time zone, never by more than a day
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      if (today < isoDay(yesterday)) throw new Error("This window's date is behind: reload it");
      const { canvasId, days } = await classDaysSoFar(courseName, today);
      const refused = markRefusal(days, today, day, pastDay);
      if (refused) throw new Error(refused);
      return markDay({ canvasCourseId: canvasId, studentId, day, attendance, prearranged }, setUp);
    }),
});
