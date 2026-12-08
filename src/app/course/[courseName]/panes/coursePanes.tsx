"use client";
import { ComponentType, memo, ReactNode, Suspense, useEffect } from "react";
import { CurrentItem } from "../currentItem";
import { itemKinds } from "../itemKinds";
import { itemKindViews } from "../itemKindViews";
import { useItemParts } from "./itemParts";
import { editorShows, jumpToClickedText } from "@/components/editor/previewJump";
import ClientOnly from "@/components/ClientOnly";
import { SuspenseAndErrorHandling } from "@/components/SuspenseAndErrorHandling";
import HomeIcon from "@/components/icons/HomeIcon";
import {
  CalendarIcon,
  CompareIcon,
  EditIcon,
  HelpIcon,
  HistoryIcon,
  ImportIcon,
  ModulesIcon,
  ParticipationIcon,
  PreviewIcon,
  SettingsIcon,
  WarningIcon,
} from "@/components/icons/ActionIcons";
import { ModulesContent } from "../modules/ModulesPane";
import CourseCalendar from "../calendar/CourseCalendar";
import CourseList from "@/app/CourseList";
import TodaysLectures from "@/app/todaysLectures/TodaysLectures";
import Handouts from "@/app/Handouts";
import AllSettings from "../settings/AllSettings";
import ImportFromCanvas from "../import/ImportFromCanvas";
import ErrorLogPage from "@/app/errors/ErrorLogPage";
import { ItemHistory } from "../modules/[moduleName]/history/ItemHistory";
import Participation from "../participation/Participation";
import { useShownCourses } from "../context/wholeTerm";
import { CourseHelp } from "@/components/editor/help/CourseHelp";

/** What a pane's content can read: the course and the item open (the url's, or the course page's lecture of the day). */
export type PaneContext = {
  courseName: string;
  item?: CurrentItem;
  onCoursePage: boolean;
};

/**
 * One entry per pane of a course, in the order the view menus list them.
 * The frame renders them; the bars and the phone's row list them; the pane
 * store remembers what the user does with them. To add a pane, add an entry.
 * The page starts as version 4's did: Help collapsed, Modules at its
 * narrowest, the Calendar taking the rest; the others come when asked for.
 */
export type CoursePane = {
  id: string;
  label: string;
  icon: ReactNode;
  /** Dropped while collapsed, for content that fetches. */
  keepMounted?: boolean;
  /** In px: how wide the pane is until a drag or All sets it; see widthRule. */
  defaultWidth?: number;
  collapsedByDefault?: () => boolean;
  /** Not on the page until asked for (the end bars, a link, an item opening its Editor and Preview). */
  offByDefault?: boolean;
  /** Listed below the view menus' divider, off the icon stacks, until the user moves it. */
  belowDivider?: boolean;
  /** A link to this view opens it as wide as the row can make it, the others giving way until it is closed (see maximize). */
  fillsRow?: boolean;
  /** Memoized where it's expensive: the frame re-renders on every navigation. */
  Content: ComponentType<PaneContext>;
};

// the item open, where it is of a kind (see itemKinds)
const courseItem = (ctx: PaneContext) => (ctx.item?.kind === "item" && itemKinds[ctx.item.type] ? { ...ctx.item, key: `${ctx.item.moduleName}/${ctx.item.name}` } : undefined);
const notAnItem = <PaneNote>This applies to an assignment, quiz or page; open one.</PaneNote>;

// its own boundary: the course list and today's lectures fetch, and a
// suspension with no boundary in the pane would climb to the route and
// remount the whole frame
/** Attendance for the course, or for every course of its term (see wholeTerm) as one. */
function TermParticipation({ courseName }: { courseName: string }) {
  const courses = useShownCourses(courseName);
  return <Participation key={courses.join("\n")} courses={courses} />;
}

const Home = memo(function Home() {
  return (
    <SuspenseAndErrorHandling>
      <div className="pb-6">
        <CourseList isEditing={false} />
        <TodaysLectures />
        <Handouts />
      </div>
    </SuspenseAndErrorHandling>
  );
});

