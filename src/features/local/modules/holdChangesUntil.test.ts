import { describe, expect, it } from "vitest";
import { localAssignmentMarkdown } from "@/features/local/assignments/models/localAssignment";
import { quizMarkdownUtils } from "@/features/local/quizzes/models/utils/quizMarkdownUtils";
import { localPageMarkdownUtils } from "@/features/local/pages/localCoursePageModels";
import { heldUntil } from "@/features/local/utils/timeUtils";

// an item is written again from what was read whenever it is moved, renamed
// or rescheduled: a hold lost on the way would send the held change
describe("HoldChangesUntil is kept when an item is read and written again", () => {
  const hold = "HoldChangesUntil: 01/11/2027\n";
  it("in an assignment", () => {
    const file = `LockAt: \nDueAt: 09/04/2026 23:59:00\n${hold}AssignmentGroupName: Labs\nSubmissionTypes:\n- online_text_entry\nAllowedFileUploadExtensions:\n---\n\nDo the lab.\n\n## Rubric\n\n- 5pts: done\n`;
    const read = localAssignmentMarkdown.parseMarkdown(file, "Lab 1");
    expect(read.holdChangesUntil).toBe("01/11/2027");
    expect(localAssignmentMarkdown.toMarkdown(read)).toContain(hold);
    expect(localAssignmentMarkdown.parseMarkdown(localAssignmentMarkdown.toMarkdown(read), "Lab 1")).toEqual(read);
  });
  it("in a quiz", () => {
    const file = `LockAt: \nDueAt: 09/04/2026 23:59:00\n${hold}Password: \nShuffleAnswers: true\nShowCorrectAnswers: false\nOneQuestionAtATime: false\nAssignmentGroup: Quizzes\nAllowedAttempts: 1\nDescription: first quiz\n---\nPoints: 1\nIs it?\n*a) yes\nb) no\n`;
    const read = quizMarkdownUtils.parseMarkdown(file, "Quiz 1");
    expect(read.holdChangesUntil).toBe("01/11/2027");
    expect(quizMarkdownUtils.toMarkdown(read)).toContain(hold);
    expect(quizMarkdownUtils.parseMarkdown(quizMarkdownUtils.toMarkdown(read), "Quiz 1")).toEqual(read);
  });
  it("in a page", () => {
    const read = localPageMarkdownUtils.parseMarkdown(`DateForOrdering: 09/02/2026 09:00:00\n${hold}---\nToday.\n`, "Day 2");
    expect(read.holdChangesUntil).toBe("01/11/2027");
    expect(localPageMarkdownUtils.toMarkdown(read)).toBe(`DateForOrdering: 09/02/2026 09:00:00\n${hold}---\nToday.\n`);
  });
  it("and an item without it is written without it", () => {
    const read = localPageMarkdownUtils.parseMarkdown("DateForOrdering: 09/02/2026 09:00:00\n---\nToday.\n", "Day 2");
    expect(read).not.toHaveProperty("holdChangesUntil");
    expect(localPageMarkdownUtils.toMarkdown(read)).not.toContain("Hold");
  });
});

describe("an item's changes are held", () => {
  const item = { holdChangesUntil: "01/11/2027" };
  it("until its day comes, and no longer from that day on", () => {
    expect(heldUntil(item, new Date(2026, 11, 8))).toBe("01/11/2027");
    expect(heldUntil(item, new Date(2027, 0, 10, 23, 59))).toBe("01/11/2027");
    expect(heldUntil(item, new Date(2027, 0, 11))).toBeUndefined();
  });
  it("not at all without a day, or with one that can't be read", () => {
    expect(heldUntil({}, new Date(2026, 11, 8))).toBeUndefined();
    expect(heldUntil({ holdChangesUntil: "next term" }, new Date(2026, 11, 8))).toBeUndefined();
  });
});
