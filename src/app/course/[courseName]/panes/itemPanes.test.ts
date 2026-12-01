import { describe, expect, it } from "vitest";
import { itemPanes, revisitsItem } from "./itemPanes";

const pane = (id: string, state: "open" | "collapsed" | "hidden") => ({ id, collapsed: state === "collapsed", hidden: state === "hidden" });

describe("the panes going to an item shows", () => {
  it("an Editor or Preview already open is enough; each that shows the item is outlined, so you see where", () => {
    expect(itemPanes([pane("editor", "collapsed"), pane("preview", "open")])).toEqual({ flash: ["preview"] });
  });
  it("one of them alone on the page, collapsed, is expanded", () => {
    expect(itemPanes([pane("editor", "collapsed"), pane("preview", "hidden")])).toEqual({ expand: "editor", flash: ["editor"] });
  });
  it("both collapsed, or neither on the page: both are shown", () => {
    expect(itemPanes([pane("editor", "collapsed"), pane("preview", "collapsed")])).toEqual({ show: ["editor", "preview"], flash: ["editor", "preview"] });
    expect(itemPanes([pane("modules", "open"), pane("editor", "hidden"), pane("preview", "hidden")])).toEqual({ show: ["editor", "preview"], flash: ["editor", "preview"] });
  });
});

describe("a click on a link to the item already showing (no navigation) still shows it", () => {
  const here = "/course/Data%20Structures/modules/08%20-%20Final/quiz/Scratch%20question%20moves";
  it("a link to this item", () => expect(revisitsItem(here, here)).toBe(true));
  it("not a link to another item, which navigates", () => expect(revisitsItem(here.replace("Scratch", "Other"), here)).toBe(false));
  it("not a link to the course page", () => expect(revisitsItem("/course/Data%20Structures", "/course/Data%20Structures")).toBe(false));
});
