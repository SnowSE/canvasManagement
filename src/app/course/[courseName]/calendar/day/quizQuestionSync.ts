import { withoutNoise } from "@/services/utils/htmlNoise";
import { CanvasQuizQuestion } from "@/features/canvas/models/quizzes/canvasQuizQuestionModel";
import {
  getAnswersForCanvas,
  getQuestionTextForCanvas,
  getQuestionTypeForCanvas,
} from "@/features/canvas/services/canvasQuizService";
import { LocalCourseSettings } from "@/features/local/course/localCourseSettings";
import { quizPointTotal } from "@/features/local/quizzes/models/quizPoints";
import {
  LocalQuizQuestion,
  QuestionType,
} from "@/features/local/quizzes/models/localQuizQuestion";
import { markdownToHTMLSafe } from "@/services/htmlMarkdownUtils";
import { removeHtmlDetails } from "@/services/utils/htmlIsCloseEnough";
import type { SyncField } from "./getAssignmentSyncStatus";

const UNSET = "—";

/** Visible text of some HTML: no tags, theme scripts or entities, single spaces. */
export const plainText = (html: string | null | undefined) =>
  // what Canvas adds without changing what it says goes first (a span sits inside a word as often as around one, so it adds no space)
  withoutNoise(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();

const excerpt = (text: string, length = 70) =>
  text.length > length ? text.slice(0, length - 1) + "…" : text;

const typeLabel = (canvasType: string) =>
  canvasType.replace(/_question$/, "").replaceAll("_", " ");

const correctMark = (correct: boolean) => (correct ? "✓ " : "");

/**
 * Each answer as one comparable line, built the same way for the file (from
 * what Update in Canvas would send) and for Canvas (from what it returns).
 */
const exactLine = (exact: number, margin: number) =>
  margin ? `= ${exact} +- ${margin}` : `= ${exact}`;

function localAnswerLines(
  question: LocalQuizQuestion,
  settings: LocalCourseSettings,
): string[] {
  const sent = getAnswersForCanvas(question, settings) as Record<
    string,
    unknown
  >[];
  switch (question.questionType) {
    case QuestionType.ESSAY:
    case QuestionType.FILE_UPLOAD:
      return [];
    case QuestionType.MATCHING:
      return [
        ...sent.map(
          (a) =>
            `${plainText(String(a.answer_match_left ?? ""))} → ${plainText(String(a.answer_match_right ?? ""))}`,
        ),
        ...question.matchDistractors.map((d) => `distractor: ${plainText(d)}`),
      ];
    case QuestionType.FILL_IN_MULTIPLE_BLANKS:
    case QuestionType.MULTIPLE_DROPDOWNS:
      return sent.map(
        (a) =>
          `[${a.blank_id}] ${correctMark(Number(a.answer_weight) > 0)}${plainText(String(a.answer_text ?? ""))}`,
      );
    // Canvas keeps only the text of a short answer, and markdown would read
    // an answer like "+" as a list or "a*b*c" as emphasis
    case QuestionType.SHORT_ANSWER_WITH_ANSWERS:
      return sent.map(
        (a) =>
          `${correctMark(Number(a.answer_weight) > 0)}${String(a.answer_text ?? "")}`,
      );
    case QuestionType.NUMERICAL:
      return sent.map((a) =>
        a.numerical_answer_type === "range_answer"
          ? `[${Number(a.answer_range_start)}, ${Number(a.answer_range_end)}]`
          : exactLine(Number(a.answer_exact), Number(a.answer_error_margin)),
      );
    default:
      return sent.map(
        (a) =>
          `${correctMark(Number(a.answer_weight) > 0)}${plainText(String(a.answer_html ?? a.answer_text ?? ""))}`,
      );
  }
}

function canvasAnswerLines(question: CanvasQuizQuestion): string[] {
  const answers = question.answers ?? [];
  switch (question.question_type) {
    case "essay_question":
    case "file_upload_question":
      return [];
    case "matching_question":
      return [
        ...answers.map(
          (a) => `${plainText(a.left ?? a.text)} → ${plainText(a.right)}`,
        ),
        ...(question.matching_answer_incorrect_matches ?? "")
          .split("\n")
          .map((d) => d.trim())
          .filter(Boolean)
          .map((d) => `distractor: ${plainText(d)}`),
      ];
    case "fill_in_multiple_blanks_question":
    case "multiple_dropdowns_question":
      return answers.map(
        (a) =>
          `[${a.blank_id}] ${correctMark(a.weight > 0)}${plainText(a.text)}`,
      );
    case "short_answer_question":
      return answers.map((a) => `${correctMark(a.weight > 0)}${a.text}`);
    case "numerical_question":
      return answers.map((a) =>
        a.numerical_answer_type === "range_answer"
          ? `[${Number(a.start)}, ${Number(a.end)}]`
          : exactLine(Number(a.exact), Number(a.margin)),
      );
    default:
      return answers.map(
        (a) => `${correctMark(a.weight > 0)}${plainText(a.html || a.text)}`,
      );
  }
}

/** `lines` lined up with `order`; lines not in it go last. */
const inOrderOf = (order: string[], lines: string[]) =>
  [...lines].sort(
    (a, b) => (order.indexOf(a) >>> 0) - (order.indexOf(b) >>> 0),
  );

interface Aspect {
  name: string;
  local: string;
  canvas: string;
  same: boolean;
}

const groupLabel = (group?: { name: string; pick: number }) =>
  group ? `${group.name}, pick ${group.pick}` : UNSET;

/**
 * A student's attempt has each [dropdownN] of a multiple dropdowns question
 * drawn as the menu they saw, named by a hash; put the file's blank names
 * back, in order, so the text compares with the file's. The menus' options
 * are compared as the answers.
 */
function withBlankNames(
  question: LocalQuizQuestion,
  localHtml: string,
  canvasHtml: string,
) {
  if (question.questionType !== QuestionType.MULTIPLE_DROPDOWNS) return canvasHtml;
  const blankIds = localHtml.match(/\[dropdown\d+\]/g) ?? [];
  let next = 0;
  return canvasHtml.replace(
    /<select class="question_input"[\s\S]*?<\/select>/g,
    (menu) => blankIds[next++] ?? menu,
  );
}

/** One side of a question, as the compare rows show it (`html` and `type` to compare by). */
type QuestionSide = { type: string; points: string; group: string; text: string; answers: string; feedback: string; html: string };

const feedbackLines = (correct?: string, incorrect?: string, neutral?: string) =>
  [correct && `+ ${plainText(correct)}`, incorrect && `- ${plainText(incorrect)}`, neutral && `... ${plainText(neutral)}`]
    .filter(Boolean)
    .join("\n") || UNSET;

function localSide(question: LocalQuizQuestion, settings: LocalCourseSettings): QuestionSide {
  const html = markdownToHTMLSafe({ markdownString: getQuestionTextForCanvas(question), settings });
  return {
    type: getQuestionTypeForCanvas(question),
    points: String(question.points),
    group: groupLabel(question.group && { name: question.group.name, pick: question.group.pickCount }),
    text: plainText(html),
    answers: localAnswerLines(question, settings).join("\n") || UNSET,
    feedback: feedbackLines(question.correctComments, question.incorrectComments, question.neutralComments),
    html,
  };
}

function canvasSide(question: CanvasQuizQuestion, html = question.question_text ?? "", answers = canvasAnswerLines(question)): QuestionSide {
  return {
    type: question.question_type,
    points: String(question.points_possible ?? UNSET),
    group: groupLabel(question.quiz_group && { name: question.quiz_group.name, pick: question.quiz_group.pick_count }),
    text: plainText(html),
    answers: answers.join("\n") || UNSET,
    feedback: feedbackLines(question.correct_comments, question.incorrect_comments, question.neutral_comments),
    html,
  };
}

/** The parts of a question, file against Canvas; a side without the question is all unset. */
function aspectsOf(local?: QuestionSide, canvas?: QuestionSide): Aspect[] {
  const aspect = (name: string, value: (side: QuestionSide) => string, same = (l: QuestionSide, c: QuestionSide) => value(l) === value(c)) => ({
    name,
    local: local ? value(local) : UNSET,
    canvas: canvas ? value(canvas) : UNSET,
    same: !!local && !!canvas && same(local, canvas),
  });
  return [
    aspect("type", (side) => typeLabel(side.type), (l, c) => l.type === c.type),
    aspect("points", (side) => side.points),
    aspect("group", (side) => side.group),
    aspect("text", (side) => side.text, (l, c) => removeHtmlDetails(l.html) === removeHtmlDetails(c.html)),
    aspect("answers", (side) => side.answers),
    aspect("feedback", (side) => side.feedback),
  ];
}

function compareQuestion(
  question: LocalQuizQuestion,
  canvasQuestion: CanvasQuizQuestion,
  settings: LocalCourseSettings,
  ignoreAnswerOrder: boolean,
): Aspect[] {
  const local = localSide(question, settings);
  const canvasAnswers = canvasAnswerLines(canvasQuestion);
  return aspectsOf(
    local,
    canvasSide(
      canvasQuestion,
      withBlankNames(question, local.html, canvasQuestion.question_text ?? ""),
      ignoreAnswerOrder ? inOrderOf(localAnswerLines(question, settings), canvasAnswers) : canvasAnswers,
    ),
  );
}

// ---------------------------------------------------------------------------
// Lining the file's questions up with Canvas's
//
// Comparing the nth question with the nth breaks as soon as one is deleted or
// inserted: every question after it is reported as changed. Instead the two
// lists are aligned the way a text diff aligns lines, matching questions by
// content (text first, answers second), so a question deleted from the file
// shows up as one "only in Canvas" row and the rest still line up.
// ---------------------------------------------------------------------------

/** How alike two questions must be to count as the same question edited. */
const SAME_QUESTION = 0.5;

// symbols count: "2 + 4" and "2 * 4" are different questions
const words = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];

