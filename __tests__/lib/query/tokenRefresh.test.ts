import { describe, expect, it } from "vitest";
import { keepThroughTokenRefresh } from "@/lib/query/tokenRefresh";

const keep = (before: unknown[] | undefined, now: unknown[], token?: string) =>
  keepThroughTokenRefresh(now, token)("last answer", before && { queryKey: before });

describe("keepThroughTokenRefresh", () => {
  it("keeps the last answer when only the token changed", () => {
    expect(keep(["config", "p1", "old"], ["config", "p1", "new"], "new")).toBe("last answer");
  });

  it.each([
    ["another project", ["config", "p2", "old"], ["config", "p1", "new"], "new"],
    ["another branch", ["config", "p1", "main", "old"], ["config", "p1", "dev", "new"], "new"],
    ["a sign-in", ["config", "p1", null], ["config", "p1", "new"], "new"],
    ["a sign-out", ["config", "p1", "old"], ["config", "p1", null], undefined],
    ["no earlier query", undefined, ["config", "p1", "new"], "new"],
  ] as const)("starts over for %s", (_, before, now, token) => {
    expect(keep(before && [...before], [...now], token)).toBeUndefined();
  });
});
