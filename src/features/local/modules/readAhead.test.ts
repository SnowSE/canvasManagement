import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { CourseFileReads, readCourseAhead } from "./readAhead";

describe("reading a course ahead", () => {
  const asked = vi.fn();
  const read = (name: string, answer: unknown) => ({
    queryOptions: (input: unknown) => ({ queryKey: [name, input], queryFn: async () => (asked(name, input), answer) }),
  });
  const trpc: CourseFileReads = {
    module: { getModuleNames: read("moduleNames", ["01 - Intro", "02 - Loops"]), getInvalidItems: read("invalid", []) },
    assignment: { getAllAssignments: read("assignments", []) },
    quiz: { getAllQuizzes: read("quizzes", []) },
    page: { getAllPages: read("pages", []) },
    file: { getAll: read("files", []) },
  };
  it("reads its module names and every module's items, once: shown later, they are there", async () => {
    const queryClient = new QueryClient();
    await readCourseAhead(queryClient, trpc, "Algorithms");
    expect(asked).toHaveBeenCalledTimes(1 + 2 * 5);
    for (const moduleName of ["01 - Intro", "02 - Loops"])
      for (const list of ["assignments", "quizzes", "pages", "files", "invalid"])
        expect(queryClient.getQueryData([list, { courseName: "Algorithms", moduleName }])).toEqual([]);
    await readCourseAhead(queryClient, trpc, "Algorithms");
    expect(asked).toHaveBeenCalledTimes(11);
  });
});
