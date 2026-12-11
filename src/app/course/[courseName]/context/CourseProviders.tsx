"use client";
import { ReactNode } from "react";
import CourseContextProvider from "./CourseContextProvider";
import DraggingContextProvider from "./drag/DraggingContextProvider";
import { DragStyleContextProvider } from "./drag/dragStyleContext";
import CalendarItemsContextProvider from "./CalendarItemsContextProvider";
import CalendarQuizQuestionsProvider from "./CalendarQuizQuestionsProvider";
import { SyncStatusProvider } from "../calendar/day/useItemSyncStatus";

/**
 * What everything showing a course's items stands in: the calendar, the
 * module list and an item's editor show the same items with the same status
 * against Canvas, with the statuses and drags held here.
 */
export function CourseProviders({ courseName, children }: { courseName: string; children: ReactNode }) {
  return (
    <DragStyleContextProvider>
      <CourseInPage courseName={courseName}>{children}</CourseInPage>
    </DragStyleContextProvider>
  );
}

/**
 * A course shown inside another course's page (one of a term's, in the one
 * module list): all of the above but the look of a drag under way, which is
 * the page's. The page's own course is shown this way too, so that going to
 * another course of the term changes no course's place in the list.
 */
export function CourseInPage({ courseName, children }: { courseName: string; children: ReactNode }) {
  return (
    <CourseContextProvider localCourseName={courseName}>
      <DraggingContextProvider>
        <CalendarItemsContextProvider>
          <CalendarQuizQuestionsProvider>
            <SyncStatusProvider>{children}</SyncStatusProvider>
          </CalendarQuizQuestionsProvider>
        </CalendarItemsContextProvider>
      </DraggingContextProvider>
    </CourseContextProvider>
  );
}
