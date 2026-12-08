import { getDayOfWeek, LocalCourseSettings } from "./localCourseSettings";
import { getDateFromString, getDateOnlyMarkdownString } from "../utils/timeUtils";

export type TermDays = Pick<LocalCourseSettings, "startDate" | "endDate" | "daysOfWeek" | "holidays">;

/** The days class meets, first to last: the term's days of the week, holidays left out. */
export function classDays(settings: TermDays): Date[] {
  const start = getDateFromString(settings.startDate);
  const end = getDateFromString(settings.endDate);
  if (!start || !end) return [];
  const holidays = new Set(settings.holidays.flatMap((h) => h.days));
  const days: Date[] = [];
  for (const day = new Date(start); day <= end; day.setDate(day.getDate() + 1))
    if (settings.daysOfWeek.includes(getDayOfWeek(day)) && !holidays.has(getDateOnlyMarkdownString(day))) days.push(new Date(day));
  return days;
}
