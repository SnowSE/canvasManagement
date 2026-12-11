import { useMemo } from "react";
import { modulesByName } from "./byName";
import { useCourseContext } from "@/app/course/[courseName]/context/courseContext";
import { useTRPC } from "@/services/serverFunctions/trpcClient";
import { CalendarItemsInterface } from "@/app/course/[courseName]/context/calendarItemsContext";
import {
  getDateOnlyMarkdownString,
  getDateFromStringOrThrow,
} from "@/features/local/utils/timeUtils";
import {
  useSuspenseQuery,
  useMutation,
  useQueryClient,
  useSuspenseQueries,
} from "@tanstack/react-query";

type DayBucket = CalendarItemsInterface[string][string];
const emptyBucket: DayBucket = { assignments: [], quizzes: [], pages: [] };

function addToDay(
  items: CalendarItemsInterface,
  day: string,
  moduleName: string,
  update: (bucket: DayBucket) => DayBucket,
): CalendarItemsInterface {
  const modules = items[day] ?? {};
  const bucket = modules[moduleName] ?? emptyBucket;
  return { ...items, [day]: { ...modules, [moduleName]: update(bucket) } };
}

export const useModuleNamesQuery = () => {
  const { courseName } = useCourseContext();
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.module.getModuleNames.queryOptions(courseName));
};

export const useCreateModuleMutation = () => {
  const { courseName } = useCourseContext();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.module.createModule.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({
          queryKey: trpc.module.getModuleNames.queryKey(courseName),
        });
      },
    }),
  );
};

export const useCourseQuizzesByModuleByDateQuery = () => {
  const { courseName } = useCourseContext();
  const { data: moduleNames } = useModuleNamesQuery();
  const trpc = useTRPC();
  const quizzesResults = useSuspenseQueries({
    queries: moduleNames.map((moduleName: string) =>
      trpc.quiz.getAllQuizzes.queryOptions({ courseName, moduleName }),
    ),
  });
  const quizzes = quizzesResults.map((result) => result.data ?? []);
  const quizzesAndModules = moduleNames.flatMap(
    (moduleName: string, index: number) => {
      return quizzes[index].map((quiz) => ({ moduleName, quiz }));
    },
  );
  const quizzesByModuleByDate = quizzesAndModules.reduce(
    (previous, { quiz, moduleName }) => {
      const dueDay = getDateOnlyMarkdownString(
        getDateFromStringOrThrow(
          quiz.dueAt,
          "due at for quiz in items context",
        ),
      );
      const previousModules = previous[dueDay] ?? {};
      const previousModule = previousModules[moduleName] ?? {
        quizzes: [],
      };
      const updatedModule = {
        ...previousModule,
        quizzes: [...previousModule.quizzes, quiz],
      };
      return {
        ...previous,
        [dueDay]: {
          ...previousModules,
          [moduleName]: updatedModule,
        },
      };
    },
    {} as CalendarItemsInterface,
  );
  return quizzesByModuleByDate;
};

/**
 * The modules holding a file of a type and name: more than one is two files
 * Canvas would keep as one item (see sharedNameProblem). From the lists the
 * calendar and the module list already hold.
 */
export const useModulesOfName = () => {
  const { courseName } = useCourseContext();
  const { data: moduleNames } = useModuleNamesQuery();
  const trpc = useTRPC();
  const lists = {
    assignment: useSuspenseQueries({ queries: moduleNames.map((moduleName: string) => trpc.assignment.getAllAssignments.queryOptions({ courseName, moduleName })) }),
    quiz: useSuspenseQueries({ queries: moduleNames.map((moduleName: string) => trpc.quiz.getAllQuizzes.queryOptions({ courseName, moduleName })) }),
    page: useSuspenseQueries({ queries: moduleNames.map((moduleName: string) => trpc.page.getAllPages.queryOptions({ courseName, moduleName })) }),
  };
  // the same function, with its tables by name, until one of the lists is read again
  const read = (["assignment", "quiz", "page"] as const).map((type) => lists[type].map((list) => list.dataUpdatedAt).join()).join("|");
  return useMemo(() => {
    const table = (type: "assignment" | "quiz" | "page") => modulesByName(moduleNames, lists[type].map((list) => list.data as { name: string }[] | undefined));
    const tables = { assignment: table("assignment"), quiz: table("quiz"), page: table("page") };
    return (type: "assignment" | "quiz" | "page", name: string): string[] => tables[type].get(name) ?? none;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the lists are new arrays each render: `read` says when their data is
  }, [moduleNames, read]);
};
const none: string[] = [];

export const useCoursePagesQuery = () => {
  const { courseName } = useCourseContext();
  const { data: moduleNames } = useModuleNamesQuery();
  const trpc = useTRPC();
  const pagesResults = useSuspenseQueries({
    queries: moduleNames.map((moduleName: string) =>
      trpc.page.getAllPages.queryOptions({ courseName, moduleName }),
    ),
  });
  return moduleNames.flatMap((moduleName: string, index: number) =>
    (pagesResults[index].data ?? []).map((page) => ({ moduleName, page })),
  );
};

export const useCoursePagesByModuleByDateQuery = () => {
  const pagesAndModules = useCoursePagesQuery();
  const pagesByModuleByDate = pagesAndModules.reduce(
    (previous, { page, moduleName }) => {
      const dueDay = getDateOnlyMarkdownString(
        getDateFromStringOrThrow(
          page.dueAt,
          "due at for page in items context",
        ),
      );
      const previousModules = previous[dueDay] ?? {};
      const previousModule = previousModules[moduleName] ?? {
        pages: [],
      };
      const updatedModule = {
        ...previousModule,
        pages: [...previousModule.pages, page],
      };
      return {
        ...previous,
        [dueDay]: {
          ...previousModules,
          [moduleName]: updatedModule,
        },
      };
    },
    {} as CalendarItemsInterface,
  );
  return pagesByModuleByDate;
};

export const useCourseAssignmentsByModuleByDateQuery = () => {
  const { courseName } = useCourseContext();
  const { data: moduleNames } = useModuleNamesQuery();
  const trpc = useTRPC();
  const assignmentsResults = useSuspenseQueries({
    queries: moduleNames.map((moduleName: string) =>
      trpc.assignment.getAllAssignments.queryOptions({
        courseName,
        moduleName,
      }),
    ),
  });
  const assignments = assignmentsResults.map((result) => result.data);
  const assignmentsAndModules = moduleNames.flatMap(
    (moduleName: string, index: number) => {
      return assignments[index].map((assignment) => ({
        moduleName,
        assignment,
      }));
    },
  );
  const assignmentsByModuleByDate = assignmentsAndModules.reduce(
    (previous, { assignment, moduleName }) => {
      const dueDay = getDateOnlyMarkdownString(
        getDateFromStringOrThrow(
          assignment.dueAt,
          "due at for assignment in items context",
        ),
      );
      const withDue = addToDay(previous, dueDay, moduleName, (bucket) => ({
        ...bucket,
        assignments: [...bucket.assignments, assignment],
      }));
      // each Schedule date shows the assignment again for that batch
      return (assignment.schedule ?? []).reduce((acc, entry) => {
        const scheduledDay = getDateOnlyMarkdownString(
          getDateFromStringOrThrow(entry.date, "schedule date in items context"),
        );
        return addToDay(acc, scheduledDay, moduleName, (bucket) => ({
          ...bucket,
          scheduledAssignments: [
            ...(bucket.scheduledAssignments ?? []),
            { assignment, entry },
          ],
        }));
      }, withDue);
    },
    {} as CalendarItemsInterface,
  );
  return assignmentsByModuleByDate;
};
