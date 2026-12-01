import { describe, it, expect } from "vitest";
import {
  questionMoveTitle,
  checkQuizQuestions,
  describeQuestionPlan,
  planQuestionUpdates,
  pointTotalChangeError,
  questionRow,
  questionsMoveAlone,
  sendingOneQuestion,
} from "./quizQuestionSync";
import { pullQuestions } from "@/features/canvas/import/pullFromCanvas";
import { CanvasQuizQuestion } from "@/features/canvas/models/quizzes/canvasQuizQuestionModel";
import {
  DayOfWeek,
  LocalCourseSettings,
} from "@/features/local/course/localCourseSettings";
import { quizMarkdownUtils } from "@/features/local/quizzes/models/utils/quizMarkdownUtils";
import {
  LocalQuizQuestion,
  QuestionType,
} from "@/features/local/quizzes/models/localQuizQuestion";
import {
  getAnswersForCanvas,
  getQuestionTextForCanvas,
} from "@/features/canvas/services/canvasQuizService";
import { markdownToHTMLSafe } from "@/services/htmlMarkdownUtils";
import { diffSides } from "@/services/utils/htmlTextDiff";

const settings: LocalCourseSettings = {
  name: "test course",
  assignmentGroups: [],
  daysOfWeek: [DayOfWeek.Monday, DayOfWeek.Wednesday],
  startDate: "01/01/2024 00:00:00",
  endDate: "05/01/2024 00:00:00",
  defaultDueTime: { hour: 23, minute: 59 },
  canvasId: 100,
  defaultAssignmentSubmissionTypes: [],
  defaultFileUploadTypes: [],
  holidays: [],
  assets: [],
};

const questionsOf = (markdown: string) =>
  quizMarkdownUtils.parseMarkdown(
    `ShuffleAnswers: true
OneQuestionAtATime: false
DueAt: 08/21/2023 23:59:00
LockAt: 08/21/2023 23:59:00
AssignmentGroup: Assignments
AllowedAttempts: -1
Description:
---
${markdown}`,
    "Test Quiz",
  ).questions;

// Canvas wraps stored HTML in the account theme's stylesheet and script
const themed = (html: string) =>
  `<link rel="stylesheet" href="https://example.com/theme.css">${html}\n<script src="https://example.com/theme.js"></script>`;

const canvasQuestion = (
  partial: Partial<CanvasQuizQuestion>,
): CanvasQuizQuestion => ({
  id: 1,
  quiz_id: 1,
  question_name: "Question",
  question_type: "multiple_choice_question",
  question_text: "",
  points_possible: 1,
  correct_comments: "",
  incorrect_comments: "",
  neutral_comments: "",
  answers: [],
  ...partial,
});

const multipleChoice = `Points: 1
Staged rollout exists to:
+ Right.
*a) Bound the blast radius
b) Save bandwidth`;

const canvasMultipleChoice = canvasQuestion({
  question_text: themed("<p>Staged rollout exists to:</p>"),
  correct_comments: "Right.",
  answers: [
    { id: 1, text: "Bound the blast radius", html: themed("<p>Bound the blast radius</p>"), weight: 100 },
    { id: 2, text: "Save bandwidth", html: themed("<p>Save bandwidth</p>"), weight: 0 },
  ],
});

