import { describe, it, expect } from "vitest";
import { markAttendance, resendGrades } from "./rollCallMarking";
import { Asked, Send } from "./rollCall";

const rollCall = "https://rollcall.instructure.com";
const session = { sectionId: "8001", cookie: "_instructure-rollcall_session=r2", csrfToken: "tok1" };
const dayUrl = `${rollCall}/statuses?section_id=8001&class_date=2026-09-02`;
const awardsUrl = (student: string) => `${rollCall}/awards?course_id=7001&student_id=${student}&class_date=2026-09-02`;
// the badges on offer; the first student has been given the prearranged one
const awards = (student: string) => [
  { id: student === "100201" ? 77 : null, student_id: student, course_id: 7001, class_date: "2026-09-02", badge_id: 9, badge: { name: "ABSENT - PREARRANGED" } },
  { id: null, student_id: student, course_id: 7001, class_date: "2026-09-02", badge_id: 10, badge: { name: "PARTICIPATION" } },
];
const on = { canvasCourseId: 7001, day: "2026-09-02", prearranged: false };
// the day as Roll Call lists it: one student marked, one not
const rows = [
  { id: 41, attendance: "present", student_id: "100201", section_id: 8001, class_date: "2026-09-02", student: { name: "Priya Anand" } },
  { id: null, attendance: null, student_id: "100202", section_id: 8001, class_date: "2026-09-02", student: { name: "Owen Brennan" } },
];

