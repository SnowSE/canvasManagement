import { z } from "zod";
import publicProcedure from "@/services/serverFunctions/publicProcedure";
import { router } from "@/services/serverFunctions/trpcSetup";
import { fileStorageService } from "@/features/local/utils/fileStorageService";
import { classDays } from "@/features/local/course/classDays";
import { isoDay } from "./attendance";
import { courseAttendance } from "./attendanceReader";

export const participationRouter = router({
  /** The course's attendance on each class day so far, as Roll Call has it. */
  attendance: publicProcedure
    // today as the browser's clock has it: the server's may already be on tomorrow
    .input(z.object({ courseName: z.string(), today: z.string().regex(/^\d{4}-\d\d-\d\d$/) }))
    .query(async ({ input: { courseName, today } }) => {
      const settings = (await fileStorageService.settings.getAllCoursesSettings()).find((s) => s.name === courseName);
      if (!settings) throw new Error(`Could not find settings for course ${courseName}`);
      const days = classDays(settings).map(isoDay).filter((day) => day <= today && day <= isoDay(new Date()));
      return courseAttendance(settings.canvasId, days);
    }),
});