describe("checkQuizQuestions", () => {
  it("matches a multiple choice question despite the theme wrapper", () => {
    const [field] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [canvasMultipleChoice],
      settings,
    );
    expect(field.same).toBe(true);
    expect(field.label).toBe("Question 1 · multiple choice");
  });

  it("shows a matching question's answers, not just its text", () => {
    const [field] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [canvasMultipleChoice],
      settings,
    );
    expect(field.local.split("\n")).toEqual([
      "type: multiple choice · points: 1",
      "Staged rollout exists to:",
      "✓ Bound the blast radius",
      "Save bandwidth",
      "+ Right.",
    ]);
    expect(field.canvas).toBe(field.local);
  });

  it("shows the whole question on both sides when one part differs", () => {
    const [field] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [{ ...canvasMultipleChoice, correct_comments: "Yes." }],
      settings,
    );
    expect(field.local.split("\n")).toEqual(["type: multiple choice · points: 1", "Staged rollout exists to:", "✓ Bound the blast radius", "Save bandwidth", "+ Right."]);
    expect(field.canvas.split("\n").at(-1)).toBe("+ Yes.");
  });

  it("flags a part that differs without reading differently (its formatting does), where no word would be marked", () => {
    const [field] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [{ ...canvasMultipleChoice, question_text: "<p><strong>Staged</strong> rollout exists to:</p>" }],
      settings,
    );
    expect([field.same, field.local.split("\n")[1]]).toEqual([false, "≠ Staged rollout exists to:"]);
  });

  it("reports a different correct answer", () => {
    const [field] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [
        {
          ...canvasMultipleChoice,
          answers: canvasMultipleChoice.answers!.map((a) => ({
            ...a,
            weight: a.weight ? 0 : 100,
          })),
        },
      ],
      settings,
    );
    expect(field.same).toBe(false);
    expect(field.message).toBe("question 1 answers different");
    expect(field.local).toContain("✓ Bound the blast radius");
    expect(field.canvas).toContain("✓ Save bandwidth");
  });

  it("reports points, text and type together", () => {
    const [field] = checkQuizQuestions(
      questionsOf(`Points: 2
Name one mechanism.
essay`),
      [
        canvasQuestion({
          question_type: "short_answer_question",
          question_text: "<p>Name two mechanisms.</p>",
        }),
      ],
      settings,
    );
    expect(field.message).toBe("question 1 type, points, text different");
    expect(field.local).toContain("type: essay");
    expect(field.canvas).toContain("type: short answer");
    expect(field.local).toContain("points: 2");
  });

  it("compares short answers as text, since Canvas keeps no html for them", () => {
    const [field] = checkQuizQuestions(
      questionsOf(`Points: 1
Give the root operator, then the postfix expression.
*a) +
*b) 5782-*+63*+
short_answer=`),
      [
        canvasQuestion({
          question_type: "short_answer_question",
          question_text: "<p>Give the root operator, then the postfix expression.</p>",
          answers: [
            { id: 1, text: "+", html: "", weight: 100 },
            { id: 2, text: "5782-*+63*+", html: "", weight: 100 },
          ],
        }),
      ],
      settings,
    );
    expect(field.message).toBe("");
    expect(field.same).toBe(true);
  });

  it("can ignore answer order, since each student attempt shuffles its answers", () => {
    const shuffled = {
      ...canvasMultipleChoice,
      answers: [...canvasMultipleChoice.answers!].reverse(),
    };
    const [inOrder] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [shuffled],
      settings,
    );
    expect(inOrder.same).toBe(false);

    const [ignoringOrder] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [shuffled],
      settings,
      { ignoreAnswerOrder: true },
    );
    expect(ignoringOrder.same).toBe(true);
    // shown lined up with the file's order
    expect(ignoringOrder.canvas).toBe(ignoringOrder.local);
  });

  it("reports changed feedback", () => {
    const [field] = checkQuizQuestions(
      questionsOf(multipleChoice),
      [{ ...canvasMultipleChoice, correct_comments: "Yes." }],
      settings,
    );
    expect(field.message).toBe("question 1 feedback different");
  });

  it("reports questions missing from either side", () => {
    const fields = checkQuizQuestions(
      questionsOf(`${multipleChoice}

---

Points: 1
Why?
essay`),
      [canvasMultipleChoice],
      settings,
    );
    expect(fields).toHaveLength(2);
    expect(fields[1].message).toBe("question 2 not in canvas");

    const extra = checkQuizQuestions(
      [],
      [canvasMultipleChoice],
      settings,
    );
    expect(extra[0].message).toBe("canvas question 1 is not in the file");
  });

  it("compares matching pairs and distractors", () => {
    const local = questionsOf(`Points: 1
Match them.
^ Blue-green - two environments
^ Canary - small percentage
^ - every Friday`);
    const canvas = canvasQuestion({
      question_type: "matching_question",
      question_text: themed("<p>Match them.</p>"),
      answers: [
        { id: 1, text: "Blue-green", left: "Blue-green", right: "two environments", weight: 0 },
        { id: 2, text: "Canary", left: "Canary", right: "small percentage", weight: 0 },
      ],
      matching_answer_incorrect_matches: "every Friday",
    });
    expect(checkQuizQuestions(local, [canvas], settings)[0].same).toBe(true);
    expect(
      checkQuizQuestions(
        local,
        [{ ...canvas, matching_answer_incorrect_matches: "" }],
        settings,
      )[0].message,
    ).toBe("question 1 answers different");
  });

  it("compares fill in multiple blanks answers per blank", () => {
    const local = questionsOf(`Points: 2
You [action] the rollout and flip a [mechanism].
[action] = halt
         = pause
[mechanism] = feature flag`);
    const canvas = canvasQuestion({
      question_type: "fill_in_multiple_blanks_question",
      points_possible: 2,
      question_text: "<p>You [action] the rollout and flip a [mechanism].</p>",
      answers: [
        { id: 1, text: "halt", weight: 100, blank_id: "action" },
        { id: 2, text: "pause", weight: 100, blank_id: "action" },
        { id: 3, text: "feature flag", weight: 100, blank_id: "mechanism" },
      ],
    });
    expect(checkQuizQuestions(local, [canvas], settings)[0].same).toBe(true);
    expect(
      checkQuizQuestions(
        local,
        [{ ...canvas, answers: canvas.answers!.slice(0, 2) }],
        settings,
      )[0].same,
    ).toBe(false);
  });
});

