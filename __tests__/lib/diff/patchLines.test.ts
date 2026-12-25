import { describe, expect, it } from "vitest";
import { classifyPatch } from "@/lib/diff/patchLines";

const kinds = (patch: string) => classifyPatch(patch).map(({ kind }) => kind);

describe("classifyPatch", () => {
  it("counts changed lines whose text starts with -- or ++ as changes, not file headers", () => {
    expect(kinds([
      "--- a/ontology.ttl",
      "+++ b/ontology.ttl",
      "@@ -1,4 +1,4 @@",
      " ex:A a ex:B .",
      "--- old separator",
      "---",
      "+++ new separator",
      "+++",
      " ex:C a ex:D .",
    ].join("\n"))).toEqual(["plain", "plain", "hunk", "plain", "removed", "removed", "added", "added", "plain"]);
  });

  it("reads the next file's headers once a hunk is complete", () => {
    expect(kinds("@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file\n--- a/two.ttl\n+++ b/two.ttl\n@@ -1 +1 @@\n--- c\n+d"))
      .toEqual(["hunk", "removed", "added", "plain", "plain", "plain", "hunk", "removed", "added"]);
  });

  it("starts a new hunk when a truncated one ends early", () => {
    expect(kinds("@@ -1,9 +1,9 @@\n-a\n@@ -20 +20 @@\n+b")).toEqual(["hunk", "removed", "hunk", "added"]);
  });

  it("still marks changes in a patch without a hunk header", () => {
    expect(kinds("--- a/x\n+++ b/x\n-a\n+b\n c")).toEqual(["plain", "plain", "removed", "added", "plain"]);
  });

  it("keeps every line's text", () => {
    const patch = "@@ -1 +1 @@\n--- a\n\n+b";
    expect(classifyPatch(patch).map(({ text }) => text).join("\n")).toBe(patch);
  });
});
