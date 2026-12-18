import { describe, expect, it } from "vitest";
import { markdownIri } from "@/lib/editor/markdown";

describe("markdownIri", () => {
  it("leaves an absolute IRI unescaped, because Markdown keeps backslashes inside an autolink", () => {
    expect(markdownIri("http://purl.obolibrary.org/obo/GO_0008150")).toBe("<http://purl.obolibrary.org/obo/GO_0008150>");
    expect(markdownIri("urn:x-a*b!c")).toBe("<urn:x-a*b!c>");
  });

  it("escapes anything that cannot be an autolink", () => {
    expect(markdownIri("#Part_of")).toBe(String.raw`<#Part\_of>`);
    // A one-letter scheme is too short for an autolink.
    expect(markdownIri("a:[x](y)")).toBe(String.raw`<a:\[x\](y)>`);
  });
});