describe("checkQuizQuestions - lining questions up", () => {
  const essays = [
    "Explain why a heartbeat timeout cannot prove a peer crashed.",
    "Describe what a vector clock records and why.",
    "Name the telemetry you would add to a geolocation feature.",
    "Compute the error budget for a 99.5 percent SLO over thirty days.",
    "Contrast leader election with consensus on a single value.",
  ];
  const fileOf = (texts: string[]) =>
    questionsOf(
      texts.map((t) => `Points: 1\n${t}\nessay`).join("\n\n---\n\n"),
    );
  const canvasOf = (texts: string[]) =>
    texts.map((t, i) =>
      canvasQuestion({
        id: i + 1,
        question_type: "essay_question",
        question_text: themed(`<p>${t}</p>`),
      }),
    );

  it("shows a question deleted from the file as one row and keeps the rest lined up", () => {
    const fields = checkQuizQuestions(
      fileOf([essays[0], essays[1], essays[3], essays[4]]),
      canvasOf(essays),
      settings,
    );
    expect(fields.map((f) => f.same)).toEqual([true, true, false, true, true]);
    expect(fields[2].label).toBe("Canvas question 3 · essay");
    expect(fields[2].message).toBe("canvas question 3 is not in the file");
    expect(fields[2].canvas).toContain("geolocation");
    expect(fields[3].label).toBe("Question 3 · essay");
  });

  it("shows a question added to the file as one row", () => {
    const fields = checkQuizQuestions(
      fileOf(essays),
      canvasOf([essays[0], essays[2], essays[3], essays[4]]),
      settings,
    );
    expect(fields.map((f) => f.same)).toEqual([true, false, true, true, true]);
    expect(fields[1].message).toBe("question 2 not in canvas");
  });

  it("still compares an edited question with its old version", () => {
    const edited = [...essays];
    edited[2] = "Name the telemetry you would add to a geolocation screen.";
    const fields = checkQuizQuestions(fileOf(edited), canvasOf(essays), settings);
    expect(fields).toHaveLength(5);
    expect(fields[2].message).toBe("question 3 text different");
  });

  it("pairs a question rewritten in place with the one it replaced", () => {
    const rewritten = [...essays];
    rewritten[2] = "What does idempotency buy a retrying client?";
    const fields = checkQuizQuestions(fileOf(rewritten), canvasOf(essays), settings);
    expect(fields).toHaveLength(5);
    expect(fields[2].message).toBe("question 3 text different");
  });

  it("reports a moved question as moved, not as deleted and added", () => {
    const fields = checkQuizQuestions(
      fileOf([essays[4], essays[0], essays[1], essays[2], essays[3]]),
      canvasOf(essays),
      settings,
    );
    expect(fields).toHaveLength(5);
    expect(fields[0].message).toBe("question 1 position different");
    expect(fields[0].canvas).toContain("position: 5");
    expect(fields.slice(1).every((f) => f.same)).toBe(true);
  });
  describe("planQuestionUpdates", () => {
    it("leaves alone a quiz whose questions match the file", () => {
      expect(
        planQuestionUpdates(questionsOf(multipleChoice), [canvasMultipleChoice], settings),
      ).toEqual([{ local: 0, canvas: 0, same: true, moved: false }]);
    });

    it("pairs an edited question with its old version, adds a new one and deletes a removed one", () => {
      const file = [essays[0], `${essays[1]} Give an example.`, essays[3], "What does idempotency buy a retrying client? Explain."];
      const canvas = [essays[0], essays[1], essays[2], essays[3]];
      expect(planQuestionUpdates(fileOf(file), canvasOf(canvas), settings)).toEqual([
        { local: 0, canvas: 0, same: true, moved: false },
        { local: 1, canvas: 1, same: false, moved: false },
        { local: undefined, canvas: 2, same: false, moved: false },
        { local: 2, canvas: 3, same: true, moved: false },
        { local: 3, canvas: undefined, same: false, moved: false },
      ]);
    });

    it("replaces every question of a quiz with groups", () => {
      const plan = planQuestionUpdates(
        fileOf([essays[0], essays[1]]),
        canvasOf([essays[0], essays[1]]).map((q) => canvasQuestion({ ...q, quiz_group_id: 5 })),
        settings,
      );
      expect(describeQuestionPlan(plan)).toBe("all 2 questions replaced");
    });

    it("replaces every question of a quiz that uses a question bank, which is always in a group", () => {
      const quiz = quizMarkdownUtils.parseMarkdown(
        `ShuffleAnswers: true\nOneQuestionAtATime: false\nDueAt: 08/21/2023 23:59:00\nLockAt: 08/21/2023 23:59:00\nAssignmentGroup: Assignments\nAllowedAttempts: -1\nDescription:\n---\nGroup: Ports\nPick: 1\nPoints: 2\nBank: ../banks/ports.md\n---\nEndGroup\n---\nPoints: 5\n${essays[0]}\nessay`,
        "Test Quiz",
        undefined,
        { "../banks/ports.md": "What port does HTTP use?\n*a) 80\nb) 443\n---\nWhat port does HTTPS use?\na) 80\n*b) 443" },
      );
      const plan = planQuestionUpdates(quiz.questions, canvasOf([essays[0]]), settings);
      expect(describeQuestionPlan(plan)).toBe(
        "all 3 questions replaced",
      );
    });

    it("only moves a question that moved", () => {
      const plan = planQuestionUpdates(
        fileOf([essays[4], essays[0], essays[1], essays[2], essays[3]]),
        canvasOf(essays),
        settings,
      );
      expect(plan[0]).toEqual({ local: 0, canvas: 4, same: true, moved: true });
      expect(plan.every((r) => r.same)).toBe(true);
    });
  });
});

