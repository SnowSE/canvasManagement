// A course's attendance from Roll Call, for the server. Nothing is written
// anywhere: the only thing kept, in memory, is each course's Roll Call
// session, so that asking again does not sign in again.
import { axiosClient } from "@/services/axiosUtils";
import { canvasApi } from "../services/canvasServiceUtils";
import { canvasAssignmentService } from "../services/canvasAssignmentService";
import { DayAttendance, Marks } from "./attendance";
import { openRollCall, readBadges, readMarks, rollCallHost, RollCallSession } from "./rollCall";

export type CourseAttendance = { rollCall: boolean; days: DayAttendance[] };

type Ports = {
  /** Canvas's address that launches the course's Roll Call; none for a course without it. */
  launchUrl: (canvasCourseId: number) => Promise<string | undefined>;
  open: (launchUrl: string) => Promise<RollCallSession>;
  read: (session: RollCallSession, day: string) => Promise<Marks>;
  /** The badges a student was given on a day. */
  badges: (session: RollCallSession, canvasCourseId: number, studentId: string, day: string) => Promise<string[]>;
};

// Roll Call is asked a few questions at a time, as its own page would ask
const atOnce = 3;

/** Runs what it is given, no more than `max` at once; the rest wait their turn. */
function limit(max: number) {
  let free = max;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (free > 0) free--;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      // the turn passes straight to the next in line
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

export function createAttendanceReader({ launchUrl, open, read, badges }: Ports) {
  const sessions = new Map<number, Promise<RollCallSession | undefined>>();

  const forget = (canvasCourseId: number, session: Promise<unknown>) => {
    if (sessions.get(canvasCourseId) === session) sessions.delete(canvasCourseId);
  };
  function sessionFor(canvasCourseId: number) {
    const kept = sessions.get(canvasCourseId);
    if (kept) return kept;
    const session = launchUrl(canvasCourseId).then((url) => (url ? open(url) : undefined));
    sessions.set(canvasCourseId, session);
    // a sign-in that failed is tried again when next asked for
    session.catch(() => forget(canvasCourseId, session));
    return session;
  }

  return async function courseAttendance(canvasCourseId: number, days: string[]): Promise<CourseAttendance> {
    let asked = sessionFor(canvasCourseId);
    if (!(await asked)) return { rollCall: false, days: [] };
    let renewed = false;
    const inTurn = limit(atOnce);
    const ask = async <T>(question: (session: RollCallSession) => Promise<T>): Promise<T> => {
      const of = (session: RollCallSession) => inTurn(() => question(session));
      const mine = asked;
      try {
        return await of((await mine)!);
      } catch (error) {
        // the session ended: one new sign-in for this asking, shared by the questions that found out together
        if (asked === mine) {
          if (renewed) throw error;
          renewed = true;
          forget(canvasCourseId, mine);
          asked = sessionFor(canvasCourseId);
        }
        const session = await asked;
        if (!session) throw new Error("Roll Call is no longer in the course", { cause: error });
        return of(session);
      }
    };
    const marksOn = async (day: string): Promise<DayAttendance> => {
      const marks = await ask((session) => read(session, day));
      // badges say why (an absence arranged beforehand): asked for where a student was not simply present
      const flagged = Object.keys(marks).filter((id) => marks[id] !== "present");
      const given = await Promise.all(flagged.map((id) => ask((session) => badges(session, canvasCourseId, id, day))));
      const withBadges = flagged.flatMap((id, i) => (given[i].length ? [[id, given[i]] as const] : []));
      return withBadges.length ? { day, marks, badges: Object.fromEntries(withBadges) } : { day, marks };
    };
    return { rollCall: true, days: await Promise.all(days.map(marksOn)) };
  };
}

const hostOf = (url: string | undefined) => (url && URL.canParse(url) ? new URL(url).host : undefined);

/** The address Canvas gives for opening the course's Roll Call assignment, signed in as the token's user. */
async function rollCallLaunchUrl(canvasCourseId: number) {
  // under the walkthrough's fake Canvas nothing may reach the real sites
  if (process.env.CANVAS_FAKE_URL) return undefined;
  const assignments = await canvasAssignmentService.getAll(canvasCourseId);
  const rollCall = assignments.find((a) => hostOf(a.external_tool_tag_attributes?.url) === rollCallHost);
  if (!rollCall) return undefined;
  const { data } = await axiosClient.get<{ url: string }>(
    `${canvasApi}/courses/${canvasCourseId}/external_tools/sessionless_launch?launch_type=assessment&assignment_id=${rollCall.id}`,
  );
  return data.url;
}

export const courseAttendance = createAttendanceReader({ launchUrl: rollCallLaunchUrl, open: openRollCall, read: readMarks, badges: readBadges });
