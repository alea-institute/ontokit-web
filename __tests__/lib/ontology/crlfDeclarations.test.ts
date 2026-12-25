import { describe, expect, it } from "vitest";
import { iterateSubjectLines } from "@/lib/editor/turtleIris";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { iterateCodeLines, parseDeclarations } from "@/lib/ontology/turtleUtils";

const lines = (quotes: string) => [
  "@prefix owl: <http://www.w3.org/2002/07/owl#> .",
  `# Wrap long text in ${quotes} on both sides.`,
  "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .",
  "@prefix ex: <https://example.org/> .",
  "",
  "ex:Dog a owl:Class ;",
  `  rdfs:label "Dog" . # ${quotes} again`,
  "",
  "ex:Cat a owl:Class .",
  "",
];

// A line ending also ends a comment, so a comment that
// mentions a long-literal quote must not open one, whichever ending the file uses.
describe.each([["LF", "\n"], ["CRLF", "\r\n"]])("a comment holding a long-literal quote, %s line endings", (_name, eol) => {
  it.each(['"""', "'''"])("does not hide what follows it: %s", (quotes) => {
    const source = lines(quotes).join(eol);

    expect(parseDeclarations(source).prefixes).toEqual({
      owl: "http://www.w3.org/2002/07/owl#",
      rdfs: "http://www.w3.org/2000/01/rdf-schema#",
      ex: "https://example.org/",
    });
    expect([...iterateCodeLines(source)].some((line) => line.inLiteral)).toBe(false);
    expect([...iterateSubjectLines(source)].flatMap((line) => line.subject?.iri ?? [])).toEqual([
      "https://example.org/Dog",
      "https://example.org/Cat",
    ]);
  });

  it.each(['"""', "'''"])("does not stop a class below it from saving: %s", (quotes) => {
    const source = lines(quotes).join(eol);
    const saved = updateClassInTurtle(source, "https://example.org/Dog", {
      labels: [{ value: "Hound", lang: "en" }],
      comments: [],
      parent_iris: [],
    });
    expect(parseBlockTriples(saved, "https://example.org/Dog")).toContainEqual({
      predicate: "http://www.w3.org/2000/01/rdf-schema#label",
      object: { type: "literal", value: "Hound", lang: "en" },
    });
  });

  it("still reads a literal that spans lines as text, not declarations", () => {
    const source = [
      "@prefix ex: <https://example.org/> .",
      'ex:Note ex:text """',
      "@prefix ex: <https://stale.example/> .",
      '""" . # done',
      "ex:After ex:text \"x\" .",
    ].join(eol);
    expect(parseDeclarations(source).prefixes).toEqual({ ex: "https://example.org/" });
    expect([...iterateSubjectLines(source)].flatMap((line) => line.subject?.iri ?? [])).toEqual([
      "https://example.org/Note",
      "https://example.org/After",
    ]);
  });
});
