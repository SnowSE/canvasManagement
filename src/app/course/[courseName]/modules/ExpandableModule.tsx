"use client";
import { memo, useDeferredValue, useEffect, useMemo } from "react";
import { ItemKind, kindOf } from "@/features/local/course/courseItemTypes";
import { IModuleItem } from "@/features/local/modules/IModuleItem";
import {
  getDateFromStringOrThrow,
  getDateOnlyMarkdownString,
} from "@/features/local/utils/timeUtils";
import { useLocalCourseSettingsQuery } from "@/features/local/course/localCoursesHooks";
import { getWeekNumber } from "../calendar/calendarMonthUtils";
import Modal, { useModal } from "../../../../components/Modal";
import NewItemForm from "./NewItemForm";
import { ModuleCanvasStatus } from "./ModuleCanvasStatus";
import ClientOnly from "@/components/ClientOnly";
import { useDraggingContext } from "../context/drag/draggingContext";
import { Link } from "@tanstack/react-router";
import { getLectureUrl, getModuleItemUrl } from "@/services/urlUtils";
import { useCourseContext } from "../context/courseContext";
import { Expandable } from "../../../../components/Expandable";
import { SectionTitle } from "@/components/panes/PaneHeader";
import { useReorderCanvasModuleItemsMutation } from "@/features/canvas/hooks/canvasModuleHooks";
import {
  useCanvasModulesQuery,
  useCanvasModulesWithItemsQuery,
} from "@/features/canvas/hooks/canvasModuleHooks";
import { canvasOrderDiffers } from "@/features/local/modules/moduleItemOrder";
import { Spinner } from "@/components/Spinner";
import { itemKinds, ItemTypeIcon, useModuleItems } from "../itemKinds";
import { NewEmptyFile } from "./[moduleName]/file/NewEmptyFile";
import { useInvalidItemsQuery } from "@/features/local/modules/rawItemHooks";
import { ItemInDay } from "../calendar/day/itemInDay/ItemInDay";
import { useItemSyncStatus } from "../calendar/day/useItemSyncStatus";
import { arrangeItems } from "../itemKindRules";
import { ModuleItemRef, useModuleList } from "./bulk/moduleSelection";
import type { ItemSyncStatus } from "../calendar/day/getAssignmentSyncStatus";
import { kindsOf, matches, moduleKey, noFilter, passesContents, searchContents } from "./bulk/rules";

type ModuleItem = { type: ItemKind; item: IModuleItem };

