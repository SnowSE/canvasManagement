import { describe, expect, it } from "vitest";
import { inSteps } from "./inSteps";

const recording = () => {
  const said: string[] = [];
  return { said, shown: { step: (at: number, of: number, name: string) => said.push(`${at}/${of} ${name}`), clear: () => said.push("cleared") } };
};

describe("an operation shown in steps", () => {
  it("shows each step as it is named, numbered in order, and gives back what the operation made", async () => {
    const { said, shown } = recording();
    const made = await inSteps(2, shown, async (step) => {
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
    const failing = inSteps(2, shown, async (step) => {
      step("check");
      throw new Error("Canvas refused");
    });
    await expect(failing).rejects.toThrow("Canvas refused");
    expect(said).toEqual(["1/2 check", "cleared"]);
  });
});
