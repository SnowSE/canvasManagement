import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requireDatesInOrder } from "@/features/local/utils/timeUtils";
import {
  useAddToCanvasModule,
  usePlaceInCanvasModule,
} from "./canvasModuleHooks";
import { LocalQuiz } from "@/features/local/quizzes/models/localQuiz";
import { useLocalCourseSettingsQuery } from "@/features/local/course/localCoursesHooks";
import { canvasQuizService } from "../services/canvasQuizService";
import { useCanvasLinkTargets } from "./useCanvasLinkTargets";
import { useCommitAfterPublish } from "@/features/local/git/gitHooks";
import {
  quizMarkdownParts,
  usePrepareImagesForCanvas,
} from "./usePrepareImagesForCanvas";
import toast from "react-hot-toast";
import { byId, merge, remove, upsert } from "./cachedList";
import { showActionNeededToast, showErrorToast, showStepToast } from "@/app/MyToaster";
import { inSteps } from "@/components/inSteps";
import { baseCanvasUrl } from "../services/canvasServiceUtils";
import {
  pointTotalChangeError,
  describeQuestionPlan,
  planQuestionUpdates,
  sendingOneQuestion,
} from "@/app/course/[courseName]/calendar/day/quizQuestionSync";
import { convertQuestion } from "../import/canvasImport";
import { CanvasQuiz } from "../models/quizzes/canvasQuizModel";
import { CanvasQuizQuestion } from "../models/quizzes/canvasQuizQuestionModel";
import { useTRPCClient } from "@/services/serverFunctions/trpcClient";
import type { Saved } from "../services/saveItNow";

export const canvasQuizKeys = {
  quizzes: (canvasCourseId: number) =>
    ["canvas", canvasCourseId, "quizzes"] as const,
  // under quizzes, so anything that refreshes the quizzes refreshes these too
  questions: (canvasCourseId: number, canvasQuizId: number) =>
    ["canvas", canvasCourseId, "quizzes", canvasQuizId, "questions"] as const,
  versionsTaken: (canvasCourseId: number, canvasQuizId: number) =>
    ["canvas", canvasCourseId, "quizzes", canvasQuizId, "versionsTaken"] as const,
};

export const useCanvasQuizzesQuery = () => {
  const { data: settings } = useLocalCourseSettingsQuery();

  return useQuery({
    queryKey: canvasQuizKeys.quizzes(settings.canvasId),
    queryFn: async () => canvasQuizService.getAll(settings.canvasId),
  });
};

/**
 * After the app changed a quiz in Canvas: reads that one back into the cached
 * list, and its questions with it, so that its status is right at once wherever it shows.
 */
export async function refreshCanvasQuiz(queryClient: QueryClient, canvasCourseId: number, canvasQuizId: number) {
  queryClient.setQueryData(canvasQuizKeys.quizzes(canvasCourseId), upsert(byId, await canvasQuizService.get(canvasCourseId, canvasQuizId)));
  await rereadQuestions(queryClient, canvasCourseId, canvasQuizId);
}

/**
 * A quiz's questions in Canvas, read again now. Marking them stale would not do: the module list's status only
 * listens for them (see CalendarQuizQuestionsProvider), so it would show the quiz as differing until some page
 * that asks for them (Compare with Canvas) was opened.
 */
const rereadQuestions = async (queryClient: QueryClient, canvasCourseId: number, canvasQuizId: number) => {
  const queryKey = canvasQuizKeys.questions(canvasCourseId, canvasQuizId);
  // a read already on its way (the calendar's queue reaching this quiz) was asked before the change: dropped, or
  // it would be taken as this one and leave the quiz showing as differing
  await queryClient.cancelQueries({ queryKey });
  return queryClient.fetchQuery({ queryKey, queryFn: () => canvasQuizService.getQuizQuestions(canvasCourseId, canvasQuizId), staleTime: 0 });
};

export const useRefreshCanvasQuiz = () => {
  const { data: settings } = useLocalCourseSettingsQuery();
  const queryClient = useQueryClient();
  return (canvasQuizId: number) => refreshCanvasQuiz(queryClient, settings.canvasId, canvasQuizId);
};

export const useCanvasQuizQuestionsQuery = (canvasQuizId: number | undefined) => {
  const { data: settings } = useLocalCourseSettingsQuery();

  return useQuery({
    queryKey: canvasQuizKeys.questions(settings.canvasId, canvasQuizId ?? 0),
    queryFn: async () =>
      canvasQuizService.getQuizQuestions(settings.canvasId, canvasQuizId!),
    enabled: canvasQuizId !== undefined,
  });
};

