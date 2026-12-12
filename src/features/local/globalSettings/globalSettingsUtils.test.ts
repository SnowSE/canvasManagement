import { describe, it, expect } from "vitest";
import { stringify } from "yaml";
import {
  assertUniqueCourseNames,
  findDuplicateCourseNames,
  getFeedbackDelimitersFromSettings,
  globalSettingsToYaml,
  moveCourseWithinTerm,
  overriddenDefaults,
  parseGlobalSettingsYaml,
} from "./globalSettingsUtils";
import { defaultFeedbackDelimiters } from "../quizzes/models/utils/quizFeedbackMarkdownUtils";
import { GlobalSettings } from "./globalSettingsModels";

describe("overriddenDefaults", () => {
  it("uses defaults when overrides are missing", () => {
    const defaults = { a: 1, b: 2 };
    const overrides = {};
    expect(overriddenDefaults(defaults, overrides)).toEqual({ a: 1, b: 2 });
  });

  it("uses overrides when present", () => {
    const defaults = { a: 1, b: 2 };
    const overrides = { a: 3 };
    expect(overriddenDefaults(defaults, overrides)).toEqual({ a: 3, b: 2 });
  });

  it("ignores extra keys in overrides", () => {
    const defaults = { a: 1 };
    const overrides = { a: 2, c: 3 };
    expect(overriddenDefaults(defaults, overrides)).toEqual({ a: 2 });
  });
});

describe("duplicate course names", () => {
  const distributedSpring = {
    path: "./4620_Distributed/2026-spring-alex/modules/",
    name: "Distributed",
  };
  const distributedFall = {
    path: "./4620_Distributed/2026-fall-jonathan/",
    name: "Distributed",
  };
  const telemetry = {
    path: "./3840_Telemetry/2026_spring_alex/",
    name: "Telemetry",
  };

  it("finds no duplicates when every name is distinct", () => {
    expect(
      findDuplicateCourseNames([distributedSpring, telemetry])
    ).toEqual([]);
  });

  it("groups every path that shares a name", () => {
    expect(
      findDuplicateCourseNames([distributedSpring, telemetry, distributedFall])
    ).toEqual([
      {
        name: "Distributed",
        paths: [distributedSpring.path, distributedFall.path],
      },
    ]);
  });

  it("does not treat different names as duplicates", () => {
    expect(() =>
      assertUniqueCourseNames([distributedSpring, telemetry])
    ).not.toThrow();
  });

  it("names the duplicate and both of its paths when it throws", () => {
    expect(() =>
      assertUniqueCourseNames([distributedSpring, distributedFall])
    ).toThrowError(
      expect.objectContaining({
        message: expect.stringContaining(distributedFall.path),
      })
    );
    expect(() =>
      assertUniqueCourseNames([distributedSpring, distributedFall])
    ).toThrowError(/Duplicate course name "Distributed"/);
  });

  it("explains why duplicate names are a problem", () => {
    expect(() =>
      assertUniqueCourseNames([distributedSpring, distributedFall])
    ).toThrowError(/canvasId/);
  });

  it("rejects a settings file with duplicate names", () => {
    const yaml = `courses:
  - path: ${distributedSpring.path}
    name: Distributed
  - path: ${distributedFall.path}
    name: Distributed
`;
    expect(() => parseGlobalSettingsYaml(yaml)).toThrowError(
      /Duplicate course name "Distributed"/
    );
  });

  it("does not dump the whole settings file into the duplicate name error", () => {
    const yaml = `courses:
  - path: ${distributedSpring.path}
    name: Distributed
  - path: ${distributedFall.path}
    name: Distributed
`;
    expect(() => parseGlobalSettingsYaml(yaml)).not.toThrowError(
      /Error parsing global settings/
    );
  });
});

describe("getFeedbackDelimitersFromSettings", () => {
  it("returns default delimiters if options are missing", () => {
    const settings: GlobalSettings = {
      courses: [],
    };
    expect(getFeedbackDelimitersFromSettings(settings)).toEqual(
      defaultFeedbackDelimiters
    );
  });

  it("returns custom delimiters if options are present", () => {
    const settings: GlobalSettings = {
      courses: [],
      feedbackDelims: {
        neutral: ":|",
        correct: ":)",
        incorrect: ":(",
      },
    };
    const expected = {
      correct: ":)",
      incorrect: ":(",
      neutral: ":|",
    };
    expect(getFeedbackDelimitersFromSettings(settings)).toEqual(expected);
  });

  it("returns mixed delimiters if some options are missing", () => {
    const settings: GlobalSettings = {
      courses: [],
      feedbackDelims: {
        correct: ":)",
      },
    };
    const expected = {
      ...defaultFeedbackDelimiters,
      correct: ":)",
    };
    expect(getFeedbackDelimitersFromSettings(settings)).toEqual(expected);
  });
});

