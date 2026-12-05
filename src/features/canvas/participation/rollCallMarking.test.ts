import { describe, it, expect } from "vitest";
import { markAttendance } from "./rollCallMarking";
import { Asked, Send } from "./rollCall";

const rollCall = "https://rollcall.instructure.com";
const session = { sectionId: "8001", cookie: "_instructure-rollcall_session=r2", csrfToken: "tok1" };
const dayUrl = `${rollCall}/statuses?section_id=8001&class_date=2026-09-02`;
// the day as Roll Call lists it: one student marked, one not
const rows = [
  { id: 41, attendance: "present", student_id: "100201", section_id: 8001, class_date: "2026-09-02", student: { name: "Priya Anand" } },
  { id: null, attendance: null, student_id: "100202", section_id: 8001, class_date: "2026-09-02", student: { name: "Owen Brennan" } },
];

function wire(answer: (url: string, asked: Asked) => Response = () => Response.json({})) {
  const writes: ({ url: string } & Asked)[] = [];
  const send: Send = async (url, asked) => {
    if ((asked.method ?? "GET") === "GET") {
      if (url !== dayUrl) throw new Error(`unexpected read ${url}`);
      return Response.json(rows);
    }
    writes.push({ url, ...asked });
    return answer(url, asked);
  };
  return { writes, send };
}
const sent = { accept: "application/json", cookie: session.cookie, "x-csrf-token": "tok1" };

describe("markAttendance", () => {
  it("posts a first mark as Roll Call's page does: the student's row, with the mark", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { studentId: "100202", day: "2026-09-02", attendance: "late" }, send);
    expect(writes).toEqual([
      { url: `${rollCall}/statuses`, method: "POST", headers: { ...sent, "content-type": "application/json" }, body: JSON.stringify({ status: { ...rows[1], attendance: "late" } }) },
    ]);
  });
  it("puts a changed mark to the mark it changes", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { studentId: "100201", day: "2026-09-02", attendance: "absent" }, send);
    expect(writes).toMatchObject([{ url: `${rollCall}/statuses/41`, method: "PUT", body: JSON.stringify({ status: { ...rows[0], attendance: "absent" } }) }]);
  });
  it("deletes a cleared mark", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { studentId: "100201", day: "2026-09-02", attendance: null }, send);
    expect(writes).toEqual([{ url: `${rollCall}/statuses/41`, method: "DELETE", headers: sent }]);
  });
  it("sends nothing when Roll Call already has it so", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { studentId: "100201", day: "2026-09-02", attendance: "present" }, send);
    await markAttendance(session, { studentId: "100202", day: "2026-09-02", attendance: null }, send);
    expect(writes).toEqual([]);
  });
  it("says so when Roll Call refuses, and does not send again", async () => {
    const { writes, send } = wire(() => new Response("no", { status: 422 }));
    await expect(markAttendance(session, { studentId: "100202", day: "2026-09-02", attendance: "present" }, send)).rejects.toThrow("Roll Call refused the change (422)");
    expect(writes).toHaveLength(1);
  });
  it("changes nothing for a student Roll Call does not list that day", async () => {
    const { writes, send } = wire();
    await expect(markAttendance(session, { studentId: "100999", day: "2026-09-02", attendance: "present" }, send)).rejects.toThrow("does not list that student");
    expect(writes).toEqual([]);
  });
  it.each([
    { studentId: "100202/../x", day: "2026-09-02", attendance: "present" },
    { studentId: "100202", day: "2026-09-02&x=1", attendance: "present" },
    { studentId: "100202", day: "2026-09-02", attendance: "excused" },
  ])("asks Roll Call nothing for what is not a mark: %o", async (marking) => {
    const calls: string[] = [];
    const send: Send = async (url) => (calls.push(url), Response.json(rows));
    await expect(markAttendance(session, marking as never, send)).rejects.toThrow("not a mark");
    expect(calls).toEqual([]);
  });
  it("changes nothing without the page's token", async () => {
    const { writes, send } = wire();
    await expect(markAttendance({ ...session, csrfToken: undefined }, { studentId: "100202", day: "2026-09-02", attendance: "late" }, send)).rejects.toThrow("no token");
    expect(writes).toEqual([]);
  });
});