/** Dice coefficient over word (and symbol) multisets: 1 for the same words, 0 for none shared. */
function wordSimilarity(a: string, b: string) {
  if (a === b) return 1;
  const aw = words(a);
  const bw = words(b);
  if (aw.length === 0 || bw.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const w of aw) counts.set(w, (counts.get(w) ?? 0) + 1);
  let shared = 0;
  for (const w of bw) {
    const n = counts.get(w) ?? 0;
    if (n > 0) {
      shared++;
      counts.set(w, n - 1);
    }
  }
  return (2 * shared) / (aw.length + bw.length);
}

interface QuestionSignature {
  text: string;
  answers: string;
}

function questionSimilarity(a: QuestionSignature, b: QuestionSignature) {
  // text decides; answers break ties between questions that share a prompt
  // ("Match the term to its definition.")
  return (
    0.75 * wordSimilarity(a.text, b.text) +
    0.25 * wordSimilarity(a.answers, b.answers)
  );
}

type AlignedRow =
  | { local: number; canvas: number; moved?: boolean }
  | { local: number; canvas?: undefined }
  | { local?: undefined; canvas: number };

/**
 * Pairs file and Canvas questions in order, maximizing how alike the pairs
 * are. Questions that match nothing are left unpaired, except that an
 * unpaired file question and an unpaired Canvas question at the same spot are
 * paired as one rewritten question. Finally a question that only moved (in
 * both lists, but in a different order) is paired back up and marked moved.
 */