describe("moveCourseWithinTerm", () => {
  const course = (name: string) => ({ name, path: `./${name}` });
  // globalSettings.yml lists terms interleaved; the home page groups them
  const courses = ["a1", "b1", "a2", "a3", "b2", "a4"].map(course);
  const termOf = (name: string) => name[0];
  const names = (list: readonly { name: string }[]) => list.map((c) => c.name);

  it("moves a course to another place in its term, leaving other terms where they were", () => {
    expect(names(moveCourseWithinTerm(courses, termOf, "a1", 3))).toEqual(["a2", "b1", "a3", "a4", "b2", "a1"]);
    expect(names(moveCourseWithinTerm(courses, termOf, "a4", 0))).toEqual(["a4", "b1", "a1", "a2", "b2", "a3"]);
  });

  it("moves a course one place, as the arrow keys do", () => {
    expect(names(moveCourseWithinTerm(courses, termOf, "a2", 0))).toEqual(["a2", "b1", "a1", "a3", "b2", "a4"]);
    expect(names(moveCourseWithinTerm(courses, termOf, "b1", 1))).toEqual(["a1", "b2", "a2", "a3", "b1", "a4"]);
  });

  it("leaves the list alone when the course is already there, or the place is outside its term", () => {
    expect(moveCourseWithinTerm(courses, termOf, "a2", 1)).toBe(courses);
    expect(moveCourseWithinTerm(courses, termOf, "a1", -1)).toBe(courses);
    expect(moveCourseWithinTerm(courses, termOf, "a4", 4)).toBe(courses);
  });

  it("leaves the list alone for a course it doesn't have", () => {
    expect(moveCourseWithinTerm(courses, termOf, "zz", 1)).toBe(courses);
  });

  it("does not change the list it was given", () => {
    moveCourseWithinTerm(courses, termOf, "a1", 3);
    expect(names(courses)).toEqual(["a1", "b1", "a2", "a3", "b2", "a4"]);
  });
});

describe("globalSettingsToYaml over the file as it stands", () => {
  const written = `# Courses on the home page, in this order
courses:
  # last fall's, kept for its quizzes
  - path: ./4270/2025-fall/Modules/
    name: Maintenance
  - path: ./3630/2026-spring/Modules/ # moved here in January
    name: Mobile

  # this spring
  - path: ./1410/2026-spring/Modules/
    name: "1410 ('26 Spring)"
git:
  commitOnPublish: true # so the history shows each publish
`;
  const settings = parseGlobalSettingsYaml(written);
  const [maintenance, mobile, intro] = settings.courses;

  it("writes the file back as it was when nothing changed", () => {
    expect(globalSettingsToYaml(settings, written)).toBe(written);
  });

  it("moves each course's comments with it when the courses are reordered", () => {
    const yaml = globalSettingsToYaml({ ...settings, courses: [intro, maintenance, mobile] }, written);
    expect(parseGlobalSettingsYaml(yaml)).toEqual({ ...settings, courses: [intro, maintenance, mobile] });
    expect(yaml).toContain("# Courses on the home page, in this order");
    expect(yaml).toContain("# so the history shows each publish");
    expect(yaml.indexOf("# this spring")).toBeLessThan(yaml.indexOf("./1410/"));
    expect(yaml.indexOf("./1410/")).toBeLessThan(yaml.indexOf("# last fall's, kept for its quizzes"));
    expect(yaml.indexOf("# last fall's, kept for its quizzes")).toBeLessThan(yaml.indexOf("./4270/"));
    expect(yaml).toMatch(/\.\/3630\/2026-spring\/Modules\/ # moved here in January/);
    expect(yaml).toMatch(/^courses:\n {2}# this spring\n/m);
  });

  it("drops a removed course with its comment and keeps every other", () => {
    const yaml = globalSettingsToYaml({ ...settings, courses: [mobile, intro] }, written);
    expect(parseGlobalSettingsYaml(yaml).courses).toEqual([mobile, intro]);
    expect(yaml).not.toContain("last fall's");
    expect(yaml).toContain("# moved here in January");
    expect(yaml).toContain("# this spring");
    expect(yaml).toContain("# Courses on the home page, in this order");
  });

  it("adds a course and changes a value, keeping the comments around them", () => {
    const added = { path: "./3820/2026-fall/Modules/", name: "Back-End" };
    const yaml = globalSettingsToYaml({ ...settings, courses: [...settings.courses, added], git: { commitOnPublish: false } }, written);
    expect(parseGlobalSettingsYaml(yaml)).toEqual({ ...settings, courses: [...settings.courses, added], git: { commitOnPublish: false } });
    expect(yaml).toContain("commitOnPublish: false # so the history shows each publish");
    expect(yaml).toContain("# last fall's, kept for its quizzes");
  });

  it("takes out a setting no longer given", () => {
    const yaml = globalSettingsToYaml({ courses: settings.courses }, written);
    expect(parseGlobalSettingsYaml(yaml)).toEqual({ courses: settings.courses });
    expect(yaml).not.toContain("git:");
  });

  it("keeps a file's unindented lists unindented", () => {
    const flat = "courses:\n- path: ./a/\n  name: A # first\n- path: ./b/\n  name: B\n";
    const read = parseGlobalSettingsYaml(flat);
    expect(globalSettingsToYaml({ courses: [read.courses[1], read.courses[0]] }, flat)).toBe("courses:\n- path: ./b/\n  name: B\n- path: ./a/\n  name: A # first\n");
  });

  it("writes plain yaml where there is no file, or none it can read", () => {
    expect(globalSettingsToYaml(settings)).toBe(stringify(settings));
    expect(globalSettingsToYaml(settings, "courses: [unclosed")).toBe(stringify(settings));
    expect(parseGlobalSettingsYaml(globalSettingsToYaml(settings, "just text"))).toEqual(settings);
  });
});
