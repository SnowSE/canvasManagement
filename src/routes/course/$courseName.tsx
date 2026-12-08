import { createFileRoute, Outlet, retainSearchParams } from "@tanstack/react-router";
import { CourseProviders } from "@/app/course/[courseName]/context/CourseProviders";
import { Suspense, useEffect } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { warmEditor } from "@/components/editor/MonacoEditor";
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
      {/* held here so the statuses, drags and panes carry over from page to page */}
      <CourseProviders courseName={decodedCourseName}>
        {/* its own boundary: the fetch starts with the page without holding it */}
        <ErrorBoundary fallback={null}>
          <Suspense>
            <WarmUp />
          </Suspense>
        </ErrorBoundary>
        <CourseFrame>
          <Outlet />
        </CourseFrame>
      </CourseProviders>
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
