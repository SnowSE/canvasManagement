import { describe, expect, it } from "vitest";
import { inSteps } from "./inSteps";

const recording = () => {
  const said: string[] = [];
  return { said, shown: { step: (at: number, of: number, name: string) => said.push(`${at}/${of} ${name}`), clear: () => said.push("cleared") } };
};
const names = ["check", "send"] as const;

describe("an operation shown in steps", () => {
  it("shows each step as it starts, numbered by its place in the list, and gives back what the operation made", async () => {
    const { said, shown } = recording();
    const made = await inSteps(names, shown, async (step) => {
      step("check");
      const afterFirst = said.length;
      step("send");
      return afterFirst;
    });
    expect(made).toBe(1);
    expect(said).toEqual(["1/2 check", "2/2 send"]);
  });
  it("takes down what it showed when the operation fails, and the failure is the caller's to show", async () => {
    const { said, shown } = recording();
    const failing = inSteps(names, shown, async (step) => {
      step("check");
      throw new Error("Canvas refused");
    });
    await expect(failing).rejects.toThrow("Canvas refused");
    expect(said).toEqual(["1/2 check", "cleared"]);
  });
  it("takes down what it showed when the operation gives back nothing (it was cancelled)", async () => {
    const { said, shown } = recording();
    const cancelled = await inSteps(names, shown, async (step) => {
      step("check");
    });
    expect(cancelled).toBeUndefined();
    expect(said).toEqual(["1/2 check", "cleared"]);
  });
});
