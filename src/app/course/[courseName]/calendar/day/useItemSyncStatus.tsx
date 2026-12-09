"use client";
import { createContext, ReactNode, useContext, useMemo, useState } from "react";
import { ItemKind } from "@/features/local/course/courseItemTypes";
import { useCanvasAssignmentsQuery } from "@/features/canvas/hooks/canvasAssignmentHooks";
import { useRosterGroupSetsQuery, useRosterStudentsQuery } from "@/features/canvas/roster/rosterHooks";
import { LocalAssignment, AssignmentScheduleEntry } from "@/features/local/assignments/models/localAssignment";
import { getScheduleEntryStatus } from "./getAssignmentSyncStatus";
import { remembered } from "./useMarkdownItemStatus";
import { CHECKING, statusesOf } from "../../itemKindRules";
import { useLocalCourseSettingsQuery } from "@/features/local/course/localCoursesHooks";
import { useEachKind } from "../../itemKinds";

export type ItemType = ItemKind;

/**
 * How each item stands against Canvas, for the calendar and the module list:
 * `statusOf` and `ready` are the kinds' own word (see statusesOf), and
 * `scheduleStatusOf` compares one batch of an assignment's Schedule.
 */
function useSyncStatuses() {
  const { data: settings } = useLocalCourseSettingsQuery();
  const { data: canvasAssignments } = useCanvasAssignmentsQuery();
  const { data: rosterStudents } = useRosterStudentsQuery();
  const { data: rosterGroupSets } = useRosterGroupSetsQuery();
  const eachKind = useEachKind((kind) => kind.useStatusOf());
  // the record is new each render; kept is the last one whose functions differed from the one before
  const [kept, setKept] = useState(eachKind);
  const unchanged = Object.entries(eachKind).every(([kind, statusOf]) => Object.is(statusOf, kept[kind as ItemKind]));
  if (!unchanged) setKept(eachKind);
  const byKind = unchanged ? kept : eachKind;
  // holds are judged against the day the page was opened
  const [now] = useState(() => new Date());
  // the same statuses until a kind's comparison changes (each kind's is the same function until
  // what it compares with changes): the calendar and every module's list read them, and redraw only then
  return useMemo(() => {
    const roster = { students: rosterStudents, groupSets: rosterGroupSets };
    const { ready, statusOf } = statusesOf(byKind, now);
    const scheduleStatusOf = (assignment: LocalAssignment, entry: AssignmentScheduleEntry) => {
      if (!canvasAssignments) return CHECKING;
      const canvasAssignment = canvasAssignments.find((c) => c.name === assignment.name);
      return remembered(
        `${settings.name}/schedule/${assignment.name}/${entry.date}`,
        [assignment, canvasAssignment, rosterStudents, rosterGroupSets, entry],
        () => getScheduleEntryStatus(assignment, entry, canvasAssignment, roster),
      );
    };
    return { ready, statusOf, scheduleStatusOf };
  }, [byKind, now, settings, canvasAssignments, rosterStudents, rosterGroupSets]);
}

const SyncStatusContext = createContext<ReturnType<typeof useSyncStatuses> | undefined>(undefined);

export function SyncStatusProvider({ children }: { children: ReactNode }) {
  return <SyncStatusContext.Provider value={useSyncStatuses()}>{children}</SyncStatusContext.Provider>;
}

export function useItemSyncStatus() {
  const statuses = useContext(SyncStatusContext);
  if (!statuses) throw new Error("useItemSyncStatus needs a SyncStatusProvider");
  return statuses;
}
