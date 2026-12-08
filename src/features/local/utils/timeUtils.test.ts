import { describe, expect, it } from "vitest";
import { termCourseNames } from "./timeUtils";
import { LocalCourseSettings } from "@/features/local/course/localCourseSettings";

const course = (name: string, startDate: string) => ({ name, startDate }) as LocalCourseSettings;

describe("a course's term", () => {
  const courses = [
    course("Algorithms", "2026-08-24T00:00:00"),
    course("Old Algorithms", "2026-01-05T00:00:00"),
    course("Languages", "2026-08-24T08:00:00"),
  ];
  it("is the courses that start the day it does, itself included", () => {
    expect(termCourseNames(courses, "Languages")).toEqual(["Algorithms", "Languages"]);
    expect(termCourseNames(courses, "Old Algorithms")).toEqual(["Old Algorithms"]);
  });
  it("is empty for a course that isn't there", () => {
    expect(termCourseNames(courses, "Gone")).toEqual([]);
  });
});