export function alignQuestions(
  local: QuestionSignature[],
  canvas: QuestionSignature[],
): AlignedRow[] {
  const n = local.length;
  const m = canvas.length;
  const similarity = local.map((l) => canvas.map((c) => questionSimilarity(l, c)));
  // an identical pair outweighs any number of edited ones (or a look-alike
  // added to the file would shift each question onto the next as an "edit");
  // an edited pair outweighs rewritten-in-place ones, taken only when they
  // cost no match
  const identical = 2 * (n + m) + 1;
  const pairScore = (i: number, j: number) =>
    similarity[i][j] === 1 ? identical : similarity[i][j] >= SAME_QUESTION ? 1 + similarity[i][j] : 0.001;

  const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++)
      best[i][j] = Math.max(
        best[i - 1][j],
        best[i][j - 1],
        best[i - 1][j - 1] + pairScore(i - 1, j - 1),
      );

  const rows: AlignedRow[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (
      i > 0 &&
      j > 0 &&
      best[i][j] === best[i - 1][j - 1] + pairScore(i - 1, j - 1)
    ) {
      rows.push({ local: i - 1, canvas: j - 1 });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || best[i][j] === best[i][j - 1])) {
      rows.push({ canvas: j - 1 });
      j--;
    } else {
      rows.push({ local: i - 1 });
      i--;
    }
  }
  rows.reverse();

  // a question that moved is left unpaired on both sides; pair it back up
  const fileOnly = rows.filter((r) => r.canvas === undefined);
  const canvasOnly = rows.filter((r) => r.local === undefined);
  const moved = new Map<AlignedRow, number>();
  const taken = new Set<AlignedRow>();
  for (const f of fileOnly) {
    let match: AlignedRow | undefined;
    let matchSimilarity = SAME_QUESTION;
    for (const c of canvasOnly) {
      if (taken.has(c)) continue;
      const s = similarity[f.local!][c.canvas!];
      if (s >= matchSimilarity) {
        match = c;
        matchSimilarity = s;
      }
    }
    if (match) {
      moved.set(f, match.canvas!);
      taken.add(match);
    }
  }
  return rows
    .filter((r) => !taken.has(r))
    .map((r) =>
      moved.has(r) ? { local: r.local!, canvas: moved.get(r)!, moved: true } : r,
    );
}