/** Each quiz version students took, newest first; empty if nobody started. */
export const useCanvasQuizVersionsTakenQuery = (
  canvasQuizId: number | undefined,
) => {
  const { data: settings } = useLocalCourseSettingsQuery();

  return useQuery({
    queryKey: canvasQuizKeys.versionsTaken(settings.canvasId, canvasQuizId ?? 0),
    queryFn: () =>
      canvasQuizService.getVersionsTaken(settings.canvasId, canvasQuizId!),
    enabled: canvasQuizId !== undefined,
  });
};

/** The questions one attempt got; an attempt never changes, so it is never refetched. */
export const useCanvasAttemptQuestionsQuery = (attemptId: number | undefined) =>
  useQuery({
    queryKey: ["canvas", "quizAttemptQuestions", attemptId],
    queryFn: () => canvasQuizService.getAttemptQuestions(attemptId!),
    enabled: attemptId !== undefined,
    staleTime: Infinity,
  });

export const useAddQuizToCanvasMutation = () => {
  const { data: settings } = useLocalCourseSettingsQuery();
  const refresh = useRefreshCanvasQuiz();
  const addToModule = useAddToCanvasModule();
  const canvasLinkTargets = useCanvasLinkTargets();
  const prepareImages = usePrepareImagesForCanvas();

  const commitAfterPublish = useCommitAfterPublish();

  return useMutation({
    mutationFn: async ({
      quiz,
      moduleName,
    }: {
      quiz: LocalQuiz;
      moduleName: string;
    }) => {
      requireDatesInOrder(quiz);
      const assignmentGroup = settings.assignmentGroups.find(
        (g) => g.name === quiz.localAssignmentGroupName
      );
      let canvasQuizId = 0;
      let committed: Awaited<ReturnType<typeof commitAfterPublish>>;
      // the quiz has no page in Canvas to name the toast by until it is added
      const id = `adding quiz ${moduleName}/${quiz.name}`;
      await inSteps(
        [
          {
            name: "settings and questions",
            run: async () => {
              const publishSettings = await prepareImages(quizMarkdownParts(quiz));
              canvasQuizId = await canvasQuizService.create(settings.canvasId, quiz, publishSettings, assignmentGroup?.canvasId, canvasLinkTargets);
            },
          },
          {
            name: "its place in its module",
            run: async () => {
              await Promise.all([
                refresh(canvasQuizId),
                addToModule(moduleName, { type: "Quiz", id: canvasQuizId, title: quiz.name }),
              ]);
            },
          },
          {
            name: "committing the course's files",
            run: async () => {
              committed = await commitAfterPublish(`quiz "${quiz.name}"`, true);
            },
          },
        ],
        { step: (at, of, name) => showStepToast(id, `Adding "${quiz.name}" to Canvas`, at, of, name), clear: () => toast.dismiss(id) },
      );
      const said = [`Added "${quiz.name}" to Canvas, in the "${moduleName}" module.`, committed?.message].filter(Boolean).join(" ");
      if (committed?.failed) toast(said, { id, icon: "⚠️", duration: Infinity });
      else toast.success(said, { id, duration: Infinity });
    },
    onError: (error) => showErrorToast(error.message),
  });
};

const submissionWarning = (count: number, changes: string) =>
  `${count} student${count === 1 ? " has" : "s have"} already started this quiz in Canvas.

Updating changes its questions: ${changes}. Students who already started keep the questions and answer key they got, and Canvas will not regrade them.

Update anyway?`;

const useSaveItNow = () => {
  const { data: settings } = useLocalCourseSettingsQuery();
  const trpcClient = useTRPCClient();
  return (canvasQuizId: number): Promise<Saved> =>
    trpcClient.canvasQuiz.saveItNow
      .mutate({ courseName: settings.name, canvasQuizId })
      .catch(() => ({ saved: false, stopped: "the app's server did not answer" }));
};

