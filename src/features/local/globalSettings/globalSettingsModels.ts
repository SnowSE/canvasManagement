import z from "zod";

export const zodGlobalSettingsCourse = z.object({
  path: z.string().describe("File system path to the course directory"),
  name: z.string(),
});

export const zodGlobalSettings = z.object({
  courses: z.array(zodGlobalSettingsCourse),
  feedbackDelims: z
    .record(z.string(), z.string())
    .optional()
    .describe("Custom feedback delimiters keyed by identifier"),
  git: z
    .object({
      commitOnPublish: z
        .boolean()
        .optional()
        .describe("Commit a course's changes after publishing an item to Canvas"),
    })
    .optional(),
  editor: z
    .object({
      navigationKeys: z
        .enum(["off", "on"])
        .optional()
        .describe("Ctrl+H/J/K/L move the cursor left, down, up and right (on); off by default"),
    })
    .optional(),
});

export type GlobalSettings = z.infer<typeof zodGlobalSettings>;
export type GlobalSettingsCourse = z.infer<typeof zodGlobalSettingsCourse>;