// keyed so a course picked from the menu starts its own selection, search
// and scroll; re-rendered for a new course only, not for every item change
const sameCourse = (a: PaneContext, b: PaneContext) => a.courseName === b.courseName;
const Calendar = memo(function Calendar({ courseName }: PaneContext) {
  return <CourseCalendar key={courseName} />;
}, sameCourse);
// its own boundary, like Home: it fetches when it mounts, and a suspension
// with no boundary in the pane climbs to the route and remounts the whole frame
const Modules = memo(function Modules() {
  return (
    <SuspenseAndErrorHandling>
      <ModulesContent />
    </SuspenseAndErrorHandling>
  );
}, sameCourse);

/** A pane with nothing to show here says so instead. */
export function PaneNote({ children }: { children: ReactNode }) {
  return <p className="px-3 py-2 text-sm text-slate-500">{children}</p>;
}

// the item's editor and preview come from its page (see itemParts); their
// own boundary, since a suspension here would climb to the route and remount the frame
function Editor() {
  const parts = useItemParts();
  // which item the editor shows, for clicks in a preview (this window's or another's)
  useEffect(() => editorShows(parts?.key), [parts?.key]);
  if (!parts) return <PaneNote>Open an item to edit it here.</PaneNote>;
  return (
    <SuspenseAndErrorHandling>
      <div key={parts.key} className="h-full">
        {parts.editor}
      </div>
    </SuspenseAndErrorHandling>
  );
}
function Preview() {
  const parts = useItemParts();
  if (!parts) return <PaneNote>Open an item to see it here.</PaneNote>;
  return (
    <SuspenseAndErrorHandling>
      {/* clicking text in the preview moves the editor to it */}
      <div className="h-full" onClick={(e) => jumpToClickedText(e.currentTarget, e.nativeEvent, parts.key)}>
        {parts.preview}
      </div>
    </SuspenseAndErrorHandling>
  );
}

/**
 * How narrow a pane may be made unless set otherwise: wide enough for the
 * calendar's week grid, which appears from --container-week (globals.css)
 * of the calendar's box, measured inside its border: that, plus what a
 * pane adds around the box (its bar, w-5; the row's gap, gap-0.5; the box's
 * border, 2px a side), rem sizes at the page's root font size.
 */
/** Each view's letter in a layout link (`?panes=m.,c.,e600,v500`, see paneLink). */
export const paneLetters: Record<string, string> = {
  h: "help",
  o: "home",
  c: "calendar",
  m: "modules",
  e: "editor",
  v: "preview",
  d: "compare",
  y: "history",
  i: "import",
  x: "errors",
  p: "participation",
  s: "settings",
};

/** The row a link to an item opens in a window with no row of its own yet: the item, edited and previewed, Modules and the Calendar a click away. */
export const itemLinkLayout = "m.,c.,e,v";

export const paneMinWidth = () => {
  const root = typeof document === "undefined" ? undefined : getComputedStyle(document.documentElement);
  const rem = parseFloat(root?.fontSize ?? "") || 16;
  const calendarWeek = parseFloat(root?.getPropertyValue("--container-week") ?? "") || 440;
  const bar = 1.25 * rem;
  const gap = 0.125 * rem;
  const border = 2 * 2;
  return Math.ceil(calendarWeek + bar + gap + border);
};

