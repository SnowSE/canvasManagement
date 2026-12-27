import CheckIcon from "@/components/icons/CheckIcon";
import MarkdownDisplay from "@/components/MarkdownDisplay";
import {
  LocalQuizQuestion,
  QuestionType,
} from "@/features/local/quizzes/models/localQuizQuestion";
import { useQuizQuery } from "@/features/local/quizzes/quizHooks";
import { quizPointTotal } from "@/features/local/quizzes/models/quizPoints";
import { escapeMatchingText } from "@/services/utils/questionHtmlUtils";
import { answerable, blanks, offered, ownAnswers, pickKey, Picks, questionKeys, withTyped, practice, PracticeMode, practiceModes, prompts, verdict, withChoice } from "@/features/local/quizzes/practice/practice";
import { useCourseContext } from "../../../../context/courseContext";
import { memo, useCallback, useEffect, useMemo, useState } from "react";

const modeNames: Record<PracticeMode, string> = { key: "Answer key", take: "Take it", check: "Take it, checked" };
const modeTitles: Record<PracticeMode, string> = {
  key: "Every question with its answers marked",
  take: "As a student sees it: click answers, with nothing said about whether they are right",
  check: "Click answers, and each answered question says whether it is right",
};

export default function QuizPreview({
  moduleName,
  quizName,
}: {
  quizName: string;
  moduleName: string;
}) {
  const { data: quiz } = useQuizQuery(moduleName, quizName);
  const { courseName } = useCourseContext();
  const kept = `${courseName}/${quizName}`;
  const [mode, setMode] = useState(practice.mode);
  // the answers given, kept in this browser by quiz; read again when another quiz is shown
  const [answered, setAnswered] = useState(() => ({ kept, picks: practice.picks(kept) }));
  const picks = answered.kept === kept ? answered.picks : practice.picks(kept);
  // one stable function for every question, so a question whose answers didn't change isn't drawn again (see QuizQuestionTaken)
  const pick = useCallback(
    (change: (picks: Picks) => Picks) => setAnswered((a) => ({ kept, picks: change(a.kept === kept ? a.picks : practice.picks(kept)) })),
    [kept],
  );
  useEffect(() => practice.setPicks(answered.kept, answered.picks), [answered]);
  const keys = useMemo(() => questionKeys(quiz.questions), [quiz.questions]);
  const verdicts = quiz.questions.map((q, i) => verdict(q, picks, keys[i]));
  return (
    <div style={{ overflow: "scroll", height: "100%" }}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm">
        {practiceModes.map((m) => (
          <button
            key={m}
            className={`unstyled rounded px-2 py-0.5 border ${m === mode ? "border-sky-500 text-slate-100" : "border-slate-700 text-slate-400"}`}
            title={modeTitles[m]}
            aria-pressed={m === mode}
            onClick={() => (practice.setMode(m), setMode(m))}
          >
            {modeNames[m]}
          </button>
        ))}
        {mode !== "key" && (
          <>
            <button className="unstyled underline text-slate-400 disabled:opacity-40" disabled={Object.keys(picks).length === 0} onClick={() => pick(() => ({}))}>
              Reset answers
            </button>
            {mode === "check" && (
              <span className="text-slate-400">
                {verdicts.filter((v) => v).length} right of {verdicts.filter((v) => v !== undefined).length} answered ({quiz.questions.filter(answerable).length} are checked here)
              </span>
            )}
          </>
        )}
      </div>
      <div className="columns-2">
        <div className="text-end">Name</div>
        <div>{quiz.name}</div>
      </div>
      <div className="columns-2">
        <div className="text-end">Points</div>
        <div>{quizPointTotal(quiz.questions)}</div>
      </div>
      <div className="columns-2">
        <div className="text-end">Unlock At</div>
        <div>{quiz.unlockAt}</div>
      </div>
      <div className="columns-2">
        <div className="text-end">Due Date</div>
        <div>{quiz.dueAt}</div>
      </div>
      <div className="columns-2">
        <div className="text-end">Lock At</div>
        <div>{quiz.lockAt}</div>
      </div>
      <div className="columns-2">
        <div className="text-end">Shuffle Answers</div>
        <div>{quiz.shuffleAnswers}</div>
      </div>
      <div className="columns-2">
        <div className="text-end">Allowed Attempts</div>
        <div>{quiz.allowedAttempts}</div>
      </div>
      {quiz.timeLimit && (
        <div className="columns-2">
          <div className="text-end">Time Limit</div>
          <div>{quiz.timeLimit} minutes</div>
        </div>
      )}
      <div className="columns-2">
        <div className="text-end">One Question at a Time</div>
        <div>{quiz.oneQuestionAtATime}</div>
      </div>
      <div className="columns-2">
        <div className="text-end">Assignment Group Name</div>
        <div>{quiz.localAssignmentGroupName}</div>
      </div>
      <MarkdownDisplay markdown={quiz.description} className="p-3" />
      <div className="p-3 rounded-md bg-slate-950 m-5 flex flex-col gap-3">
        {quiz.questions.map((question, i) => {
          const startsGroup =
            question.group &&
            quiz.questions[i - 1]?.group?.name !== question.group.name;
          const groupSize = quiz.questions.filter(
            (q) => q.group?.name === question.group?.name,
          ).length;
          return (
            <div key={i} className="flex flex-col gap-3">
              {startsGroup && question.group && (
                <div className="text-slate-300 border-b border-slate-700">
                  <span className="font-bold">Group: {question.group.name}</span>{" "}
                  · each student gets {question.group.pickCount} of these{" "}
                  {groupSize}, {question.points}{" "}
                  {question.points === 1 ? "point" : "points"} each
                </div>
              )}
              <div className={question.group ? "ms-4" : ""}>
                <QuizQuestionPreview question={question} number={i + 1} answersKey={keys[i]} mode={mode} shuffle={quiz.shuffleAnswers} picks={picks} pick={pick} />
              </div>
            </div>
          );
        })}
      </div>
      <br />
      <br />
      <br />
      <br />
      <br />
      <br />
      <br />
      <br />
      <br />
    </div>
  );
}

