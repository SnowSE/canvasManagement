import { createFileRoute, Outlet, retainSearchParams } from "@tanstack/react-router";
import CourseContextProvider from "@/app/course/[courseName]/context/CourseContextProvider";
import { Suspense, useEffect } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { warmEditor } from "@/components/editor/MonacoEditor";
import DraggingContextProvider from "@/app/course/[courseName]/context/drag/DraggingContextProvider";
import { DragStyleContextProvider } from "@/app/course/[courseName]/context/drag/dragStyleContext";
import CalendarItemsContextProvider from "@/app/course/[courseName]/context/CalendarItemsContextProvider";
import { SyncStatusProvider } from "@/app/course/[courseName]/calendar/day/useItemSyncStatus";
import CalendarQuizQuestionsProvider from "@/app/course/[courseName]/context/CalendarQuizQuestionsProvider";
import { useAllModulesFiles } from "@/features/local/files/fileHooks";
import { CourseFrameWithPanes as CourseFrame } from "@/app/course/[courseName]/panes/CourseFrame";

export const Route = createFileRoute("/course/$courseName")({
  // a pane in its own window: ?pane=<id>, kept as that window moves between items (see panes/popOut);
  // the row a link asks for: ?panes=<layout>, taken once and dropped (see panes/FollowNavigation)
  validateSearch: (search: Record<string, unknown>): { pane?: string; panes?: string } => ({
    pane: typeof search.pane === "string" ? search.pane : undefined,
    panes: typeof search.panes === "string" ? search.panes : undefined,
  }),
  search: { middlewares: [retainSearchParams(["pane"])] },
  component: CourseLayout,
});

function CourseLayout() {
  const { courseName } = Route.useParams();
  const decodedCourseName = decodeURIComponent(courseName);
  if (courseName.includes(".js.map")) {
    return <div></div>;
  }
  return (
    <Suspense>
      <CourseContextProvider localCourseName={decodedCourseName}>
        {/* the calendar, the module list and an item's editor show the same
            items with the same status against Canvas; held here so the
            statuses, drags and panes carry over from page to page */}
        <DragStyleContextProvider>
          <DraggingContextProvider>
            <CalendarItemsContextProvider>
              <CalendarQuizQuestionsProvider>
                <SyncStatusProvider>
                  {/* its own boundary: the fetch starts with the page without holding it */}
                  <ErrorBoundary fallback={null}>
                    <Suspense>
                      <WarmUp />
                    </Suspense>
                  </ErrorBoundary>
                  <CourseFrame>
                    <Outlet />
                  </CourseFrame>
                </SyncStatusProvider>
              </CalendarQuizQuestionsProvider>
            </CalendarItemsContextProvider>
          </DraggingContextProvider>
        </DragStyleContextProvider>
      </CourseContextProvider>
    </Suspense>
  );
}

/** Starts what the next clicks will need, without holding the page: every module's files, then the editor. */
const WarmUp = () => {
  useAllModulesFiles();
  // once the page has drawn and the browser is idle, the editor loads, ready for the first click
  useEffect(() => {
    const id = (window.requestIdleCallback ?? setTimeout)(warmEditor);
    return () => (window.cancelIdleCallback ?? clearTimeout)(id);
  }, []);
  return null;
};
