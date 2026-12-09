"use client";
import { ReactNode, useMemo, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { useCourseContext } from "../context/courseContext";
import { useCalendarItemsContext } from "../context/calendarItemsContext";
import { ItemTypeIcon } from "../ItemTypeIcon";
import { useLocalCourseSettingsQuery } from "@/features/local/course/localCoursesHooks";
import { useLecturesSuspenseQuery } from "@/features/local/lectures/lectureHooks";
import { useCanvasAssignmentsQuery } from "@/features/canvas/hooks/canvasAssignmentHooks";
import { useCanvasQuizzesQuery } from "@/features/canvas/hooks/canvasQuizHooks";
import { useCanvasPagesQuery } from "@/features/canvas/hooks/canvasPageHooks";
import {
  dateToMarkdownString,
  getDateFromStringOrThrow,
  getDateOnlyMarkdownString,
  getTermName,
} from "@/features/local/utils/timeUtils";
import {
  getCourseUrl,
  getLectureUrl,
  getModuleItemUrl,
} from "@/services/urlUtils";
import { CanvasItemLists } from "../calendar/day/findCanvasItem";
import {
  buildSemesterWeeks,
  currentWeekIndex,
  flattenCalendarItems,
  gradingSummary,
  isNotPublishedInCanvas,
  ModuleSpan,
  moduleSpans,
  selectMajorAssignments,
  SemesterItem,
  SemesterWeek,
  summarizeDescription,
} from "./semesterUtils";

// one colour per module, in timeline order, shared by the bands and the cards
const moduleColors = [
  "bg-sky-700/80",
  "bg-violet-700/80",
  "bg-emerald-700/80",
  "bg-amber-700/80",
  "bg-rose-700/80",
  "bg-teal-700/80",
  "bg-indigo-700/80",
  "bg-fuchsia-700/80",
];

const shortDate = (date: Date) =>
  date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const weekday = (date: Date) =>
  date.toLocaleDateString("en-US", { weekday: "short" });
const formatPoints = (points: number) =>
  `${Number.isInteger(points) ? points : points.toFixed(1)} pts`;

const subscribeToNothing = () => () => {};
/** Today's date key in the browser; undefined on the server and while hydrating, so the markup matches. */
function useTodayKey() {
  return useSyncExternalStore(
    subscribeToNothing,
    () => getDateOnlyMarkdownString(new Date()),
    () => undefined,
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-slate-700 pb-1 mb-3 break-after-avoid">
        <h4 className="text-slate-200">{title}</h4>
        {aside && <div className="text-sm text-slate-500">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** A dim asterisk after an item students can't see in Canvas yet. */
function NotPublishedMarker({ show }: { show: boolean | undefined }) {
  if (!show) return null;
  return (
    <span
      className="text-slate-500 ps-0.5 cursor-help"
      title="not published in Canvas"
      aria-label="not published in Canvas"
    >
      *
    </span>
  );
}

export default function SemesterOverview() {
  const { courseName } = useCourseContext();
  const { data: settings } = useLocalCourseSettingsQuery();
  const { data: lectureWeeks } = useLecturesSuspenseQuery();
  const itemsByDay = useCalendarItemsContext();
  // the cached lists the calendar already loads; until they answer, no markers
  const { data: canvasAssignments } = useCanvasAssignmentsQuery();
  const { data: canvasQuizzes } = useCanvasQuizzesQuery();
  const { data: canvasPages } = useCanvasPagesQuery();
  const canvas: CanvasItemLists = {
    assignments: canvasAssignments,
    quizzes: canvasQuizzes,
    pages: canvasPages,
  };
  const canvasReady = !!(canvasAssignments && canvasQuizzes && canvasPages);
  const todayKey = useTodayKey();

  const startDate = getDateFromStringOrThrow(settings.startDate, "semester start");
  const endDate = getDateFromStringOrThrow(settings.endDate, "semester end");

  const items = useMemo(() => flattenCalendarItems(itemsByDay), [itemsByDay]);
  const schedule = useMemo(
    () =>
      buildSemesterWeeks({
        startDate: getDateFromStringOrThrow(settings.startDate, "semester start"),
        endDate: getDateFromStringOrThrow(settings.endDate, "semester end"),
        daysOfWeek: settings.daysOfWeek,
        holidays: settings.holidays,
        lectureWeeks,
        items,
      }),
    [settings.startDate, settings.endDate, settings.daysOfWeek, settings.holidays, lectureWeeks, items],
  );
  const spans = useMemo(() => moduleSpans(schedule.weeks), [schedule.weeks]);
  const colorOf = (moduleName: string) => {
    const index = spans.findIndex((s) => s.moduleName === moduleName);
    return index < 0 ? "bg-slate-600" : moduleColors[index % moduleColors.length];
  };
  const thisWeek = todayKey
    ? currentWeekIndex(
        schedule.weeks,
        getDateFromStringOrThrow(todayKey, "today on the semester page"),
      )
    : -1;

  const notPublished = (item: SemesterItem) =>
    canvasReady ? isNotPublishedInCanvas(item.type, item.name, canvas) : undefined;
  const itemUrl = (item: SemesterItem) =>
    getModuleItemUrl(courseName, item.moduleName, item.type, item.name);

  const assignmentCount = items.filter((i) => i.type === "assignment").length;
  const quizCount = items.filter((i) => i.type === "quiz").length;

  return (
    <div className="semester-page flex justify-center h-full overflow-auto pt-4">
      <div className="w-full max-w-6xl min-w-0 px-3 pb-16">
        <Header
          courseName={courseName}
          name={settings.name}
          term={getTermName(settings.startDate)}
          startDate={startDate}
          endDate={endDate}
          days={settings.daysOfWeek}
          summary={`${schedule.weeks.length} weeks · ${assignmentCount} assignments · ${quizCount} quizzes`}
          thisWeek={thisWeek >= 0 ? schedule.weeks[thisWeek].number : undefined}
        />

        <Section title="Term at a glance">
          <Timeline
            weeks={schedule.weeks}
            spans={spans}
            thisWeek={thisWeek}
            colorOf={colorOf}
          />
        </Section>

        <Section title="Week by week">
          <div className="flex flex-col gap-2">
            {schedule.before.length > 0 && (
              <OutsideRow label="Before the term" items={schedule.before} itemUrl={itemUrl} notPublished={notPublished} />
            )}
            {schedule.weeks.map((week, index) => (
              <WeekRow
                key={week.number}
                week={week}
                isCurrent={index === thisWeek}
                courseName={courseName}
                itemUrl={itemUrl}
                notPublished={notPublished}
              />
            ))}
            {schedule.after.length > 0 && (
              <OutsideRow label="After the term" items={schedule.after} itemUrl={itemUrl} notPublished={notPublished} />
            )}
          </div>
        </Section>

        <MajorAssignments
          items={items}
          weeks={schedule.weeks}
          itemUrl={itemUrl}
          notPublished={notPublished}
          colorOf={colorOf}
        />

        <Grading groups={settings.assignmentGroups} items={items} />

        <p className="mt-8 text-sm text-slate-500">
          * not yet published in Canvas
          {!canvasReady && <span className="print:hidden"> (checking Canvas…)</span>}
        </p>
      </div>
    </div>
  );
}

function Header({
  courseName,
  name,
  term,
  startDate,
  endDate,
  days,
  summary,
  thisWeek,
}: {
  courseName: string;
  name: string;
  term: string;
  startDate: Date;
  endDate: Date;
  days: string[];
  summary: string;
  thisWeek?: number;
}) {
  const fullDate = (d: Date) =>
    d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <div className="text-sm uppercase tracking-wider text-slate-500">
          {term} · semester overview
        </div>
        <h2 className="text-slate-100 break-words">{name}</h2>
        <div className="text-slate-400">
          {fullDate(startDate)} – {fullDate(endDate)}
        </div>
        <div className="text-slate-400">
          Meets {days.length > 0 ? days.map((d) => d.slice(0, 3)).join(" · ") : "no days set"}
          <span className="text-slate-600"> · </span>
          <span className="text-slate-500">{summary}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 print:hidden">
        {thisWeek !== undefined && (
          <a className="btn whitespace-nowrap" href={`#week-${thisWeek}`}>
            This week
          </a>
        )}
        <button className="btn whitespace-nowrap" onClick={() => window.print()}>
          Print
        </button>
        <Link className="btn whitespace-nowrap" to={getCourseUrl(courseName)}>
          Back To Course
        </Link>
      </div>
    </div>
  );
}

function Timeline({
  weeks,
  spans,
  thisWeek,
  colorOf,
}: {
  weeks: SemesterWeek[];
  spans: ModuleSpan[];
  thisWeek: number;
  colorOf: (moduleName: string) => string;
}) {
  const columns = {
    gridTemplateColumns: `minmax(7rem, 13rem) repeat(${weeks.length}, minmax(2.1rem, 1fr))`,
  };
  const breakWeeks = weeks.filter((w) => w.holidays.length > 0).length;
  // a column tint behind every row, for the current week
  const columnTint = (index: number) =>
    index === thisWeek ? "bg-blue-500/15" : index % 2 ? "bg-slate-800/30" : "";

  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-fit text-sm" style={columns}>
        {/* week numbers and their Sundays */}
        <div className="text-slate-500 self-end pe-2" style={{ gridRow: 1, gridColumn: 1 }}>
          Week
        </div>
        {weeks.map((week, i) => (
          <div
            key={week.number}
            className={`text-center rounded-t px-0.5 ${columnTint(i)}`}
            style={{ gridRow: 1, gridColumn: i + 2 }}
            title={`Week ${week.number}: ${shortDate(week.start)} – ${shortDate(week.end)}`}
          >
            <div className={i === thisWeek ? "font-bold text-blue-200" : "text-slate-300"}>
              {week.number}
            </div>
            <div className="text-[0.65rem] leading-tight text-slate-500 whitespace-nowrap">
              {week.start.getMonth() + 1}/{week.start.getDate()}
            </div>
          </div>
        ))}

        {/* breaks */}
        {breakWeeks > 0 && (
          <>
            <div className="text-slate-500 pe-2" style={{ gridRow: 2, gridColumn: 1 }}>
              Breaks
            </div>
            {weeks.map((week, i) => (
              <div
                key={week.number}
                className={`flex items-center justify-center px-0.5 ${columnTint(i)}`}
                style={{ gridRow: 2, gridColumn: i + 2 }}
              >
                {week.holidays.length > 0 && (
                  <div
                    className="w-full h-4 rounded-sm bg-[repeating-linear-gradient(135deg,var(--color-slate-500)_0_3px,transparent_3px_6px)] opacity-70 print-keep"
                    title={week.holidays.join(", ")}
                    aria-label={week.holidays.join(", ")}
                  />
                )}
              </div>
            ))}
          </>
        )}

        {/* one band per module */}
        {spans.map((span, index) => (
          <TimelineRow
            key={span.moduleName}
            row={index + (breakWeeks > 0 ? 3 : 2)}
            span={span}
            weeks={weeks}
            columnTint={columnTint}
            color={colorOf(span.moduleName)}
          />
        ))}
        {spans.length === 0 && (
          <div className="col-span-full text-slate-500 py-2">
            Nothing in this course has a due date yet.
          </div>
        )}
      </div>
      {breakWeeks > 0 && (
        <div className="mt-2 text-xs text-slate-500">
          Breaks:{" "}
          {breakList(weeks).join(" · ")}
        </div>
      )}
    </div>
  );
}

/** "Fall Break (weeks 8–9)": each break once, with the weeks it touches. */
function breakList(weeks: SemesterWeek[]) {
  const weeksByName = new Map<string, number[]>();
  for (const week of weeks)
    for (const name of week.holidays)
      weeksByName.set(name, [...(weeksByName.get(name) ?? []), week.number]);
  return [...weeksByName].map(([name, numbers]) =>
    numbers.length === 1
      ? `${name} (week ${numbers[0]})`
      : `${name} (weeks ${numbers[0]}–${numbers[numbers.length - 1]})`,
  );
}

function TimelineRow({
  row,
  span,
  weeks,
  columnTint,
  color,
}: {
  row: number;
  span: ModuleSpan;
  weeks: SemesterWeek[];
  columnTint: (index: number) => string;
  color: string;
}) {
  const range =
    span.firstWeek === span.lastWeek
      ? `week ${weeks[span.firstWeek].number}`
      : `weeks ${weeks[span.firstWeek].number}–${weeks[span.lastWeek].number}`;
  return (
    <>
      <div
        className="truncate pe-2 text-slate-300 self-center"
        style={{ gridRow: row, gridColumn: 1 }}
        title={span.moduleName}
      >
        {span.moduleName}
      </div>
      {/* the column tints underneath, then the band over them in the same row */}
      {weeks.map((week, i) => (
        <div
          key={week.number}
          className={columnTint(i)}
          style={{ gridRow: row, gridColumn: i + 2 }}
        />
      ))}
      <div
        className={`${color} print-keep rounded h-6 my-1 mx-0.5 px-1.5 text-xs text-white flex items-center overflow-hidden whitespace-nowrap`}
        style={{
          gridRow: row,
          gridColumn: `${span.firstWeek + 2} / ${span.lastWeek + 3}`,
        }}
        title={`${span.moduleName}: ${range}, ${span.itemCount} ${span.itemCount === 1 ? "item" : "items"}`}
      >
        <span className="truncate">
          {span.firstWeek === span.lastWeek
            ? span.itemCount
            : `${span.itemCount} ${span.itemCount === 1 ? "item" : "items"}`}
        </span>
      </div>
    </>
  );
}

type ItemProps = {
  itemUrl: (item: SemesterItem) => string;
  notPublished: (item: SemesterItem) => boolean | undefined;
};

function DueItem({ item, itemUrl, notPublished, showDate }: ItemProps & { item: SemesterItem; showDate?: boolean }) {
  return (
    <div className="flex items-baseline gap-1.5 min-w-0">
      <span className="w-4 shrink-0 self-center">
        <ItemTypeIcon type={item.type} />
      </span>
      <span className="min-w-0 flex-1">
        <Link
          to={itemUrl(item)}
          className={
            "hover:text-slate-100 hover:underline " +
            (item.type === "page" ? "text-slate-400" : "text-slate-200")
          }
        >
          {item.name}
        </Link>
        <NotPublishedMarker show={notPublished(item)} />
      </span>
      <span className="shrink-0 text-xs text-slate-500 whitespace-nowrap">
        {showDate ? `${weekday(item.due)} ${shortDate(item.due)}` : weekday(item.due)}
        {item.points !== undefined && <> · {formatPoints(item.points)}</>}
      </span>
    </div>
  );
}

function WeekRow({
  week,
  isCurrent,
  courseName,
  ...itemProps
}: ItemProps & { week: SemesterWeek; isCurrent: boolean; courseName: string }) {
  const holidaysOnShownDays = new Set(week.days.flatMap((d) => d.holidays));
  const otherHolidays = week.holidays.filter((h) => !holidaysOnShownDays.has(h));
  const classDays = week.days.filter((d) => d.isMeetingDay);
  const allHoliday =
    classDays.length > 0 && classDays.every((d) => d.holidays.length > 0);
  return (
    <div
      id={`week-${week.number}`}
      className={
        "scroll-mt-4 break-inside-avoid rounded-lg border p-2 sm:p-3 grid gap-x-4 gap-y-2 md:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1fr)] " +
        (isCurrent
          ? "border-blue-700 bg-slate-900 shadow-[0_0px_10px_0px] shadow-blue-500/50"
          : allHoliday
            ? "border-slate-800 bg-gray-950"
            : "border-slate-700 bg-slate-900/60")
      }
    >
      <div>
        <div className="font-bold text-slate-200">Week {week.number}</div>
        <div className="text-sm text-slate-500">
          {shortDate(week.start)} – {shortDate(week.end)}
        </div>
        {isCurrent && <div className="text-xs text-blue-300">this week</div>}
        {otherHolidays.map((h) => (
          <div key={h} className="text-xs text-blue-200 font-semibold mt-1">{h}</div>
        ))}
      </div>

      <div className="text-sm flex flex-col gap-0.5">
        {week.days.length === 0 && <div className="text-slate-600">no class days</div>}
        {week.days.map((day) => (
          <div key={day.dateKey} className="flex gap-2 min-w-0">
            <span className="w-16 shrink-0 text-slate-500 whitespace-nowrap">
              {weekday(day.date)} {day.date.getMonth() + 1}/{day.date.getDate()}
            </span>
            <span className="min-w-0">
              {day.holidays.length > 0 && (
                <span className="font-semibold text-blue-200">{day.holidays.join(", ")}</span>
              )}
              {day.lecture ? (
                <>
                  {day.holidays.length > 0 && <span className="text-slate-600"> · </span>}
                  <Link
                    to={getLectureUrl(courseName, dateToMarkdownString(day.date))}
                    className="text-slate-300 hover:text-slate-100 hover:underline"
                  >
                    {day.lecture.name || "lecture"}
                  </Link>
                </>
              ) : (
                day.holidays.length === 0 && <span className="text-slate-600">—</span>
              )}
            </span>
          </div>
        ))}
      </div>

      <div className="text-sm flex flex-col gap-0.5">
        {week.items.length === 0 && <div className="text-slate-600">nothing due</div>}
        {week.items.map((item) => (
          <DueItem key={`${item.type}-${item.moduleName}-${item.name}`} item={item} {...itemProps} />
        ))}
      </div>
    </div>
  );
}

function OutsideRow({ label, items, ...itemProps }: ItemProps & { label: string; items: SemesterItem[] }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-700 p-2 sm:p-3 grid gap-x-4 gap-y-2 md:grid-cols-[7.5rem_minmax(0,1fr)]">
      <div className="font-bold text-slate-400">{label}</div>
      <div className="text-sm flex flex-col gap-0.5">
        {items.map((item) => (
          <DueItem key={`${item.type}-${item.moduleName}-${item.name}`} item={item} showDate {...itemProps} />
        ))}
      </div>
    </div>
  );
}

function MajorAssignments({
  items,
  weeks,
  colorOf,
  ...itemProps
}: ItemProps & {
  items: SemesterItem[];
  weeks: SemesterWeek[];
  colorOf: (moduleName: string) => string;
}) {
  const major = selectMajorAssignments(items);
  const weekOf = (item: SemesterItem) =>
    weeks.find((w) => w.items.includes(item))?.number;
  return (
    <Section
      title="Major assignments"
      aside={major.length > 0 && `${major.length} worth the most points`}
    >
      {major.length === 0 && (
        <div className="text-slate-500">No assignment has points yet.</div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {major.map((item) => {
          const summary = summarizeDescription(item.description ?? "");
          const week = weekOf(item);
          return (
            <div
              key={`${item.moduleName}-${item.name}`}
              className="break-inside-avoid rounded-lg border border-slate-700 bg-slate-900/60 p-3 flex flex-col gap-1"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 font-semibold">
                  <Link
                    to={itemProps.itemUrl(item)}
                    className="text-slate-100 hover:underline"
                  >
                    {item.name}
                  </Link>
                  <NotPublishedMarker show={itemProps.notPublished(item)} />
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-lg font-bold text-slate-100 leading-tight">
                    {Number.isInteger(item.points) ? item.points : item.points?.toFixed(1)}
                  </div>
                  <div className="text-xs text-slate-500">pts</div>
                </div>
              </div>
              <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="flex items-center gap-1 min-w-0">
                  <span className={`print-keep inline-block w-2 h-2 rounded-full ${colorOf(item.moduleName)}`} />
                  <span className="truncate">{item.moduleName}</span>
                </span>
                <span>
                  due {weekday(item.due)} {shortDate(item.due)}
                  {week !== undefined && ` (week ${week})`}
                </span>
                {item.groupName && (
                  <span className="rounded bg-slate-800 px-1.5 text-slate-300">{item.groupName}</span>
                )}
              </div>
              {summary && (
                <p className="text-sm text-slate-400 mt-1 mb-0">{summary}</p>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function Grading({
  groups,
  items,
}: {
  groups: { id: string; name: string; weight: number }[];
  items: SemesterItem[];
}) {
  const rows = gradingSummary(groups, items);
  const totalWeight = groups.reduce((sum, g) => sum + g.weight, 0);
  const maxWeight = Math.max(1, ...groups.map((g) => g.weight));
  return (
    <Section
      title="Grading"
      aside={groups.length > 0 && `weights add up to ${totalWeight}%`}
    >
      {rows.length === 0 && (
        <div className="text-slate-500">No assignment groups are set up.</div>
      )}
      <div className="grid gap-x-4 gap-y-2 items-center text-sm grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
        {rows.map((row) => (
          <GradingRow key={row.name} row={row} maxWeight={maxWeight} />
        ))}
      </div>
    </Section>
  );
}

function GradingRow({
  row,
  maxWeight,
}: {
  row: ReturnType<typeof gradingSummary>[number];
  maxWeight: number;
}) {
  return (
    <>
      <div className={"truncate " + (row.weight === undefined ? "text-slate-500 italic" : "text-slate-200")} title={row.name}>
        {row.name}
      </div>
      <div className="flex items-center gap-2 min-w-0">
        {row.weight !== undefined ? (
          <>
            <div className="flex-1 h-3 rounded bg-slate-800 print:bg-slate-200 overflow-hidden print-keep">
              <div
                className="h-full bg-blue-600/80 print-keep"
                style={{ width: `${(row.weight / maxWeight) * 100}%` }}
              />
            </div>
            <span className="w-10 text-right font-semibold text-slate-200">{row.weight}%</span>
          </>
        ) : (
          <span className="text-slate-500">no weight</span>
        )}
      </div>
      <div className="col-span-2 sm:col-span-1 text-slate-500 whitespace-nowrap -mt-1 sm:mt-0">
        {row.itemCount} {row.itemCount === 1 ? "item" : "items"} · {formatPoints(row.totalPoints)}
      </div>
    </>
  );
}
