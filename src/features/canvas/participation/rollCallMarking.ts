// Changes a mark in Roll Call: the one place the app writes to it, kept apart
// from the reading (rollCall.ts). It does what Roll Call's own page does when
// a teacher clicks a student: a new mark is POSTed, a changed one PUT, a
// cleared one DELETEd, each with the page's token; the badge for an absence
// arranged beforehand is given and taken back the same way. One student's one day at
// a time, to a fixed address, and never sent twice: when Roll Call refuses,
// the caller is told and reads again what Roll Call has.
// A changed mark changes the student's Roll Call Attendance grade in Canvas.
import { AttendanceStatus, prearrangedBadge } from "./attendance";
import { badgeName, isDay, isStatus, plainly, readAwards, readDay, rollCallOrigin, RollCallSession, Send } from "./rollCall";

/** One student's mark for one class day; null clears it. Prearranged: absent, with the badge that says it was arranged. */
export type Marking = { canvasCourseId: number; studentId: string; day: string; attendance: AttendanceStatus | null; prearranged: boolean };

const refused = (response: Response) => response.status < 200 || response.status >= 300;

/** Sets the mark, then gives or takes back the prearranged badge to match. */
export async function markAttendance(session: RollCallSession, marking: Marking, send: Send = plainly): Promise<void> {
  const { canvasCourseId, studentId, day, attendance, prearranged } = marking;
  if (!/^\d+$/.test(studentId) || !isDay(day) || !(attendance === null || isStatus(attendance)) || !Number.isInteger(canvasCourseId) || (prearranged && attendance !== "absent"))
    throw new Error("not a mark for a student's day");
  if (!session.csrfToken) throw new Error("Roll Call gave no token for changes");
  await setMark(session, marking, send);
  await setPrearranged(session, marking, send);
}

async function setMark(session: RollCallSession, { studentId, day, attendance }: Marking, send: Send) {
  // the student's row as Roll Call has it now: whether there is a mark to change, and what its page would send back
  const row = (await readDay(session, day, send)).find((r) => String(r.student_id) === studentId);
  if (!row) throw new Error("Roll Call does not list that student on that day");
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

async function setPrearranged(session: RollCallSession, { canvasCourseId, studentId, day, prearranged }: Marking, send: Send) {
  // the badge's row for this student's day: given when it has an id
  const award = (await readAwards(session, canvasCourseId, studentId, day, send)).find((a) => badgeName(a) === prearrangedBadge);
  if (!award) {
    if (prearranged) throw new Error(`Roll Call has no ${prearrangedBadge} badge to give`);
    return;
  }
  const id = award.id ?? undefined;
  if (prearranged === (id !== undefined)) return;
  if (id !== undefined && !Number.isInteger(id)) throw new Error("Roll Call's badge has no usable id");
  const headers = { accept: "application/json", cookie: session.cookie, "x-csrf-token": session.csrfToken! };
  const response = prearranged
    ? await send(`${rollCallOrigin}/awards`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ award }) })
    : await send(`${rollCallOrigin}/awards/${id}`, { method: "DELETE", headers });
  if (refused(response)) throw new Error(`Roll Call refused the badge change (${response.status})`);
}
