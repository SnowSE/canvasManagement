import { CanvasQuiz } from "@/features/canvas/models/quizzes/canvasQuizModel";
import { canvasApi, paginatedRequest } from "./canvasServiceUtils";
import { axiosClient } from "@/services/axiosUtils";
import { getDateFromStringOrThrow } from "@/features/local/utils/timeUtils";
import { canvasAssignmentService } from "./canvasAssignmentService";
import {
  CanvasQuizGroup,
  CanvasQuizQuestion,
} from "@/features/canvas/models/quizzes/canvasQuizQuestionModel";
import { LocalQuiz } from "@/features/local/quizzes/models/localQuiz";
import {
  LocalQuizQuestion,
  QuestionType,
} from "@/features/local/quizzes/models/localQuizQuestion";
import { LocalCourseSettings } from "@/features/local/course/localCourseSettings";
import { markdownToHTMLSafe } from "@/services/htmlMarkdownUtils";
import { CanvasLinkTargets } from "@/services/urlUtils";
import type { QuestionPlanRow } from "@/app/course/[courseName]/calendar/day/quizQuestionSync";
import { escapeMatchingText } from "@/services/utils/questionHtmlUtils";
import {
  rateLimitAwareDelete,
  rateLimitAwarePost,
} from "./canvasWebRequestUtils";

// the prompts of a multiple dropdowns question, each with the blank_id Canvas
// uses to find its dropdown in the question text
const getDropdownPrompts = (question: LocalQuizQuestion) =>
  question.answers
    .filter((a) => a.text)
    .map((prompt, i) => ({ prompt, blankId: `dropdown${i + 1}` }));

// A multiple dropdowns question's text ends with one line per prompt, each
// followed by the [blank_id] marker Canvas replaces with that dropdown.
export const getQuestionTextForCanvas = (question: LocalQuizQuestion) => {
  if (question.questionType !== QuestionType.MULTIPLE_DROPDOWNS)
    return question.text;

  const promptLines = getDropdownPrompts(question).map(({ prompt, blankId }) => {
    const text = escapeMatchingText(prompt.text);
    const separator = /[:?]$/.test(text) ? " " : ": ";
    return `${text}${separator}[${blankId}]`;
  });
  return [question.text.trimEnd(), ...promptLines].join("\n\n");
};

export const getAnswersForCanvas = (
  question: LocalQuizQuestion,
  settings: LocalCourseSettings
) => {
  if (question.questionType === QuestionType.MULTIPLE_DROPDOWNS) {
    // each dropdown offers its group's answers once each, in file order;
    // Canvas shuffles them itself when the quiz shuffles answers
    return getDropdownPrompts(question).flatMap(({ prompt, blankId }) => {
      const options = [
        ...new Set(
          question.answers
            .filter((a) => a.dropdownGroup === prompt.dropdownGroup)
            .map((a) => a.matchedText ?? "")
        ),
      ];
      return options.map((option) => ({
        blank_id: blankId,
        answer_text: option,
        answer_weight: option === prompt.matchedText ? 100 : 0,
      }));
    });
  }

  // every listed answer is accepted for its blank; Canvas finds each blank by
  // the [blank_id] left in the question text
  if (question.questionType === QuestionType.FILL_IN_MULTIPLE_BLANKS)
    return question.answers.map((answer) => ({
      blank_id: answer.blankId,
      answer_text: answer.text,
      answer_weight: 100,
    }));

  if (question.questionType === QuestionType.MATCHING) {
    const distractors = question.matchDistractors.join("\n");
    return question.answers.map((a) => {
      const text =
        question.questionType === QuestionType.MATCHING
          ? escapeMatchingText(a.text)
          : a.text;
      return {
        answer_match_left: text,
        answer_match_right: a.matchedText,
        ...(distractors
          ? { matching_answer_incorrect_matches: distractors }
          : {}),
      };
    });
  }

  if (question.questionType === QuestionType.NUMERICAL) {
    // Canvas reads answer_exact, not the exact it sends back; a missing field
    // is quietly saved as 0
    return question.answers.map((answer) => {
      if (answer.numericalAnswerType === "range_answer")
        return {
          numerical_answer_type: answer.numericalAnswerType,
          answer_range_start: answer.numericAnswerRangeMin,
          answer_range_end: answer.numericAnswerRangeMax,
        };
      return {
        numerical_answer_type: answer.numericalAnswerType,
        answer_exact: answer.numericAnswer,
        answer_error_margin: answer.numericAnswerMargin ?? 0,
      };
    });
  }

  return question.answers.map((answer) => ({
    answer_html: markdownToHTMLSafe({ markdownString: answer.text, settings }),
    answer_weight: answer.correct ? 100 : 0,
    answer_text: answer.text,
  }));
};

