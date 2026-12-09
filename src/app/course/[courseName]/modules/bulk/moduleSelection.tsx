"use client";
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { IModuleItem } from "@/features/local/modules/IModuleItem";
import { ItemType, useItemSyncStatus } from "../../calendar/day/useItemSyncStatus";
import { Filter, Kind, noFilter, onlyShown, toggleAll } from "./rules";

export interface ModuleItemRef {
  courseName: string;
  type: ItemType;
  item: IModuleItem;
  moduleName: string;
}
export const keyOf = ({ courseName, type, item, moduleName }: ModuleItemRef) =>
  `${courseName}/${type}/${moduleName}/${item.name}`;

/**
 * A course in the list (see CourseInList): how its items are sent to and
 * removed from Canvas and how they stand against it, each by the course's own
 * hooks, so a checked item is only ever acted on in its own course.
 */
export interface CourseHands {
  send: Record<ItemType, (ref: ModuleItemRef) => Promise<unknown>>;
  remove: Record<ItemType, (ref: ModuleItemRef) => Promise<unknown>>;
  statusOf: ReturnType<typeof useItemSyncStatus>["statusOf"];
  ready: boolean;
  moduleNames: string[];
}

// The items checked in the module list, the filters on what it shows, and
// what each module shows (so "select all visible" covers every module).
// Opening every module is a request each module answers itself;
// right-clicking a checked item opens the menu for all checked items.
function useSelectionState(listed: string[]) {
  const [selected, setSelected] = useState<Record<string, ModuleItemRef>>({});
  const [courses, setCourses] = useState<Record<string, CourseHands>>({});
  // what the list shows (see matches)
  const [filter, setFilter] = useState<Filter>(noFilter);
  const change = (next: (f: Filter) => Filter) => {
    expandAll();
    setFilter(next);
  };
  const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  // the pane's searches: items whose name (or module's name) has it, items whose contents have it
  const [search, setSearch] = useState({ name: "", contents: "" });
  // bumped by the contents search's refresh button: it searches the items as they are now
  const [contentsAsked, setContentsAsked] = useState(0);
  const [visibleBy, setVisibleBy] = useState<Record<string, ModuleItemRef[]>>({});
  // every kind each module's items match: a filter with nothing to show is
  // replaced by "All Synced" and the like, and counts as off if it was on
  const [kindsBy, setKindsBy] = useState<Record<string, Kind[]>>({});
  const present = Object.values(kindsBy).flat();
  // every item's type, for the type filters' counts
  const [typesBy, setTypesBy] = useState<Record<string, ItemType[]>>({});
  const [searchBy, setSearchBy] = useState<Record<string, Searched>>({});
  // "expand all" and "collapse all"; using a filter or "select all shown"
  // opens every module too, to show them
  const [request, setRequest] = useState({ open: true, count: 0 });
  const setAllOpen = (open: boolean) => setRequest((r) => ({ open, count: r.count + 1 }));
  const expandAll = () => setAllOpen(true);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number }>();
  const visible = Object.values(visibleBy).flat();
  // nothing stays checked while hidden: a filter or the search that hides a checked item unchecks it
  const shownKeys = visible.map(keyOf).join("\n");
  useEffect(() => {
    setSelected((s) => onlyShown(s, shownKeys.split("\n")));
  }, [shownKeys]);
  const isSelected = useCallback((ref: ModuleItemRef) => keyOf(ref) in selected, [selected]);
  const toggle = useCallback(
    (ref: ModuleItemRef) =>
      setSelected(({ [keyOf(ref)]: was, ...rest }) =>
        was ? rest : { ...rest, [keyOf(ref)]: ref },
      ),
    [],
  );
  const join = useCallback((courseName: string, hands?: CourseHands) => {
    setCourses(({ [courseName]: _was, ...rest }) => (hands ? { ...rest, [courseName]: hands } : rest));
  }, []);
  const report = useCallback((moduleName: string /* see moduleKey */, refs: ModuleItemRef[], itemKinds: Kind[], itemTypes: ItemType[], searched: Searched) => {
    setSearchBy((n) => ({ ...n, [moduleName]: searched }));
    setVisibleBy((v) => ({ ...v, [moduleName]: refs }));
    setKindsBy((k) => ({ ...k, [moduleName]: itemKinds }));
    setTypesBy((t) => ({ ...t, [moduleName]: itemTypes }));
  }, []);
  const forget = useCallback((moduleName: string) => {
    const drop = <T,>({ [moduleName]: _gone, ...rest }: Record<string, T>) => rest;
    setSearchBy(drop);
    setVisibleBy(drop);
    setKindsBy(drop);
    setTypesBy(drop);
  }, []);
  // What a module of the list reads (see useModuleList): what it is asked to show, which of its items are
  // checked, and how it reports. The same object while none of that changes, so that one module's report,
  // or a course joining, redraws the bar and not every other module.
  const forModules = useMemo(
    () => ({ filter, search, contentsAsked, request, isSelected, toggle, openMenu: setMenuAt, report, forget, join }),
    [filter, search, contentsAsked, request, isSelected, toggle, report, forget, join],
  );
  return {
    forModules,
    selected: Object.values(selected),
    isSelected,
    toggle,
    set: (refs: ModuleItemRef[]) =>
      setSelected(Object.fromEntries(refs.map((r) => [keyOf(r), r]))),
    /** The courses the list is to hold, joined yet or not. */
    listed,
    courses,
    /** A course enters the list, tells it what has changed, or (undefined) leaves it. */
    join,
    filter,
    toggleType: (type: ItemType) => change((f) => ({ ...f, types: flip(f.types, type) })),
    toggleKind: (kind: Kind) => change((f) => ({ ...f, kinds: flip(f.kinds, kind) })),
    toggleSearch: (which: keyof Searched) => change((f) => ({ ...f, [which]: !f[which] })),
    /** How many items a search box matches, whatever else is on. */
    searchCount: (which: keyof Searched) => Object.values(searchBy).reduce((n, s) => n + s[which], 0),
    present,
    reportedModules: Object.keys(kindsBy),
    typeCount: (type: ItemType) => Object.values(typesBy).flat().filter((t) => t === type).length,
    report,
    /** A module gone from the list (deleted or renamed): its items leave the counts and what Select all selects. */
    forget,
    visible,
    toggleVisible: () => {
      expandAll();
      setSelected((s) => toggleAll(s, Object.fromEntries(visible.map((r) => [keyOf(r), r]))));
    },
    request,
    setAllOpen,
    search,
    setSearch: (which: keyof Searched, value: string) => setSearch((s) => ({ ...s, [which]: value })),
    contentsAsked,
    refreshContents: () => setContentsAsked((n) => n + 1),
    menuAt,
    openMenu: setMenuAt,
    closeMenu: () => setMenuAt(undefined),
  };
}

/** How many of a module's items each search matches. */
export type Searched = { name: number; contents: number };

const ModuleSelectionContext = createContext<ReturnType<typeof useSelectionState> | undefined>(
  undefined,
);

const ModuleListContext = createContext<ReturnType<typeof useSelectionState>["forModules"] | undefined>(undefined);

export function ModuleSelectionProvider({ courses = [], children }: { courses?: string[]; children: ReactNode }) {
  const selection = useSelectionState(courses);
  return (
    <ModuleSelectionContext.Provider value={selection}>
      <ModuleListContext.Provider value={selection.forModules}>{children}</ModuleListContext.Provider>
    </ModuleSelectionContext.Provider>
  );
}

/** The part of the selection a module (or a course) of the list reads: see forModules. The bar reads all of it (useModuleSelection). */
export function useModuleList() {
  const list = useContext(ModuleListContext);
  if (!list) throw new Error("useModuleList needs a ModuleSelectionProvider");
  return list;
}

export function useModuleSelection() {
  const selection = useContext(ModuleSelectionContext);
  if (!selection) throw new Error("useModuleSelection needs a ModuleSelectionProvider");
  return selection;
}
