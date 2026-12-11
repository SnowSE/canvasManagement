// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Expandable } from "./Expandable";

afterEach(cleanup);

const section = (builtWhenOpened: boolean) =>
  render(
    <Expandable builtWhenOpened={builtWhenOpened} ExpandableElement={({ setIsExpanded }) => <button onClick={() => setIsExpanded((e) => !e)}>Week 1</button>}>
      <p>Day 1</p>
    </Expandable>,
  );

describe("an expandable section", () => {
  it("holds its content while closed, hidden", () => {
    section(false);
    expect(screen.queryByText("Day 1")).not.toBeNull();
  });
  it("asked to, builds its content only when first opened, and keeps it when closed again", () => {
    section(true);
    expect(screen.queryByText("Day 1")).toBeNull();
    fireEvent.click(screen.getByText("Week 1"));
    expect(screen.queryByText("Day 1")).not.toBeNull();
    fireEvent.click(screen.getByText("Week 1"));
    expect(screen.queryByText("Day 1")).not.toBeNull();
  });
});