function wire(answer: (url: string, asked: Asked) => Response = () => Response.json({})) {
  const writes: ({ url: string } & Asked)[] = [];
  const send: Send = async (url, asked) => {
    if ((asked.method ?? "GET") === "GET") {
      if (url === dayUrl) return Response.json(rows);
      const student = ["100201", "100202"].find((id) => url === awardsUrl(id));
      if (!student) throw new Error(`unexpected read ${url}`);
      return Response.json(awards(student));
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
    await markAttendance(session, { ...on, studentId: "100202", attendance: "late" }, send);
    expect(writes).toEqual([
      { url: `${rollCall}/statuses`, method: "POST", headers: { ...sent, "content-type": "application/json" }, body: JSON.stringify({ status: { ...rows[1], attendance: "late" } }) },
    ]);
  });
  it("puts a changed mark to the mark it changes", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: "100201", attendance: "absent", prearranged: true }, send);
    expect(writes).toMatchObject([{ url: `${rollCall}/statuses/41`, method: "PUT", body: JSON.stringify({ status: { ...rows[0], attendance: "absent" } }) }]);
  });
  it("deletes a cleared mark, and takes back the badge that went with it", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: "100201", attendance: null }, send);
    expect(writes).toEqual([
      { url: `${rollCall}/statuses/41`, method: "DELETE", headers: sent },
      { url: `${rollCall}/awards/77`, method: "DELETE", headers: sent },
    ]);
  });
  it("sends nothing when Roll Call already has it so", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: "100202", attendance: null }, send);
    expect(writes).toEqual([]);
  });
  it("marks a prearranged absence: absent, then the badge as Roll Call's page gives it", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: "100202", attendance: "absent", prearranged: true }, send);
    expect(writes).toMatchObject([
      { url: `${rollCall}/statuses`, method: "POST" },
      { url: `${rollCall}/awards`, method: "POST", headers: { ...sent, "content-type": "application/json" }, body: JSON.stringify({ award: awards("100202")[0] }) },
    ]);
  });
  it("changes nothing, the mark neither, where Roll Call has no such badge to give", async () => {
    const writes: string[] = [];
    const send: Send = async (url, asked) => {
      if ((asked.method ?? "GET") !== "GET") writes.push(url);
      return Response.json(url === dayUrl ? rows : [{ id: null, badge: { name: "PARTICIPATION" } }]);
    };
    await expect(markAttendance(session, { ...on, studentId: "100202", attendance: "absent", prearranged: true }, send)).rejects.toThrow("no ABSENT - PREARRANGED badge");
    expect(writes).toEqual([]);
  });
  it("leaves a badge already given alone", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: "100201", attendance: "absent", prearranged: true }, send);
    expect(writes.map((w) => w.url)).toEqual([`${rollCall}/statuses/41`]);
  });
  it("takes the badge back when the mark becomes anything else", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: "100201", attendance: "late" }, send);
    expect(writes.map((w) => `${w.method} ${w.url}`)).toEqual([`PUT ${rollCall}/statuses/41`, `DELETE ${rollCall}/awards/77`]);
  });
  it("says so when Roll Call refuses the badge, and does not send it again", async () => {
    const { writes, send } = wire((url) => (url.includes("/awards") ? new Response("no", { status: 422 }) : Response.json({})));
    await expect(markAttendance(session, { ...on, studentId: "100202", attendance: "absent", prearranged: true }, send)).rejects.toThrow("refused the badge change (422)");
    expect(writes).toHaveLength(2);
  });
  it("says so when Roll Call refuses, and does not send again", async () => {
    const { writes, send } = wire(() => new Response("no", { status: 422 }));
    await expect(markAttendance(session, { ...on, studentId: "100202", attendance: "present" }, send)).rejects.toThrow("Roll Call refused the change (422)");
    expect(writes).toHaveLength(1);
  });
  it("changes nothing for a student Roll Call does not list that day", async () => {
    const { writes, send } = wire();
    await expect(markAttendance(session, { ...on, studentId: "100999", attendance: "present" }, send)).rejects.toThrow("does not list that student");
    expect(writes).toEqual([]);
  });
  it.each([
    { ...on, studentId: "100202/../x", attendance: "present" },
    { ...on, studentId: "100202", day: "2026-09-02&x=1", attendance: "present" },
    { ...on, studentId: "100202", attendance: "excused" },
    { ...on, studentId: "100202", attendance: "present", prearranged: true },
    { ...on, studentId: "100202", attendance: "present", canvasCourseId: 1.5 },
  ])("asks Roll Call nothing for what is not a mark: %o", async (marking) => {
    const calls: string[] = [];
    const send: Send = async (url) => (calls.push(url), Response.json(rows));
    await expect(markAttendance(session, marking as never, send)).rejects.toThrow("not a mark");
    expect(calls).toEqual([]);
  });
  it("changes nothing without the page's token", async () => {
    const { writes, send } = wire();
    await expect(markAttendance({ ...session, csrfToken: undefined }, { ...on, studentId: "100202", attendance: "late" }, send)).rejects.toThrow("no token");
    expect(writes).toEqual([]);
  });

  it("marks everyone Roll Call lists that day, each as its own change, in turn", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: null, attendance: "present" }, send);
    // the first student is already here; the badge they had is not looked for (they were not absent)
    expect(writes.map((w) => `${w.method} ${w.url}`)).toEqual([`POST ${rollCall}/statuses`]);
    expect(writes[0].body).toBe(JSON.stringify({ status: { ...rows[1], attendance: "present" } }));
  });
  it("marks everyone absent by arrangement: each mark, then each badge not yet given", async () => {
    const { writes, send } = wire();
    await markAttendance(session, { ...on, studentId: null, attendance: "absent", prearranged: true }, send);
    expect(writes.map((w) => `${w.method} ${w.url}`)).toEqual([`PUT ${rollCall}/statuses/41`, `POST ${rollCall}/statuses`, `POST ${rollCall}/awards`]);
  });
  it("stops at the first student Roll Call refuses, and sends nothing after", async () => {
    const { writes, send } = wire(() => new Response("no", { status: 500 }));
    await expect(markAttendance(session, { ...on, studentId: null, attendance: "late" }, send)).rejects.toThrow("refused the change (500)");
    expect(writes).toHaveLength(1);
  });
  it("writes nothing for a student id that only ends in digits", async () => {
    const { writes, send } = wire();
    await expect(markAttendance(session, { ...on, studentId: "1 or 100202", attendance: "late" }, send)).rejects.toThrow("not a mark");
    expect(writes).toEqual([]);
  });
  it("for everyone, takes back the badge of a student who was absent and no longer is", async () => {
    const writes: string[] = [];
    const send: Send = async (url, asked) => {
      if ((asked.method ?? "GET") !== "GET") writes.push(`${asked.method} ${url}`);
      if (url === dayUrl) return Response.json([{ ...rows[0], attendance: "absent" }]);
      return Response.json(awards("100201"));
    };
    await markAttendance(session, { ...on, studentId: null, attendance: "present" }, send);
    expect(writes).toEqual([`PUT ${rollCall}/statuses/41`, `DELETE ${rollCall}/awards/77`]);
  });
  it("sends no change to a mark or a badge whose id is not a whole number, and deletes nothing that has no id", async () => {
    const odd = (row: object, award: object) => {
      const writes: string[] = [];
      const send: Send = async (url, asked) => {
        if ((asked.method ?? "GET") !== "GET") writes.push(url);
        return Response.json(url === dayUrl ? [row] : [award]);
      };
      return { writes, send };
    };
    const badge = awards("100201")[0];
    const badMark = odd({ ...rows[0], id: "41/../7" }, badge);
    await expect(markAttendance(session, { ...on, studentId: "100201", attendance: "late" }, badMark.send)).rejects.toThrow("no usable id");
    const badBadge = odd({ ...rows[0], attendance: "absent" }, { ...badge, id: "77/../7" });
    await expect(markAttendance(session, { ...on, studentId: "100201", attendance: "absent" }, badBadge.send)).rejects.toThrow("no usable id");
    const noId = odd({ ...rows[0], id: null }, { ...badge, id: null });
    await markAttendance(session, { ...on, studentId: "100201", attendance: null }, noId.send);
    expect([...badMark.writes, ...badBadge.writes, ...noId.writes]).toEqual([]);
  });
});

