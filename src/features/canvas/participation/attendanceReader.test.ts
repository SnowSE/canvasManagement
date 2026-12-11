import { describe, it, expect, vi } from "vitest";
import { changeRollCall, courseAttendance, createAttendanceReader, deleteRollCall, rollCallTool, setUpRollCall } from "./attendanceReader";
import { canvasAssignmentService } from "../services/canvasAssignmentService";
import { Marks } from "./attendance";
import { Marking } from "./rollCallMarking";

const session = { sectionId: "8001", cookie: "c" };
type Read = { marks: Marks; unmarked: string[] };
const listed = (marks: Marks, unmarked: string[] = []): Read => ({ marks, unmarked });
const ports = () => ({
  launchUrl: vi.fn(async (_course: number, _setUp: boolean): Promise<{ url: string; page: string } | undefined> => ({ url: "https://canvas.example.edu/launch", page: "https://canvas.example.edu/courses/7001/assignments/9001" })),
  open: vi.fn(async () => session),
  read: vi.fn(async (_s: typeof session, day: string): Promise<Read> => listed(day === "2026-09-02" ? { "100201": "present" } : {})),
  badges: vi.fn(async (_s: typeof session, _course: number, student: string, _day: string): Promise<string[]> => (student === "100202" ? ["ABSENT - PREARRANGED"] : [])),
  mark: vi.fn(async (_s: typeof session, _marking: Marking): Promise<void> => {}),
  resend: vi.fn(async (_s: typeof session, _course: number): Promise<void> => {}),
});

describe("the attendance reader", () => {
  it("reads each day's marks, in the days' order", async () => {
    const reader = createAttendanceReader(ports()).courseAttendance;
    expect(await reader(7001, ["2026-09-02", "2026-09-04"])).toEqual({
      rollCall: true,
      page: "https://canvas.example.edu/courses/7001/assignments/9001",
      days: [{ day: "2026-09-02", marks: { "100201": "present" } }, { day: "2026-09-04", marks: {} }],
    });
  });
  it("asks for badges only where a student was absent or late, and keeps the ones given", async () => {
    const p = ports();
    p.read.mockResolvedValue(listed({ "100201": "present", "100202": "absent", "100203": "late" }));
    expect((await createAttendanceReader(p).courseAttendance(7001, ["2026-09-02"])).days[0].badges).toEqual({ "100202": ["ABSENT - PREARRANGED"] });
    expect(p.badges.mock.calls.map(([, course, student, day]) => [course, student, day])).toEqual([[7001, "100202", "2026-09-02"], [7001, "100203", "2026-09-02"]]);
  });
  it("asks Roll Call no more than three questions at once, marks and badges together", async () => {
    const p = ports();
    let asking = 0;
    let most = 0;
    const slowly = async <T>(answer: T) => {
      most = Math.max(most, ++asking);
      await new Promise((later) => setTimeout(later, 1));
      asking--;
      return answer;
    };
    p.read.mockImplementation(() => slowly<Read>(listed({ "100201": "absent", "100202": "absent", "100203": "late", "100204": "absent" })));
    p.badges.mockImplementation(() => slowly<string[]>([]));
    const days = ["2026-09-02", "2026-09-04", "2026-09-09", "2026-09-11", "2026-09-14"];
    expect((await createAttendanceReader(p).courseAttendance(7001, days)).days.map((d) => d.day)).toEqual(days);
    expect(p.badges).toHaveBeenCalledTimes(20);
    expect(most).toBe(3);
  });
  it("signs in once for a course, however many ask at once", async () => {
    const p = ports();
    const reader = createAttendanceReader(p).courseAttendance;
    await Promise.all([reader(7001, ["2026-09-02"]), reader(7001, ["2026-09-04"])]);
    await reader(7001, ["2026-09-02"]);
    expect(p.open).toHaveBeenCalledTimes(1);
  });
  it("opens nothing for a course that does not use Roll Call", async () => {
    const p = ports();
    p.launchUrl.mockResolvedValue(undefined);
    expect(await createAttendanceReader(p).courseAttendance(7001, ["2026-09-02"])).toEqual({ rollCall: false, days: [] });
    expect(p.open).not.toHaveBeenCalled();
  });
  it("signs in again once when the session has ended, then gives up", async () => {
    const p = ports();
    p.read.mockRejectedValueOnce(new Error("Roll Call session ended (302)"));
    const reader = createAttendanceReader(p).courseAttendance;
    expect((await reader(7001, ["2026-09-02"])).days[0].marks).toEqual({ "100201": "present" });
    expect(p.open).toHaveBeenCalledTimes(2);
    p.read.mockRejectedValue(new Error("Roll Call session ended (302)"));
    await expect(reader(7001, ["2026-09-02"])).rejects.toThrow("session ended");
    expect(p.open).toHaveBeenCalledTimes(3);
  });
  it("signs in again no more than once for one asking, however many days fail", async () => {
    const days = ["2026-09-02", "2026-09-04", "2026-09-09", "2026-09-11"];
    // each day's first answer says the session is over: the days share one new sign-in
    const p = ports();
    const failing = new Set(days);
    p.read.mockImplementation(async (_s, day) => {
      if (failing.delete(day)) throw new Error("Roll Call session ended (302)");
      return listed({});
    });
    expect((await createAttendanceReader(p).courseAttendance(7001, days)).days).toHaveLength(4);
    expect(p.open).toHaveBeenCalledTimes(2);
    // and when the new session is refused too, that is the end of it
    const q = ports();
    q.read.mockRejectedValue(new Error("Roll Call session ended (429)"));
    await expect(createAttendanceReader(q).courseAttendance(7001, days)).rejects.toThrow("session ended");
    expect(q.open).toHaveBeenCalledTimes(2);
  });
  it("tries a failed sign-in again only when next asked", async () => {
    const p = ports();
    p.open.mockRejectedValueOnce(new Error("Roll Call sign-in stopped at sso.example.edu/x"));
    const reader = createAttendanceReader(p).courseAttendance;
    await expect(reader(7001, ["2026-09-02"])).rejects.toThrow("stopped");
    expect(p.open).toHaveBeenCalledTimes(1);
    expect((await reader(7001, ["2026-09-02"])).rollCall).toBe(true);
  });
});

