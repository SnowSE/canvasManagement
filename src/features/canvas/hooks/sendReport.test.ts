import { describe, expect, it } from "vitest";
import { sendReport } from "./sendReport";

describe("the report of a send to Canvas", () => {
  it("is one text: what was done, whether students get it, what else changed, the commit", () => {
    const report = sendReport("Updated the quiz.", { saved: { saved: true }, also: ["Moved it.", false], committed: { message: "Committed abc.", failed: false } });
    expect(report).toEqual({ text: "Updated the quiz. Students get the new questions from now on. Moved it. Committed abc." });
  });
  it("says nothing of students or a commit when there was no save and nothing to commit", () => {
    expect(sendReport("Added the quiz.", {})).toEqual({ text: "Added the quiz." });
  });
  it("leaves Save it now to the user when the app could not press it, whatever the commit did", () => {
    const report = sendReport("Updated the quiz.", { saved: { saved: false, stopped: "Canvas took too long" }, committed: { message: "The commit failed.", failed: true } });
    expect(report.left).toBe("save it now");
    expect(report.text).toContain('click "Save it now"');
    expect(report.text).toContain("Canvas took too long");
    expect(report.commitFailure).toBe("The commit failed.");
  });
  it("leaves the commit to the user when only that failed", () => {
    expect(sendReport("Updated the quiz.", { saved: { saved: true }, committed: { message: "The commit failed.", failed: true } })).toMatchObject({ left: "commit", commitFailure: "The commit failed." });
  });
});