/**
 * One row per question: type, points, text, answers and feedback against what
 * Canvas has. Rows follow the file's order, with a question that is only in
 * Canvas (deleted from the file) shown where it sits in Canvas.
 */
export function checkQuizQuestions(
  questions: LocalQuizQuestion[],
  canvasQuestions: CanvasQuizQuestion[],
  settings: LocalCourseSettings,
  /**
   * For a student's attempt, which stores its own shuffle of the answers and
   * only the questions it was picked from each group.
   */
  { ignoreAnswerOrder = false, isAttempt = false } = {},
): SyncField[] {
  return compareQuestions(questions, canvasQuestions, settings, {
    ignoreAnswerOrder,
    isAttempt,
  }).map(({ field }) => field);
}

/**
 * What Update in Canvas has to do, in file order: a row with both sides pairs
 * a file question with its Canvas question (kept when `same`, else
 * replaced), `local` alone is a question to add, `canvas` alone one to
 * delete. `same` ignores position, which a reorder fixes without touching
 * the question.
 */
export type QuestionPlanRow = {
  local?: number;
  canvas?: number;
  same: boolean;
  moved: boolean;
};

export function planQuestionUpdates(
  questions: LocalQuizQuestion[],
  canvasQuestions: CanvasQuizQuestion[],
  settings: LocalCourseSettings,
): QuestionPlanRow[] {
  // a quiz with question groups has all its questions replaced
  if (questions.some((q) => q.group) || canvasQuestions.some((q) => q.quiz_group_id))
    return [
      ...canvasQuestions.map((_, canvas) => ({ canvas, same: false, moved: false })),
      ...questions.map((_, local) => ({ local, same: false, moved: false })),
    ];
  return compareQuestions(questions, canvasQuestions, settings).map(
    ({ row, sameIgnoringPosition }) => ({
      local: row.local,
      canvas: row.canvas,
      same: sameIgnoringPosition,
      moved: "moved" in row && row.moved === true,
    }),
  );
}

