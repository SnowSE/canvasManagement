import { z } from "zod";
import publicProcedure from "@/services/serverFunctions/publicProcedure";
import { router } from "@/services/serverFunctions/trpcSetup";
import { fileStorageService } from "@/features/local/utils/fileStorageService";
import { classDays } from "@/features/local/course/classDays";
import { isoDay } from "./attendance";
import { courseAttendance } from "./attendanceReader";

export const participationRouter = router({
  /** The course's attendance on each class day so far, as Roll Call has it. */
  attendance: publicProcedure.input(z.string().describe("course name")).query(async ({ input: courseName }) => {
    const settings = (await fileStorageService.settings.getAllCoursesSettings()).find((s) => s.name === courseName);
    if (!settings) throw new Error(`Could not find settings for course ${courseName}`);
    const today = isoDay(new Date());
    const days = classDays(settings).map(isoDay).filter((day) => day <= today);
    return courseAttendance(settings.canvasId, days);
  }),
});
