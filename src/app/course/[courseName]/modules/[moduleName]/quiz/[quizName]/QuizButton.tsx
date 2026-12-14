import { useSettingsWithCanvasFiles } from "@/features/canvas/hooks/canvasCourseFileHooks";
import { useModulesOfName } from "@/features/local/modules/localCourseModuleHooks";
import {
  EditorFooter,
  FooterAction,
} from "@/app/course/[courseName]/EditorFooter";
import { useCanvasModuleNames } from "@/features/canvas/hooks/canvasModuleHooks";
import { getSyncReport, sharedNameProblem } from "@/app/course/[courseName]/calendar/day/getAssignmentSyncStatus";
import { TrashIcon } from "@/components/icons/ActionIcons";
import { dateOrderProblem } from "@/features/local/utils/timeUtils";
import { useCanvasAssignmentsQuery } from "@/features/canvas/hooks/canvasAssignmentHooks";
import { useCourseContext } from "@/app/course/[courseName]/context/courseContext";
import Modal, { useModal } from "@/components/Modal";
import {
  useCanvasQuizQuestionsQuery,
  useCanvasQuizzesQuery,
  useAddQuizToCanvasMutation,
  useDeleteQuizFromCanvasMutation,
  useUpdateQuizInCanvasMutation,
} from "@/features/canvas/hooks/canvasQuizHooks";
import { baseCanvasUrl } from "@/features/canvas/services/canvasServiceUtils";
import {
  useDeleteQuizMutation,
  useQuizQuery,
} from "@/features/local/quizzes/quizHooks";
import { getCourseUrl, getModuleItemUrl } from "@/services/urlUtils";
import { useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { LocalQuiz } from "@/features/local/quizzes/models/localQuiz";
import { useItemNavigation } from "../../../../hooks/useItemNavigation";

export function QuizButtons({
  moduleName,
  quizName,
  draft,
}: {
  quizName: string;
  moduleName: string;
  /** The quiz as the editor's text has it, ahead of the save, so the status follows the typing. */
  draft?: LocalQuiz;
}) {
  const navigate = useNavigate();
  const { courseName } = useCourseContext();
  // with each course file's address in Canvas, as the item's links to files are sent
  const settings = useSettingsWithCanvasFiles();
  const { data: canvasQuizzes } = useCanvasQuizzesQuery();
  const { data: canvasAssignments } = useCanvasAssignmentsQuery();

  const { data: quiz } = useQuizQuery(moduleName, quizName);
  const addToCanvas = useAddQuizToCanvasMutation();
  const deleteFromCanvas = useDeleteQuizFromCanvasMutation();
  const updateInCanvas = useUpdateQuizInCanvasMutation();
  const deleteLocal = useDeleteQuizMutation();
  const modal = useModal();
  const { previousUrl, nextUrl } = useItemNavigation(
    "quiz",
    quizName,
    moduleName,
  );

  const quizInCanvas = canvasQuizzes?.find((c) => c.title === quizName);
  const { names: canvasModules } = useCanvasModuleNames("quiz", quizInCanvas);
  const { data: canvasQuestions } = useCanvasQuizQuestionsQuery(
    quizInCanvas?.id,
  );

  const modulesOfName = useModulesOfName();
  const differences = useMemo(
    () =>
      quizInCanvas
        ? getSyncReport({
            item: draft ?? quiz,
            canvasItem: quizInCanvas,
            type: "quiz",
            settings,
            canvasLinkTargets: {
              assignments: canvasAssignments,
              quizzes: canvasQuizzes,
            },
            canvasQuestions,
            module: canvasModules && { file: moduleName, canvas: canvasModules },
          }).differences
        : [],
    [
      canvasAssignments,
      canvasModules,
      canvasQuestions,
      draft,
      canvasQuizzes,
      moduleName,
      quiz,
      quizInCanvas,
      settings,
    ],
  );

  const extraActions: FooterAction[] = quizInCanvas
    ? [
        {
          label: "Delete from Canvas",
          icon: <TrashIcon />,
          danger: true,
          disabled: deleteFromCanvas.isPending,
          onClick: () => deleteFromCanvas.mutate(quizInCanvas.id),
        },
      ]
    : [
        {
          label: "Delete locally",
          icon: <TrashIcon />,
          danger: true,
          onClick: () => modal.openModal(),
          opensDialog: true,
        },
      ];

  return (
    <EditorFooter
      type="quiz"
      name={quizName}
      moduleName={moduleName}
      canvasLoading={canvasQuizzes === undefined}
      canvasItem={
        quizInCanvas && {
          id: quizInCanvas.id,
          published: quizInCanvas.published === true,
        }
      }
      differences={differences}
      canvasUrl={
        quizInCanvas &&
        `${baseCanvasUrl}/courses/${settings.canvasId}/quizzes/${quizInCanvas.id}`
      }
      compareUrl={getModuleItemUrl(courseName, moduleName, "quiz", quizName)}
      busy={
        addToCanvas.isPending ||
        deleteFromCanvas.isPending ||
        updateInCanvas.isPending
      }
      problem={dateOrderProblem(draft ?? quiz) ?? sharedNameProblem("quiz", quizName, modulesOfName("quiz", quizName))}
      // what the footer compares is what it sends
      onAdd={() => addToCanvas.mutate({ quiz: draft ?? quiz, moduleName })}
      onUpdate={() =>
        quizInCanvas &&
        updateInCanvas.mutate({
          quiz: draft ?? quiz,
          canvasQuizId: quizInCanvas.id,
          moduleName,
        })
      }
      updateTitle="Pushes settings, moves the quiz to this file's module and, if any question differs, replaces the questions in Canvas with the file's. If it replaced them on a published quiz, it saves the quiz for students as Save it now in Canvas does, or asks you to click that if it could not. Warns first if students have started."
      extraActions={extraActions}
      previousUrl={previousUrl}
      nextUrl={nextUrl}
    >
      <Modal modalControl={modal} modalWidth="w-1/5">
        {({ closeModal }) => (
          <div>
            <div className="text-center">
              Are you sure you want to delete this quiz locally?
            </div>
            <br />
            <div className="flex justify-around gap-3">
              <button
                onClick={async () => {
                  await deleteLocal.mutateAsync({
                    moduleName,
                    quizName,
                    courseName,
                  });
                  navigate({ to: getCourseUrl(courseName) });
                }}
                className="btn-danger"
              >
                Yes
              </button>
              <button onClick={closeModal}>No</button>
            </div>
          </div>
        )}
      </Modal>
    </EditorFooter>
  );
}