describe("pointTotalChangeError", () => {
  it("allows an update that keeps the total students were scored out of", () => {
    expect(
      pointTotalChangeError(questionsOf(multipleChoice), [canvasMultipleChoice]),
    ).toBeUndefined();
  });

  it("refuses one that changes it, giving both totals", () => {
    expect(
      pointTotalChangeError(questionsOf(multipleChoice), [
        { ...canvasMultipleChoice, points_possible: 3 },
      ]),
    ).toBe(
      "Students who started were scored out of 3 points, and the file's questions total 1. Changing the total needs a regrade in Canvas, so the quiz was not updated.",
    );
  });
});

describe("numerical questions", () => {
  const local = questionsOf(`Points: 1
What is 10/4?
= 2.5 +- 0.1
= [2.4, 2.6]`);
  const canvas = (exact: number, margin: number) =>
    canvasQuestion({
      question_type: "numerical_question",
      question_text: "<p>What is 10/4?</p>",
      answers: [
        { id: 1, text: "", weight: 100, numerical_answer_type: "exact_answer", exact, margin },
        { id: 2, text: "", weight: 100, numerical_answer_type: "range_answer", start: 2.4, end: 2.6 },
      ],
    });

  it("match when Canvas has the same values and margin", () => {
    expect(checkQuizQuestions(local, [canvas(2.5, 0.1)], settings)[0].same).toBe(true);
  });

  it("differ when Canvas saved the exact answer as 0", () => {
    expect(checkQuizQuestions(local, [canvas(0, 0)], settings)[0].same).toBe(false);
  });
});

describe("question groups", () => {
  const local = questionsOf(`Group: Ports
Pick: 1
Points: 2
---
What port does HTTP use?
*a) 80
b) 443
---
What port does SSH use?
*a) 22
b) 21
---
EndGroup`);
  const canvasPortQuestion = (text: string, right: string, wrong: string, group?: { name: string; pick_count: number }) =>
    canvasQuestion({
      question_text: `<p>${text}</p>`,
      points_possible: 2,
      answers: [
        { id: 1, text: right, html: `<p>${right}</p>`, weight: 100 },
        { id: 2, text: wrong, html: `<p>${wrong}</p>`, weight: 0 },
      ],
      ...(group && { quiz_group_id: 5, quiz_group: { id: 5, question_points: 2, ...group } }),
    });
  const ports = { name: "Ports", pick_count: 1 };

  it("match when Canvas has the same group", () => {
    const canvas = [
      canvasPortQuestion("What port does HTTP use?", "80", "443", ports),
      canvasPortQuestion("What port does SSH use?", "22", "21", ports),
    ];
    expect(checkQuizQuestions(local, canvas, settings).every((f) => f.same)).toBe(true);
  });

  it("differ when Canvas has the questions outside the group, or picks a different number", () => {
    const outside = checkQuizQuestions(local, [
      canvasPortQuestion("What port does HTTP use?", "80", "443"),
      canvasPortQuestion("What port does SSH use?", "22", "21"),
    ], settings);
    expect(outside[0].same).toBe(false);
    expect(outside[0].message).toContain("group");
    expect(outside[0].local).toContain("group: Ports, pick 1");

    const pickTwo = checkQuizQuestions(local, [
      canvasPortQuestion("What port does HTTP use?", "80", "443", { name: "Ports", pick_count: 2 }),
      canvasPortQuestion("What port does SSH use?", "22", "21", { name: "Ports", pick_count: 2 }),
    ], settings);
    expect(pickTwo.every((f) => f.same)).toBe(false);
  });

  it("don't count a question a student's attempt wasn't picked as missing", () => {
    const attempt = [canvasPortQuestion("What port does SSH use?", "22", "21")];
    const fields = checkQuizQuestions(local, attempt, settings, { ignoreAnswerOrder: true, isAttempt: true });
    expect(fields.every((f) => f.same)).toBe(true);
  });

  it("score a group once per question picked when checking the point total", () => {
    const attempt = [canvasQuestion({ points_possible: 2 })];
    expect(pointTotalChangeError(local, attempt)).toBeUndefined();
  });
});

