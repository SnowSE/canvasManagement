"use client";
import { useSyncExternalStore } from "react";
import { remember, subscribeToStorage } from "@/components/storage";
import { useLocalCoursesSettingsQuery } from "@/features/local/course/localCoursesHooks";
import { termCourseNames } from "@/features/local/utils/timeUtils";

const key = "wholeTerm";
/** Whether the panes that can (Modules, Participation) show every course of the term; remembered, and set from the course menu too. */
export const showWholeTerm = (on: boolean) => remember(key, String(on));
export const useWholeTerm = () =>
  useSyncExternalStore(subscribeToStorage, () => localStorage.getItem(key) === "true", () => false);

/** The courses such a pane shows: this one, or every course of its term. */
export function useShownCourses(courseName: string) {
  const wholeTerm = useWholeTerm();
  const { data: allSettings } = useLocalCoursesSettingsQuery();
  return wholeTerm ? termCourseNames(allSettings, courseName) : [courseName];
}
