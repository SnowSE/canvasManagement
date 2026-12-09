import { CanvasAssignment } from "@/features/canvas/models/assignments/canvasAssignment";
import { CanvasPage } from "@/features/canvas/models/pages/canvasPageModel";
import { CanvasQuiz } from "@/features/canvas/models/quizzes/canvasQuizModel";

/** The course's items as Canvas has them; a list is undefined until Canvas answers. */
export interface CanvasItemLists {
  assignments?: CanvasAssignment[];
  quizzes?: CanvasQuiz[];
  pages?: CanvasPage[];
}

/**
 * A local item's counterpart in Canvas, matched by name (an assignment's
 * name, a quiz's or page's title), as the calendar, the module list and the
 * semester page all match them.
 */
export function findCanvasItem(
  type: "assignment" | "quiz" | "page",
  name: string,
  canvas: CanvasItemLists,
) {
  if (type === "assignment")
    return canvas.assignments?.find((c) => c.name === name);
  if (type === "quiz") return canvas.quizzes?.find((q) => q.title === name);
  return canvas.pages?.find((p) => p.title === name);
}
