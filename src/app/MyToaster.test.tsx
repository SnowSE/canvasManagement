// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import toast from "react-hot-toast";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MyToaster, showStepToast } from "./MyToaster";

beforeEach(() => {
  vi.useFakeTimers();
  window.matchMedia = () => ({ matches: false }) as MediaQueryList;
});
afterEach(() => {
  act(() => toast.remove());
  cleanup();
  vi.useRealTimers();
});

describe("an operation's step message", () => {
  it("stays up however long a step takes, and the next step takes its place", () => {
    render(<MyToaster />);
    act(() => showStepToast("quiz 7", "Updating the quiz", 1, 3, "checking"));
    // twice: a message that timed out is taken off the page by a second timer
    act(() => void vi.advanceTimersByTime(60_000));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByText("Step 1 of 3: checking")).toBeTruthy();

    act(() => showStepToast("quiz 7", "Updating the quiz", 2, 3, "sending"));
    expect(screen.queryByText("Step 1 of 3: checking")).toBeNull();
    expect(screen.getAllByText("Updating the quiz")).toHaveLength(1);
  });
});
