import { describe, it, expect, vi } from "vitest";
import { createCallerFactory } from "@/services/serverFunctions/trpcSetup";
import { fileStorageService } from "@/features/local/utils/fileStorageService";
import { canvasQuizRouter } from "./canvasQuizRouter";
import * as button from "./saveItNow";

describe("canvasQuiz.saveItNow", () => {
  const call = createCallerFactory(canvasQuizRouter)({});
  const courses = (...names: string[]) =>
    vi.spyOn(fileStorageService.settings, "getAllCoursesSettings").mockResolvedValue(names.map((name, i) => ({ name, canvasId: 7001 + i })) as never);

  it("saves the quiz in the Canvas course the named course's settings give", async () => {
    courses("Other", "Mine");
    const pressed = vi.spyOn(button, "saveItNow").mockResolvedValue({ saved: true });
    expect(await call.saveItNow({ courseName: "Mine", canvasQuizId: 9001 })).toEqual({ saved: true });
    expect(pressed).toHaveBeenCalledWith(7002, 9001);
  });

  it("refuses, before asking anything of Canvas, a course the app does not have or what could not be a quiz's id", async () => {
    courses("Mine");
    const pressed = vi.spyOn(button, "saveItNow").mockClear();
    await expect(call.saveItNow({ courseName: "Theirs", canvasQuizId: 9001 })).rejects.toThrow("Could not find settings");
    await expect(call.saveItNow({ courseName: "Mine", canvasQuizId: 9001.5 })).rejects.toThrow();
    await expect(call.saveItNow({ courseName: "Mine", canvasQuizId: -1 })).rejects.toThrow();
    await expect(call.saveItNow({ courseName: "Mine", canvasQuizId: "9001/../1" as never })).rejects.toThrow();
    expect(pressed).not.toHaveBeenCalled();
  });
});
