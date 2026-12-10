// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { after, listenForPaneKeys, scrollOf } from "./paneKeys";

const key = (k: string, target: Element | Document = document) => {
  const event = new KeyboardEvent("keydown", { key: k, ctrlKey: true, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const pane = (id: string, order: number, inside = "") => `<div data-pane="${id}" style="order:${order}"><div data-pane-body tabindex="-1">${inside}</div></div>`;
const focused = () => document.activeElement?.closest("[data-pane]")?.getAttribute("data-pane");

describe("the navigation keys outside the editor", () => {
  let stop = () => {};
  afterEach(() => stop());

  it("scroll by a few lines: h and l sideways, j down, k up", () => {
    expect([scrollOf("h"), scrollOf("j"), scrollOf("k"), scrollOf("l")]).toEqual([{ left: -60 }, { top: 60 }, { top: -60 }, { left: 60 }]);
    expect(scrollOf("o")).toBeUndefined();
  });
  it("the pane after the last is the first", () => {
    expect(after(["a", "b", "c"], "b")).toBe("c");
    expect(after(["a", "b", "c"], "c")).toBe("a");
    expect(after(["a", "b"], undefined)).toBe("a");
  });
  it("Ctrl+O goes to the next open pane, as they stand on screen, and round again; a folded pane is passed over", () => {
    document.body.innerHTML = pane("modules", 2) + pane("editor", 1, '<div class="monaco-editor"><textarea></textarea></div>') + `<div data-pane="calendar" style="order:3"><div inert><div data-pane-body tabindex="-1"></div></div></div>`;
    stop = listenForPaneKeys();
    expect(key("o").defaultPrevented).toBe(true);
    expect(document.activeElement?.tagName).toBe("TEXTAREA"); // the editor itself, ready for typing
    key("o");
    expect(focused()).toBe("modules");
    key("o");
    expect(focused()).toBe("editor");
  });
  it("leaves h, j, k and l to the editor when it has the keys", () => {
    document.body.innerHTML = pane("editor", 1, '<div class="monaco-editor"><textarea></textarea></div>');
    stop = listenForPaneKeys();
    expect(key("j", document.querySelector("textarea")!).defaultPrevented).toBe(false);
    expect(key("j").defaultPrevented).toBe(true);
  });
  it("scrolls what can scroll in the pane that has the keys", () => {
    document.body.innerHTML = pane("modules", 1);
    const body = document.querySelector<HTMLElement>("[data-pane-body]")!;
    body.style.overflowY = "auto";
    Object.defineProperties(body, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
    const asked: ScrollToOptions[] = [];
    body.scrollBy = ((by: ScrollToOptions) => asked.push(by)) as typeof body.scrollBy;
    stop = listenForPaneKeys();
    body.focus();
    key("j", body);
    key("l", body); // nothing here scrolls sideways
    expect(asked).toEqual([{ top: 60 }]);
  });
});
