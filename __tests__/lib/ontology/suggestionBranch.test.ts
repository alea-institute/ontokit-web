import { describe, expect, it } from "vitest";
import { branchDisplayName, isSuggestionBranch } from "@/lib/ontology/suggestionBranch";
import { ApiError, parseRetryAfter } from "@/lib/api/client";

describe("branchDisplayName", () => {
  it("never reveals segments of a new suggestion branch", () => {
    const label = branchDisplayName("suggest/member/sess-abc123");
    expect(label).toMatch(/^Suggestion branch [a-z0-9]{1,8}$/);
    expect(label).not.toContain("member");
    expect(label).not.toContain("sess-abc123");
  });
  it("shows an eight-character tag", () => {
    const tags = ["suggest/a/1", "suggest/b/2", "suggest/c/3", "suggest/d/4"].map((n) => branchDisplayName(n).split(" ")[2]);
    expect(Math.max(...tags.map((t) => t.length))).toBeGreaterThan(5);
    expect(tags.every((t) => t.length <= 8)).toBe(true);
  });
  it("treats legacy suggestion names as opaque too", () => {
    const label = branchDisplayName("suggest/9f1c-user-id/sess-1");
    expect(label).not.toContain("9f1c");
    expect(isSuggestionBranch("suggest/legacy")).toBe(true);
  });
  it("leaves ordinary branches alone and is stable", () => {
    expect(branchDisplayName("main")).toBe("main");
    expect(branchDisplayName("suggest/member/a")).toBe(branchDisplayName("suggest/member/a"));
  });
});

describe("Retry-After", () => {
  it("parses seconds and dates and rejects junk", () => {
    expect(parseRetryAfter("7")).toBe(7);
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:10 GMT", Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"))).toBe(10);
    expect(parseRetryAfter("soon")).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });
  it("is exposed on ApiError", () => {
    expect(new ApiError(429, "Too Many", "{}", "3").retryAfterSeconds).toBe(3);
    expect(new ApiError(429, "Too Many", "{}").retryAfterSeconds).toBeNull();
  });
});
