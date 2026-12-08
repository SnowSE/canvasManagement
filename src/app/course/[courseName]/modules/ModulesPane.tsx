"use client";
import { PaneHeader } from "@/components/panes/PaneHeader";
import { usePersistedScroll } from "@/components/usePersistedScroll";
import { useCourseContext } from "../context/courseContext";
import ModuleList from "./ModuleList";
import { ModuleSelectionProvider, useModuleSelection } from "./bulk/moduleSelection";
import { Suspense } from "react";
import { showWholeTerm, useShownCourses, useWholeTerm } from "../context/wholeTerm";
import { useLocalCourseSettingsQuery } from "@/features/local/course/localCoursesHooks";
import { getTermName } from "@/features/local/utils/timeUtils";
import { CourseInPage } from "../context/CourseProviders";
import { BulkBar, CourseInList } from "./bulk/BulkBar";

/** The module list, with its search and filters in a pinned header; the scroll is remembered per course. */
export function ModulesContent() {
  const { courseName } = useCourseContext();
  const { data: settings } = useLocalCourseSettingsQuery();
  const wholeTerm = useWholeTerm();
  const courses = useShownCourses(courseName);
  // one course, or a term's: going to another course of the term keeps the list as it is
  const listed = courses.join("\n");
  // after the remembered modules have re-expanded (and their open animation)
  const scrollRef = usePersistedScroll(`moduleListScroll-${listed}`, 500);
  return (
    <div ref={scrollRef} className="h-full overflow-y-auto text-sm leading-relaxed pe-2 pb-6">
      <label className="flex items-center gap-1 text-xs text-slate-400">
        <input type="checkbox" checked={wholeTerm} onChange={(e) => showWholeTerm(e.target.checked)} />
        every course of {getTermName(settings.startDate)}
      </label>
      {/* a list of its own: another starts with no filters, searches or checked items */}
      <ModuleSelectionProvider key={listed} courses={courses}>
        <ModulesHeader />
        {wholeTerm ? <TermModules courses={courses} /> : <CourseModules />}
      </ModuleSelectionProvider>
    </div>
  );
}

const CourseModules = () => (
  <>
    <CourseInList />
    <ModuleList />
  </>
);

/** Every course of this course's term in the one list: the filters, searches, counts and checked items cover them all, and each item is sent to its own course. */
function TermModules({ courses }: { courses: string[] }) {
  return courses.map((name) => (
    <section key={name}>
      <div className="mt-3 text-base font-semibold text-slate-100">{name}</div>
      <Suspense fallback={<div className="text-slate-500">…</div>}>
        <CourseInPage courseName={name}>
          <CourseModules />
        </CourseInPage>
      </Suspense>
    </section>
  ));
}

function ModulesHeader() {
  const { setAllOpen } = useModuleSelection();
  return (
    <PaneHeader
      pin={{ key: "modules-header", label: "the module search and filters" }}
      setAllOpen={setAllOpen}
    >
      <BulkBar />
    </PaneHeader>
  );
}