describe("describeQuestionPlan", () => {
  const row = (local?: number, canvas?: number, same = false, moved = false) => ({ local, canvas, same, moved });

  it("names each question it touches and counts the rest", () => {
    expect(
      describeQuestionPlan([
        row(0, 0, true),
        row(1, 1),
        row(2, 2),
        row(undefined, 3),
        row(3, 4, true, true),
        row(4),
      ]),
    ).toBe("questions 2 and 3 replaced, question 5 added, Canvas question 4 removed, question 4 moved; 1 left alone");
  });

  it("is empty when nothing needs doing", () => {
    expect(describeQuestionPlan([row(0, 0, true), row(1, 1, true)])).toBe("");
  });
});

describe("multiple dropdowns in a student's attempt", () => {
  const question = {
    text: "Run Kruskal's algorithm.\n",
    questionType: QuestionType.MULTIPLE_DROPDOWNS,
    points: 5,
    matchDistractors: [],
    answers: [
      { correct: true, text: "total weight", matchedText: "9", dropdownGroup: 0 },
      { correct: false, text: "", matchedText: "8", dropdownGroup: 0 },
      { correct: true, text: "first edge rejected", matchedText: "A–C", dropdownGroup: 1 },
      { correct: false, text: "", matchedText: "C–E", dropdownGroup: 1 },
    ],
  } as LocalQuizQuestion;
  const html = markdownToHTMLSafe({ markdownString: getQuestionTextForCanvas(question), settings });
  const answers = (getAnswersForCanvas(question, settings) as { blank_id: string; answer_text: string; answer_weight: number }[])
    .map((a, id) => ({ id, blank_id: a.blank_id, text: a.answer_text, weight: a.answer_weight }));

  // an attempt has each [dropdownN] drawn as the menu the student saw,
  // named by a hash, with its options listed as Canvas leaves them
  const menu = (hash: string, options: string[]) =>
    `<select class="question_input" name="question_85056816_${hash}">\n  <option value="">\n    [ Select ]\n  </option>\n  [${options
      .map((o, i) => `"<option value="${i}">${o}</option>"`)
      .join(", ")}]\n</select>`;
  const attempt = canvasQuestion({
    question_type: "multiple_dropdowns_question",
    points_possible: 5,
    question_text: themed(
      html
        .replace("[dropdown1]", menu("7361526813c0e3d54e8c1c1d93244c72", ["9", "8"]))
        .replace("[dropdown2]", menu("dc20a2f594616a7e6ef43f99654f25d7", ["C–E", "A–C"])),
    ),
    answers,
  });

  it("match the file, reading each menu as its [dropdown]", () => {
    const [field] = checkQuizQuestions([question], [attempt], settings, { ignoreAnswerOrder: true, isAttempt: true });
    expect(field.message).toBe("");
    expect(field.canvas).toContain("[dropdown1]");
  });

  it("still differ when the text around the menus changed", () => {
    const changed = { ...question, text: "Run Prim's algorithm.\n" };
    const [field] = checkQuizQuestions([changed], [attempt], settings, { ignoreAnswerOrder: true, isAttempt: true });
    expect(field.message).toContain("text different");
  });
});

describe("what the compare page marks in a question that differs (teichert#98)", () => {
  /** What is marked on each side, as the words a reader sees highlighted. */
  const marked = (canvas: Partial<CanvasQuizQuestion>) => {
    const [field] = checkQuizQuestions(questionsOf(multipleChoice), [{ ...canvasMultipleChoice, ...canvas }], settings);
    const words = (parts: { value: string; added?: boolean; removed?: boolean }[]) =>
      parts.filter((p) => p.added || p.removed).flatMap((p) => p.value.split(/\s+/)).filter(Boolean);
    const sides = diffSides(field.local, field.canvas);
    return { file: words(sides.local), canvas: words(sides.canvas) };
  };
  const answer = (text: string, weight: number) => ({ id: 1, text, html: `<p>${text}</p>`, weight });

  it("one word of the text changed: that word, on each side", () => {
    expect(marked({ question_text: "<p>Gradual rollout exists to:</p>" })).toEqual({ file: ["Staged"], canvas: ["Gradual"] });
  });
  it("one answer changed: its changed word, not the other answers", () => {
    expect(marked({ answers: [answer("Bound the blast radius", 100), answer("Save money", 0)] })).toEqual({ file: ["bandwidth"], canvas: ["money"] });
  });
  it("an answer only Canvas has: that answer, on Canvas's side alone", () => {
    expect(marked({ answers: [...(canvasMultipleChoice.answers ?? []), answer("Extra", 0)] })).toEqual({ file: [], canvas: ["Extra"] });
  });
  it("the points changed: the number alone", () => {
    expect(marked({ points_possible: 2 })).toEqual({ file: ["1"], canvas: ["2"] });
  });
});

