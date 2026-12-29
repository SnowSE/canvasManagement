import { z } from "zod";
import publicProcedure from "@/services/serverFunctions/publicProcedure";
import { router } from "@/services/serverFunctions/trpcSetup";
import { fileStorageService } from "@/features/local/utils/fileStorageService";
import { saveItNow } from "./saveItNow";

export const canvasQuizRouter = router({
  /** The Canvas course id comes from the course's settings, never from the request. */
  saveItNow: publicProcedure
    .input(z.object({ courseName: z.string(), canvasQuizId: z.number().int().positive() }))
    .mutation(async ({ input: { courseName, canvasQuizId } }) => {
      const settings = (await fileStorageService.settings.getAllCoursesSettings()).find((s) => s.name === courseName);
      if (!settings) throw new Error(`Could not find settings for course ${courseName}`);
      return saveItNow(settings.canvasId, canvasQuizId);
    }),
});
