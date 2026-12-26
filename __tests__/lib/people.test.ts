import { describe, expect, it } from "vitest";
import { isSamePerson, mergedByText, peopleWithheld, personName } from "@/lib/people";

describe("reader privacy helpers", () => {
  it("names a person from the display name, then the ID", () => {
    expect(personName({ name: "Ada Lovelace" }, "u1")).toBe("Ada Lovelace");
    expect(personName({ name: "  " }, "u1")).toBe("u1");
    expect(personName(undefined, "u1")).toBe("u1");
  });

  it("returns null, never a placeholder, when the API withheld the person", () => {
    expect(personName(null, null)).toBeNull();
    expect(personName(undefined, undefined)).toBeNull();
    expect(personName({}, "")).toBeNull();
  });

  it("detects a people list withheld behind a non-zero count", () => {
    expect(peopleWithheld(0, 8)).toBe(true);
    expect(peopleWithheld(0, 0)).toBe(false);
    expect(peopleWithheld(0, undefined)).toBe(false);
    expect(peopleWithheld(2, 8)).toBe(false);
  });

  it("never matches a withheld author to the current user", () => {
    expect(isSamePerson("u1", "u1")).toBe(true);
    expect(isSamePerson(null, null)).toBe(false);
    expect(isSamePerson(null, "")).toBe(false);
    expect(isSamePerson("u1", undefined)).toBe(false);
  });

  it.each([
    ["github", null, "on GitHub"],
    ["github:octocat", null, "by octocat on GitHub"],
    ["github:", null, "on GitHub"],
    ["github:octocat", { name: "Ada" }, "by octocat on GitHub"],
    ["u1", { name: "Ada" }, "by Ada"],
    ["u1", null, null],
    [null, null, null],
    [undefined, undefined, null],
  ])("puts who merged %s (%o) in plain words", (mergedBy, user, text) => {
    expect(mergedByText(mergedBy, user)).toBe(text);
  });
});
