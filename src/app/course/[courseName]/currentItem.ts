import { itemKinds } from "./itemKinds";
import { useRouterState } from "@tanstack/react-router";
import { ItemKind } from "@/features/local/course/courseItemTypes";
import { classDays, TermDays } from "@/features/local/course/classDays";
import { getDateFromString, getDateOnlyMarkdownString } from "@/features/local/utils/timeUtils";

export type CurrentItem =
  | { kind: "item"; moduleName: string; type: ItemKind; name: string }
  | { kind: "lecture"; lectureDay: string };

/**
 * The item a course url is about, which the item panes (editor, compare, history, …) show; none on the course page.
 * With `ofCourse`, none either when the url is another course's: on the way from one course to an item of
 * another, the course still on screen is not asked for an item that isn't its own.
 */
export function currentItemFromPath(pathname: string, ofCourse?: string): CurrentItem | undefined {
  const course = /^\/course\/([^/]+)/.exec(pathname)?.[1];
  if (ofCourse !== undefined && (course === undefined || decodeURIComponent(course) !== ofCourse)) return undefined;
  // the kind is the url's word for it (see itemKinds): a word that is no kind's opens nothing
  const item = /^\/course\/[^/]+\/modules\/([^/]+)\/([a-z]+)\/([^/]+)/.exec(pathname);
  if (item && Object.hasOwn(itemKinds, item[2]))
    return {
      kind: "item",
      moduleName: decodeURIComponent(item[1]),
      type: item[2] as ItemKind,
      name: decodeURIComponent(item[3]),
    };
  const lecture = /^\/course\/[^/]+\/lecture\/([^/]+)/.exec(pathname);
  const date = lecture && getDateFromString(decodeURIComponent(lecture[1]));
  if (date) return { kind: "lecture", lectureDay: getDateOnlyMarkdownString(date) };
  return undefined;
}

/**
 * The lecture the course page opens into: today's, when today is a class
 * day; else the next class day's; else the term's last. None for a course
 * without class days.
 */
export function defaultLectureDay(settings: TermDays, today: Date): string | undefined {
  const days = classDays(settings);
  const todayStart = new Date(today).setHours(0, 0, 0, 0);
  const next = days.find((day) => new Date(day).setHours(0, 0, 0, 0) >= todayStart) ?? days.at(-1);
  return next && getDateOnlyMarkdownString(next);
}

export function useCurrentItem(ofCourse?: string) {
  return useRouterState({
    select: (s) => currentItemFromPath(s.location.pathname, ofCourse),
    structuralSharing: true,
  });
}