describe("one question at a time, either way (Compare with Canvas)", () => {
  const essays = [
    "Explain why a heartbeat timeout cannot prove a peer crashed.",
    "Describe what a vector clock records and why.",
    "Name the telemetry you would add to a geolocation feature.",
    "Compute the error budget for a 99.5 percent SLO over thirty days.",
  ];
  const fileOf = (texts: string[]) => questionsOf(texts.map((t) => `Points: 1\n${t}\nessay`).join("\n\n---\n\n"));
  const canvasOf = (texts: string[]) =>
    texts.map((t, i) => canvasQuestion({ id: 101 + i, question_type: "essay_question", question_text: themed(`<p>${t}</p>`) }));
  const differing = (file: LocalQuizQuestion[], canvas: CanvasQuizQuestion[]) => checkQuizQuestions(file, canvas, settings).filter((f) => !f.same);
  const pullOne = (file: LocalQuizQuestion[], canvas: CanvasQuizQuestion[], which: number) =>
    pullQuestions(file, canvas, [questionRow(differing(file, canvas)[which])!], checkQuizQuestions(file, canvas, settings).map((f) => questionRow(f)!));

  // the file has an edited 2nd question, lacks Canvas's 3rd, and adds a 5th of its own
  const file = fileOf([essays[0], `${essays[1]} Give an example.`, essays[3], "What does idempotency buy a retrying client? Explain."]);
  const canvas = canvasOf(essays);

  describe("pulling a question into the file", () => {
    it("an edited question takes Canvas's version, and nothing else in the file changes", () => {
      const pulled = pullOne(file, canvas, 0);
      expect(checkQuizQuestions(pulled, canvas, settings).map((f) => f.same)).toEqual([true, true, false, true, false]);
      expect(pulled.filter((_, i) => i !== 1)).toEqual(file.filter((_, i) => i !== 1));
    });
    it("a question only Canvas has is added to the file where Canvas has it", () => {
      const pulled = pullOne(file, canvas, 1);
      expect(pulled.map((q) => q.text.split(".")[0])).toEqual([essays[0], `${essays[1]} Give an example`, essays[2], essays[3], "What does idempotency buy a retrying client? Explain"].map((t) => t.split(".")[0]));
      expect(checkQuizQuestions(pulled, canvas, settings).filter((f) => !f.same)).toHaveLength(2);
    });
    it("a question only the file has is taken out of it", () => {
      expect(pullOne(file, canvas, 2)).toEqual(file.slice(0, 3));
    });
    it("a multiple choice question comes back with its answers, its right answer and its comment", () => {
      const [pulled] = pullQuestions(questionsOf(multipleChoice.replace("Bound", "Limit")), [canvasMultipleChoice], [{ local: 0, canvas: 0 }], [{ local: 0, canvas: 0 }]);
      expect(checkQuizQuestions([pulled], [canvasMultipleChoice], settings)[0].same).toBe(true);
    });
  });

  describe("sending a question to Canvas", () => {
    const plan = planQuestionUpdates(file, canvas, settings);
    const sending = (which: number) => sendingOneQuestion(plan, questionRow(differing(file, canvas)[which])!);
    it("an edited question replaces its Canvas question, in its place; the rest keep theirs", () => {
      expect(sending(0)).toEqual({ remove: 1, add: 1, order: [0, "new", 2, 3] });
    });
    it("a question Canvas lacks is added after the question the file has before it", () => {
      expect(sending(2)).toEqual({ add: 3, order: [0, 1, 2, 3, "new"] });
      const firstMissing = planQuestionUpdates(fileOf(["What is a quorum?", essays[0]]), canvasOf([essays[0]]), settings);
      expect(sendingOneQuestion(firstMissing, { local: 0 })).toEqual({ add: 0, order: ["new", 0] });
    });
    it("a question only Canvas has is deleted there", () => {
      expect(sending(1)).toEqual({ remove: 2, order: [0, 1, 3] });
    });
  });

  it("is offered only where the questions can move alone: not in a quiz with question groups", () => {
    expect(questionsMoveAlone(file, canvas)).toBe(true);
    expect(questionsMoveAlone(file, canvas.map((q) => ({ ...q, quiz_group_id: 5 })))).toBe(false);
    expect(questionsMoveAlone([{ ...file[0], group: { name: "Ports", pickCount: 1 } }], canvas)).toBe(false);
  });
  it("a question row says which questions it pairs; any other row is no question's", () => {
    const [edited, canvasOnly, fileOnly] = differing(file, canvas);
    expect([questionRow(edited), questionRow(canvasOnly), questionRow(fileOnly)]).toEqual([{ local: 1, canvas: 1 }, { canvas: 2 }, { local: 3 }]);
    expect(questionRow({ key: "dueAt" } as never)).toBeUndefined();
  });
});