export default function ExpandableModule({
  moduleName,
}: {
  moduleName: string;
}) {
  const { itemDropOnModule } = useDraggingContext();
  const { courseName } = useCourseContext();
  const modal = useModal();
  const reorderMutation = useReorderCanvasModuleItemsMutation();
  const { data: canvasModules } = useCanvasModulesQuery();
  const { data: canvasModulesWithItems, isFetching: canvasModulesRefetching } = useCanvasModulesWithItemsQuery();
  const { data: invalidItems } = useInvalidItemsQuery(moduleName);
  const { statusOf, ready } = useItemSyncStatus();
  const selection = useModuleList();

  const everyItem: ModuleItem[] = useModuleItems(moduleName);
  // the items with a day, in order: what Canvas's module holds
  const moduleItems = arrangeItems(everyItem, itemKinds).dated;

  const canvasModuleItems = canvasModulesWithItems?.find(
    (m) => m.name === moduleName,
  )?.items;
  const canvasOutOfOrder =
    !!canvasModuleItems &&
    canvasOrderDiffers(
      moduleItems.map((i) => i.item),
      [...canvasModuleItems]
        .sort((a, b) => a.position - b.position)
        .map((i) => i.title),
    );

  const { data: settings } = useLocalCourseSettingsQuery();
  const startDate = getDateFromStringOrThrow(
    settings.startDate,
    "expandable module week grouping",
  );

  // the pane's searches: by name (a module whose name has it shows
  // everything, another only the items whose name has it) and by contents;
  // a module with nothing to show is hidden
  // behind the typing: the box shows each key at once, and the list follows when it can (a redraw of
  // every module is dropped for the next key rather than holding it up)
  const search = useDeferredValue(selection.search);
  const nameQuery = search.name.trim().toLowerCase();
  const contentsQuery = search.contents.trim().toLowerCase();
  const has = (name: string) => name.toLowerCase().includes(nameQuery);
  const matchesName = (name: string) => !nameQuery || has(moduleName) || has(name);
  // what the contents search found when it was last asked (typed in, turned on or off, or
  // refreshed): editing an item doesn't search again, so typing in an editor never waits for it
  const contentsOn = selection.filter.contents;
  const contentsHits = useMemo(
    () => (contentsQuery ? searchContents(everyItem, contentsQuery) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on purpose not the items: see above
    [contentsQuery, contentsOn, selection.contentsAsked],
  );
  const matchesContents = ({ type, item }: ModuleItem) => passesContents(contentsHits, type, item.name);
  const searchOf = (i: ModuleItem) => ({ matchesName: matchesName(i.item.name), matchesContents: matchesContents(i) });
  // what the bar's rows of filters let through (see matchedRows); a module
  // with nothing to show is hidden
  // each item's standing against Canvas, worked out once for the filter, the counts, the error badge and its row
  const standing = new Map(everyItem.map((i) => [i, statusOf(i.type, i.item, moduleName)]));
  const standingOf = (i: ModuleItem) => standing.get(i) ?? statusOf(i.type, i.item, moduleName);
  const kinds = (i: ModuleItem) => kindsOf(standingOf(i));
  const shownItems = everyItem.filter((i) => matches(selection.filter, { type: i.type, kinds: kinds(i), ...searchOf(i) }));
  const shownRefs = shownItems.map(({ type, item }) => ({ courseName, type, item, moduleName }));
  // nothing is counted until Canvas has answered, so no count changes later
  const statusKinds = ready
    ? [
        ...everyItem.flatMap(kinds),
        ...(invalidItems ?? []).map(() => "withErrors" as const),
      ]
    : [];
  // files that can't be read, plus ones with dates Canvas won't save
  const errorCount = ready
    ? (invalidItems?.length ?? 0) +
      everyItem.filter((i) => standingOf(i).problem).length
    : 0;
  const { report, forget } = selection;
  // deleted or renamed, the module's part of the list goes, and its counts with it
  const listed = moduleKey(courseName, moduleName);
  useEffect(() => () => forget(listed), [forget, listed]);
  const reported = shownRefs.map((r) => r.type + r.item.name).join("\n") + statusKinds.join(",") + everyItem.map((i) => i.type).join(",") + nameQuery + "\n" + contentsQuery + selection.contentsAsked;
  useEffect(() => {
    // while Canvas's modules are re-read an item's module isn't compared (see useMarkdownItemStatusOf):
    // the statuses then are a guess, and reporting them would uncheck what a status filter hides for a moment
    if (!ready || canvasModulesRefetching) return;
    report(listed, shownRefs, statusKinds, everyItem.map((i) => i.type), {
      name: everyItem.filter((i) => matchesName(i.item.name)).length,
      contents: everyItem.filter(matchesContents).length,
    });
    // the refs change whenever reported does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, listed, reported, ready, canvasModulesRefetching]);

  const shownArranged = arrangeItems(shownItems, itemKinds);
  const groupedItems = shownArranged.dated.reduce(
    (
      groups: {
        dateKey: string;
        weekLabel: string;
        items: ModuleItem[];
      }[],
      moduleItem,
    ) => {
      const date = getDateFromStringOrThrow(
        moduleItem.item.dueAt,
        "expandable module item grouping",
      );
      const dateKey = getDateOnlyMarkdownString(date);
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.dateKey === dateKey) {
        return [
          ...groups.slice(0, -1),
          { ...lastGroup, items: [...lastGroup.items, moduleItem] },
        ];
      }
      const weekNum = getWeekNumber(startDate, date);
      // the date too, so a day is found without counting weeks: "Week 3 - Mon Sep 8"
      const day = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
      return [
        ...groups,
        {
          dateKey,
          weekLabel: `Week ${weekNum} - ${day}`,
          items: [moduleItem],
        },
      ];
    },
    [],
  );

  const shownInvalid = (invalidItems ?? []).filter((i) => matches(selection.filter, { kinds: ["withErrors"], matchesName: matchesName(i.name), matchesContents: !contentsQuery }));
  if (shownItems.length === 0 && shownInvalid.length === 0 && (nameQuery || contentsQuery || JSON.stringify(selection.filter) !== JSON.stringify(noFilter)))
    return null;

  const itemRow = (shown: ModuleItem) => (
    <ItemRow
      key={shown.item.name + shown.type}
      courseName={courseName}
      moduleName={moduleName}
      type={shown.type}
      item={shown.item}
      status={standingOf(shown)}
      checked={selection.isSelected({ courseName, moduleName, ...shown })}
      toggle={selection.toggle}
      openMenu={selection.openMenu}
    />
  );

  return (
    <div
      className="border-b border-slate-800"
      onDrop={(e) => itemDropOnModule(e, moduleName)}
      onDragOver={(e) => e.preventDefault()}
    >
      <div className="draggingModule">
        <div>
          <Expandable
            storageKey={`moduleExpanded-${courseName}-${moduleName}`}
            request={selection.request}
            builtWhenOpened
            forceOpen={!!(nameQuery || contentsQuery)}
            ExpandableElement={({ setIsExpanded, isExpanded }) => (
              <SectionTitle
                title={moduleName}
                open={isExpanded}
                onClick={() => setIsExpanded((e) => !e)}
              >
                {errorCount > 0 && (
                  <span
                    className="rounded-full bg-rose-900 px-2 text-xs text-rose-100"
                    title={`${errorCount} file${errorCount === 1 ? "" : "s"} in this module can't be read or sent to Canvas`}
                  >
                    ⚠ {errorCount}
                  </span>
                )}
                <ClientOnly>
                  <ModuleCanvasStatus moduleName={moduleName} />
                </ClientOnly>
              </SectionTitle>
            )}
          >
            <div className="pb-3 ps-5 space-y-2 text-slate-300">
              {!reorderMutation.isPending && (
                <button
                  className={" me-3 " + (canvasOutOfOrder ? " text-amber-300! " : "")}
                  title={
                    canvasOutOfOrder
                      ? "Canvas lists this module's items in a different order"
                      : undefined
                  }
                  onClick={() => {
                    const canvasModuleId = canvasModules?.find(
                      (m) => m.name === moduleName,
                    )?.id;
                    if (!canvasModuleId) {
                      console.error(
                        "Canvas module ID not found for",
                        moduleName,
                      );
                      return;
                    }
                    reorderMutation.mutate({
                      moduleId: canvasModuleId,
                      items: moduleItems.map((item) => item.item),
                    });
                  }}
                >
                  {canvasOutOfOrder ? "Sort in Canvas (order differs)" : "Sort by Date"}
                </button>
              )}
              {reorderMutation.isPending && <Spinner />}
              <Modal
                modalControl={modal}
                buttonText="New Item"
                modalWidth="w-135"
              >
                {({ closeModal }) => (
                  <div>
                    <NewItemForm
                      moduleName={moduleName}
                      onCreate={closeModal}
                    />
                    <br />
                    <button onClick={closeModal}>close</button>
                  </div>
                )}
              </Modal>
              <NewEmptyFile moduleName={moduleName} />
              <div className="flex flex-col">
                {shownInvalid.length > 0 && (
                  <div>
                    <div className="text-rose-400 text-sm mt-1 ps-1">
                      Can&rsquo;t be read, click to fix
                    </div>
                    {shownInvalid.map((invalid) => (
                      <div
                        key={invalid.type + invalid.name}
                        className="flex items-start ps-3"
                        title={invalid.error}
                      >
                        <div className="w-6 p-1 flex-none">
                          <ItemTypeIcon type={invalid.type.toLowerCase()} />
                        </div>
                        <Link
                          to={getModuleItemUrl(
                            courseName,
                            moduleName,
                            kindOf[invalid.type],
                            invalid.name,
                          )}
                          className="ps-1 text-rose-300 underline decoration-wavy decoration-rose-600 hover:text-rose-100"
                        >
                          {invalid.name}
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
                {groupedItems.map(({ dateKey, weekLabel, items }) => (
                  <div key={weekLabel}>
                    {/* the day's heading opens that day's lecture notes */}
                    <Link
                      to={getLectureUrl(courseName, dateKey)}
                      className="block text-slate-500 text-sm mt-1 ps-1 hover:text-slate-200 hover:underline"
                      title={`Open the lecture notes for ${weekLabel.split(" - ")[1]}`}
                    >
                      {weekLabel}
                    </Link>
                    {items.map(itemRow)}
                  </div>
                ))}
                {shownArranged.listed.map(({ type, title, hint, items }) => (
                  <div key={type}>
                    <div className="text-slate-500 text-sm mt-1 ps-1" title={hint}>
                      {title}
                    </div>
                    {items.map(itemRow)}
                  </div>
                ))}
              </div>
            </div>
          </Expandable>
        </div>
      </div>
    </div>
  );
}

/**
 * An item's row: its checkbox, and the item as the calendar shows it. Built
 * again only when its item, its standing against Canvas or its tick changes:
 * the list is redrawn whenever any item's standing is learned (a quiz's
 * questions arrive one quiz at a time), and the other rows stay as they are.
 */
const ItemRow = memo(function ItemRow({
  courseName,
  moduleName,
  type,
  item,
  status,
  checked,
  toggle,
  openMenu,
}: ModuleItem & {
  courseName: string;
  moduleName: string;
  status: ItemSyncStatus;
  checked: boolean;
  toggle: (ref: ModuleItemRef) => void;
  openMenu: (at: { x: number; y: number }) => void;
}) {
  return (
    <div
      className="flex items-start"
      // a checked item's right-click acts on every checked item
      onContextMenuCapture={(e) => {
        if (!checked) return;
        e.preventDefault();
        e.stopPropagation();
        openMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <input
        type="checkbox"
        className="mt-1.5 me-1 flex-none"
        aria-label={`Select ${item.name}`}
        checked={checked}
        onChange={() => toggle({ courseName, type, item, moduleName })}
      />
      <div className="flex-1 min-w-0">
        <ItemInDay type={type} item={item} moduleName={moduleName} {...status} />
      </div>
    </div>
  );
});