export const getQuestionTypeForCanvas = (question: LocalQuizQuestion) => {
  return `${question.questionType.replace("=", "")}_question`;
};

const createQuestionOnly = async (
  canvasCourseId: number,
  canvasQuizId: number,
  question: LocalQuizQuestion,
  position: number,
  settings: LocalCourseSettings,
  quizGroupId?: number
) => {
  console.log("Creating individual question"); //, question);

  const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}/questions`;

  console.log(question);
  const body = {
    question: {
      question_text: markdownToHTMLSafe({
        markdownString: getQuestionTextForCanvas(question),
        settings,
      }),
      question_type: getQuestionTypeForCanvas(question),
      points_possible: question.points,
      position,
      ...(quizGroupId !== undefined && { quiz_group_id: quizGroupId }),
      ...(question.questionType === QuestionType.MATCHING &&
      question.matchDistractors.length > 0
        ? {
            matching_answer_incorrect_matches:
              question.matchDistractors.join("\n"),
          }
        : {}),
      answers: getAnswersForCanvas(question, settings),
      correct_comments: question.correctComments,
      incorrect_comments: question.incorrectComments,
      neutral_comments: question.neutralComments,
    },
  };

  const response = await rateLimitAwarePost<CanvasQuizQuestion>(url, body);
  const newQuestion = response.data;

  if (!newQuestion) throw new Error("Created question is null");

  return { question: newQuestion, position };
};

/**
 * Saves the quiz as it is, which is when Canvas recounts an unpublished
 * quiz's points and questions (Quiz#set_defaults in canvas-lms): adding or
 * removing a question doesn't. A published quiz recounts on Save it now.
 */
const recount = (url: string) => axiosClient.put(url, { quiz: { notify_of_update: false } });

const hackFixQuestionOrdering = async (
  canvasCourseId: number,
  canvasQuizId: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  questionAndPositions: Array<{ question: any; position: number }>
) => {
  console.log("Fixing question order");

  // a group takes one place in the quiz's order, where its first question is;
  // its questions are ordered inside it
  const order: { type: "question" | "group"; id: string }[] = [];
  const groupOrders = new Map<number, { type: "question"; id: string }[]>();
  for (const { question } of questionAndPositions) {
    const groupId: number | null | undefined = question.quiz_group_id;
    const item = { type: "question" as const, id: question.id.toString() };
    if (!groupId) {
      order.push(item);
      continue;
    }
    if (!groupOrders.has(groupId)) {
      groupOrders.set(groupId, []);
      order.push({ type: "group", id: groupId.toString() });
    }
    groupOrders.get(groupId)!.push(item);
  }

  const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
  await rateLimitAwarePost(`${url}/reorder`, { order });
  for (const [groupId, groupOrder] of groupOrders)
    await rateLimitAwarePost(`${url}/groups/${groupId}/reorder`, {
      order: groupOrder,
    });
};

/** Creates the quiz's question groups in Canvas, by group name. */
const createQuestionGroups = async (
  canvasCourseId: number,
  canvasQuizId: number,
  localQuiz: LocalQuiz
) => {
  const groups = new Map<string, number>();
  for (const question of localQuiz.questions) {
    if (!question.group || groups.has(question.group.name)) continue;
    const { data } = await rateLimitAwarePost<
      { quiz_groups?: CanvasQuizGroup[] } | CanvasQuizGroup
    >(`${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}/groups`, {
      quiz_groups: [
        {
          name: question.group.name,
          pick_count: question.group.pickCount,
          question_points: question.points,
        },
      ],
    });
    // Canvas answers with { quiz_groups: [group] }
    const created: CanvasQuizGroup | undefined =
      "quiz_groups" in data ? data.quiz_groups?.[0] : (data as CanvasQuizGroup);
    if (!created?.id)
      throw new Error(`Canvas did not create question group "${question.group.name}"`);
    groups.set(question.group.name, created.id);
  }
  return groups;
};

const verifyQuestionOrder = async (
  canvasCourseId: number,
  canvasQuizId: number,
  localQuiz: LocalQuiz
): Promise<boolean> => {
  console.log("Verifying question order in Canvas quiz");

  try {
    const canvasQuestions = await canvasQuizService.getQuizQuestions(
      canvasCourseId,
      canvasQuizId
    );

    // Check if the number of questions matches
    if (canvasQuestions.length !== localQuiz.questions.length) {
      console.error(
        `Question count mismatch: Canvas has ${canvasQuestions.length}, local quiz has ${localQuiz.questions.length}`
      );
      return false;
    }

    // Verify that questions are in the correct order by comparing text content
    // We'll use a simple approach: strip HTML tags and compare the core text content
    const stripHtml = (html: string): string => {
      return html.replace(/<[^>]*>/g, "").trim();
    };

    for (let i = 0; i < localQuiz.questions.length; i++) {
      const localQuestion = localQuiz.questions[i];
      const canvasQuestion = canvasQuestions[i];

      const localQuestionText = localQuestion.text.trim();
      const canvasQuestionText = stripHtml(canvasQuestion.question_text).trim();

      // Check if the question text content matches (allowing for HTML conversion differences)
      if (
        !canvasQuestionText.includes(localQuestionText) &&
        !localQuestionText.includes(canvasQuestionText)
      ) {
        console.error(
          `Question order mismatch at position ${i}:`,
          `Local: "${localQuestionText}"`,
          `Canvas: "${canvasQuestionText}"`
        );
        return false;
      }

      // Verify position is correct (a group's questions are numbered inside it)
      if (
        !localQuestion.group &&
        canvasQuestion.position != null &&
        canvasQuestion.position !== i + 1
      ) {
        console.error(
          `Question position mismatch at index ${i}: Canvas position is ${
            canvasQuestion.position
          }, expected ${i + 1}`
        );
        return false;
      }
    }

    console.log("Question order verification successful");
    return true;
  } catch (error) {
    console.error("Error during question order verification:", error);
    return false;
  }
};

const hackFixRedundantAssignments = async (canvasCourseId: number) => {
  console.log("hack fixing redundant quiz assignments that are auto-created");
  const assignments = await canvasAssignmentService.getAll(canvasCourseId);
  const assignmentsToDelete = assignments.filter(
    (assignment) =>
      !assignment.is_quiz_assignment &&
      assignment.submission_types.includes("online_quiz")
  );

  await Promise.all(
    assignmentsToDelete.map(
      async (assignment) =>
        await canvasAssignmentService.delete(
          canvasCourseId,
          assignment.id,
          assignment.name
        )
    )
  );

  console.log(`Deleted ${assignmentsToDelete.length} redundant assignments`);
};

const createQuizQuestions = async (
  canvasCourseId: number,
  canvasQuizId: number,
  localQuiz: LocalQuiz,
  settings: LocalCourseSettings
) => {
  console.log("Creating quiz questions"); //, localQuiz);

  const groupIds = await createQuestionGroups(
    canvasCourseId,
    canvasQuizId,
    localQuiz
  );
  const tasks = localQuiz.questions.map(
    async (question, index) =>
      await createQuestionOnly(
        canvasCourseId,
        canvasQuizId,
        question,
        index,
        settings,
        question.group ? groupIds.get(question.group.name) : undefined
      )
  );
  const questionAndPositions = await Promise.all(tasks);
  await hackFixQuestionOrdering(
    canvasCourseId,
    canvasQuizId,
    questionAndPositions
  );
  await hackFixRedundantAssignments(canvasCourseId);

  // Verify that the question order in Canvas matches the local quiz order
  const orderVerified = await verifyQuestionOrder(
    canvasCourseId,
    canvasQuizId,
    localQuiz
  );

  if (!orderVerified) {
    console.warn(
      "Question order verification failed! The quiz was created but the question order may not match the intended order."
    );
  }
};

/** The quiz-level fields (everything but questions) as the Canvas API wants them. */
export const quizSettingsForCanvas = (
  localQuiz: LocalQuiz,
  settings: LocalCourseSettings,
  canvasAssignmentGroupId?: number,
  canvasLinkTargets?: CanvasLinkTargets
) => ({
  title: localQuiz.name,
  description: markdownToHTMLSafe({
    markdownString: localQuiz.description,
    settings,
    canvasLinkTargets,
  }),
  shuffle_answers: localQuiz.shuffleAnswers,
  access_code: localQuiz.password,
  show_correct_answers: localQuiz.showCorrectAnswers,
  allowed_attempts: localQuiz.allowedAttempts,
  // null clears a limit in Canvas, so the file decides either way
  time_limit: localQuiz.timeLimit ?? null,
  one_question_at_a_time: localQuiz.oneQuestionAtATime,
  cant_go_back: false,
  // null clears a date in Canvas (like time_limit), so the file decides either way
  due_at: localQuiz.dueAt ? getDateFromStringOrThrow(localQuiz.dueAt, "publishing quiz").toISOString() : null,
  lock_at: localQuiz.lockAt ? getDateFromStringOrThrow(localQuiz.lockAt, "publishing quiz").toISOString() : null,
  unlock_at: localQuiz.unlockAt ? getDateFromStringOrThrow(localQuiz.unlockAt, "publishing quiz").toISOString() : null,
  assignment_group_id: canvasAssignmentGroupId,
});

/**
 * The questions with their groups, in quiz order. Canvas has no call that
 * lists a quiz's groups, so each is fetched by the id on its questions; a
 * question's position counts inside its group, and the group's in the quiz.
 */
export const withQuizGroups = async (
  canvasCourseId: number,
  canvasQuizId: number,
  questions: CanvasQuizQuestion[]
) => {
  const groupIds = [
    ...new Set(questions.map((q) => q.quiz_group_id).filter((id) => !!id)),
  ] as number[];
  const groups = new Map(
    await Promise.all(
      groupIds.map(
        async (id) =>
          [
            id,
            (
              await axiosClient.get<CanvasQuizGroup>(
                `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}/groups/${id}`
              )
            ).data,
          ] as const
      )
    )
  );
  const withGroups = questions.map((q) => {
    const group = q.quiz_group_id ? groups.get(q.quiz_group_id) : undefined;
    return group ? { ...q, quiz_group: group } : q;
  });
  if (groups.size === 0)
    return withGroups.sort((a, b) => (a.position || 0) - (b.position || 0));

  // Canvas answers with every question's position null, listed by the
  // position it keeps hidden: a group's questions numbered inside the group,
  // the rest numbered in the quiz along with the groups. So the questions
  // outside groups take the quiz's places the groups don't, in the order
  // listed, and each group's questions keep theirs.
  const loose = withGroups.filter((q) => !q.quiz_group);
  const groupPlaces = new Set([...groups.values()].map((g) => g.position));
  const looseCount = loose.length;
  const places = Array.from(
    { length: looseCount + groups.size },
    (_, i) => i + 1
  ).filter((place) => !groupPlaces.has(place));
  const placeOf = new Map(
    loose.map((q, i) => [q, q.position ?? places[i] ?? looseCount + i] as const)
  );
  const placeInQuiz = (q: CanvasQuizQuestion) =>
    q.quiz_group ? (q.quiz_group.position ?? 0) : placeOf.get(q)!;
  return withGroups
    .map((q, listed) => ({ q, listed }))
    .sort(
      (a, b) =>
        placeInQuiz(a.q) - placeInQuiz(b.q) ||
        (a.q.quiz_group ? (a.q.position ?? 0) : 0) -
          (b.q.quiz_group ? (b.q.position ?? 0) : 0) ||
        a.listed - b.listed
    )
    .map(({ q }) => q);
};

/** The plan that deletes every Canvas question and adds every file question. */
const replaceAll =
  (localQuiz: LocalQuiz) =>
  (canvasQuestions: CanvasQuizQuestion[]): QuestionPlanRow[] => [
    ...canvasQuestions.map((_, canvas) => ({ canvas, same: false, moved: false })),
    ...localQuiz.questions.map((_, local) => ({ local, same: false, moved: false })),
  ];

/** A quiz as the app lists them: dates in local form. */
const asListed = (quiz: CanvasQuiz): CanvasQuiz => ({
  ...quiz,
  due_at: quiz.due_at ? new Date(quiz.due_at).toLocaleString() : undefined,
  lock_at: quiz.lock_at ? new Date(quiz.lock_at).toLocaleString() : undefined,
  unlock_at: quiz.unlock_at ? new Date(quiz.unlock_at).toLocaleString() : undefined,
});

export const canvasQuizService = {
  async getAll(canvasCourseId: number): Promise<CanvasQuiz[]> {
    try {
      const url = `${canvasApi}/courses/${canvasCourseId}/quizzes`;
      const quizzes = await paginatedRequest<CanvasQuiz[]>({ url });
      return quizzes.map(asListed);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (error: any) {
      if (error?.response?.status === 403) {
        console.log(
          "Canvas API error: 403 Forbidden for quizzes. Returning empty array."
        );
        return [];
      }
      throw error;
    }
  },

  /** One quiz, as getAll lists it: for the cached list after the app changed it. */
  async get(canvasCourseId: number, canvasQuizId: number): Promise<CanvasQuiz> {
    const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
    const { data } = await axiosClient.get<CanvasQuiz>(url);
    return asListed(data);
  },

  async getQuizQuestions(
    canvasCourseId: number,
    canvasQuizId: number
  ): Promise<CanvasQuizQuestion[]> {
    try {
      const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}/questions`;
      const questions = await paginatedRequest<CanvasQuizQuestion[]>({ url });
      return withQuizGroups(canvasCourseId, canvasQuizId, questions);
    } catch (error) {
      console.error("Error fetching quiz questions from Canvas:", error);
      throw error;
    }
  },

  async create(
    canvasCourseId: number,
    localQuiz: LocalQuiz,
    settings: LocalCourseSettings,
    canvasAssignmentGroupId?: number,
    canvasLinkTargets?: CanvasLinkTargets
  ) {
    console.log("Creating quiz", localQuiz);

    const url = `${canvasApi}/courses/${canvasCourseId}/quizzes`;

    const body = {
      quiz: quizSettingsForCanvas(
        localQuiz,
        settings,
        canvasAssignmentGroupId,
        canvasLinkTargets
      ),
    };

    const { data: canvasQuiz } = await rateLimitAwarePost<CanvasQuiz>(
      url,
      body
    );
    await createQuizQuestions(
      canvasCourseId,
      canvasQuiz.id,
      localQuiz,
      settings
    );
    return canvasQuiz.id;
  },
  /**
   * Makes the Canvas quiz match the file: settings, then only the questions
   * that differ (a changed one replaced, new ones added, deleted ones removed,
   * then all put in order), so the rest keep their Canvas ids. A quiz with
   * question groups, in the file or in Canvas, has all its questions
   * replaced instead. Students who already submitted keep the questions they
   * answered; Canvas does not regrade them.
   *
   * On a published quiz, students keep getting the old questions until
   * someone clicks "Save it now" on the quiz page in Canvas. No API call can
   * do that: Canvas rebuilds what students see only when the published state
   * changes (unpublish + publish, which also sends students "assignment
   * created" notifications) or its web form is saved.
   */
  /** Only these fields of the quiz, as quizSettingsForCanvas has them: a row sent on its own (see sendToCanvas). */
  async sendFields(canvasCourseId: number, canvasQuizId: number, fields: Record<string, unknown>) {
    const { data } = await axiosClient.put<CanvasQuiz>(`${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`, { quiz: fields });
    return asListed(data);
  },

  async update(
    canvasCourseId: number,
    canvasQuizId: number,
    localQuiz: LocalQuiz,
    settings: LocalCourseSettings,
    {
      canvasAssignmentGroupId,
      canvasLinkTargets,
      onStep = () => {},
      planQuestions = replaceAll(localQuiz),
    }: {
      canvasAssignmentGroupId?: number;
      canvasLinkTargets?: CanvasLinkTargets;
      onStep?: (step: string) => void;
      /** What to do with each question; see planQuestionUpdates. By default, replace them all. */
      planQuestions?: (canvasQuestions: CanvasQuizQuestion[]) => QuestionPlanRow[];
    } = {}
  ) {
    const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;

    onStep("Updating quiz settings");
    const { data: canvasQuiz } = await axiosClient.put<CanvasQuiz>(url, {
      quiz: quizSettingsForCanvas(
        localQuiz,
        settings,
        canvasAssignmentGroupId,
        canvasLinkTargets
      ),
    });

    const oldQuestions = await canvasQuizService.getQuizQuestions(
      canvasCourseId,
      canvasQuizId
    );
    const plan = planQuestions(oldQuestions);
    if (plan.every((r) => r.same && !r.moved)) {
      // touching them anyway would leave a published quiz needing Save it now
      onStep("Questions already match the file");
      return { plan, needsSaveInCanvas: false, quiz: asListed(canvasQuiz) };
    }

    // groups would need creating, changing and deleting too, so a quiz with
    // them has all its questions replaced (and so does its plan)
    if (
      localQuiz.questions.some((q) => q.group) ||
      oldQuestions.some((q) => q.quiz_group_id)
    ) {
      onStep(`Removing ${oldQuestions.length} questions from Canvas`);
      await Promise.all(
        oldQuestions.map((q) => rateLimitAwareDelete(`${url}/questions/${q.id}`))
      );
      const oldGroupIds = [
        ...new Set(oldQuestions.map((q) => q.quiz_group_id).filter((id) => !!id)),
      ];
      await Promise.all(
        oldGroupIds.map((id) => rateLimitAwareDelete(`${url}/groups/${id}`))
      );
      onStep(`Adding ${localQuiz.questions.length} questions from the file`);
      await createQuizQuestions(canvasCourseId, canvasQuizId, localQuiz, settings);
    } else {
      onStep("Updating the questions that differ");
      // a changed question is replaced, not edited: only a question that is
      // exactly the same keeps its Canvas id (and its statistics, regrades)
      const kept = (r: QuestionPlanRow) => r.canvas !== undefined && r.same;
      await Promise.all(
        plan
          .filter((r) => r.canvas !== undefined && !kept(r))
          .map((r) =>
            rateLimitAwareDelete(`${url}/questions/${oldQuestions[r.canvas!].id}`)
          )
      );
      const inFileOrder = await Promise.all(
        plan
          .filter((r) => r.local !== undefined)
          .map(async (r) =>
            kept(r)
              ? oldQuestions[r.canvas!]
              : (
                  await createQuestionOnly(
                    canvasCourseId,
                    canvasQuizId,
                    localQuiz.questions[r.local!],
                    r.local!,
                    settings
                  )
                ).question
          )
      );
      await hackFixQuestionOrdering(
        canvasCourseId,
        canvasQuizId,
        inFileOrder.map((question, position) => ({ question, position }))
      );
      // a question moved changes no total
      if (plan.some((r) => !r.same)) await recount(url);
    }

    return { plan, needsSaveInCanvas: canvasQuiz.published === true, quiz: asListed(canvasQuiz) };
  },
  /**
   * Sends one question of the file, the rest of the quiz left as it is (see
   * sendingOneQuestion): the Canvas question it replaces or deletes goes,
   * the file's is added, and Canvas's questions are put in `order`.
   * `canvasQuestions` are Canvas's questions as that plan read them.
   */
  async sendQuestion(
    canvasCourseId: number,
    canvasQuizId: number,
    localQuiz: LocalQuiz,
    settings: LocalCourseSettings,
    { remove, add, order }: { remove?: number; add?: number; order: (number | "new")[] },
    canvasQuestions: CanvasQuizQuestion[],
  ) {
    const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
    if (remove !== undefined) await rateLimitAwareDelete(`${url}/questions/${canvasQuestions[remove].id}`);
    if (add === undefined) return recount(url);
    const { question } = await createQuestionOnly(canvasCourseId, canvasQuizId, localQuiz.questions[add], add, settings);
    await hackFixQuestionOrdering(
      canvasCourseId,
      canvasQuizId,
      order.map((i, position) => ({ question: i === "new" ? question : canvasQuestions[i], position })),
    );
    await recount(url);
  },
  /** Attempts students have started or finished (Canvas also lists "settings_only" rows for students with extra time). */
  async listAttempts(canvasCourseId: number, canvasQuizId: number) {
    const pages = await paginatedRequest<
      {
        quiz_submissions: {
          id: number;
          quiz_version: number;
          workflow_state: string;
        }[];
      }[]
    >({
      url: `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}/submissions`,
    });
    return pages
      .flatMap((page) => page.quiz_submissions)
      .filter((s) => s.workflow_state !== "settings_only");
  },
  /**
   * Each quiz version students took, newest first, with one attempt to read
   * its questions from (every attempt on a version gets the same questions,
   * in its own answer shuffle).
   */
  async getVersionsTaken(canvasCourseId: number, canvasQuizId: number) {
    const attempts = await canvasQuizService.listAttempts(
      canvasCourseId,
      canvasQuizId
    );
    const versions = new Map<
      number,
      { version: number; attempts: number; attemptId: number }
    >();
    for (const a of attempts) {
      const v = versions.get(a.quiz_version);
      if (v) v.attempts++;
      else
        versions.set(a.quiz_version, {
          version: a.quiz_version,
          attempts: 1,
          attemptId: a.id,
        });
    }
    return [...versions.values()].sort((x, y) => y.version - x.version);
  },
  /** The questions one attempt got, which can differ from Canvas's current ones until "Save it now". */
  async getAttemptQuestions(attemptId: number) {
    const { data } = await axiosClient.get<{
      quiz_submission_questions: CanvasQuizQuestion[];
    }>(`${canvasApi}/quiz_submissions/${attemptId}/questions`);
    return data.quiz_submission_questions.sort(
      (x, y) => (x.position ?? 0) - (y.position ?? 0)
    );
  },
  async publish(canvasCourseId: number, canvasQuizId: number) {
    console.log(`Publishing quiz ${canvasQuizId}`);
    const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
    await axiosClient.put(url, { quiz: { published: true } });
  },
  // only the title, so a rename doesn't also publish unsaved edits
  async rename(canvasCourseId: number, canvasQuizId: number, title: string) {
    console.log(`Renaming quiz in Canvas to: ${title}`);
    const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
    await axiosClient.put(url, { quiz: { title } });
  },
  async delete(canvasCourseId: number, canvasQuizId: number) {
    const url = `${canvasApi}/courses/${canvasCourseId}/quizzes/${canvasQuizId}`;
    await rateLimitAwareDelete(url);
  },
};
