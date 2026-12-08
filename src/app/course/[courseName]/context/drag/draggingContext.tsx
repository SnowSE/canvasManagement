"use client";
import { ItemKind } from "@/features/local/course/courseItemTypes";
import { IModuleItem } from "@/features/local/modules/IModuleItem";
import { createContext, useContext, DragEvent } from "react";

export interface DraggableItem {
  // the course it was dragged from; a lecture, which only its own calendar shows, says none
  courseName?: string;
  item: IModuleItem;
  sourceModuleName: string | undefined; // undefined for lectures
  type: ItemKind | "lecture";
  // when dragging one batch of an assignment's Schedule: that batch's date
  scheduleDate?: string;
}

/**
 * What a drop carries, unless it was dragged from another course (a term's
 * courses share a module list): moving an item is within its own course.
 */
export function dropped(rawData: string, courseName: string): DraggableItem | undefined {
  if (!rawData) return undefined;
  const item: DraggableItem = JSON.parse(rawData);
  return item.courseName === undefined || item.courseName === courseName ? item : undefined;
}

export interface DraggingContextInterface {
  itemDropOnDay: (e: DragEvent, droppedOnDay: string) => void;
  itemDropOnModule: (e: DragEvent, moduleName: string) => void;
}
export const DraggingContext =
  createContext<DraggingContextInterface>({
  itemDropOnDay: () => {},
  itemDropOnModule: () => {},
});

export function useDraggingContext() {
  return useContext(DraggingContext);
}
