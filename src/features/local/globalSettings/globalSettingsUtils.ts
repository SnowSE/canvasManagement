import {
  GlobalSettings,
  GlobalSettingsCourse,
  zodGlobalSettings,
} from "./globalSettingsModels";
import { Document, isMap, isNode, isScalar, isSeq, parse, parseDocument, stringify } from "yaml";
import {
  FeedbackDelimiters,
  defaultFeedbackDelimiters,
} from "../quizzes/models/utils/quizFeedbackMarkdownUtils";

/**
 * The settings as yaml. Given the file's text as it stands, they are laid over
 * it, so what a person wrote there stays: comments, blank lines, quoting, the
 * order of keys and how lists are indented. A course's comments move with it
 * when the courses are reordered and go with it when it is removed. Text that
 * is no readable settings file is written over as plain yaml.
 */
export const globalSettingsToYaml = (settings: GlobalSettings, written?: string) => {
  const doc = written === undefined ? undefined : parseDocument(written);
  if (!doc || doc.errors.length > 0 || !isMap(doc.contents)) {
    return stringify(settings);
  }
  laidOver(doc, doc.contents, settings);
  // a list written flush under its key stays flush; yaml's default indents it
  return doc.toString({ indentSeq: !/:[ \t]*(#.*)?\r?\n-[ \t\r\n]/.test(written!) });
};

/**
 * `value` laid over the yaml node that held the value before: a map keeps its
 * pairs (and their comments) for the keys it still has, a list keeps the items
 * that match an item of `value`, in `value`'s order, and a scalar that is
 * unchanged is kept as written. Anything else is made anew, keeping the
 * comments of the node it replaces.
 */
const laidOver = (doc: Document, node: unknown, value: unknown): unknown => {
  if (isPlainObject(value) && isMap(node)) {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    const keys = new Set(entries.map(([key]) => key));
    node.items = node.items.filter((pair) => keys.has(keyOf(pair.key)));
    for (const [key, v] of entries) {
      const pair = node.items.find((p) => keyOf(p.key) === key);
      if (pair) pair.value = laidOver(doc, pair.value, v);
      else node.items.push(doc.createPair(key, v));
    }
    return node;
  }
  if (Array.isArray(value) && isSeq(node)) {
    // yaml keeps a comment above the first item on the list; it is that item's
    const first = node.items[0];
    if (node.commentBefore && isNode(first)) {
      first.commentBefore = [node.commentBefore, first.commentBefore].filter(Boolean).join("\n");
      node.commentBefore = undefined;
    }
    const unused = [...node.items];
    node.items = value.map((v) => {
      const at = matchingItem(unused, v);
      return at < 0 ? doc.createNode(v) : laidOver(doc, unused.splice(at, 1)[0], v);
    });
    // a blank line that set an item apart has nothing to set it apart from at the top
    if (isNode(node.items[0])) node.items[0].spaceBefore = false;
    return node;
  }
  if (isScalar(node) && !isPlainObject(value) && !Array.isArray(value) && node.value === value) {
    return node;
  }
  const made = doc.createNode(value);
  if (isNode(node)) {
    made.commentBefore = node.commentBefore;
    made.comment = node.comment;
    made.spaceBefore = node.spaceBefore;
  }
  return made;
};

/**
 * Which of a list's items `value` is: one equal to it, else one with the same
 * `path`, else one with the same `name` (a course renamed, or moved to another
 * folder); -1 for none.
 */
const matchingItem = (items: readonly unknown[], value: unknown): number => {
  const read = items.map((item) => (isNode(item) ? item.toJSON() : item));
  const equal = read.findIndex((item) => sameValue(item, value));
  if (equal >= 0 || !isPlainObject(value)) return equal;
  for (const key of ["path", "name"]) {
    const at = read.findIndex((item) => isPlainObject(item) && value[key] !== undefined && item[key] === value[key]);
    if (at >= 0) return at;
  }
  return -1;
};

const keyOf = (key: unknown) => String(isScalar(key) ? key.value : key);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const sameValue = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a).filter((key) => a[key] !== undefined);
    return keys.length === Object.keys(b).filter((key) => b[key] !== undefined).length
      && keys.every((key) => sameValue(a[key], b[key]));
  }
  return a === b;
};