describe("a question with a code block, which the app now colours (teichert, Nov 2026)", () => {
  // as Canvas holds a question sent before code was coloured: the same code, plain
  const codeQuestion = `Points: 1
What does this print?
\`\`\`python
class Point:
    pass
\`\`\`
*a) Point
b) object`;
  const plainInCanvas = canvasQuestion({
    question_text: themed('<p>What does this print?</p>\n<pre><code class="language-python">class Point:\n    pass\n</code></pre>'),
    answers: [
      { id: 1, text: "Point", html: "", weight: 100 },
      { id: 2, text: "object", html: "", weight: 0 },
    ],
  });
  it("is the same as Canvas's plain copy of the same code: the colours are only how it looks", () => {
    expect(checkQuizQuestions(questionsOf(codeQuestion), [plainInCanvas], settings)[0].same).toBe(true);
  });
  it("shows its words as Canvas's are, with no spaces where the colours begin and end", () => {
    const [field] = checkQuizQuestions(questionsOf(codeQuestion.replace("class Point:", "class Points:")), [plainInCanvas], settings);
    const text = (side: string) => side.split("\n").find((l) => l.startsWith("What does"))!;
    expect(text(field.canvas)).toBe("What does this print? class Point: pass");
    expect(text(field.local)).toBe("What does this print? class Points: pass");
  });
  it("still differs where the code itself does", () => {
    expect(checkQuizQuestions(questionsOf(codeQuestion.replace("pass", "x = 1")), [plainInCanvas], settings)[0].same).toBe(false);
  });
  it("is in sync once pulled from Canvas", () => {
    const pulled = pullQuestions(questionsOf(codeQuestion.replace("pass", "x = 1")), [plainInCanvas], [{ local: 0, canvas: 0 }], [{ local: 0, canvas: 0 }]);
    expect(checkQuizQuestions(pulled, [plainInCanvas], settings)[0].same).toBe(true);
  });
});

