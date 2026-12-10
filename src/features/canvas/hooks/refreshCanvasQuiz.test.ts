import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { canvasQuizKeys, refreshCanvasQuiz } from "./canvasQuizHooks";
import { canvasQuizService } from "../services/canvasQuizService";

describe("after the app changed a quiz in Canvas", () => {
  it("its questions are read again at once, for a list that only listens (the module list's status) as for a page that asks", async () => {
    const queryClient = new QueryClient();
    const key = canvasQuizKeys.questions(7001, 31);
    queryClient.setQueryData(canvasQuizKeys.quizzes(7001), [{ id: 31, title: "Quiz 1" }]);
    queryClient.setQueryData(key, [{ id: 1, question_text: "old" }]);
    // as the module list has them: subscribed, never fetching by itself
    const listening = new QueryObserver(queryClient, { queryKey: key, enabled: false });
    const stop = listening.subscribe(() => {});
    vi.spyOn(canvasQuizService, "get").mockResolvedValue({ id: 31, title: "Quiz 1", question_count: 1 } as never);
    vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([{ id: 2, question_text: "new" }] as never);

    await refreshCanvasQuiz(queryClient, 7001, 31);

    expect(listening.getCurrentResult().data).toEqual([{ id: 2, question_text: "new" }]);
    expect(queryClient.getQueryData(canvasQuizKeys.quizzes(7001))).toEqual([{ id: 31, title: "Quiz 1", question_count: 1 }]);
    stop();
    vi.restoreAllMocks();
  });
  it("a background read begun before the change (the calendar's queue reaching the quiz mid-update) is not taken as the read after it", async () => {
    const queryClient = new QueryClient();
    const key = canvasQuizKeys.questions(7001, 31);
    queryClient.setQueryData(canvasQuizKeys.quizzes(7001), [{ id: 31, title: "Quiz 1" }]);
    vi.spyOn(canvasQuizService, "get").mockResolvedValue({ id: 31, title: "Quiz 1" } as never);
    // the queue's read: asked before the update's last write, answered after it with what Canvas had then
    let answerOld = (_: unknown) => {};
    const background = queryClient.fetchQuery({ queryKey: key, queryFn: () => new Promise((resolve) => (answerOld = resolve)) }).catch(() => undefined);
    await Promise.resolve();
    vi.spyOn(canvasQuizService, "getQuizQuestions").mockResolvedValue([{ id: 2, question_text: "new" }] as never);

    const refreshed = refreshCanvasQuiz(queryClient, 7001, 31);
    await new Promise((resolve) => setTimeout(resolve));
    answerOld([{ id: 1, question_text: "old" }]);
    await refreshed;
    await background;

    expect(queryClient.getQueryData(key)).toEqual([{ id: 2, question_text: "new" }]);
    vi.restoreAllMocks();
  });
});
