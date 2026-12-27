import { describe, expect, it } from "vitest";
import { inSteps, Step } from "./inSteps";

const recording = () => {
  const said: string[] = [];
  return { said, says: { step: (at: number, of: number, name: string) => said.push(`${at}/${of} ${name}`), clear: () => said.push("cleared") } };
};
const step = (name: string, run: Step["run"] = async () => {}): Step => ({ name, run });

describe("an operation shown in steps", () => {
  it("says each step once, in order, as it starts, and nothing after the last", async () => {
    const { said, says } = recording();
    const ran: string[] = [];
    const done = await inSteps([step("check", async () => void ran.push(`check after ${said.length}`)), step("send", async () => void ran.push(`send after ${said.length}`)), step("commit")], says);
    expect(done).toBe(true);
    expect(said).toEqual(["1/3 check", "2/3 send", "3/3 commit"]);
    expect(ran).toEqual(["check after 1", "send after 2"]);
  });
  it("stops where a step says to, runs nothing more, and clears what it said", async () => {
    const { said, says } = recording();
    let sent = false;
    const done = await inSteps([step("check", async () => "stop"), step("send", async () => void (sent = true))], says);
    expect(done).toBe(false);
    expect(sent).toBe(false);
    expect(said).toEqual(["1/2 check", "cleared"]);
  });
  it("clears what it said when a step fails, and the failure is the caller's to show", async () => {
    const { said, says } = recording();
    await expect(inSteps([step("check"), step("send", async () => Promise.reject(new Error("Canvas refused")))], says)).rejects.toThrow("Canvas refused");
    expect(said).toEqual(["1/2 check", "2/2 send", "cleared"]);
  });
});