describe("marking a day", () => {
  const marking: Marking = { canvasCourseId: 7001, studentId: "100201", day: "2026-09-02", attendance: "present", prearranged: false };
  it("changes the mark once and gives back the day as Roll Call then has it", async () => {
    const p = ports();
    expect(await createAttendanceReader(p).markDay(marking)).toEqual({ day: "2026-09-02", marks: { "100201": "present" } });
    expect(p.mark.mock.calls).toEqual([[expect.objectContaining(session), marking]]);
  });
  it("does not send a refused change again, and signs in afresh for the next one", async () => {
    const p = ports();
    p.mark.mockRejectedValueOnce(new Error("Roll Call refused the change (401)"));
    const reader = createAttendanceReader(p);
    await expect(reader.markDay(marking)).rejects.toThrow("refused the change");
    expect(p.mark).toHaveBeenCalledTimes(1);
    expect(p.read).not.toHaveBeenCalled();
    await reader.markDay(marking);
    expect(p.open).toHaveBeenCalledTimes(2);
  });
  it("changes a course's marks one at a time, however many are asked for at once", async () => {
    const p = ports();
    let changing = 0;
    let most = 0;
    p.mark.mockImplementation(async () => {
      most = Math.max(most, ++changing);
      await new Promise((later) => setTimeout(later, 1));
      changing--;
    });
    const reader = createAttendanceReader(p);
    await Promise.all([reader.markDay(marking), reader.markDay({ ...marking, attendance: "late" }), reader.markDay({ ...marking, studentId: "100202" })]);
    expect(p.mark).toHaveBeenCalledTimes(3);
    expect(most).toBe(1);
  });
  it("marks nothing in a course without Roll Call", async () => {
    const p = ports();
    p.launchUrl.mockResolvedValue(undefined);
    await expect(createAttendanceReader(p).markDay(marking)).rejects.toThrow("no Roll Call");
    expect(p.mark).not.toHaveBeenCalled();
  });
});

