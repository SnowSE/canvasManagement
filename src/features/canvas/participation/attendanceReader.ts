// A course's attendance from Roll Call, for the server. Nothing is written
// to disk: the only thing kept, in memory, is each course's Roll Call
// session, so that asking again does not sign in again.
import { axiosClient } from "@/services/axiosUtils";
import { baseCanvasUrl, canvasApi } from "../services/canvasServiceUtils";
import { canvasAssignmentService } from "../services/canvasAssignmentService";
import { DayAttendance, Marks } from "./attendance";
import { openRollCall, readBadges, readMarks, rollCallHost, RollCallSession } from "./rollCall";
import { markAttendance, Marking } from "./rollCallMarking";

/** `page`: where in Canvas the course's Roll Call opens, for a link. */
export type CourseAttendance = { rollCall: boolean; page?: string; days: DayAttendance[] };

type Ports = {
  /** Canvas's address that launches the course's Roll Call; none for a course without it. */
  launchUrl: (canvasCourseId: number) => Promise<{ url: string; page: string } | undefined>;
  open: (launchUrl: string) => Promise<RollCallSession>;
  read: (session: RollCallSession, day: string) => Promise<{ marks: Marks; unmarked: string[] }>;
  /** The badges a student was given on a day. */
  badges: (session: RollCallSession, canvasCourseId: number, studentId: string, day: string) => Promise<string[]>;
  /** Changes one student's mark for one day. */
  mark: (session: RollCallSession, marking: Marking) => Promise<void>;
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

export function createAttendanceReader({ launchUrl, open, read, badges, mark }: Ports) {
  type Signed = RollCallSession & { page: string };
  const sessions = new Map<number, Promise<Signed | undefined>>();

  const forget = (canvasCourseId: number, session: Promise<unknown>) => {
    if (sessions.get(canvasCourseId) === session) sessions.delete(canvasCourseId);
  };
  function sessionFor(canvasCourseId: number) {
    const kept = sessions.get(canvasCourseId);
    if (kept) return kept;
    const session = launchUrl(canvasCourseId).then(async (launch): Promise<Signed | undefined> => (launch ? { ...(await open(launch.url)), page: launch.page } : undefined));
    sessions.set(canvasCourseId, session);
    // a sign-in that failed, or a course with no Roll Call yet, is tried again when next asked for
    session.then((signed) => signed || forget(canvasCourseId, session), () => forget(canvasCourseId, session));
    return session;
  }

  async function courseAttendance(canvasCourseId: number, days: string[]): Promise<CourseAttendance> {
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
      const { marks, unmarked } = await ask((session) => read(session, day));
      // badges say why (an absence arranged beforehand): asked for where a student was not simply present
      const flagged = Object.keys(marks).filter((id) => marks[id] !== "present");
      const given = await Promise.all(flagged.map((id) => ask((session) => badges(session, canvasCourseId, id, day))));
      const withBadges = flagged.flatMap((id, i) => (given[i].length ? [[id, given[i]] as const] : []));
      return { day, marks, ...(withBadges.length && { badges: Object.fromEntries(withBadges) }), ...(unmarked.length && { unmarked }) };
    };
    const all = await Promise.all(days.map(marksOn));
    return { rollCall: true, page: (await asked)?.page, days: all };
  }

  // a course's changes go one at a time: each reads the mark it changes first, and two
  // at once for an unmarked student would both find no mark and both make one
  const marking = new Map<number, Promise<unknown>>();
  function markDay(change: Marking): Promise<DayAttendance> {
    const { canvasCourseId } = change;
    const turn = (marking.get(canvasCourseId) ?? Promise.resolve()).catch(() => undefined).then(() => markNow(change));
    marking.set(canvasCourseId, turn);
    return turn;
  }

  /** Changes a mark, once, and gives back the day as Roll Call then has it. */
  async function markNow(marking: Marking): Promise<DayAttendance> {
    const { canvasCourseId } = marking;
    const asked = sessionFor(canvasCourseId);
    const session = await asked;
    if (!session) throw new Error("This course has no Roll Call to mark");
    try {
      await mark(session, marking);
    } catch (error) {
      // never sent again from here; a session that may have ended is not kept for the next try
      forget(canvasCourseId, asked);
      throw error;
    }
    return (await courseAttendance(canvasCourseId, [marking.day])).days[0];
  }

  return { courseAttendance, markDay };
}

const hostOf = (url: string | undefined) => (url && URL.canParse(url) ? new URL(url).host : undefined);

/** The address Canvas gives for opening the course's Roll Call assignment, signed in as the token's user. */
async function rollCallLaunchUrl(canvasCourseId: number) {
  // under the walkthrough's fake Canvas nothing may reach the real sites
  if (process.env.CANVAS_FAKE_URL) return undefined;
  // it goes into an address asked of Canvas with the token
  if (!Number.isInteger(canvasCourseId)) return undefined;
  const assignments = await canvasAssignmentService.getAll(canvasCourseId);
  const rollCall = assignments.find((a) => hostOf(a.external_tool_tag_attributes?.url) === rollCallHost);
  if (!rollCall) return undefined;
  const { data } = await axiosClient.get<{ url: string }>(
    `${canvasApi}/courses/${canvasCourseId}/external_tools/sessionless_launch?launch_type=assessment&assignment_id=${rollCall.id}`,
  );
  // its assignment's page in Canvas opens Roll Call for whoever is signed in there
  return { url: data.url, page: `${baseCanvasUrl}/courses/${canvasCourseId}/assignments/${rollCall.id}` };
}

export const { courseAttendance, markDay } = createAttendanceReader({ launchUrl: rollCallLaunchUrl, open: openRollCall, read: readMarks, badges: readBadges, mark: markAttendance });
