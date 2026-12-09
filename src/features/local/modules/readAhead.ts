import type { QueryClient } from "@tanstack/react-query";

type Read<I> = { queryOptions: (input: I) => { queryKey: readonly unknown[] } };
type InModule = { courseName: string; moduleName: string };
/** The reads of a course's files that its module list makes: the part of the app's tRPC client this needs. */
export interface CourseFileReads {
  module: { getModuleNames: Read<string>; getInvalidItems: Read<InModule> };
  assignment: { getAllAssignments: Read<InModule> };
  quiz: { getAllQuizzes: Read<InModule> };
  page: { getAllPages: Read<InModule> };
  file: { getAll: Read<InModule> };
}

/**
 * Reads a course's files ahead of its being shown (another course of the
 * term, while this one is on screen): its module names, then each module's
 * items. Only the files on disk: nothing is asked of Canvas ahead of need,
 * whose requests wait in one line with the ones a click makes.
 */
export async function readCourseAhead(queryClient: QueryClient, trpc: CourseFileReads, courseName: string) {
  const ensure = (options: { queryKey: readonly unknown[] }) => queryClient.ensureQueryData(options as Parameters<QueryClient["ensureQueryData"]>[0]);
  const moduleNames = (await ensure(trpc.module.getModuleNames.queryOptions(courseName))) as string[];
  await Promise.all(
    moduleNames.flatMap((moduleName) =>
      [trpc.assignment.getAllAssignments, trpc.quiz.getAllQuizzes, trpc.page.getAllPages, trpc.file.getAll, trpc.module.getInvalidItems].map((read) => ensure(read.queryOptions({ courseName, moduleName }))),
    ),
  );
}
