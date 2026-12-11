import { AssignmentSubmissionType } from "../assignmentSubmissionType";
import { LocalAssignment } from "../localAssignment";
import { RubricItem } from "../rubricItem";
import { holdLines } from "./markdownUtils";

const pointsLabel = (points: number) => (points > 1 || points < -1 ? "pts" : "pt");

const assignmentRubricToMarkdown = (assignment: LocalAssignment) => {
  return assignment.rubric
    .map((item: RubricItem) => {
      const mainLine = `- ${item.points}${pointsLabel(item.points)}: ${item.label}`;
      if (!item.ratings || item.ratings.length === 0) return mainLine;
      const ratingsLines = item.ratings
        .map((r) => `  - ${r.points}${pointsLabel(r.points)}: ${r.description}`)
        .join("\n");
      return `${mainLine}\n${ratingsLines}`;
    })
    .join("\n");
};

const settingsToMarkdown = (assignment: LocalAssignment) => {
  const printableDueDate = assignment.dueAt.toString().replace("\u202F", " ");
  const printableLockAt =
    assignment.lockAt?.toString().replace("\u202F", " ") || "";
  const printableUnlockAt =
    assignment.unlockAt?.toString().replace("\u202F", " ") || "";

  const submissionTypesMarkdown = assignment.submissionTypes
    .map((submissionType: AssignmentSubmissionType) => `- ${submissionType}`)
    .join("\n");

  const allowedFileUploadExtensionsMarkdown =
    assignment.allowedFileUploadExtensions
      .map((fileExtension: string) => `- ${fileExtension}`)
      .join("\n");

  // GroupSet / GradeIndividually / Schedule are only written when set, so
  // files that never use them stay exactly as they are today
  const groupLines = assignment.groupSet
    ? [
        `GroupSet: ${assignment.groupSet}`,
        `GradeIndividually: ${assignment.gradeIndividually ?? false}`,
      ]
    : assignment.gradeIndividually !== undefined
      ? [`GradeIndividually: ${assignment.gradeIndividually}`]
      : [];

  // an empty Schedule: is kept: it says the file sets the per-student dates
  const scheduleLines = assignment.schedule
    ? [
        "Schedule:",
        ...assignment.schedule.map(
          (entry) =>
            `  ${entry.date}:` + entry.students.map((s) => `\n    - ${s}`).join("")
        ),
      ]
    : [];

  const settingsMarkdownArr = [
    `UnlockAt: ${printableUnlockAt}`,
    `LockAt: ${printableLockAt}`,
    `DueAt: ${printableDueDate}`,
    ...(assignment.dateForOrdering
      ? [`DateForOrdering: ${assignment.dateForOrdering}`]
      : []),
    ...holdLines(assignment),
    `AssignmentGroupName: ${assignment.localAssignmentGroupName}`,
    ...groupLines,
    ...scheduleLines,
    `Classroom50Slug: ${assignment.classroom50Slug ?? ""}`,
    // only written when set, like GroupSet
    ...(assignment.externalToolUrl
      ? [`ExternalToolUrl: ${assignment.externalToolUrl}`]
      : []),
    `SubmissionTypes:\n${submissionTypesMarkdown}`,
    `AllowedFileUploadExtensions:\n${allowedFileUploadExtensionsMarkdown}`,
  ];
  return settingsMarkdownArr.join("\n");
};

export const assignmentMarkdownSerializer = {
  toMarkdown(assignment: LocalAssignment): string {
    try {
      const settingsMarkdown = settingsToMarkdown(assignment);
      const rubricMarkdown = assignmentRubricToMarkdown(assignment);
      const assignmentMarkdown = `${settingsMarkdown}\n---\n\n${assignment.description}\n\n## Rubric\n\n${rubricMarkdown}`;

      return assignmentMarkdown;
    } catch (e) {
      console.log(assignment);
      console.log("Error converting assignment to markdown");
      throw e;
    }
  },
};