function QuizQuestionPreview({
  question,
  number,
  answersKey,
  mode,
  shuffle,
  picks,
  pick,
}: {
  question: LocalQuizQuestion;
  number: number;
  answersKey: string;
  mode: PracticeMode;
  shuffle: boolean;
  picks: Picks;
  pick: (change: (picks: Picks) => Picks) => void;
}) {
  if (mode !== "key") return <QuizQuestionTaken question={question} number={number} answersKey={answersKey} shuffle={shuffle} right={mode === "check" ? verdict(question, picks, answersKey) : undefined} picks={picks} pick={pick} />;
  return (
    <div className="rounded bg-slate-900 px-2">
      <div className="flex flex-row justify-between text-slate-400">
        <div>
          <span className="font-bold text-slate-200">{number}.</span>{" "}
          {question.questionType}
        </div>
        <div className="">
          {question.points} {question.points === 1 ? " Point" : " Points"}
        </div>
      </div>
      <MarkdownDisplay markdown={question.text} className="ms-4 mb-2" />

      {/* Feedback Section */}
      {(question.correctComments ||
        question.incorrectComments ||
        question.neutralComments) && (
        <div className=" m-2 ps-2 py-1 rounded flex bg-slate-950/50">
          <div>Feedback</div>
          <div className="mx-4 space-y-1">
            {question.correctComments && (
              <div className="border-l-2 border-green-700 pl-2 py-1 flex">
                <span className="text-green-500">+ </span>
                <MarkdownDisplay
                  markdown={question.correctComments}
                  className="ms-4 mb-2"
                />
              </div>
            )}
            {question.incorrectComments && (
              <div className="border-l-2 border-red-700 pl-2 py-1 flex">
                <span className="text-red-500">- </span>
                <MarkdownDisplay
                  markdown={question.incorrectComments}
                  className="ms-4 mb-2"
                />
              </div>
            )}
            {question.neutralComments && (
              <div className="border-l-2 border-blue-800 pl-2 py-1 flex">
                <span className="text-blue-500">... </span>
                <MarkdownDisplay
                  markdown={question.neutralComments}
                  className="ms-4 mb-2"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {question.questionType === QuestionType.MATCHING && (
        <div>
          {question.answers.map((answer) => (
            <div
              key={JSON.stringify(answer)}
              className="mx-3 mb-1 bg-dark rounded border border-slate-600 flex flex-row"
            >
              <div className="text-right my-auto flex-1 pe-3">
                {escapeMatchingText(answer.text)}
              </div>
              <div className=" flex-1">{answer.matchedText}</div>
            </div>
          ))}
          {question.matchDistractors.map((distractor) => (
            <div
              key={distractor}
              className="mx-3 mb-1 bg-dark px-2 rounded border flex row"
            >
              DISTRACTOR: {distractor}
            </div>
          ))}
        </div>
      )}
      {question.questionType === QuestionType.MULTIPLE_DROPDOWNS && (
        <div>
          {question.answers.map((answer, i) => (
            <div
              key={JSON.stringify(answer)}
              className={`mx-3 mb-1 bg-dark rounded border flex flex-row ${
                answer.text ? "border-slate-600" : "px-2"
              } ${
                i > 0 &&
                answer.dropdownGroup !== question.answers[i - 1].dropdownGroup
                  ? "mt-3"
                  : ""
              }`}
            >
              {answer.text ? (
                <>
                  <div className="text-right my-auto flex-1 pe-3">
                    {escapeMatchingText(answer.text)}
                  </div>
                  <div className=" flex-1">{answer.matchedText}</div>
                </>
              ) : (
                <>DISTRACTOR: {answer.matchedText}</>
              )}
            </div>
          ))}
        </div>
      )}
      {question.questionType === QuestionType.FILL_IN_MULTIPLE_BLANKS && (
        <div>
          {[...new Set(question.answers.map((a) => a.blankId))].map(
            (blankId) => (
              <div
                key={blankId}
                className="mx-3 mb-1 bg-dark rounded border border-slate-600 flex flex-row"
              >
                <div className="text-right my-auto flex-1 pe-3 font-mono">
                  [{blankId}]
                </div>
                <div className="flex-1">
                  {question.answers
                    .filter((a) => a.blankId === blankId)
                    .map((a) => a.text)
                    .join(" · ")}
                </div>
              </div>
            ),
          )}
        </div>
      )}
      {question.questionType !== QuestionType.MATCHING &&
        question.questionType !== QuestionType.MULTIPLE_DROPDOWNS &&
        question.questionType !== QuestionType.FILL_IN_MULTIPLE_BLANKS && (
        <div>
          {question.answers.map((answer) => (
            <div
              key={JSON.stringify(answer)}
              className="mx-3 mb-1 pt-1 border-t border-slate-700 flex flex-row"
            >
              <div className="w-8 flex flex-col justify-center">
                {answer.correct ? (
                  <CheckIcon />
                ) : question.questionType === QuestionType.MULTIPLE_ANSWERS ? (
                  <span className="mx-auto">{"[ ]"}</span>
                ) : (
                  <div></div>
                )}
              </div>
              <MarkdownDisplay
                markdown={answer.text}
                className="markdownQuizAnswerPreview"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A question as it is taken: answers to click and nothing of its key; `right` says how it was answered, when that is shown. */
type Taken = { question: LocalQuizQuestion; number: number; answersKey: string; shuffle: boolean; right?: boolean; picks: Picks; pick: (change: (picks: Picks) => Picks) => void };
// drawn again only when its own answers change: a keystroke in one question leaves the others' markdown alone
const QuizQuestionTaken = memo(
  function QuizQuestionTaken({ question, number, answersKey, shuffle, right, picks, pick }: Taken) {
  const paired = question.questionType === QuestionType.MATCHING || question.questionType === QuestionType.MULTIPLE_DROPDOWNS;
  return (
    <div className={`rounded bg-slate-900 px-2 border-l-4 ${right === undefined ? "border-transparent" : right ? "border-green-600" : "border-red-600"}`}>
      <div className="flex flex-row justify-between text-slate-400">
        <div>
          <span className="font-bold text-slate-200">{number}.</span> {question.questionType}
          {right !== undefined && <span className={right ? "ms-3 text-green-500" : "ms-3 text-red-400"}>{right ? "right" : "not right"}</span>}
        </div>
        <div>
          {question.points} {question.points === 1 ? " Point" : " Points"}
        </div>
      </div>
      <MarkdownDisplay markdown={question.text} className="ms-4 mb-2" />
      {paired &&
        prompts(question).map((prompt) => (
          <label key={prompt.text} className="mx-3 mb-1 flex flex-row items-center gap-3">
            <span className="flex-1 text-right">{escapeMatchingText(prompt.text)}</span>
            <select
              className="flex-1"
              value={picks[pickKey(question, prompt.text, answersKey)] ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                pick((p) => withTyped(p, pickKey(question, prompt.text, answersKey), value));
              }}
            >
              <option value="">Choose…</option>
              {prompt.options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        ))}
      {!paired &&
        blanks(question).length === 0 &&
        answerable(question) &&
        offered(question, shuffle).map((answer) => {
          const picked = !!picks[pickKey(question, answer.text, answersKey)];
          return (
            <button
              key={JSON.stringify(answer)}
              className={`unstyled w-full text-start mx-3 mb-1 pt-1 border-t border-slate-700 flex flex-row ${picked ? "bg-sky-900/40" : ""}`}
              aria-pressed={picked}
              onClick={() => pick((p) => withChoice(p, question, answer.text, answersKey))}
            >
              <span className="w-8 text-center">{question.questionType === QuestionType.MULTIPLE_ANSWERS ? (picked ? "[x]" : "[ ]") : picked ? "(•)" : "( )"}</span>
              <MarkdownDisplay markdown={answer.text} className="markdownQuizAnswerPreview" />
            </button>
          );
        })}
      {blanks(question).map((blank) => {
        const key = pickKey(question, blank, answersKey);
        const type = ({ target: { value } }: { target: { value: string } }) => pick((p) => withTyped(p, key, value));
        return (
          <label key={blank} className="mx-3 mb-1 flex flex-row items-center gap-3">
            {blank && <span className="font-mono">[{blank}]</span>}
            {answerable(question) ? <input className="flex-1" value={picks[key] ?? ""} onChange={type} /> : <textarea className="flex-1" rows={3} value={picks[key] ?? ""} onChange={type} />}
          </label>
        );
      })}
      {!answerable(question) && <div className="mx-3 mb-1 text-slate-500">{blanks(question).length ? "Not checked here: Canvas doesn't grade this kind by itself." : "A file is uploaded in Canvas."}</div>}
    </div>
  );
  },
  (before, after) =>
    before.question === after.question &&
    before.number === after.number &&
    before.shuffle === after.shuffle &&
    before.right === after.right &&
    before.pick === after.pick &&
    before.answersKey === after.answersKey &&
    ownAnswers(before.question, before.picks, before.answersKey) === ownAnswers(after.question, after.picks, after.answersKey),
);
