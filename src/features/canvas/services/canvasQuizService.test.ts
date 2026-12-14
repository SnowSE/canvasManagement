import { describe, it, expect, vi, beforeEach } from "vitest";
import { axiosClient } from "@/services/axiosUtils";
import {
  canvasQuizService,
  getAnswersForCanvas,
  getQuestionTextForCanvas,
  getQuestionTypeForCanvas,
} from "./canvasQuizService";
import { CanvasQuizQuestion } from "@/features/canvas/models/quizzes/canvasQuizQuestionModel";
import { LocalQuiz } from "@/features/local/quizzes/models/localQuiz";
import type { QuestionPlanRow } from "@/app/course/[courseName]/calendar/day/quizQuestionSync";
import {
  LocalQuizQuestion,
  QuestionType,
} from "@/features/local/quizzes/models/localQuizQuestion";

// Mock the dependencies
vi.mock("@/services/axiosUtils", () => ({
  axiosClient: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("./canvasServiceUtils", () => ({
  canvasApi: "https://test.instructure.com/api/v1",
  paginatedRequest: vi.fn(),
}));

vi.mock("./canvasWebRequestUtils", () => ({
  rateLimitAwarePost: vi.fn(),
  rateLimitAwareDelete: vi.fn(),
}));

vi.mock("./canvasAssignmentService", () => ({
  canvasAssignmentService: {
    getAll: vi.fn(() => Promise.resolve([])),
    delete: vi.fn(() => Promise.resolve()),
  },
}));

vi.mock("@/services/htmlMarkdownUtils", () => ({
  markdownToHTMLSafe: vi.fn(({ markdownString }) => `<p>${markdownString}</p>`),
}));

vi.mock("@/features/local/utils/timeUtils", () => ({
  getDateFromStringOrThrow: vi.fn((dateString) => new Date(dateString)),
}));

vi.mock("@/services/utils/questionHtmlUtils", () => ({
  escapeMatchingText: vi.fn((text) => text),
}));

describe("canvasQuizService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getQuizQuestions", () => {
    it("should fetch and sort quiz questions by position", async () => {
      const mockQuestions: CanvasQuizQuestion[] = [
        {
          id: 3,
          quiz_id: 1,
          position: 3,
          question_name: "Question 3",
          question_type: "multiple_choice_question",
          question_text: "What is 2+2?",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
        {
          id: 1,
          quiz_id: 1,
          position: 1,
          question_name: "Question 1",
          question_type: "multiple_choice_question",
          question_text: "What is your name?",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
        {
          id: 2,
          quiz_id: 1,
          position: 2,
          question_name: "Question 2",
          question_type: "essay_question",
          question_text: "Describe yourself",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
      ];

      const { paginatedRequest } = await import("./canvasServiceUtils");
      vi.mocked(paginatedRequest).mockResolvedValue(mockQuestions);

      const result = await canvasQuizService.getQuizQuestions(1, 1);

      expect(result).toHaveLength(3);
      expect(result[0].position).toBe(1);
      expect(result[1].position).toBe(2);
      expect(result[2].position).toBe(3);
      expect(result[0].question_text).toBe("What is your name?");
      expect(result[1].question_text).toBe("Describe yourself");
      expect(result[2].question_text).toBe("What is 2+2?");
    });

    it("should handle questions without position", async () => {
      const mockQuestions: CanvasQuizQuestion[] = [
        {
          id: 1,
          quiz_id: 1,
          question_name: "Question 1",
          question_type: "multiple_choice_question",
          question_text: "What is your name?",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
        {
          id: 2,
          quiz_id: 1,
          question_name: "Question 2",
          question_type: "essay_question",
          question_text: "Describe yourself",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
      ];

      const { paginatedRequest } = await import("./canvasServiceUtils");
      vi.mocked(paginatedRequest).mockResolvedValue(mockQuestions);

      const result = await canvasQuizService.getQuizQuestions(1, 1);

      expect(result).toHaveLength(2);
      // Should maintain original order when no position is specified
    });
  });

  describe("Question order verification (integration test concept)", () => {
    it("should detect correct question order", async () => {
      // This is a conceptual test showing what the verification should validate
      const _localQuiz: LocalQuiz = {
        name: "Test Quiz",
        description: "A test quiz",
        dueAt: "2023-12-01T23:59:00Z",
        shuffleAnswers: false,
        showCorrectAnswers: true,
        oneQuestionAtATime: false,
        allowedAttempts: 1,
        questions: [
          {
            text: "What is your name?",
            questionType: QuestionType.SHORT_ANSWER,
            points: 5,
            answers: [],
            matchDistractors: [],
          },
          {
            text: "Describe yourself",
            questionType: QuestionType.ESSAY,
            points: 10,
            answers: [],
            matchDistractors: [],
          },
          {
            text: "What is 2+2?",
            questionType: QuestionType.MULTIPLE_CHOICE,
            points: 5,
            answers: [
              { text: "3", correct: false },
              { text: "4", correct: true },
              { text: "5", correct: false },
            ],
            matchDistractors: [],
          },
        ],
      };

      const canvasQuestions: CanvasQuizQuestion[] = [
        {
          id: 1,
          quiz_id: 1,
          position: 1,
          question_name: "Question 1",
          question_type: "short_answer_question",
          question_text: "<p>What is your name?</p>",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
        {
          id: 2,
          quiz_id: 1,
          position: 2,
          question_name: "Question 2",
          question_type: "essay_question",
          question_text: "<p>Describe yourself</p>",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
        {
          id: 3,
          quiz_id: 1,
          position: 3,
          question_name: "Question 3",
          question_type: "multiple_choice_question",
          question_text: "<p>What is 2+2?</p>",
          correct_comments: "",
          incorrect_comments: "",
          neutral_comments: "",
        },
      ];

      // Mock the getQuizQuestions to return our test data
      const { paginatedRequest } = await import("./canvasServiceUtils");
      vi.mocked(paginatedRequest).mockResolvedValue(canvasQuestions);

      const result = await canvasQuizService.getQuizQuestions(1, 1);

      // Verify the questions are in the expected order
      expect(result).toHaveLength(3);
      expect(result[0].question_text).toContain("What is your name?");
      expect(result[1].question_text).toContain("Describe yourself");
      expect(result[2].question_text).toContain("What is 2+2?");

      // Verify positions are sequential
      expect(result[0].position).toBe(1);
      expect(result[1].position).toBe(2);
      expect(result[2].position).toBe(3);
    });
  });

  describe("getAnswersForCanvas", () => {
    it("includes matching distractors", () => {
      const answers = getAnswersForCanvas(
        {
          text: "Match the following terms",
          questionType: QuestionType.MATCHING,
          points: 2,
          answers: [
            {
              text: "statement",
              matchedText: "a single command to be executed",
              correct: true,
            },
          ],
          matchDistractors: ["reserved word"],
        },
        {} as never
      );

      expect(answers).toEqual([
        {
          answer_match_left: "statement",
          answer_match_right: "a single command to be executed",
          matching_answer_incorrect_matches: "reserved word",
        },
      ]);
    });
  });

  describe("create", () => {
    it("sends matching distractors on the question payload", async () => {
      const { rateLimitAwarePost } = await import("./canvasWebRequestUtils");

      vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([]);
      vi.mocked(rateLimitAwarePost).mockImplementation(async () => ({
        data: { id: 1 },
      }) as never);

      await canvasQuizService.create(
        42,
        {
          name: "Matching Quiz",
          description: "",
          dueAt: "2023-12-01T23:59:00Z",
          shuffleAnswers: false,
          showCorrectAnswers: true,
          oneQuestionAtATime: false,
          allowedAttempts: 1,
          questions: [
            {
              text: "Match the following terms",
              questionType: QuestionType.MATCHING,
              points: 2,
              answers: [
                {
                  text: "statement",
                  matchedText: "a single command to be executed",
                  correct: true,
                },
              ],
              matchDistractors: ["reserved word"],
            },
          ],
        } as LocalQuiz,
        {} as never
      );

      const questionRequest = vi
        .mocked(rateLimitAwarePost)
        .mock.calls.find(([url]) => url.endsWith("/questions"));

      const questionPayload = questionRequest?.[1] as
        | {
            question?: {
              matching_answer_incorrect_matches?: string;
            };
          }
        | undefined;

      expect(questionPayload?.question?.matching_answer_incorrect_matches).toBe(
        "reserved word"
      );
    });

    it("sends the time limit, and null for none so Canvas clears it", async () => {
      const { rateLimitAwarePost } = await import("./canvasWebRequestUtils");
      vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([]);
      vi.mocked(rateLimitAwarePost).mockClear();
      vi.mocked(rateLimitAwarePost).mockImplementation(async () => ({
        data: { id: 1 },
      }) as never);
      const quiz = {
        name: "Pre-lab",
        description: "",
        dueAt: "2023-12-01T23:59:00Z",
        shuffleAnswers: false,
        showCorrectAnswers: true,
        oneQuestionAtATime: false,
        allowedAttempts: 1,
        questions: [],
      } as LocalQuiz;
      const sentTimeLimits = () =>
        vi
          .mocked(rateLimitAwarePost)
          .mock.calls.filter(([url]) => url.endsWith("/quizzes"))
          .map(([, body]) => (body as { quiz: { time_limit: number | null } }).quiz.time_limit);

      await canvasQuizService.create(42, { ...quiz, timeLimit: 5 }, {} as never);
      await canvasQuizService.create(42, quiz, {} as never);
      expect(sentTimeLimits()).toEqual([5, null]);
      // the same for a date the file doesn't have: null clears it in Canvas
      const sent = vi.mocked(rateLimitAwarePost).mock.calls.filter(([url]) => url.endsWith("/quizzes"));
      const last = (sent[sent.length - 1][1] as { quiz: { lock_at: unknown; unlock_at: unknown } }).quiz;
      expect([last.lock_at, last.unlock_at]).toEqual([null, null]);
    });

    it("sends a multiple dropdowns question with one [blank] per prompt", async () => {
      const { rateLimitAwarePost } = await import("./canvasWebRequestUtils");

      vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([]);
      vi.mocked(rateLimitAwarePost).mockImplementation(async () => ({
        data: { id: 1 },
      }) as never);

      await canvasQuizService.create(
        42,
        {
          name: "Dropdowns Quiz",
          description: "",
          dueAt: "2023-12-01T23:59:00Z",
          shuffleAnswers: true,
          showCorrectAnswers: true,
          oneQuestionAtATime: false,
          allowedAttempts: 1,
          questions: [planningQuestion],
        } as LocalQuiz,
        {} as never
      );

      const questionRequest = vi
        .mocked(rateLimitAwarePost)
        .mock.calls.find(([url]) => url.endsWith("/questions"));
      const question = (
        questionRequest?.[1] as { question: Record<string, unknown> }
      ).question;

      expect(question.question_type).toBe("multiple_dropdowns_question");
      expect(question.question_text).toBe(
        "<p>Plan the nested function.\n\nName: [dropdown1]\n\nCombine: [dropdown2]</p>"
      );
      expect(question.answers).toEqual(
        getAnswersForCanvas(planningQuestion, {} as never)
      );
      expect(question).not.toHaveProperty("matching_answer_incorrect_matches");
    });
  });

  describe("multiple dropdowns", () => {
    it("is sent to canvas as a multiple_dropdowns_question", () => {
      expect(getQuestionTypeForCanvas(planningQuestion)).toBe(
        "multiple_dropdowns_question"
      );
    });

    it("gives each prompt its own dropdown of only its group's answers", () => {
      expect(getAnswersForCanvas(planningQuestion, {} as never)).toEqual([
        { blank_id: "dropdown1", answer_text: "min_cost_from", answer_weight: 100 },
        { blank_id: "dropdown1", answer_text: "paint_next", answer_weight: 0 },
        { blank_id: "dropdown1", answer_text: "total_so_far", answer_weight: 0 },
        { blank_id: "dropdown2", answer_text: "minimum", answer_weight: 100 },
        { blank_id: "dropdown2", answer_text: "sum", answer_weight: 0 },
        { blank_id: "dropdown2", answer_text: "maximum", answer_weight: 0 },
      ]);
    });

    // Canvas shuffles dropdown options itself when the quiz has shuffle answers on
    // (only true/false, matching, and fill-in-multiple-blanks are exempt), so the
    // file order is kept for when shuffling is off and the order is deliberate.
    it("lists each dropdown's options in the order they were written", () => {
      const answers = dropdownAnswersForCanvas(
        dropdowns([
          [
            ["Combine", "zzz correct"],
            ["", "aaa distractor"],
            ["", "mmm distractor"],
          ],
        ])
      );

      expect(answers.map((a) => a.answer_text)).toEqual([
        "zzz correct",
        "aaa distractor",
        "mmm distractor",
      ]);
    });

    it("lets prompts in one group share options, and lists a shared answer once", () => {
      const answers = getAnswersForCanvas(
        dropdowns([
          [
            ["Counting paths", "sum"],
            ["Counting decodings", "sum"],
            ["Fewest coins", "minimum"],
            ["", "product"],
          ],
        ]),
        {} as never
      );

      expect(answers).toEqual([
        { blank_id: "dropdown1", answer_text: "sum", answer_weight: 100 },
        { blank_id: "dropdown1", answer_text: "minimum", answer_weight: 0 },
        { blank_id: "dropdown1", answer_text: "product", answer_weight: 0 },
        { blank_id: "dropdown2", answer_text: "sum", answer_weight: 100 },
        { blank_id: "dropdown2", answer_text: "minimum", answer_weight: 0 },
        { blank_id: "dropdown2", answer_text: "product", answer_weight: 0 },
        { blank_id: "dropdown3", answer_text: "sum", answer_weight: 0 },
        { blank_id: "dropdown3", answer_text: "minimum", answer_weight: 100 },
        { blank_id: "dropdown3", answer_text: "product", answer_weight: 0 },
      ]);
    });

    it("never offers another group's answers", () => {
      const nameOptions = dropdownAnswersForCanvas(planningQuestion)
        .filter((a) => a.blank_id === "dropdown1")
        .map((a) => a.answer_text);

      expect(nameOptions).not.toContain("minimum");
      expect(nameOptions).not.toContain("sum");
    });

    it("numbers the dropdowns in prompt order across groups", () => {
      expect(
        getQuestionTextForCanvas(
          dropdowns([
            [
              ["First", "a"],
              ["Second", "b"],
            ],
            [["Third", "c"]],
          ])
        )
      ).toBe(
        "Question\n\nFirst: [dropdown1]\n\nSecond: [dropdown2]\n\nThird: [dropdown3]"
      );
    });

    it("does not add a colon after a prompt that already ends in punctuation", () => {
      expect(
        getQuestionTextForCanvas(
          dropdowns([[["Name:", "a"]], [["What does it return?", "b"]]])
        )
      ).toBe("Question\n\nName: [dropdown1]\n\nWhat does it return? [dropdown2]");
    });

    it("leaves the text of other question types alone", () => {
      expect(
        getQuestionTextForCanvas({
          text: "Match these",
          questionType: QuestionType.MATCHING,
          points: 1,
          answers: [{ text: "a", matchedText: "b", correct: true }],
          matchDistractors: [],
        })
      ).toBe("Match these");
    });
  });

  describe("update", () => {
    const quiz = {
      name: "Quiz",
      description: "",
      shuffleAnswers: false,
      showCorrectAnswers: false,
      oneQuestionAtATime: false,
      allowedAttempts: 1,
      questions: [
        { text: "first", questionType: QuestionType.ESSAY, points: 1, answers: [] },
        { text: "second", questionType: QuestionType.ESSAY, points: 1, answers: [] },
      ],
    } as unknown as LocalQuiz;
    const url = "https://test.instructure.com/api/v1/courses/42/quizzes/7";

    const updateWithCanvasPublished = async (
      published: boolean,
      planQuestions?: () => QuestionPlanRow[],
    ) => {
      const { axiosClient } = await import("@/services/axiosUtils");
      const { rateLimitAwarePost, rateLimitAwareDelete } = await import(
        "./canvasWebRequestUtils"
      );
      vi.mocked(axiosClient.put).mockResolvedValue({ data: { published } });
      vi.mocked(rateLimitAwarePost).mockResolvedValue({ data: { id: 9 } } as never);
      vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([
        { id: 101 },
        { id: 102 },
        { id: 103 },
      ] as CanvasQuizQuestion[]);
      const steps: string[] = [];

      const summary = await canvasQuizService.update(42, 7, quiz, {} as never, {
        onStep: (step) => steps.push(step),
        planQuestions,
      });
      return { summary, steps, axiosClient, rateLimitAwarePost, rateLimitAwareDelete };
    };
    const allSame = () => [0, 1].map((i) => ({ local: i, canvas: i, same: true, moved: false }));
    // the first question edited, Canvas's second deleted, the file's second new
    const oneOfEach = () => [
      { local: 0, canvas: 0, same: false, moved: false },
      { canvas: 1, same: false, moved: false },
      { local: 1, same: false, moved: false },
      { canvas: 2, same: false, moved: false },
    ];

    // Canvas recomputes an unpublished quiz's points and question count only when the quiz is saved (Quiz#set_defaults)
    const lastRequest = async () => {
      const { axiosClient } = await import("@/services/axiosUtils");
      const web = await import("./canvasWebRequestUtils");
      const calls = [
        ...[axiosClient.get, axiosClient.post, axiosClient.put, axiosClient.delete, web.rateLimitAwarePost, web.rateLimitAwareDelete].flatMap((m) =>
          vi.mocked(m).mock.invocationCallOrder.map((order, i) => ({ order, method: m === axiosClient.put ? "put" : "other", url: vi.mocked(m).mock.calls[i][0] })),
        ),
      ];
      return calls.sort((a, b) => b.order - a.order)[0];
    };
    it("saves the quiz again once its questions changed, so Canvas recounts its points and questions", async () => {
      await updateWithCanvasPublished(false, oneOfEach);
      expect(await lastRequest()).toMatchObject({ method: "put", url });
    });
    it("leaves the quiz alone when no question changed (no request spent)", async () => {
      const { axiosClient } = await updateWithCanvasPublished(false, allSame);
      expect(vi.mocked(axiosClient.put)).toHaveBeenCalledTimes(1);
    });
    it("one question sent alone: the quiz saved again after it, so Canvas recounts", async () => {
      const { rateLimitAwarePost } = await import("./canvasWebRequestUtils");
      vi.mocked(rateLimitAwarePost).mockResolvedValue({ data: { id: 9 } } as never);
      vi.mocked(axiosClient.put).mockResolvedValue({ data: {} });
      await canvasQuizService.sendQuestion(42, 7, quiz, {} as never, { add: 1, order: [0, "new"] }, [{ id: 101 }] as CanvasQuizQuestion[]);
      expect(await lastRequest()).toMatchObject({ method: "put", url });
    });

    // Each request answers after the time Canvas took for it on a ten-question quiz (medians of five live
    // rounds), on a faked clock: the wait for one edited question, the same on any machine however busy.
    const waitForOneEditedQuestion = async (published: boolean) => {
      vi.useFakeTimers();
      try {
        const after = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));
        const web = await import("./canvasWebRequestUtils");
        vi.mocked(axiosClient.put).mockImplementation(() => after(415, { data: { published } }));
        vi.mocked(web.rateLimitAwareDelete).mockImplementation(() => after(247, {}) as never);
        vi.mocked(web.rateLimitAwarePost).mockImplementation(((u: string) => after(u.endsWith("/reorder") ? 186 : 640, { data: { id: 9 } })) as never);
        vi.spyOn(canvasQuizService, "getQuizQuestions").mockImplementation(() => after(1766, [{ id: 101 }, { id: 102 }] as CanvasQuizQuestion[]));
        const started = Date.now();
        const updating = canvasQuizService
          .update(42, 7, quiz, {} as never, { planQuestions: () => [{ local: 0, canvas: 0, same: false, moved: false }, { local: 1, canvas: 1, same: true, moved: false }] })
          .then(() => Date.now() - started);
        await vi.runAllTimersAsync();
        return await updating;
      } finally {
        vi.useRealTimers();
        // or the tests after this one would wait on these
        const web = await import("./canvasWebRequestUtils");
        [axiosClient.put, web.rateLimitAwareDelete, web.rateLimitAwarePost].forEach((m) => vi.mocked(m).mockReset());
      }
    };
    it("one edited question on a published quiz waits on Canvas for 2.8 s: the questions read while the settings are sent, and no recount (Save it now does that)", async () => {
      expect(await waitForOneEditedQuestion(true)).toBe(1766 + 247 + 640 + 186);
    });
    it("on an unpublished quiz, the recount is still waited for", async () => {
      expect(await waitForOneEditedQuestion(false)).toBe(1766 + 247 + 640 + 186 + 415);
    });

    it("without a plan, replaces the Canvas questions with the file's questions", async () => {
      const { rateLimitAwarePost, rateLimitAwareDelete } =
        await updateWithCanvasPublished(false);

      expect(vi.mocked(rateLimitAwareDelete).mock.calls.map(([url]) => url)).toEqual([
        `${url}/questions/101`,
        `${url}/questions/102`,
        `${url}/questions/103`,
      ]);
      const created = vi
        .mocked(rateLimitAwarePost)
        .mock.calls.filter(([url]) => url.endsWith("/questions"));
      expect(created).toHaveLength(2);
    });

    it("replaces a changed question, adds new ones and deletes removed ones, then orders them", async () => {
      const { axiosClient, rateLimitAwarePost, rateLimitAwareDelete, summary } =
        await updateWithCanvasPublished(false, oneOfEach);

      // the quiz's settings, then the quiz saved again to recount; a changed question is replaced, not edited
      expect(vi.mocked(axiosClient.put).mock.calls.map(([url]) => url)).toEqual([url, url]);
      expect(vi.mocked(rateLimitAwareDelete).mock.calls.map(([url]) => url)).toEqual([
        `${url}/questions/101`,
        `${url}/questions/102`,
        `${url}/questions/103`,
      ]);
      const posts = vi.mocked(rateLimitAwarePost).mock.calls;
      expect(posts.filter(([u]) => u.endsWith("/questions"))).toHaveLength(2);
      expect(summary).toMatchObject({ plan: oneOfEach(), needsSaveInCanvas: false });
    });

    it("keeps a question that is exactly the same, with its id, and orders the new ones around it", async () => {
      const { rateLimitAwarePost, rateLimitAwareDelete } = await updateWithCanvasPublished(
        false,
        () => [
          { local: 0, canvas: 0, same: true, moved: false },
          { canvas: 1, same: false, moved: false },
          { canvas: 2, same: false, moved: false },
          { local: 1, same: false, moved: false },
        ],
      );

      expect(vi.mocked(rateLimitAwareDelete).mock.calls.map(([url]) => url)).toEqual([
        `${url}/questions/102`,
        `${url}/questions/103`,
      ]);
      expect(
        vi.mocked(rateLimitAwarePost).mock.calls.find(([u]) => u.endsWith("/reorder"))?.[1],
      ).toEqual({
        order: [
          { type: "question", id: "101" },
          { type: "question", id: "9" },
        ],
      });
    });

    it("only reorders questions that moved", async () => {
      const { axiosClient, rateLimitAwarePost, rateLimitAwareDelete } =
        await updateWithCanvasPublished(false, () => [
          { local: 0, canvas: 1, same: true, moved: true },
          { local: 1, canvas: 0, same: true, moved: false },
        ]);

      expect(axiosClient.put).toHaveBeenCalledTimes(1);
      expect(rateLimitAwareDelete).not.toHaveBeenCalled();
      expect(vi.mocked(rateLimitAwarePost).mock.calls.map(([u]) => u)).toEqual([
        `${url}/reorder`,
      ]);
    });

    // Canvas only rebuilds what students see when a quiz's published state
    // changes or its web form is saved; no API call does it (re-sending
    // published: true is a no-op), so the caller must ask for "Save it now".
    it("reports that a published quiz needs Save it now in Canvas", async () => {
      const { summary } = await updateWithCanvasPublished(true, oneOfEach);

      expect(summary.needsSaveInCanvas).toBe(true);
    });

    it("leaves the questions alone when they already match the file", async () => {
      const { summary, steps, rateLimitAwarePost, rateLimitAwareDelete } =
        await updateWithCanvasPublished(true, allSame);

      expect(rateLimitAwareDelete).not.toHaveBeenCalled();
      expect(rateLimitAwarePost).not.toHaveBeenCalled();
      // so a published quiz doesn't need Save it now after a settings change
      expect(summary.needsSaveInCanvas).toBe(false);
      expect(steps).toEqual([
        "Updating quiz settings",
        "Questions already match the file",
      ]);
    });

    it("needs nothing more for an unpublished quiz", async () => {
      const { summary } = await updateWithCanvasPublished(false, oneOfEach);

      expect(summary.needsSaveInCanvas).toBe(false);
    });

    it("reports each step as it goes", async () => {
      const { steps } = await updateWithCanvasPublished(true, oneOfEach);

      expect(steps).toEqual([
        "Updating quiz settings",
        "Updating the questions that differ",
      ]);
    });
  });

  describe("getVersionsTaken", () => {
    it("groups real attempts by quiz version, newest first, with one attempt to read", async () => {
      const { paginatedRequest } = await import("./canvasServiceUtils");
      vi.mocked(paginatedRequest).mockResolvedValue([
        {
          quiz_submissions: [
            { id: 1, quiz_version: 2, workflow_state: "complete" },
            { id: 2, quiz_version: 3, workflow_state: "untaken" },
            { id: 3, quiz_version: 2, workflow_state: "complete" },
            { id: 4, quiz_version: 4, workflow_state: "settings_only" },
          ],
        },
      ]);

      expect(await canvasQuizService.getVersionsTaken(42, 7)).toEqual([
        { version: 3, attempts: 1, attemptId: 2 },
        { version: 2, attempts: 2, attemptId: 1 },
      ]);
    });
  });

  describe("getAttemptQuestions", () => {
    it("returns the attempt's questions in quiz order", async () => {
      const { axiosClient } = await import("@/services/axiosUtils");
      vi.mocked(axiosClient.get).mockResolvedValue({
        data: {
          quiz_submission_questions: [
            { id: 11, position: 2 },
            { id: 10, position: 1 },
          ],
        },
      });

      const questions = await canvasQuizService.getAttemptQuestions(5);
      expect(vi.mocked(axiosClient.get).mock.calls[0][0]).toBe(
        "https://test.instructure.com/api/v1/quiz_submissions/5/questions",
      );
      expect(questions.map((q) => q.id)).toEqual([10, 11]);
    });
  });

});

const dropdownAnswersForCanvas = (question: LocalQuizQuestion) =>
  getAnswersForCanvas(question, {} as never) as {
    blank_id: string;
    answer_text: string;
    answer_weight: number;
  }[];

// groups of [prompt, answer] pairs; an empty prompt marks a distractor
const dropdowns = (groups: [string, string][][]): LocalQuizQuestion => ({
  text: "Question",
  questionType: QuestionType.MULTIPLE_DROPDOWNS,
  points: 1,
  matchDistractors: [],
  answers: groups.flatMap((group, dropdownGroup) =>
    group.map(([text, matchedText]) => ({
      correct: text !== "",
      text,
      matchedText,
      dropdownGroup,
    }))
  ),
});

const planningQuestion: LocalQuizQuestion = {
  text: "Plan the nested function.\n",
  questionType: QuestionType.MULTIPLE_DROPDOWNS,
  points: 2,
  matchDistractors: [],
  answers: [
    { correct: true, text: "Name", matchedText: "min_cost_from", dropdownGroup: 0 },
    { correct: false, text: "", matchedText: "paint_next", dropdownGroup: 0 },
    { correct: false, text: "", matchedText: "total_so_far", dropdownGroup: 0 },
    { correct: true, text: "Combine", matchedText: "minimum", dropdownGroup: 1 },
    { correct: false, text: "", matchedText: "sum", dropdownGroup: 1 },
    { correct: false, text: "", matchedText: "maximum", dropdownGroup: 1 },
  ],
};

describe("fill in multiple blanks", () => {
  const question: LocalQuizQuestion = {
    text: "Roses are [color1], violets are [color2]",
    questionType: QuestionType.FILL_IN_MULTIPLE_BLANKS,
    points: 2,
    matchDistractors: [],
    answers: [
      { correct: true, text: "red", blankId: "color1" },
      { correct: true, text: "crimson", blankId: "color1" },
      { correct: true, text: "blue", blankId: "color2" },
    ],
  };

  it("is sent to canvas as a fill_in_multiple_blanks_question", () => {
    expect(getQuestionTypeForCanvas(question)).toBe(
      "fill_in_multiple_blanks_question"
    );
  });

  it("keeps the placeholders in the question text for Canvas to find", () => {
    expect(getQuestionTextForCanvas(question)).toBe(question.text);
  });

  it("accepts every listed answer for its own blank", () => {
    expect(getAnswersForCanvas(question, {} as never)).toEqual([
      { blank_id: "color1", answer_text: "red", answer_weight: 100 },
      { blank_id: "color1", answer_text: "crimson", answer_weight: 100 },
      { blank_id: "color2", answer_text: "blue", answer_weight: 100 },
    ]);
  });
});

describe("question groups", () => {
  beforeEach(() => {
    // other tests spy on getQuizQuestions, which these need to run for real
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  const base = { quiz_id: 7, question_name: "", question_type: "essay_question", question_text: "", correct_comments: "", incorrect_comments: "", neutral_comments: "" };
  const group = (id: number, position: number) => ({ id, name: `G${id}`, pick_count: 1, question_points: 2, position });

  it("looks up each group and lists its questions where the group is in the quiz", async () => {
    const { paginatedRequest } = await import("./canvasServiceUtils");
    const { axiosClient } = await import("@/services/axiosUtils");
    vi.mocked(paginatedRequest).mockResolvedValue([
      { ...base, id: 1, position: 1 },
      { ...base, id: 3, position: 3 },
      { ...base, id: 21, position: 2, quiz_group_id: 50 },
      { ...base, id: 20, position: 1, quiz_group_id: 50 },
    ]);
    vi.mocked(axiosClient.get).mockResolvedValue({ data: group(50, 2) });

    const questions = await canvasQuizService.getQuizQuestions(42, 7);

    expect(vi.mocked(axiosClient.get).mock.calls.map(([url]) => url)).toEqual([
      "https://test.instructure.com/api/v1/courses/42/quizzes/7/groups/50",
    ]);
    expect(questions.map((q) => q.id)).toEqual([1, 20, 21, 3]);
    expect(questions[1].quiz_group).toEqual(group(50, 2));
  });

  // what Canvas really sends: positions all null, listed by hidden positions
  // that count a group's questions inside the group and the rest in the quiz
  it("puts the questions back in quiz order when Canvas leaves their positions out", async () => {
    const { paginatedRequest } = await import("./canvasServiceUtils");
    const { axiosClient } = await import("@/services/axiosUtils");
    const q = (id: number, quiz_group_id: number | null = null) => ({ ...base, id, position: null, quiz_group_id });
    vi.mocked(paginatedRequest).mockResolvedValue([
      q(254), q(255, 6), q(259, 7), q(256, 6), q(260, 7), q(257), q(258, 6), q(261),
    ] as never);
    vi.mocked(axiosClient.get).mockImplementation(async (url: string) => ({
      data: url.endsWith("/6") ? group(6, 2) : group(7, 4),
    }));

    const questions = await canvasQuizService.getQuizQuestions(42, 7);

    expect(questions.map((q) => q.id)).toEqual([254, 255, 256, 258, 257, 259, 260, 261]);
  });

  it("creates the groups first, puts their questions in them, and orders the group as one place in the quiz", async () => {
    const { rateLimitAwarePost } = await import("./canvasWebRequestUtils");
    vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([]);
    let nextId = 100;
    vi.mocked(rateLimitAwarePost).mockImplementation(async (url, body) => {
      if (url.endsWith("/groups"))
        return { data: { quiz_groups: [{ id: 50 }] } } as never;
      const question = (body as { question?: { quiz_group_id?: number } }).question;
      return { data: { id: nextId++, quiz_group_id: question?.quiz_group_id ?? null } } as never;
    });
    const essay = (text: string, extra = {}) => ({ text, questionType: QuestionType.ESSAY, points: 2, answers: [], matchDistractors: [], ...extra });
    const ports = { name: "Ports", pickCount: 1 };

    await canvasQuizService.create(
      42,
      {
        name: "Grouped",
        description: "",
        dueAt: "2023-12-01T23:59:00Z",
        shuffleAnswers: false,
        showCorrectAnswers: true,
        oneQuestionAtATime: false,
        allowedAttempts: 1,
        questions: [essay("before"), essay("a", { group: ports }), essay("b", { group: ports }), essay("after")],
      } as unknown as LocalQuiz,
      {} as never,
    );

    const calls = vi.mocked(rateLimitAwarePost).mock.calls;
    const groupCall = calls.find(([url]) => url.endsWith("/quizzes/100/groups"));
    expect(groupCall?.[1]).toEqual({
      quiz_groups: [{ name: "Ports", pick_count: 1, question_points: 2 }],
    });
    const questionGroups = calls
      .filter(([url]) => url.endsWith("/questions"))
      .map(([, body]) => (body as { question: { quiz_group_id?: number } }).question.quiz_group_id);
    expect(questionGroups).toEqual([undefined, 50, 50, undefined]);
    const reorder = calls.find(([url]) => url.endsWith("/quizzes/100/reorder"));
    expect(reorder?.[1]).toEqual({
      order: [
        { type: "question", id: "101" },
        { type: "group", id: "50" },
        { type: "question", id: "104" },
      ],
    });
    const groupReorder = calls.find(([url]) => url.endsWith("/groups/50/reorder"));
    expect(groupReorder?.[1]).toEqual({
      order: [
        { type: "question", id: "102" },
        { type: "question", id: "103" },
      ],
    });
  });

  it("removes the old groups along with the old questions on update", async () => {
    const { axiosClient } = await import("@/services/axiosUtils");
    const { rateLimitAwarePost, rateLimitAwareDelete } = await import("./canvasWebRequestUtils");
    vi.mocked(axiosClient.put).mockResolvedValue({ data: { published: false } });
    vi.mocked(rateLimitAwarePost).mockResolvedValue({ data: { id: 9 } } as never);
    vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([
      { id: 101, quiz_group_id: 50 },
      { id: 102, quiz_group_id: 50 },
      { id: 103 },
    ] as CanvasQuizQuestion[]);

    await canvasQuizService.update(42, 7, { questions: [] } as unknown as LocalQuiz, {} as never);

    expect(vi.mocked(rateLimitAwareDelete).mock.calls.map(([url]) => url)).toContain(
      "https://test.instructure.com/api/v1/courses/42/quizzes/7/groups/50",
    );
  });
});

describe("canvasQuizService.get", () => {
  it("reads one quiz the way getAll lists them, dates in local form", async () => {
    vi.mocked(axiosClient.get).mockResolvedValue({
      data: { id: 9, title: "Quiz 1", due_at: "2026-09-08T05:59:00Z" },
    });

    const quiz = await canvasQuizService.get(42, 9);

    expect(vi.mocked(axiosClient.get).mock.calls.at(-1)?.[0]).toBe(
      "https://test.instructure.com/api/v1/courses/42/quizzes/9"
    );
    expect(quiz.due_at).toBe(new Date("2026-09-08T05:59:00Z").toLocaleString());
  });
});