describe("a course with no Roll Call when first asked", () => {
  it("is asked again the next time, and lists the unmarked once it has one", async () => {
    const p = ports();
    p.launchUrl.mockResolvedValueOnce(undefined);
    p.read.mockResolvedValue(listed({ "100201": "present" }, ["100202"]));
    const reader = createAttendanceReader(p).courseAttendance;
    expect(await reader(7001, ["2026-09-02"])).toEqual({ rollCall: false, days: [] });
    expect((await reader(7001, ["2026-09-02"])).days).toEqual([{ day: "2026-09-02", marks: { "100201": "present" }, unmarked: ["100202"] }]);
  });
});

describe("a course opened for setting up", () => {
  it("still has no Roll Call for one who asks without setting up (a reloaded window), until its assignment is there", async () => {
    const p = ports();
    p.launchUrl.mockImplementation(async (_course, setUp) => (setUp ? { url: "https://canvas.example.edu/launch", page: "https://canvas.example.edu/courses/7001/external_tools/31" } : undefined));
    const reader = createAttendanceReader(p);
    expect((await reader.courseAttendance(7001, ["2026-09-02"], true)).rollCall).toBe(true);
    expect(await reader.courseAttendance(7001, ["2026-09-02"])).toEqual({ rollCall: false, days: [] });
    expect((await reader.courseAttendance(7001, ["2026-09-02"], true)).rollCall).toBe(true);
    expect(p.open).toHaveBeenCalledTimes(1);
  });
});

describe("a course forgotten (its assignment was deleted)", () => {
  it("is signed in to afresh the next time, by whatever way in it then has", async () => {
    const p = ports();
    const reader = createAttendanceReader(p);
    await reader.courseAttendance(7001, ["2026-09-02"]);
    reader.forgetCourse(7001);
    p.launchUrl.mockResolvedValue({ url: "https://canvas.example.edu/launch", page: "https://canvas.example.edu/courses/7001/external_tools/31" });
    expect((await reader.courseAttendance(7001, ["2026-09-02"], true)).page).toBe("https://canvas.example.edu/courses/7001/external_tools/31");
    expect(p.open).toHaveBeenCalledTimes(2);
  });
});

describe("a course whose attendance is being set up", () => {
  // Roll Call makes its assignment at the first mark: until then it is opened from the course's navigation, and only when asked
  it("is opened for setting up only when that is asked for, for reading and for marking", async () => {
    const p = ports();
    p.launchUrl.mockImplementation(async (_course, setUp) => (setUp ? { url: "https://canvas.example.edu/launch", page: "https://canvas.example.edu/courses/7001/external_tools/31" } : undefined));
    const reader = createAttendanceReader(p);
    expect(await reader.courseAttendance(7001, ["2026-09-02"])).toEqual({ rollCall: false, days: [] });
    await expect(reader.markDay({ canvasCourseId: 7002, studentId: "100201", day: "2026-09-02", attendance: "present", prearranged: false })).rejects.toThrow("no Roll Call");
    expect(p.open).not.toHaveBeenCalled();
    expect((await reader.courseAttendance(7001, ["2026-09-02"], true)).rollCall).toBe(true);
    await reader.markDay({ canvasCourseId: 7002, studentId: "100201", day: "2026-09-02", attendance: "present", prearranged: false }, true);
    expect(p.mark).toHaveBeenCalledTimes(1);
  });
  it("finds Roll Call among the course's tools by where it is hosted, whatever it is called", () => {
    const tools = [{ id: 30, name: "Attendance", url: "https://rollcall.example.com/launch" }, { id: 31, name: "Anything", url: "https://rollcall.instructure.com/launch" }, { id: 32, name: "Roll Call", domain: "other.example.com" }];
    expect(rollCallTool(tools)?.id).toBe(31);
    expect(rollCallTool([{ id: 33, name: "By domain", domain: "rollcall.instructure.com" }])?.id).toBe(33);
    expect(rollCallTool([tools[0], tools[2]])).toBeUndefined();
  });
});

