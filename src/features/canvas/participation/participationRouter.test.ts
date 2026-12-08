import { describe, it, expect, vi } from "vitest";
import { createCallerFactory } from "@/services/serverFunctions/trpcSetup";
import { participationRouter } from "./participationRouter";
import * as reader from "./attendanceReader";

describe("participation.mark", () => {
  const mark = { courseName: "Any", today: "2026-09-02", day: "2026-09-02", pastDay: false, studentId: "100201", attendance: "late" as const, prearranged: false };
  const call = createCallerFactory(participationRouter)({});
  it("refuses, before asking anything of Roll Call, what could not be a mark", async () => {
    const asked = vi.spyOn(reader, "markDay");
    await expect(call.mark({ ...mark, prearranged: true })).rejects.toThrow("only an absence can be prearranged");
    await expect(call.mark({ ...mark, studentId: "100201 or 1=1" })).rejects.toThrow();
    await expect(call.mark({ ...mark, day: "2026-09-02&section_id=1" })).rejects.toThrow();
    await expect(call.mark({ ...mark, attendance: "excused" as never })).rejects.toThrow();
    expect(asked).not.toHaveBeenCalled();
  });
});
