import { describe, it, expect, vi } from "vitest";
import { createAttendanceReader } from "./attendanceReader";
import { Marks } from "./attendance";

const session = { sectionId: "8001", cookie: "c" };
const ports = () => ({
  launchUrl: vi.fn(async (): Promise<string | undefined> => "https://snow.instructure.com/launch"),
  open: vi.fn(async () => session),
  read: vi.fn(async (_s: typeof session, day: string): Promise<Marks> => (day === "2026-09-02" ? { "100201": "present" } : {})),
});

describe("the attendance reader", () => {
  it("reads each day's marks, in the days' order", async () => {
    const reader = createAttendanceReader(ports());
    expect(await reader(7001, ["2026-09-02", "2026-09-04"])).toEqual({
      rollCall: true,
      days: [{ day: "2026-09-02", marks: { "100201": "present" } }, { day: "2026-09-04", marks: {} }],
    });
  });
  it("signs in once for a course, however many ask at once", async () => {
    const p = ports();
    const reader = createAttendanceReader(p);
    await Promise.all([reader(7001, ["2026-09-02"]), reader(7001, ["2026-09-04"])]);
    await reader(7001, ["2026-09-02"]);
    expect(p.open).toHaveBeenCalledTimes(1);
  });
  it("opens nothing for a course that does not use Roll Call", async () => {
    const p = ports();
    p.launchUrl.mockResolvedValue(undefined);
    expect(await createAttendanceReader(p)(7001, ["2026-09-02"])).toEqual({ rollCall: false, days: [] });
    expect(p.open).not.toHaveBeenCalled();
  });
  it("signs in again once when the session has ended, then gives up", async () => {
    const p = ports();
    p.read.mockRejectedValueOnce(new Error("Roll Call session ended (302)"));
    const reader = createAttendanceReader(p);
    expect((await reader(7001, ["2026-09-02"])).days[0].marks).toEqual({ "100201": "present" });
    expect(p.open).toHaveBeenCalledTimes(2);
    p.read.mockRejectedValue(new Error("Roll Call session ended (302)"));
    await expect(reader(7001, ["2026-09-02"])).rejects.toThrow("session ended");
    expect(p.open).toHaveBeenCalledTimes(3);
  });
  it("signs in again no more than once for one asking, however many days fail", async () => {
    const p = ports();
    const failing = new Set(["2026-09-02", "2026-09-11"]);
    p.read.mockImplementation(async (_s, day) => {
      if (failing.delete(day)) throw new Error("Roll Call session ended (429)");
      return {};
    });
    const days = ["2026-09-02", "2026-09-04", "2026-09-09", "2026-09-11"];
    await expect(createAttendanceReader(p)(7001, days)).rejects.toThrow("session ended");
    expect(p.open).toHaveBeenCalledTimes(2);
  });
  it("tries a failed sign-in again only when next asked", async () => {
    const p = ports();
    p.open.mockRejectedValueOnce(new Error("Roll Call sign-in stopped at kc.snow.edu/x"));
    const reader = createAttendanceReader(p);
    await expect(reader(7001, ["2026-09-02"])).rejects.toThrow("stopped");
    expect(p.open).toHaveBeenCalledTimes(1);
    expect((await reader(7001, ["2026-09-02"])).rollCall).toBe(true);
  });
});
