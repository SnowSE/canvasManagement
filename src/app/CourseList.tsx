"use client";
import { useState, type DragEvent, type KeyboardEvent } from "react";
import { useLocalCoursesSettingsQuery } from "@/features/local/course/localCoursesHooks";
import {
  useGlobalSettingsQuery,
  useUpdateGlobalSettingsMutation,
} from "@/features/local/globalSettings/globalSettingsHooks";
import {
  getDateKey,
  getTermName,
  groupByStartDate,
} from "@/features/local/utils/timeUtils";
import { moveCourseWithinTerm } from "@/features/local/globalSettings/globalSettingsUtils";
import { GlobalSettingsCourse } from "@/features/local/globalSettings/globalSettingsModels";
import { getCourseUrl } from "@/services/urlUtils";
import { Link } from "@tanstack/react-router";
import Modal, { useModal } from "@/components/Modal";
import { Spinner } from "@/components/Spinner";

type Drag = { name: string; term: string; from: number };
type DropTarget = { term: string; index: number };

export default function CourseList({ isEditing }: { isEditing: boolean }) {
  const { data: allSettings } = useLocalCoursesSettingsQuery();
  const { data: globalSettings } = useGlobalSettingsQuery();
  const updateSettingsMutation = useUpdateGlobalSettingsMutation();
  // the order just dropped, shown until globalSettings.yml has been read back
  const [pending, setPending] = useState<readonly GlobalSettingsCourse[]>();
  const [drag, setDrag] = useState<Drag>();
  const [dropTarget, setDropTarget] = useState<DropTarget>();

  const order = pending ?? globalSettings.courses;
  const place = new Map(order.map((c, i) => [c.name, i]));
  const coursesByStartDate = groupByStartDate(
    [...allSettings].sort(
      (a, b) => (place.get(a.name) ?? 0) - (place.get(b.name) ?? 0),
    ),
  );

  // oldest first: on desktop terms flow left-to-right (oldest -> newest);
  // on mobile the column is reversed so the newest term sits on top.
  const sortedDates = Object.keys(coursesByStartDate).sort();

  const termByCourse = new Map(
    allSettings.map((s) => [s.name, getDateKey(s.startDate)]),
  );
  const moveCourse = (courseName: string, to: number) => {
    const courses = moveCourseWithinTerm(
      order,
      (name) => termByCourse.get(name),
      courseName,
      to,
    );
    if (courses === order) return;
    setPending(courses);
    updateSettingsMutation.mutate(
      { ...globalSettings, courses: [...courses] },
      { onSettled: () => setPending(undefined) },
    );
  };

  const endDrag = () => {
    setDrag(undefined);
    setDropTarget(undefined);
  };

  return (
    <div>
      <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-center">
        {sortedDates.map((startDate) => {
          const term = getDateKey(startDate);
          return (
            <div
              key={startDate}
              className=" border-4 border-slate-800 rounded px-3 m-3  sm:min-w-50"
            >
              <div className="text-center pb-2">{getTermName(startDate)}</div>
              {coursesByStartDate[term].map((settings, index, termCourses) => {
                const target =
                  drag && dropTarget?.term === term && dropTarget.index === index
                    ? drag.from
                    : undefined;
                return (
                  <CourseItem
                    key={settings.name}
                    courseName={settings.name}
                    isEditing={isEditing}
                    isDragged={drag?.name === settings.name}
                    dropLine={
                      target === undefined || target === index
                        ? undefined
                        : index < target
                          ? "above"
                          : "below"
                    }
                    onDragStart={() =>
                      setDrag({ name: settings.name, term, from: index })
                    }
                    onDragOver={(e) => {
                      // a course moves only within its own term
                      if (drag?.term !== term) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dropTarget?.term !== term || dropTarget.index !== index)
                        setDropTarget({ term, index });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (drag?.term === term) moveCourse(drag.name, index);
                      endDrag();
                    }}
                    onDragEnd={endDrag}
                    onKeyMove={(direction) => {
                      const to = index + direction;
                      if (to >= 0 && to < termCourses.length)
                        moveCourse(settings.name, to);
                    }}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CourseItem({
  courseName,
  isEditing,
  isDragged,
  dropLine,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onKeyMove,
}: {
  courseName: string;
  isEditing: boolean;
  isDragged: boolean;
  /** where the dragged course would land, drawn as a line on this row */
  dropLine?: "above" | "below";
  onDragStart: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
  onDragEnd: () => void;
  onKeyMove: (direction: -1 | 1) => void;
}) {
  const { data: globalSettings } = useGlobalSettingsQuery();
  const updateSettingsMutation = useUpdateGlobalSettingsMutation();
  const modal = useModal();

  return (
    <div
      data-course={courseName}
      draggable={isEditing}
      onDragStart={(e) => {
        // Firefox starts a drag only when it carries some data
        e.dataTransfer.setData("text/plain", courseName);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`
        flex items-center justify-start gap-2
        border-y-2 border-transparent
        ${dropLine === "above" ? "border-t-blue-500" : ""}
        ${dropLine === "below" ? "border-b-blue-500" : ""}
        ${isDragged ? "opacity-40" : ""}
      `}
    >
      {isEditing && (
        <button
          className="
            unstyled mb-3 px-1 text-xl leading-none
            text-slate-500 hover:text-slate-200 focus:text-slate-200
            cursor-grab active:cursor-grabbing
          "
          aria-label={`Move ${courseName}: drag it, or press the up and down arrow keys`}
          title="Drag to move within the semester"
          onKeyDown={(e: KeyboardEvent) => {
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            onKeyMove(e.key === "ArrowUp" ? -1 : 1);
          }}
        >
          ⠿
        </button>
      )}
      {isEditing && (
        <Modal
          modalControl={modal}
          buttonText="X"
          buttonClass="
            unstyled
            text-red-200 hover:text-red-400 
            bg-red-950/50 hover:bg-red-950/70
            transition-all hover:scale-110
            mb-3
          "
          modalWidth="w-1/3"
        >
          {({ closeModal }) => (
            <div>
              <div className="text-center">
                Are you sure you want to remove {courseName} from global
                settings?
              </div>
              <br />
              <div className="flex justify-around gap-3">
                <button
                  onClick={async () => {
                    await updateSettingsMutation.mutateAsync({
                      ...globalSettings,
                      courses: globalSettings.courses.filter(
                        (course) => course.name !== courseName,
                      ),
                    });
                    closeModal();
                  }}
                  disabled={updateSettingsMutation.isPending}
                  className="btn-danger"
                >
                  Yes
                </button>
                <button
                  onClick={closeModal}
                  disabled={updateSettingsMutation.isPending}
                >
                  No
                </button>
              </div>
              {updateSettingsMutation.isPending && <Spinner />}
            </div>
          )}
        </Modal>
      )}
      <Link
        to={getCourseUrl(courseName)}
        // in Edit Mode a drag on the name moves the course, not the link
        draggable={!isEditing}
        className="
          font-bold text-xl block
          transition-all hover:scale-105 hover:underline hover:text-slate-200
          mb-3
        "
      >
        {courseName}
      </Link>
    </div>
  );
}

