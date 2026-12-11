import { IModuleItem } from "@/features/local/modules/IModuleItem";
import { verifyDateOrThrow } from "@/features/local/utils/timeUtils";
import { z } from "zod";
import {
  extractDateForOrdering,
  extractHold,
  extractLabelValue,
  holdLines,
} from "../assignments/models/utils/markdownUtils";

export interface LocalCoursePage extends IModuleItem {
  name: string;
  text: string;
  dueAt: string;
  // on update, true puts the page on the course front page and false takes
  // it off; left out, the front page isn't touched
  addToHome?: boolean;
  holdChangesUntil?: string;
}

export const zodLocalCoursePage = z.object({
  name: z.string(),
  text: z.string().describe("Page content in markdown or HTML"),
  dueAt: z.string().describe("Date used for ordering the page"),
  addToHome: z.boolean().optional(),
  holdChangesUntil: z.string().optional(),
});

export const localPageMarkdownUtils = {
  toMarkdown: (page: LocalCoursePage) => {
    const printableDueDate = verifyDateOrThrow(
      page.dueAt,
      "page DateForOrdering",
    );
    const settingsMarkdown =
      `DateForOrdering: ${printableDueDate}\n` +
      (page.addToHome === undefined ? "" : `AddToHome: ${page.addToHome}\n`) +
      holdLines(page).map((line) => line + "\n").join("") +
      "---\n";
    return settingsMarkdown + page.text;
  },

  parseMarkdown: (pageMarkdown: string, name: string) => {
    const rawSettings = pageMarkdown.split("---\n")[0];
    const rawDate = extractDateForOrdering(rawSettings);
    const dueAt = verifyDateOrThrow(rawDate, "page DateForOrdering");

    // A page's body can itself contain "---" lines (e.g. a v2-syntax quiz's
    // question separators), so only the first "---\n" is the frontmatter
    // delimiter -- everything else belongs to the body and must be kept.
    const text = pageMarkdown.split("---\n").slice(1).join("---\n");

    const addToHome = extractLabelValue(rawSettings, "AddToHome");
    const page: LocalCoursePage = {
      name,
      dueAt,
      text,
      ...(addToHome && { addToHome: addToHome === "true" }),
      ...extractHold(rawSettings),
    };
    return page;
  },
};