function announcePublishedQuestions(sent: string, outcome: Saved, canvasCourseId: number, canvasQuizId: number) {
  const page = `${baseCanvasUrl}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
  // same id as the warning, so a success replaces a warning left up by an earlier try
  if (outcome.saved) toast.success(`${sent} Students get the new questions from now on.`, { id: page, duration: 8_000 });
  else showActionNeededToast(`${sent} Students still get the old questions until you click "Save it now" on the quiz page. The app tried to save it for you but could not: ${outcome.stopped}.`, page, "Open the quiz in Canvas");
}

/**
 * Makes an existing Canvas quiz match the file, settings and questions, from
 * the first check to the commit as one toast of steps that its outcome then
 * replaces. Asks first if students have already started and its questions
 * would be replaced, and on a published quiz presses Canvas's "Save it now",
 * or says that it still needs clicking.
 */
export const useUpdateQuizInCanvasMutation = () => {
  const { data: settings } = useLocalCourseSettingsQuery();
  const queryClient = useQueryClient();
  const canvasLinkTargets = useCanvasLinkTargets();
  const prepareImages = usePrepareImagesForCanvas();
  const placeInModule = usePlaceInCanvasModule();
  const saveItNow = useSaveItNow();

  const commitAfterPublish = useCommitAfterPublish();

  return useMutation({
    mutationFn: async ({
      quiz,
      canvasQuizId,
      moduleName,
    }: {
      quiz: LocalQuiz;
      canvasQuizId: number;
      moduleName: string;
    }) => {
      requireDatesInOrder(quiz);
      const page = `${baseCanvasUrl}/courses/${settings.canvasId}/quizzes/${canvasQuizId}`;
      let publishSettings: Awaited<ReturnType<typeof prepareImages>> | undefined;
      let summary: Awaited<ReturnType<typeof canvasQuizService.update>> | undefined;
      let saved: Saved | undefined;
      let committed: Awaited<ReturnType<typeof commitAfterPublish>>;
      const placed: string[] = [];
      const done = await inSteps(
        [
          {
            name: "checking what students have taken",
            run: async () => {
              const versions = await canvasQuizService.getVersionsTaken(settings.canvasId, canvasQuizId);
              publishSettings = await prepareImages(quizMarkdownParts(quiz));
              if (versions.length === 0) return;
              const studentsGot = await canvasQuizService.getAttemptQuestions(versions[0].attemptId);
              const pointsError = pointTotalChangeError(quiz.questions, studentsGot);
              if (pointsError) throw new Error(pointsError);
              // the warning is about changing the questions, which the update
              // skips when they already match the file
              const canvasQuestions = await canvasQuizService.getQuizQuestions(settings.canvasId, canvasQuizId);
              const submissions = versions.reduce((sum, v) => sum + v.attempts, 0);
              const changes = describeQuestionPlan(planQuestionUpdates(quiz.questions, canvasQuestions, publishSettings));
              if (changes && !window.confirm(submissionWarning(submissions, changes))) return "stop";
            },
          },
          {
            name: "settings and questions",
            run: async () => {
              const assignmentGroup = settings.assignmentGroups.find((g) => g.name === quiz.localAssignmentGroupName);
              summary = await canvasQuizService.update(settings.canvasId, canvasQuizId, quiz, publishSettings!, {
                canvasAssignmentGroupId: assignmentGroup?.canvasId,
                canvasLinkTargets,
                planQuestions: (canvasQuestions) => planQuestionUpdates(quiz.questions, canvasQuestions, publishSettings!),
              });
              // Canvas's answer colours the quiz now; the read-back confirms it
              queryClient.setQueryData(canvasQuizKeys.quizzes(settings.canvasId), merge(byId, summary.quiz));
            },
          },
          {
            name: "reading it back, saved for students if published",
            run: async () => {
              // together: the save doesn't change what the questions read back as, and both are slow
              const [outcome] = await Promise.all([
                summary!.needsSaveInCanvas ? saveItNow(canvasQuizId) : undefined,
                rereadQuestions(queryClient, settings.canvasId, canvasQuizId),
              ]);
              saved = outcome;
            },
          },
          {
            name: "its place in its module",
            run: async () => {
              await Promise.all([
                // after the save: its counts and points are the saved ones
                canvasQuizService.get(settings.canvasId, canvasQuizId).then((read) => queryClient.setQueryData(canvasQuizKeys.quizzes(settings.canvasId), upsert(byId, read))),
                placeInModule(moduleName, { type: "Quiz", id: canvasQuizId, title: quiz.name }, (changed) => placed.push(changed)),
              ]);
            },
          },
          {
            name: "committing the course's files",
            run: async () => {
              committed = await commitAfterPublish(`quiz "${quiz.name}"`, true);
            },
          },
        ],
        { step: (at, of, name) => showStepToast(page, `Updating "${quiz.name}" in Canvas`, at, of, name), clear: () => toast.dismiss(page) },
      );
      // false: cancelled at the "students already started" question
      if (!done) return false;

      const changes = describeQuestionPlan(summary!.plan);
      const said = [
        changes
          ? `Updated "${quiz.name}" in Canvas: settings, and ${changes}.`
          : `Updated "${quiz.name}" in Canvas: settings. Its questions already matched the file, so they were left alone.`,
        saved?.saved && "Students get the new questions from now on.",
        saved?.saved === false && `Students still get the old questions until you click "Save it now" on the quiz page. The app tried to save it for you but could not: ${saved.stopped}.`,
        !saved && changes && "Students will get them when you publish.",
        ...placed,
        committed?.message,
      ]
        .filter(Boolean)
        .join(" ");
      // every outcome under the id the steps were shown under: it takes their place
      // and stays until clicked: it is the only account of what was done
      if (saved?.saved === false) showActionNeededToast(said, page, "Open the quiz in Canvas");
      else if (committed?.failed) toast(said, { id: page, icon: "⚠️", duration: Infinity });
      else toast.success(said, { id: page, duration: Infinity });
      return true;
    },
    onError: (error) => {
      console.error("Failed to update quiz in Canvas:", error);
      showErrorToast(error.message);
    },
  });
};

/**
 * Sends one question of the file to Canvas, as a row of Compare with Canvas
 * does (see sendingOneQuestion), with Update in Canvas's safeguards: it
 * refuses to change the point total students who started were scored out
 * of, asks first if students have started, and on a published quiz presses
 * Canvas's "Save it now", or says that it still needs clicking.
 */
export const useSendQuestionToCanvasMutation = () => {
  const { data: settings } = useLocalCourseSettingsQuery();
  const queryClient = useQueryClient();
  const prepareImages = usePrepareImagesForCanvas();
  const commitAfterPublish = useCommitAfterPublish();
  const saveItNow = useSaveItNow();
  return useMutation({
    mutationFn: async ({ quiz, canvasQuiz, row, canvasQuestions }: { quiz: LocalQuiz; canvasQuiz: CanvasQuiz; row: { local?: number; canvas?: number }; canvasQuestions: CanvasQuizQuestion[] }) => {
      const sending = sendingOneQuestion(planQuestionUpdates(quiz.questions, canvasQuestions, settings), row);
      const question = sending.add === undefined ? undefined : quiz.questions[sending.add];
      const what =
        sending.add === undefined ? `Canvas question ${sending.remove! + 1} removed` : `question ${sending.add + 1} ${sending.remove === undefined ? "added" : "replaced"}`;
      const publishSettings = await prepareImages(question ? [question.text, ...question.answers.map((a) => a.text)] : []);
      const versions = await canvasQuizService.getVersionsTaken(settings.canvasId, canvasQuiz.id);
      if (versions.length > 0) {
        const studentsGot = await canvasQuizService.getAttemptQuestions(versions[0].attemptId);
        const after = sending.order.map((i) => (i === "new" ? question! : convertQuestion(canvasQuestions[i])));
        const pointsError = pointTotalChangeError(after, studentsGot);
        if (pointsError) throw new Error(pointsError);
        if (!window.confirm(submissionWarning(versions.reduce((sum, v) => sum + v.attempts, 0), what))) return false;
      }
      await canvasQuizService.sendQuestion(settings.canvasId, canvasQuiz.id, quiz, publishSettings, sending, canvasQuestions);
      const saved = canvasQuiz.published ? await saveItNow(canvasQuiz.id) : undefined;
      await rereadQuestions(queryClient, settings.canvasId, canvasQuiz.id);
      const sent = `Sent to Canvas: ${what} in "${quiz.name}".`;
      if (saved) announcePublishedQuestions(sent, saved, settings.canvasId, canvasQuiz.id);
      else toast.success(sent);
      return true;
    },
    onSuccess: (sent, { quiz }) => {
      if (sent) commitAfterPublish(`quiz "${quiz.name}"`);
    },
    onError: (error) => showErrorToast(error.message),
  });
};

export const useDeleteQuizFromCanvasMutation = () => {
  const { data: settings } = useLocalCourseSettingsQuery();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (canvasQuizId: number) => {
      await canvasQuizService.delete(settings.canvasId, canvasQuizId);
    },
    onSuccess: (_data, canvasQuizId) => {
      queryClient.setQueryData(canvasQuizKeys.quizzes(settings.canvasId), remove(byId, canvasQuizId));
    },
  });
};