describe("under the walkthrough's fake Canvas", () => {
  it("has no Roll Call, and asks neither Canvas nor Roll Call anything", async () => {
    // only that it is set matters here: nothing is sent to it
    vi.stubEnv("CANVAS_FAKE_URL", "http://127.0.0.1:9");
    const asked = vi.spyOn(canvasAssignmentService, "getAll");
    expect(await courseAttendance(7001, ["2026-09-02"])).toEqual({ rollCall: false, days: [] });
    expect(await courseAttendance(7001, ["2026-09-02"], true)).toEqual({ rollCall: false, days: [] });
    expect(await setUpRollCall(7001, { points_possible: 50 })).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});

describe("Roll Call's assignment in Canvas", () => {
  const mine = { id: 9001, name: "Roll Call Attendance", external_tool_tag_attributes: { url: "https://rollcall.instructure.com/launch" } };
  const other = { id: 9002, name: "Roll Call Attendance (a copy by hand)", external_tool_tag_attributes: { url: "https://tool.example.com/launch" } };
  it("is the one changed or deleted, found by the tool it opens; nothing is touched when there is none", async () => {
    const listed = vi.spyOn(canvasAssignmentService, "getAll").mockResolvedValue([other, mine] as never);
    const sent = vi.spyOn(canvasAssignmentService, "sendFields").mockResolvedValue(undefined as never);
    const deleted = vi.spyOn(canvasAssignmentService, "delete").mockResolvedValue(undefined as never);
    await changeRollCall(7001, { points_possible: 50 });
    await deleteRollCall(7001);
    expect(sent.mock.calls).toEqual([[7001, 9001, { points_possible: 50 }]]);
    expect(deleted.mock.calls.map(([course, id]) => [course, id])).toEqual([[7001, 9001]]);
    listed.mockResolvedValue([other] as never);
    await expect(changeRollCall(7001, { points_possible: 50 })).rejects.toThrow("has no assignment in Canvas");
    await expect(deleteRollCall(7001)).rejects.toThrow("has no assignment in Canvas");
    expect(sent).toHaveBeenCalledTimes(1);
    expect(deleted).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});

describe("having Roll Call make its assignment", () => {
  it("asks Roll Call to send its grades again, marking nobody, then waits for the assignment", async () => {
    const p = ports();
    const made = vi.fn(async () => (expect(p.resend).toHaveBeenCalledWith(expect.objectContaining(session), 7001), true));
    expect(await createAttendanceReader(p).probe(7001, made)).toBe(true);
    expect(p.mark).not.toHaveBeenCalled();
    expect(p.launchUrl).toHaveBeenCalledWith(7001, true);
  });
  it("signs in again, once, when the session kept from an earlier setting up has ended; the asking is sent once", async () => {
    const p = ports();
    p.read.mockRejectedValueOnce(new Error("Roll Call session ended (401)"));
    expect(await createAttendanceReader(p).probe(7001, async () => true)).toBe(true);
    expect(p.open).toHaveBeenCalledTimes(2);
    expect(p.resend).toHaveBeenCalledTimes(1);
    p.resend.mockRejectedValue(new Error("Roll Call refused the change (500)"));
    const made = vi.fn(async () => true);
    await expect(createAttendanceReader(p).probe(7001, made)).rejects.toThrow("refused the change");
    expect(p.resend).toHaveBeenCalledTimes(2);
    expect(made).not.toHaveBeenCalled();
  });
});