export const coursePanes: CoursePane[] = [
  {
    id: "help",
    defaultWidth: 432,
    label: "Help",
    icon: <HelpIcon />,
    keepMounted: false,
    collapsedByDefault: () => true,
    Content: ({ item }) => (
      <SuspenseAndErrorHandling>
        <CourseHelp item={item} />
      </SuspenseAndErrorHandling>
    ),
  },
  {
    id: "modules",
    defaultWidth: paneMinWidth(),
    label: "Modules",
    icon: <ModulesIcon />,
    Content: Modules,
  },
  {
    id: "calendar",
    // wide enough for the week grid with the day names spelled out (see --container-names)
    // the rest of the row (the row squeezes it to what is left; a drag sets it)
    defaultWidth: 2000,
    label: "Calendar",
    icon: <CalendarIcon />,
    Content: Calendar,
  },
  {
    id: "editor",
    offByDefault: true,
    defaultWidth: 300,
    label: "Editor",
    icon: <EditIcon />,
    collapsedByDefault: () => true,
    Content: Editor,
  },
  {
    id: "preview",
    offByDefault: true,
    defaultWidth: 260,
    label: "Preview",
    icon: <PreviewIcon />,
    collapsedByDefault: () => true,
    Content: Preview,
  },
  {
    id: "settings",
    fillsRow: true,
    offByDefault: true,
    defaultWidth: 700,
    label: "Settings",
    icon: <SettingsIcon />,
    collapsedByDefault: () => true,
    Content: memo(function Settings() {
      return (
        <SuspenseAndErrorHandling>
          <div className="flex justify-center pt-3">
            <div className="w-full max-w-3xl min-w-0 px-3 pb-12">
              <AllSettings />
            </div>
          </div>
        </SuspenseAndErrorHandling>
      );
    }),
  },
  {
    id: "compare",
    fillsRow: true,
    belowDivider: true,
    offByDefault: true,
    defaultWidth: 500,
    label: "Compare with Canvas",
    icon: <CompareIcon />,
    keepMounted: false,
    collapsedByDefault: () => true,
    Content: (ctx) => {
      const item = courseItem(ctx);
      const Compare = item && itemKindViews[item.type].Compare;
      return Compare ? (
        <ClientOnly>
          <SuspenseAndErrorHandling>
            <Compare key={item.key} moduleName={item.moduleName} name={item.name} />
          </SuspenseAndErrorHandling>
        </ClientOnly>
      ) : (
        notAnItem
      );
    },
  },
  {
    id: "history",
    belowDivider: true,
    offByDefault: true,
    defaultWidth: 500,
    label: "File history",
    icon: <HistoryIcon />,
    keepMounted: false,
    collapsedByDefault: () => true,
    Content: (ctx) => {
      const item = courseItem(ctx);
      const type = item && itemKinds[item.type].markdown;
      return type ? (
        <ClientOnly>
          <SuspenseAndErrorHandling>
            <ItemHistory key={item.key} type={type} moduleName={item.moduleName} name={item.name} />
          </SuspenseAndErrorHandling>
        </ClientOnly>
      ) : (
        notAnItem
      );
    },
  },
  {
    id: "import",
    fillsRow: true,
    belowDivider: true,
    offByDefault: true,
    defaultWidth: 700,
    label: "Import",
    icon: <ImportIcon />,
    keepMounted: false,
    collapsedByDefault: () => true,
    Content: memo(function Import() {
      return (
        <SuspenseAndErrorHandling>
          <div className="flex justify-center pt-3">
            <div className="w-full max-w-7xl min-w-0 px-3 pb-12">
              <ImportFromCanvas />
            </div>
          </div>
        </SuspenseAndErrorHandling>
      );
    }),
  },
  {
    id: "participation",
    belowDivider: true,
    offByDefault: true,
    defaultWidth: 500,
    label: "Participation",
    icon: <ParticipationIcon />,
    // it reads Roll Call when it mounts
    keepMounted: false,
    collapsedByDefault: () => true,
    Content: memo(function ParticipationPane({ courseName }: PaneContext) {
      return (
        <ClientOnly>
          <Suspense>
            <TermParticipation courseName={courseName} />
          </Suspense>
        </ClientOnly>
      );
    }, sameCourse),
  },
  {
    id: "errors",
    fillsRow: true,
    belowDivider: true,
    offByDefault: true,
    defaultWidth: 600,
    label: "Errors",
    icon: <WarningIcon />,
    keepMounted: false,
    collapsedByDefault: () => true,
    Content: memo(function Errors() {
      return (
        <SuspenseAndErrorHandling>
          <ClientOnly>
            <ErrorLogPage />
          </ClientOnly>
        </SuspenseAndErrorHandling>
      );
    }),
  },
  {
    id: "home",
    belowDivider: true,
    offByDefault: true,
    defaultWidth: 400,
    label: "Home",
    // the size of the other panes' icons (see ActionIcon), so it holds its own in the phone's row
    icon: <HomeIcon className="size-[1.15em] shrink-0" />,
    collapsedByDefault: () => true,
    Content: Home,
  },
];
