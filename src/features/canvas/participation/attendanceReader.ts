// A course's attendance from Roll Call, for the server. Nothing is written
// to disk: the only thing kept, in memory, is each course's Roll Call
// session, so that asking again does not sign in again.
import { axiosClient } from "@/services/axiosUtils";
import { baseCanvasUrl, canvasApi, paginatedRequest } from "../services/canvasServiceUtils";
import { canvasAssignmentService } from "../services/canvasAssignmentService";
import { DayAttendance, isoDay, Marks, rollCallAmong } from "./attendance";
import { openRollCall, readBadges, readMarks, rollCallHost, RollCallSession } from "./rollCall";
import { markAttendance, Marking, resendGrades } from "./rollCallMarking";

/** `page`: where in Canvas the course's Roll Call opens, for a link. */
export type CourseAttendance = { rollCall: boolean; page?: string; days: DayAttendance[] };

type Ports = {
  /**
   * Canvas's address that launches the course's Roll Call; none for a course without it. `setUp`: a course
   * whose Roll Call has no assignment yet is opened all the same (see rollCallLaunchUrl).
   */
  launchUrl: (canvasCourseId: number, setUp: boolean) => Promise<{ url: string; page: string } | undefined>;
  open: (launchUrl: string) => Promise<RollCallSession>;
  read: (session: RollCallSession, day: string) => Promise<{ marks: Marks; unmarked: string[] }>;
  /** The badges a student was given on a day. */
  badges: (session: RollCallSession, canvasCourseId: number, studentId: string, day: string) => Promise<string[]>;
  /** Changes one student's mark for one day. */
  mark: (session: RollCallSession, marking: Marking) => Promise<void>;
  /** Has Roll Call send the course's grades again, which makes its assignment. */
  resend: (session: RollCallSession, canvasCourseId: number) => Promise<void>;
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

export function createAttendanceReader({ launchUrl, open, read, badges, mark, resend }: Ports) {
  type Signed = RollCallSession & { page: string };
  // a course being set up is opened another way (see rollCallLaunchUrl): that session is kept apart, so that
  // asking without setting up always says whether the course has its assignment now
  const sessions = new Map<string, Promise<Signed | undefined>>();
  const keyOf = (canvasCourseId: number, setUp: boolean) => `${canvasCourseId}${setUp ? " set up" : ""}`;

  const forget = (key: string, session: Promise<unknown>) => {
    if (sessions.get(key) === session) sessions.delete(key);
  };
  function sessionFor(canvasCourseId: number, setUp: boolean) {
    const key = keyOf(canvasCourseId, setUp);
    const kept = sessions.get(key);
    if (kept) return kept;
    const session = launchUrl(canvasCourseId, setUp).then(async (launch): Promise<Signed | undefined> => (launch ? { ...(await open(launch.url)), page: launch.page } : undefined));
    sessions.set(key, session);
    // a sign-in that failed, or a course with no Roll Call yet, is tried again when next asked for
    session.then((signed) => signed || forget(key, session), () => forget(key, session));
    return session;
  }

  async function courseAttendance(canvasCourseId: number, days: string[], setUp = false): Promise<CourseAttendance> {
    let asked = sessionFor(canvasCourseId, setUp);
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
          forget(keyOf(canvasCourseId, setUp), mine);
          asked = sessionFor(canvasCourseId, setUp);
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
  function markDay(change: Marking, setUp = false): Promise<DayAttendance> {
    const { canvasCourseId } = change;
    const turn = (marking.get(canvasCourseId) ?? Promise.resolve()).catch(() => undefined).then(() => markNow(change, setUp));
    marking.set(canvasCourseId, turn);
    return turn;
  }

  /** Changes a mark, once, and gives back the day as Roll Call then has it. */
  async function markNow(marking: Marking, setUp: boolean): Promise<DayAttendance> {
    const { canvasCourseId } = marking;
    const asked = sessionFor(canvasCourseId, setUp);
    const session = await asked;
    if (!session) throw new Error("This course has no Roll Call to mark");
    try {
      await mark(session, marking);
    } catch (error) {
      // never sent again from here; a session that may have ended is not kept for the next try
      forget(keyOf(canvasCourseId, setUp), asked);
      throw error;
    }
    return (await courseAttendance(canvasCourseId, [marking.day], setUp)).days[0];
  }

  /**
   * Has Roll Call make its assignment, with no mark changed (see resendGrades); `made` then waits for the assignment
   * and says whether it came. In the course's turn with its changes of marks.
   */
  function probe(canvasCourseId: number, made: () => Promise<boolean>): Promise<boolean> {
    const turn = (marking.get(canvasCourseId) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      // the session may be one kept from an earlier setting up, since ended: read with it first (a read changes
      // nothing), and sign in anew once if that fails; the asking itself is never sent twice
      const signedIn = async () => {
        const asked = sessionFor(canvasCourseId, true);
        const session = await asked;
        if (!session) throw new Error("Roll Call is not among the course's tools");
        await read(session, isoDay(new Date())).catch((error) => (forget(keyOf(canvasCourseId, true), asked), Promise.reject(error)));
        return session;
      };
      await resend(await signedIn().catch(signedIn), canvasCourseId);
      return made();
    });
    marking.set(canvasCourseId, turn);
    return turn;
  }

  /** The course is signed in to afresh when next asked for: its Roll Call is opened another way now. */
  const forgetCourse = (canvasCourseId: number) => [true, false].forEach((setUp) => sessions.delete(keyOf(canvasCourseId, setUp)));

  return { courseAttendance, markDay, forgetCourse, probe };
}

const hostOf = (url: string | undefined) => (url && URL.canParse(url) ? new URL(url).host : undefined);

type Tool = { id: number; name?: string; url?: string | null; domain?: string | null };
/** Roll Call among a course's tools: known by where it is hosted, not by what the school calls it. */
export const rollCallTool = (tools: Tool[]) => tools.find((tool) => hostOf(tool.url ?? undefined) === rollCallHost || tool.domain === rollCallHost);

const rollCallAssignment = async (canvasCourseId: number) => rollCallAmong(await canvasAssignmentService.getAll(canvasCourseId));

/**
 * The address Canvas gives for opening the course's Roll Call, signed in as the token's user: by its
 * assignment, which Roll Call makes at the first mark. A course with none yet has no Roll Call here,
 * unless it is being set up (`setUp`): then it is opened as from the course's navigation, where the
 * first mark makes the assignment (published, 100 points, in the course's first category).
 */
async function rollCallLaunchUrl(canvasCourseId: number, setUp: boolean) {
  // under the walkthrough's fake Canvas nothing may reach the real sites
  if (process.env.CANVAS_FAKE_URL) return undefined;
  // it goes into an address asked of Canvas with the token
  if (!Number.isInteger(canvasCourseId)) return undefined;
  const course = `${canvasApi}/courses/${canvasCourseId}`;
  const launch = async (how: string) => (await axiosClient.get<{ url: string }>(`${course}/external_tools/sessionless_launch?${how}`)).data.url;
  const rollCall = await rollCallAssignment(canvasCourseId);
  // its assignment's page in Canvas opens Roll Call for whoever is signed in there
  if (rollCall) return { url: await launch(`launch_type=assessment&assignment_id=${rollCall.id}`), page: `${baseCanvasUrl}/courses/${canvasCourseId}/assignments/${rollCall.id}` };
  if (!setUp) return undefined;
  const tool = rollCallTool(await paginatedRequest<Tool[]>({ url: `${course}/external_tools?include_parents=true` }));
  if (!tool) return undefined;
  return { url: await launch(`launch_type=course_navigation&id=${tool.id}`), page: `${baseCanvasUrl}/courses/${canvasCourseId}/external_tools/${tool.id}` };
}

async function itsAssignment(canvasCourseId: number) {
  const rollCall = await rollCallAssignment(canvasCourseId);
  if (!rollCall) throw new Error("Roll Call has no assignment in Canvas: Set up attendance makes it");
  return rollCall;
}

/**
 * Changes where Roll Call's assignment counts (one of the course's categories) or what it is worth; Roll Call
 * leaves both as set, and scores each student out of the new points at their next mark.
 */
export async function changeRollCall(canvasCourseId: number, fields: { assignment_group_id: number } | { points_possible: number }) {
  await canvasAssignmentService.sendFields(canvasCourseId, (await itsAssignment(canvasCourseId)).id, fields);
}

type Fields = { assignment_group_id?: number; points_possible?: number };
// how long Roll Call is given to make its assignment once asked: it has taken two seconds; for a while after its
// assignment was deleted it makes none
const looks = 12;
const between = 2500;

/**
 * Sets a course's attendance up: Roll Call's assignment, in the category and worth the points asked for.
 * Where there is none yet, Roll Call is made to make it (see probe). Says whether the assignment is there.
 */
export async function setUpRollCall(canvasCourseId: number, fields: Fields) {
  // under the walkthrough's fake Canvas nothing may reach the real sites
  if (process.env.CANVAS_FAKE_URL) return false;
  const place = async () => {
    const rollCall = await rollCallAssignment(canvasCourseId);
    if (rollCall && Object.keys(fields).length) await canvasAssignmentService.sendFields(canvasCourseId, rollCall.id, fields);
    return !!rollCall;
  };
  if (await place()) return true;
  const made = await probe(canvasCourseId, async () => {
    for (let look = 0; look < looks; look++) {
      await new Promise((later) => setTimeout(later, between));
      if (await place()) return true;
    }
    return false;
  });
  // signed in to by its assignment from here on
  if (made) forgetCourse(canvasCourseId);
  return made;
}

/** Deletes Roll Call's assignment from Canvas, its grades with it; Roll Call makes another at a later mark. */
export async function deleteRollCall(canvasCourseId: number) {
  const rollCall = await itsAssignment(canvasCourseId);
  await canvasAssignmentService.delete(canvasCourseId, rollCall.id, rollCall.name);
  // the session was opened by that assignment, and its link led to it
  forgetCourse(canvasCourseId);
}

export const { courseAttendance, markDay, forgetCourse, probe } = createAttendanceReader({ launchUrl: rollCallLaunchUrl, open: openRollCall, read: readMarks, badges: readBadges, mark: markAttendance, resend: resendGrades });
