import { describe, it, expect } from "vitest";
import {
  assertUniqueCourseNames,
  findDuplicateCourseNames,
  getFeedbackDelimitersFromSettings,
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
