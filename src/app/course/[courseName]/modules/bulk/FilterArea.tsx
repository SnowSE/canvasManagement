"use client";
import { FC, ReactNode } from "react";
import { Spinner } from "@/components/Spinner";
import { FilterList } from "@/components/panes/FilterList";
import { ItemKind } from "@/features/local/course/courseItemTypes";
import { AssignmentIcon, PageIcon, QuizIcon } from "../../itemIcons";
import { FileIcon } from "../[moduleName]/file/fileKind";
import { kinds, types } from "./rules";
import { useModuleSelection } from "./moduleSelection";
import { statusIcons } from "./statusIcons";

const typeIcons: Record<ItemKind, FC> = { assignment: AssignmentIcon, quiz: QuizIcon, page: PageIcon, file: FileIcon };

/**
 * The module list's filters (fork issue #40) as a plain list (see
 * FilterList): how many items stand each way against Canvas, how many of
 * each type, and how many the search matches, each a checkbox.
 */
export function FilterArea({ counted, action }: { counted: boolean; action?: ReactNode }) {
  const selection = useModuleSelection();
  const { filter } = selection;
  const kindCount = (kind: string) => selection.present.filter((k) => k === kind).length;
  return (
    <div className="basis-full">
      {!counted && (
        <span className="text-xs text-slate-400 inline-flex items-center gap-2">
          <Spinner /> Checking Canvas…
        </span>
      )}
      <FilterList
        groups={[
          ...(counted
            ? [kinds.map(({ kind, label }) => ({ key: kind, label, Icon: statusIcons[kind], count: kindCount(kind), on: filter.kinds.includes(kind), toggle: () => selection.toggleKind(kind) }))]
            : []),
          types.map(({ type, label }) => ({ key: type, label, Icon: typeIcons[type], count: counted ? selection.typeCount(type) : undefined, on: filter.types.includes(type), toggle: () => selection.toggleType(type) })),
        ]}
        total={{ count: counted ? selection.visible.length : undefined, action }}
        searches={(["name", "contents"] as const).map((which) => ({
          label: which === "name" ? "names matching" : "contents matching",
          of: which === "name" ? "names" : "contents",
          value: selection.search[which],
          onChange: (value: string) => selection.setSearch(which, value),
          count: counted ? selection.searchCount(which) : undefined,
          on: filter[which],
          toggle: () => selection.toggleSearch(which),
          // the contents search follows what is typed or toggled, not every edit to an item: refresh to search again
          refresh: which === "contents" ? selection.refreshContents : undefined,
        }))}
      />
    </div>
  );
}
