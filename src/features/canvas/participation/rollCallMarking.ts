// Changes a mark in Roll Call: the one place the app writes to it, kept apart
// from the reading (rollCall.ts). It does what Roll Call's own page does when
// a teacher clicks a student: a new mark is POSTed, a changed one PUT, a
// cleared one DELETEd, each with the page's token; the badge for an absence
// arranged beforehand is given and taken back the same way. One student's one day at
// a time (a mark for everyone is each student's in turn), to a fixed address, and never sent twice: when Roll Call refuses,
// the caller is told and reads again what Roll Call has.
// A changed mark changes the student's Roll Call Attendance grade in Canvas.
import { AttendanceStatus, prearrangedBadge } from "./attendance";
import { badgeName, isDay, isStatus, plainly, readAwards, readDay, rollCallOrigin, RollCallSession, Send } from "./rollCall";

/**
 * A mark for one class day: one student's, or (studentId null) every student's
 * that Roll Call lists that day. Null attendance clears it. Prearranged: absent,
 * with the badge that says it was arranged.
 */
export type Marking = { canvasCourseId: number; studentId: string | null; day: string; attendance: AttendanceStatus | null; prearranged: boolean };

const refused = (response: Response) => response.status < 200 || response.status >= 300;

/**
 * Sets the mark, then gives or takes back the prearranged badge to match; for
 * every student, one after another, stopping at the first that Roll Call
 * refuses (the ones before it stay changed).
 */
export async function markAttendance(session: RollCallSession, marking: Marking, send: Send = plainly): Promise<void> {
  const { canvasCourseId, studentId, day, attendance, prearranged } = marking;
  if (
    !(studentId === null || /^\d+$/.test(studentId)) ||
    !isDay(day) ||
    !(attendance === null || isStatus(attendance)) ||
    !Number.isInteger(canvasCourseId) ||
    (prearranged && attendance !== "absent")
  )
    throw new Error("not a mark for a student's day");
  if (!session.csrfToken) throw new Error("Roll Call gave no token for changes");
  // the rows as Roll Call has them now: whether there is a mark to change, and what its page would send back
  const listed = await readDay(session, day, send);
  const rows = studentId === null ? listed : listed.filter((row) => String(row.student_id) === studentId);
  if (!rows.length) throw new Error(studentId === null ? "Roll Call lists no students on that day" : "Roll Call does not list that student on that day");
  for (const row of rows) {
    // the badge goes with an absence: for everyone at once it is looked for only where there may be one to give or take back
    const looked = studentId !== null || prearranged || row.attendance === "absent";
    // looked for before the mark is written: where there is no such badge to give, nothing is changed
    const award = looked ? (await readAwards(session, canvasCourseId, String(row.student_id), day, send)).find((a) => badgeName(a) === prearrangedBadge) : undefined;
    if (prearranged && !award) throw new Error(`Roll Call has no ${prearrangedBadge} badge to give`);
    await setMark(session, row, attendance, send);
    if (award) await setPrearranged(session, award, prearranged, send);
  }
}

async function setMark(session: RollCallSession, row: Record<string, unknown>, attendance: AttendanceStatus | null, send: Send) {
  if ((row.attendance ?? null) === attendance) return;
  const id = row.id ?? undefined;
  if (id !== undefined && !Number.isInteger(id)) throw new Error("Roll Call's mark has no usable id");
  if (attendance === null && id === undefined) return;
  const url = id === undefined ? `${rollCallOrigin}/statuses` : `${rollCallOrigin}/statuses/${id}`;
  const headers = { accept: "application/json", cookie: session.cookie, "x-csrf-token": session.csrfToken! };
  const response =
    attendance === null
      ? await send(url, { method: "DELETE", headers })
      : await send(url, {
          method: id === undefined ? "POST" : "PUT",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({ status: { ...row, attendance } }),
        });
  if (refused(response)) throw new Error(`Roll Call refused the change (${response.status})`);
}

/** Gives or takes back the badge, by its row for the student's day: given when the row has an id. */
async function setPrearranged(session: RollCallSession, award: Record<string, unknown>, prearranged: boolean, send: Send) {
  const id = award.id ?? undefined;
  if (prearranged === (id !== undefined)) return;
  if (id !== undefined && !Number.isInteger(id)) throw new Error("Roll Call's badge has no usable id");
  const headers = { accept: "application/json", cookie: session.cookie, "x-csrf-token": session.csrfToken! };
  const response = prearranged
    ? await send(`${rollCallOrigin}/awards`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ award }) })
    : await send(`${rollCallOrigin}/awards/${id}`, { method: "DELETE", headers });
  if (refused(response)) throw new Error(`Roll Call refused the badge change (${response.status})`);
}

/**
 * Has Roll Call send the course's grades to Canvas again, which is also what makes Roll Call make (or find again)
 * its assignment there, with no mark changed: its own setting for the course, how much a late day counts, is saved
 * as its settings page saves it. A setting never saved is saved at Roll Call's default; one that is saved is
 * saved a hundredth off and then as it was, since Roll Call sends again only when the setting changes.
 */
export async function resendGrades(session: RollCallSession, canvasCourseId: number, send: Send = plainly): Promise<void> {
  if (!Number.isInteger(canvasCourseId) || !/^\d+$/.test(session.sectionId)) throw new Error("not a course's Roll Call");
  if (!session.csrfToken) throw new Error("Roll Call gave no token for changes");
  const page = await send(`${rollCallOrigin}/sections/${session.sectionId}`, { headers: { cookie: session.cookie } });
  if (page.status !== 200) throw new Error(`Roll Call session ended (${page.status})`);
  const written = /new InstructureRollcall\.Models\.CourseConfig\((\{.*?\})\);/.exec(await page.text())?.[1];
  let config: { id?: unknown; course_id?: unknown; tardy_weight?: unknown } = {};
  try {
    config = JSON.parse(written ?? "{}");
  } catch {
    // not the settings: refused below
  }
  const { id, tardy_weight: weight } = config;
  if (config.course_id !== canvasCourseId || !(id === null || Number.isInteger(id)) || !(weight === null || (typeof weight === "number" && weight >= 0 && weight <= 1)))
    throw new Error("Roll Call's page has no settings for this course");
  const save = async (tardy_weight: number) => {
    const response = await send(id === null ? `${rollCallOrigin}/course_configs` : `${rollCallOrigin}/course_configs/${id}`, {
      method: id === null ? "POST" : "PUT",
      headers: { accept: "application/json", "content-type": "application/json", cookie: session.cookie, "x-csrf-token": session.csrfToken! },
      body: JSON.stringify({ course_config: { course_id: canvasCourseId, tardy_weight } }),
    });
    if (refused(response)) throw new Error(`Roll Call refused the change (${response.status})`);
  };
  if (id === null || weight === null) return save(weight ?? defaultLateWeight);
  try {
    await save(Math.round((weight + (weight > 0.5 ? -0.01 : 0.01)) * 100) / 100);
  } finally {
    // as it was, whatever became of the first save: a course is never left counting lateness differently
    await save(weight);
  }
}
// what Roll Call counts a late day as until its setting is changed
const defaultLateWeight = 0.8;