describe("adding and deleting questions never replaces another question (one question at a time)", () => {
  // multiple choice questions that look alike, as a quiz's often do
  const mc = (stem: string, right: string, wrong: string) => `Points: 1\n${stem}\n*a) ${right}\nb) ${wrong}`;
  const fileOf = (qs: string[]) => questionsOf(qs.join("\n\n---\n\n"));
  const canvasOf = (qs: string[]) =>
    fileOf(qs).map((q, i) =>
      canvasQuestion({
        id: 201 + i,
        question_text: `<p>${q.text}</p>`,
        answers: q.answers.map((a, j) => ({ id: 300 + 10 * i + j, text: a.text, html: "", weight: a.correct ? 100 : 0 })),
      }),
    );
  const sum = mc("What is 2 + 4?", "6", "8");
  const product = mc("What is 2 * 4?", "8", "6");
  const difference = mc("What is 4 - 2?", "2", "6");
  const inserted = mc("What is 2 + 5?", "7", "8");
  const rows = (file: string[], canvas: string[]) => planQuestionUpdates(fileOf(file), canvasOf(canvas), settings).map((r) => [r.local, r.canvas, r.same]);

  it("a question inserted between look-alikes is a new question; its neighbours keep their Canvas questions", () => {
    expect(rows([sum, inserted, product, difference], [sum, product, difference])).toEqual([
      [0, 0, true],
      [1, undefined, false],
      [2, 1, true],
      [3, 2, true],
    ]);
  });
  it("a question deleted between look-alikes is a Canvas question to delete; the others stay paired", () => {
    expect(rows([sum, difference], [sum, product, difference])).toEqual([
      [0, 0, true],
      [undefined, 1, false],
      [1, 2, true],
    ]);
  });
  it("sending the new question adds it, and pulling the deleted one back adds it to the file, each leaving the rest alone", () => {
    const file = [sum, inserted, product];
    const canvas = [sum, product, difference];
    const plan = planQuestionUpdates(fileOf(file), canvasOf(canvas), settings);
    expect(sendingOneQuestion(plan, { local: 1 })).toEqual({ add: 1, order: [0, "new", 1, 2] });
    const pulled = pullQuestions(fileOf(file), canvasOf(canvas), [{ canvas: 2 }], plan);
    expect(pulled.map((q) => q.text)).toEqual(["What is 2 + 4?", "What is 2 + 5?", "What is 2 * 4?", "What is 4 - 2?"]);
  });
  describe("a question that differs, edited or put where another was: each side moves either way, replacing or as a new question", () => {
    const replaced = mc("Which planet is closest to the sun?", "Mercury", "Venus");
    const file = [sum, replaced, difference];
    const canvas = [sum, product, difference];
    const fields = () => checkQuizQuestions(fileOf(file), canvasOf(canvas), settings);
    const plan = () => planQuestionUpdates(fileOf(file), canvasOf(canvas), settings);

    it("is one row, with the file's question to send as new and Canvas's to pull as new", () => {
      const row = fields()[1];
      expect(row.key).toBe("question:1:1");
      expect(row.asNew?.send.key).toBe("question:1:-");
      expect(row.asNew?.pull.key).toBe("question:-:1");
    });
    it("sending it as new adds it to Canvas, keeping Canvas's question", () => {
      expect(sendingOneQuestion(plan(), questionRow(fields()[1].asNew!.send)!)).toEqual({ add: 1, order: [0, "new", 1, 2] });
    });
    it("pulling Canvas's as new adds it to the file, keeping the file's question", () => {
      const pulled = pullQuestions(fileOf(file), canvasOf(canvas), [questionRow(fields()[1].asNew!.pull)!], plan());
      // (Canvas's question comes back as markdown, its * escaped)
      expect(pulled.map((q) => q.text)).toEqual(["What is 2 + 4?", "What is 2 \\* 4?", "Which planet is closest to the sun?", "What is 4 - 2?"]);
    });
    it("an edited question has the same choice; a question in sync has none (a new one would only duplicate it)", () => {
      const edited = checkQuizQuestions(fileOf([sum, mc("What is 2 * 4 exactly?", "8", "6"), difference]), canvasOf(canvas), settings);
      expect(edited[1].asNew?.send.key).toBe("question:1:-");
      expect(edited[0].asNew).toBeUndefined();
    });
  });
  it("each arrow on a question says what it does: create an additional question, replace one's contents, or delete one", () => {
    expect(questionMoveTitle({ local: 1 }, "canvas")).toBe("Create an additional question in Canvas from file question 2");
    expect(questionMoveTitle({ canvas: 1 }, "file")).toBe("Create an additional question in the file from Canvas question 2");
    expect(questionMoveTitle({ local: 1, canvas: 2 }, "canvas")).toBe("Replace the contents of Canvas question 3 with file question 2");
    expect(questionMoveTitle({ local: 1, canvas: 2 }, "file")).toBe("Replace the contents of file question 2 with Canvas question 3");
    expect(questionMoveTitle({ canvas: 1 }, "canvas")).toBe("Delete Canvas question 2");
    expect(questionMoveTitle({ local: 1 }, "file")).toBe("Delete file question 2");
  });
  it("a question on one side only shows in full there, answers included, as a question on both sides does", () => {
    const [, added] = checkQuizQuestions(fileOf([sum, inserted]), canvasOf([sum]), settings);
    expect(added.local).toBe(checkQuizQuestions(fileOf([inserted]), canvasOf([inserted]), settings)[0].local);
    const [, deleted] = checkQuizQuestions(fileOf([sum]), canvasOf([sum, product]), settings);
    expect(deleted.canvas).toBe(checkQuizQuestions(fileOf([product]), canvasOf([product]), settings)[0].canvas);
  });
  it("Canvas's question pulled in as new beside the file's edit pairs with it exactly; the edit is then a question to add", () => {
    const file = fileOf([sum, mc("What is 2 * 4 exactly?", "8", "6"), difference]);
    const canvas = canvasOf([sum, product, difference]);
    const pulled = pullQuestions(file, canvas, [{ canvas: 1 }], planQuestionUpdates(file, canvas, settings));
    expect(planQuestionUpdates(pulled, canvas, settings).map((r) => [r.local, r.canvas, r.same])).toEqual([[0, 0, true], [1, 1, true], [2, undefined, false], [3, 2, true]]);
  });
  it("a question only in the file is labelled with its type, as every other question is", () => {
    expect(checkQuizQuestions(fileOf([sum, inserted]), canvasOf([sum]), settings)[1].label).toBe("Question 2 · multiple choice");
  });
  it("of two questions that read alike, the one with Canvas's points too is Canvas's question; the other (points changed) is one to add", () => {
    const file = fileOf([product, product.replace("Points: 1", "Points: 5")]);
    expect(planQuestionUpdates(file, canvasOf([product]), settings).map((r) => [r.local, r.canvas, r.same])).toEqual([[0, 0, true], [1, undefined, false]]);
    expect(planQuestionUpdates(fileOf([product.replace("Points: 1", "Points: 5"), product]), canvasOf([product]), settings).map((r) => [r.local, r.canvas, r.same])).toEqual([[0, undefined, false], [1, 0, true]]);
  });
});
