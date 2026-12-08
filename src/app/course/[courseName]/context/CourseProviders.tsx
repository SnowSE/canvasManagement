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
    <CourseContextProvider localCourseName={courseName}>
      <DragStyleContextProvider>
        <DraggingContextProvider>
          <CalendarItemsContextProvider>
            <CalendarQuizQuestionsProvider>
              <SyncStatusProvider>{children}</SyncStatusProvider>
            </CalendarQuizQuestionsProvider>
          </CalendarItemsContextProvider>
        </DraggingContextProvider>
      </DragStyleContextProvider>
    </CourseContextProvider>
  );
}
