import { z } from "zod";
import publicProcedure from "@/services/serverFunctions/publicProcedure";
import { router } from "@/services/serverFunctions/trpcSetup";
import { fileStorageService } from "@/features/local/utils/fileStorageService";
import { classDays } from "@/features/local/course/classDays";
import { attendanceStatuses, isoDay, markRefusal } from "./attendance";
import { courseAttendance, markDay } from "./attendanceReader";

const isDay = /^\d{4}-\d\d-\d\d$/;

/** The course's Canvas id and its class days up to today (the browser's today: the server's clock may already be on tomorrow). */
async function classDaysSoFar(courseName: string, today: string) {
  const settings = (await fileStorageService.settings.getAllCoursesSettings()).find((s) => s.name === courseName);
  if (!settings) throw new Error(`Could not find settings for course ${courseName}`);
  const days = classDays(settings).map(isoDay).filter((day) => day <= today && day <= isoDay(new Date()));
  return { canvasId: settings.canvasId, days };
}

export const participationRouter = router({
  /** The course's attendance on each class day so far, as Roll Call has it. */
  attendance: publicProcedure.input(z.object({ courseName: z.string(), today: z.string().regex(isDay) })).query(async ({ input: { courseName, today } }) => {
    const { canvasId, days } = await classDaysSoFar(courseName, today);
    return courseAttendance(canvasId, days);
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
      })
        // refused here, before anything is asked of Roll Call
        .refine((mark) => !mark.prearranged || mark.attendance === "absent", "only an absence can be prearranged"),
    )
    .mutation(async ({ input: { courseName, today, day, pastDay, studentId, attendance, prearranged } }) => {
      // the browser's today can trail the server's by its time zone, never by more than a day
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      if (today < isoDay(yesterday)) throw new Error("This window's date is behind: reload it");
      const { canvasId, days } = await classDaysSoFar(courseName, today);
      const refused = markRefusal(days, today, day, pastDay);
      if (refused) throw new Error(refused);
      return markDay({ canvasCourseId: canvasId, studentId, day, attendance, prearranged });
    }),
});
