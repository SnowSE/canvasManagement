import { createTrpcContext } from "./context";
import { createCallerFactory, router } from "./trpcSetup";
import { assignmentRouter } from "../../features/local/assignments/assignmentRouter";
import { directoriesRouter } from "../../features/local/utils/directoriesRouter";
import { globalSettingsRouter } from "../../features/local/globalSettings/globalSettingsRouter";
import { lectureRouter } from "../../features/local/lectures/lectureRouter";
import { pageRouter } from "../../features/local/pages/pageRouter";
import { fileRouter } from "../../features/local/files/fileRouter";
import { quizRouter } from "../../features/local/quizzes/quizRouter";
import { settingsRouter } from "../../features/local/course/settingsRouter";
import { moduleRouter } from "@/features/local/modules/moduleRouter";
import { canvasFileRouter } from "@/features/canvas/services/canvasFileRouter";
import { canvasQuizRouter } from "@/features/canvas/services/canvasQuizRouter";
import { courseRouter } from "@/features/local/course/courseRouter";
import { classroom50Router } from "@/features/local/classroom50/classroom50Router";
import { versionRouter } from "@/features/local/version/versionRouter";
import { rosterRouter } from "@/features/canvas/roster/rosterRouter";
import { participationRouter } from "@/features/canvas/participation/participationRouter";
import { errorLogRouter } from "@/features/local/errorLog/errorLogRouter";
import { gitRouter } from "@/features/local/git/gitRouter";
import { networkRouter } from "@/features/local/network/networkExposure";

export const trpcAppRouter = router({
  course: courseRouter,
  module: moduleRouter,
  assignment: assignmentRouter,
  lectures: lectureRouter,
  settings: settingsRouter,
  quiz: quizRouter,
  page: pageRouter,
  file: fileRouter,
  directories: directoriesRouter,
  canvasFile: canvasFileRouter,
  canvasQuiz: canvasQuizRouter,
  globalSettings: globalSettingsRouter,
  classroom50: classroom50Router,
  version: versionRouter,
  roster: rosterRouter,
  participation: participationRouter,
  errorLog: errorLogRouter,
  git: gitRouter,
  network: networkRouter,
});

export const createCaller = createCallerFactory(trpcAppRouter);

export const createAsyncCaller = async () => {
  const context = await createTrpcContext();
  return createCaller(context);
};

export type AppRouter = typeof trpcAppRouter;