describe("having Roll Call send its grades again (which makes its assignment)", () => {
  const settings = (id: number | null, weight: number | null, course = 7001) =>
    `<script>config = new InstructureRollcall.Models.CourseConfig({"id":${id},"course_id":${course},"tardy_weight":${weight},"omit_from_final_grade":false});</script>`;
  const wired = (page: string, status = 200) => {
    const writes: string[] = [];
    const send: Send = async (url, asked) => {
      if ((asked.method ?? "GET") === "GET") return new Response(url === `${rollCall}/sections/8001` ? page : "", { status: url === `${rollCall}/sections/8001` ? status : 404 });
      writes.push(`${asked.method} ${url.replace(rollCall, "")} ${asked.body} ${asked.headers?.["x-csrf-token"]}`);
      return new Response(null, { status: 204 });
    };
    return { writes, send };
  };
  it("saves a setting never saved at Roll Call's default, changing no mark", async () => {
    const { writes, send } = wired(settings(null, null));
    await resendGrades(session, 7001, send);
    expect(writes).toEqual(['POST /course_configs {"course_config":{"course_id":7001,"tardy_weight":0.8}} tok1']);
  });
  it("saves a saved setting a hundredth off and then as it was", async () => {
    const { writes, send } = wired(settings(55, 0.8));
    await resendGrades(session, 7001, send);
    expect(writes.map((w) => w.split(" ").slice(0, 3).join(" "))).toEqual(['PUT /course_configs/55 {"course_config":{"course_id":7001,"tardy_weight":0.79}}', 'PUT /course_configs/55 {"course_config":{"course_id":7001,"tardy_weight":0.8}}']);
    const low = wired(settings(55, 0));
    await resendGrades(session, 7001, low.send);
    expect(low.writes.map((w) => /tardy_weight":([\d.]+)/.exec(w)?.[1])).toEqual(["0.01", "0"]);
  });
  it("saves the setting as it was even when the save a hundredth off is refused", async () => {
    const writes: string[] = [];
    const send: Send = async (url, asked) => {
      if ((asked.method ?? "GET") === "GET") return new Response(settings(55, 0.8));
      writes.push(/tardy_weight":([\d.]+)/.exec(asked.body ?? "")?.[1] ?? "");
      return new Response(null, { status: writes.length === 1 ? 500 : 204 });
    };
    await expect(resendGrades(session, 7001, send)).rejects.toThrow("refused the change (500)");
    expect(writes).toEqual(["0.79", "0.8"]);
  });
  it("saves nothing where the page is not this course's settings, or the session has ended", async () => {
    for (const page of [settings(55, 0.8, 7002), settings(55, 7), "<html></html>", 'new InstructureRollcall.Models.CourseConfig({"id":"55/../x","course_id":7001,"tardy_weight":0.8});']) {
      const { writes, send } = wired(page);
      await expect(resendGrades(session, 7001, send)).rejects.toThrow("no settings for this course");
      expect(writes).toEqual([]);
    }
    const ended = wired("", 302);
    await expect(resendGrades(session, 7001, ended.send)).rejects.toThrow("session ended (302)");
    await expect(resendGrades({ ...session, csrfToken: undefined }, 7001, ended.send)).rejects.toThrow("no token");
    expect(ended.writes).toEqual([]);
  });
});