/** What a plan does, in words: "question 3 replaced, question 7 added; 18 left alone". */
export function describeQuestionPlan(plan: QuestionPlanRow[]) {
  const paired = plan.filter((r) => r.local !== undefined && r.canvas !== undefined);
  const added = plan.filter((r) => r.canvas === undefined).length;
  if (paired.length === 0 && added > 0 && added < plan.length)
    return `all ${added} questions replaced`;
  const named = (rows: QuestionPlanRow[], what: string, canvas = false) => {
    const numbers = rows.map((r) => (canvas ? r.canvas! : r.local!) + 1);
    if (numbers.length === 0) return "";
    const list =
      numbers.length === 1
        ? `${numbers[0]}`
        : `${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;
    const noun = numbers.length === 1 ? "question" : "questions";
    return `${canvas ? `Canvas ${noun}` : noun} ${list} ${what}`;
  };
  const changes = [
    named(paired.filter((r) => !r.same), "replaced"),
    named(plan.filter((r) => r.canvas === undefined), "added"),
    named(plan.filter((r) => r.local === undefined), "removed", true),
    named(paired.filter((r) => r.same && r.moved), "moved"),
  ].filter(Boolean);
  if (changes.length === 0) return "";
  const untouched = paired.filter((r) => r.same && !r.moved).length;
  return `${changes.join(", ")}; ${untouched} left alone`;
}

function compareQuestions(
  questions: LocalQuizQuestion[],
  canvasQuestions: CanvasQuizQuestion[],
  settings: LocalCourseSettings,
  { ignoreAnswerOrder = false, isAttempt = false } = {},
): { row: AlignedRow; field: SyncField; sameIgnoringPosition: boolean }[] {
  const localHtml = questions.map((question) =>
    markdownToHTMLSafe({
      markdownString: getQuestionTextForCanvas(question),
      settings,
    }),
  );
  const rows = alignQuestions(
    // type and points count with the answers: of two questions that read alike, the one with Canvas's points is Canvas's
    questions.map((question, i) => ({
      text: plainText(localHtml[i]),
      answers: [getQuestionTypeForCanvas(question), `points ${question.points}`, ...localAnswerLines(question, settings)].join("\n"),
    })),
    canvasQuestions.map((question) => ({
      text: plainText(question.question_text),
      answers: [question.question_type, `points ${question.points_possible}`, ...canvasAnswerLines(question)].join("\n"),
    })),
  );

  return rows.map((row) => {
    const { field, sameIgnoringPosition = field.same } = compareRow(row);
    return { row, field, sameIgnoringPosition };
  });

  function compareRow(row: AlignedRow): {
    field: SyncField;
    sameIgnoringPosition?: boolean;
  } {
    const base = {
      key: `question:${row.local ?? "-"}:${row.canvas ?? "-"}`,
      section: "questions" as const,
    };

    if (row.canvas === undefined) {
      const number = row.local + 1;
      const notPicked = isAttempt && questions[row.local].group;
      if (notPicked)
        return {
          field: {
            ...base,
            label: `Question ${number}`,
            local: excerpt(plainText(localHtml[row.local])),
            canvas: `not picked from ${questions[row.local].group!.name}`,
            same: true,
            message: "",
          },
        };
      return {
        field: {
          ...base,
          label: `Question ${number} · ${typeLabel(getQuestionTypeForCanvas(questions[row.local]))}`,
          local: wholeQuestion(aspectsOf(localSide(questions[row.local], settings)), "local"),
          canvas: UNSET,
          same: false,
          message: `question ${number} not in canvas`,
        },
      };
    }
    if (row.local === undefined) {
      const number = row.canvas + 1;
      return {
        field: {
          ...base,
          label: `Canvas question ${number} · ${typeLabel(canvasQuestions[row.canvas].question_type)}`,
          local: UNSET,
          canvas: wholeQuestion(aspectsOf(undefined, canvasSide(canvasQuestions[row.canvas])), "canvas"),
          same: false,
          message: `canvas question ${number} is not in the file`,
        },
      };
    }

    const question = questions[row.local];
    const number = row.local + 1;
    const aspects = compareQuestion(
      question,
      canvasQuestions[row.canvas],
      settings,
      ignoreAnswerOrder,
    );
    // an attempt's questions don't say which group they came from
    if (isAttempt) {
      const group = aspects.find((a) => a.name === "group")!;
      group.canvas = group.local;
      group.same = true;
    }
    if ("moved" in row && row.moved)
      aspects.unshift({
        name: "position",
        local: String(number),
        canvas: String(row.canvas + 1),
        same: false,
      });
    const different = aspects.filter((a) => !a.same);
    const label = `Question ${number} · ${typeLabel(getQuestionTypeForCanvas(question))}`;
    const field: SyncField = {
      ...base,
      label,
      local: wholeQuestion(aspects, "local"),
      canvas: wholeQuestion(aspects, "canvas"),
      same: different.length === 0,
      message:
        different.length === 0
          ? ""
          : `question ${number} ${different.map((a) => a.name).join(", ")} different`,
    };
    // a question that differs may be a replacement or a second question: each side can also go as a new one
    if (!field.same)
      field.asNew = {
        send: { ...field, key: `question:${row.local}:-`, label: `Question ${number}, as a new question` },
        pull: { ...field, key: `question:-:${row.canvas}`, label: `Canvas question ${row.canvas + 1}, as a new question` },
      };
    return {
      field,
      sameIgnoringPosition: different.every((a) => a.name === "position"),
    };
  }
}

/**
 * The whole question, one side of it: type and points, text, answers and
 * feedback. The compare page marks the words that differ (see diffSides);
 * "≠ " goes before the lines of a part that differs without reading
 * differently (its formatting or markup does), where no word would be marked.
 */
function wholeQuestion(aspects: Aspect[], side: "local" | "canvas") {
  const part = (name: string) => aspects.find((a) => a.name === name)!;
  const lines = (aspect: Aspect, value = aspect[side]) =>
    value === UNSET
      ? []
      : value.split("\n").map((line) => (aspect.same || aspect.local !== aspect.canvas ? line : `≠ ${line}`));
  const type = part("type");
  const points = part("points");
  const header = `type: ${type[side]} · points: ${points[side]}`;
  const position = aspects.find((a) => a.name === "position");
  const group = part("group");
  const showGroup = group.local !== UNSET || group.canvas !== UNSET;
  return [
    ...(position ? [`position: ${position[side]}`] : []),
    header,
    ...(showGroup ? [`group: ${group[side]}`] : []),
    ...lines(part("text")),
    ...lines(part("answers")),
    ...lines(part("feedback")),
  ].join("\n");
}

/**
 * Why updating would be wrong for students who already started, or
 * undefined: their scores are out of the total they were given, so changing
 * it needs a regrade, which the API can't do.
 */
export function pointTotalChangeError(
  questions: LocalQuizQuestion[],
  studentsGot: CanvasQuizQuestion[],
): string | undefined {
  const fileTotal = quizPointTotal(questions);
  const studentsTotal = studentsGot.reduce(
    (sum, q) => sum + (q.points_possible ?? 0),
    0,
  );
  if (fileTotal === studentsTotal) return undefined;
  return `Students who started were scored out of ${studentsTotal} points, and the file's questions total ${fileTotal}. Changing the total needs a regrade in Canvas, so the quiz was not updated.`;
}

/** The questions a compare row pairs, by their place in the file (`local`) and in Canvas (`canvas`); none for a row that is no question's. */
export function questionRow(field: SyncField): { local?: number; canvas?: number } | undefined {
  const match = /^question:(-|\d+):(-|\d+)$/.exec(field.key);
  if (!match) return undefined;
  const index = (s: string) => (s === "-" ? undefined : Number(s));
  return { ...(index(match[1]) !== undefined && { local: index(match[1]) }), ...(index(match[2]) !== undefined && { canvas: index(match[2]) }) };
}

/** What an arrow on a question row does, toward `to`: create an additional question, replace one's contents, or delete one. */
export function questionMoveTitle({ local, canvas }: { local?: number; canvas?: number }, to: "canvas" | "file") {
  const [there, here] = to === "canvas" ? [canvas, local] : [local, canvas];
  const [thereName, hereName] = to === "canvas" ? ["Canvas", "file"] : ["file", "Canvas"];
  if (there === undefined) return `Create an additional question in ${to === "canvas" ? "Canvas" : "the file"} from ${hereName} question ${here! + 1}`;
  if (here === undefined) return `Delete ${thereName} question ${there + 1}`;
  return `Replace the contents of ${thereName} question ${there + 1} with ${hereName} question ${here + 1}`;
}

/** Whether a quiz's questions can be sent or pulled one at a time: not where either side has question groups, which only go whole. */
export const questionsMoveAlone = (questions: LocalQuizQuestion[], canvasQuestions: CanvasQuizQuestion[]) =>
  !questions.some((q) => q.group) && !canvasQuestions.some((q) => q.quiz_group_id);

/**
 * What sending one question to Canvas does, the rest left as they are: the
 * Canvas question it replaces or deletes (`remove`, its place in Canvas),
 * the file question it adds (`add`, its place in the file), and Canvas's
 * questions in their order afterwards (`order`: each by its place in Canvas
 * now, "new" for the one added). A question Canvas lacks goes after the
 * Canvas question paired with the file question before it.
 */
export function sendingOneQuestion(plan: QuestionPlanRow[], row: { local?: number; canvas?: number }) {
  const order: (number | "new")[] = [...new Set(plan.flatMap((r) => (r.canvas === undefined ? [] : [r.canvas])))].sort((a, b) => a - b);
  if (row.canvas !== undefined) {
    const at = order.indexOf(row.canvas);
    if (row.local === undefined) order.splice(at, 1);
    else order[at] = "new";
  } else if (row.local !== undefined) {
    const before = plan
      .filter((r) => r.local !== undefined && r.local < row.local! && r.canvas !== undefined)
      .sort((a, b) => b.local! - a.local!)[0];
    order.splice(before ? order.indexOf(before.canvas!) + 1 : 0, 0, "new");
  }
  return { ...(row.canvas !== undefined && { remove: row.canvas }), ...(row.local !== undefined && { add: row.local }), order };
}
