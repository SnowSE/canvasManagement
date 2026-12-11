import { ItemKind } from "@/features/local/course/courseItemTypes";
// The module list's bulk rules: which items its filters show, toggling a
// whole set of checkboxes, and running an action on each item in turn.

export type Kind = "notInCanvas" | "needsSync" | "held" | "unpublished" | "withErrors";
/** The module list's status filters, in the order the list shows them. */
export const kinds: { kind: Kind; label: string }[] = [
  { kind: "notInCanvas", label: "not in Canvas" },
  { kind: "needsSync", label: "need sync" },
  { kind: "held", label: "held for later" },
  { kind: "unpublished", label: "unpublished" },
  { kind: "withErrors", label: "with errors" },
];

/** The filters an item matches, from how it stands against Canvas. */
export const kindsOf = (s: {
  status: "localOnly" | "incomplete" | "published";
  differences: unknown[];
  unpublished?: boolean;
  problem?: string;
  held?: string;
}): Kind[] => [
  // a held item that would otherwise be to add or to sync is counted as held instead: neither is asked of it yet
  ...(s.status === "localOnly" && !s.held ? ["notInCanvas" as const] : []),
  ...(s.differences.length > 0 && !s.held ? ["needsSync" as const] : []),
  ...(s.held && (s.status === "localOnly" || s.differences.length > 0) ? ["held" as const] : []),
  ...(s.unpublished ? ["unpublished" as const] : []),
  ...(s.problem ? ["withErrors" as const] : []),
];

/** The types the bar filters by, in its order. */
export const types: { type: ItemKind; label: string }[] = [
  { type: "assignment", label: "assignments" },
  { type: "quiz", label: "quizzes" },
  { type: "page", label: "pages" },
  { type: "file", label: "files" },
];

/** What the list shows: any of the types on, any of the statuses on, and what each search (names, contents) matches when it's on. None on in a group: that group lets everything through. */
export type Filter = { types: ItemKind[]; kinds: Kind[]; name: boolean; contents: boolean };
export const noFilter: Filter = { types: [], kinds: [], name: true, contents: true };

/** Whether an item shows. A file that can't be read has no type and counts as with errors. */
export const matches = (f: Filter, item: { type?: ItemKind; kinds: Kind[]; matchesName: boolean; matchesContents: boolean }) =>
  (f.types.length === 0 || (item.type !== undefined && f.types.includes(item.type))) &&
  (f.kinds.length === 0 || item.kinds.some((k) => f.kinds.includes(k))) &&
  (!f.name || item.matchesName) &&
  (!f.contents || item.matchesContents);

/** An item's text for the contents search, lowercased: every string in it, however deep, but its name and dates. */
export const contentsOf = (item: object): string => {
  const texts = (value: unknown, key = ""): string[] =>
    typeof value === "string"
      ? key === "name" || /^date|Date$|At$/.test(key) ? [] : [value]
      : value && typeof value === "object"
        ? Object.entries(value).flatMap(([k, v]) => texts(v, Array.isArray(value) ? key : k))
        : [];
  return texts(item).join("\n").toLowerCase();
};

/** What the contents search found when it last ran: every item it looked at, and those that have the words (by type and name). */
export type ContentsSearch = { searched: Set<string>; found: Set<string> };

/** Runs the contents search over `items` (see contentsOf). */
export const searchContents = (items: { type: string; item: { name: string } }[], query: string): ContentsSearch => {
  const keyOf = (i: { type: string; item: { name: string } }) => i.type + "/" + i.item.name;
  return { searched: new Set(items.map(keyOf)), found: new Set(items.filter((i) => contentsOf(i.item).includes(query)).map(keyOf)) };
};

/** Whether an item passes: no search; or one it hasn't looked at yet (created or renamed since), until it runs again; or one it found. */
export const passesContents = (search: ContentsSearch | undefined, type: string, name: string) =>
  !search || !search.searched.has(type + "/" + name) || search.found.has(type + "/" + name);

/**
 * The bar shows its filters and counts once they can't change: Canvas has
 * answered and every module has counted with that answer. Until then it
 * says it's checking, rather than counts that would change.
 */
export const settled = (listed: string[], courses: Record<string, { ready: boolean; moduleNames: string[] } | undefined>, reportedModules: string[]) =>
  listed.every((course) => courses[course]?.ready && courses[course].moduleNames.every((m) => reportedModules.includes(moduleKey(course, m))));
/** A module in the list, which may hold several courses (a term's) with modules of the same name. */
export const moduleKey = (courseName: string, moduleName: string) => `${courseName}/${moduleName}`;

/** The checked items still shown (`shown`: their keys): what a filter or the search hides is unchecked. Unchanged, the same object. */
export function onlyShown<T>(selected: Record<string, T>, shown: string[]) {
  const keep = Object.keys(selected).filter((k) => shown.includes(k));
  return keep.length === Object.keys(selected).length ? selected : Object.fromEntries(keep.map((k) => [k, selected[k]]));
}

/**
 * "Select all …": checks the rest of `these`, or, when all of them are
 * already checked, unchecks exactly them. Both are keyed the same way.
 */
export function toggleAll<T>(selected: Record<string, T>, these: Record<string, T>) {
  const keys = Object.keys(these);
  if (keys.length > 0 && keys.every((k) => k in selected))
    return Object.fromEntries(Object.entries(selected).filter(([k]) => !(k in these)));
  return { ...selected, ...these };
}

/**
 * Updates the items one at a time (Canvas requests are queued anyway), going
 * on past any that fail or are refused outright. Returns the ones that failed.
 */
export async function updateEach<T>(
  items: T[],
  update: (item: T) => Promise<unknown>,
  onProgress: (done: number) => void,
) {
  const failed: T[] = [];
  for (const [i, item] of items.entries()) {
    await Promise.resolve()
      .then(() => update(item))
      .catch(() => failed.push(item));
    onProgress(i + 1);
  }
  return failed;
}

/**
 * Adds or updates the items in Canvas one at a time (see updateEach), but
 * for the ones with a problem (dates Canvas won't save, a name another
 * file has too), which can't be sent. Returns the ones not sent.
 */
export const sendEach = <T>(items: T[], problemOf: (item: T) => string | undefined, send: (item: T) => Promise<unknown>, onProgress: (done: number) => void) =>
  updateEach(items, (item) => (problemOf(item) ? Promise.reject(new Error(problemOf(item))) : send(item)), onProgress);

/**
 * An item's own course among the list's (see CourseHands): a checked item is
 * only ever acted on by its own course's hands, and by none if its course has left the list.
 */
export function ofItsCourse<H>(courses: Record<string, H>, ref: { courseName: string }): H {
  if (!Object.hasOwn(courses, ref.courseName)) throw new Error(`${ref.courseName} is not in the list`);
  return courses[ref.courseName];
}
