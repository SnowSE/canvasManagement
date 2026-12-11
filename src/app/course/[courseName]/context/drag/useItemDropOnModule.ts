"use client";
import { Dispatch, SetStateAction, useCallback, DragEvent } from "react";
import { dropped } from "./draggingContext";
import { useCourseContext } from "../courseContext";
import { useSaveMovedItem } from "./useSaveMovedItem";

export function useItemDropOnModule({
  setIsDragging,
}: {
  setIsDragging: Dispatch<SetStateAction<boolean>>;
}) {
  const saveMoved = useSaveMovedItem();
  const { courseName } = useCourseContext();

  return useCallback(
    (e: DragEvent, dropModuleName: string) => {
      const carried = dropped(e.dataTransfer.getData("draggableItem"), courseName);
      if (!carried) return setIsDragging(false);
      const { type, item, sourceModuleName } = carried;
      // a lecture has no module: it drops on days only
      if (type !== "lecture" && sourceModuleName) saveMoved(type, item, sourceModuleName, dropModuleName);
      setIsDragging(false);
    },
    [saveMoved, setIsDragging, courseName],
  );
}