export const parseGlobalSettingsYaml = (yaml: string): GlobalSettings => {
  const parsed = parse(yaml);
  let settings: GlobalSettings;
  try {
    settings = zodGlobalSettings.parse(parsed);
  } catch (e) {
    console.error("Error parsing global settings YAML:", e);
    throw new Error(`Error parsing global settings, got ${yaml}, ${e}`, {
      cause: e,
    });
  }

  // checked outside the try so the explanation is not buried in a dump of the
  // whole yaml file
  assertUniqueCourseNames(settings.courses);

  return settings;
};

export type DuplicateCourseName = {
  name: string;
  paths: string[];
};

export const findDuplicateCourseNames = (
  courses: readonly GlobalSettingsCourse[]
): DuplicateCourseName[] => {
  const pathsByName = new Map<string, string[]>();
  for (const course of courses) {
    const paths = pathsByName.get(course.name);
    if (paths) paths.push(course.path);
    else pathsByName.set(course.name, [course.path]);
  }

  return [...pathsByName.entries()]
    .filter(([, paths]) => paths.length > 1)
    .map(([name, paths]) => ({ name, paths }));
};

export const whyCourseNamesMustBeUnique =
  "A course name is the id canvas manager looks a course up by. The name in " +
  "the url is matched against globalSettings.yml to find the course folder, " +
  "and that folder's settings.yml is where the canvasId comes from. The " +
  "lookup takes the first match, so when two courses share a name only the " +
  "first one can ever be opened, and edits and canvas uploads meant for the " +
  "other one are silently applied to the first course and pushed to its " +
  "canvas id instead.";

export const duplicateCourseNamesMessage = (
  duplicates: readonly DuplicateCourseName[]
) =>
  [
    ...duplicates.map(
      (duplicate) =>
        `Duplicate course name "${duplicate.name}" in globalSettings.yml, ` +
        `used by ${duplicate.paths.length} courses:\n` +
        duplicate.paths.map((path) => `  - ${path}`).join("\n")
    ),
    whyCourseNamesMustBeUnique,
    "Give every course in globalSettings.yml a distinct name.",
  ].join("\n\n");

export const assertUniqueCourseNames = (
  courses: readonly GlobalSettingsCourse[]
) => {
  const duplicates = findDuplicateCourseNames(courses);
  if (duplicates.length > 0) {
    const message = duplicateCourseNamesMessage(duplicates);
    console.error("Error in global settings:", message);
    throw new Error(message);
  }
};

export function overriddenDefaults<T>(
  defaults: T,
  overrides: Record<string, unknown>
): T {
  return Object.fromEntries(
    Object.entries(defaults as Record<string, unknown>).map(([k, v]) => [k, overrides[k] ?? v])
  ) as T;
}

export const getFeedbackDelimitersFromSettings = (
  settings: GlobalSettings
): FeedbackDelimiters => {
  return overriddenDefaults(
    defaultFeedbackDelimiters,
    settings.feedbackDelims ?? ({} as Record<string, unknown>)
  );
};


/**
 * The courses with `name` moved to place `to` (counted from 0) among the
 * courses of its own term. The home page lists each term's courses in the
 * order globalSettings.yml lists them, terms interleaved or not, so this is
 * how a course is dragged up or down in its term's box: the term's courses
 * take turns in the slots its courses already had, and every other course
 * stays where it was. Returns `courses` itself when nothing moves.
 */
export const moveCourseWithinTerm = <T extends { name: string }>(
  courses: readonly T[],
  termOf: (courseName: string) => string | undefined,
  name: string,
  to: number
): readonly T[] => {
  const course = courses.find((c) => c.name === name);
  if (!course) return courses;
  const term = termOf(name);
  const slots = courses.flatMap((c, i) => (termOf(c.name) === term ? [i] : []));
  const termCourses = slots.map((i) => courses[i]);
  const from = termCourses.indexOf(course);
  if (to === from || to < 0 || to >= termCourses.length) return courses;

  termCourses.splice(from, 1);
  termCourses.splice(to, 0, course);
  const moved = [...courses];
  slots.forEach((slot, i) => (moved[slot] = termCourses[i]));
  return moved;
};
