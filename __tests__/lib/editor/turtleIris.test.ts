import { beforeAll, describe, expect, it } from "vitest";
import { loadIndexWorker } from "../../fixtures/index-worker-harness";
import { findIriAtColumn, isInternalIri, iterateSubjectLines, readEditorNamespaces } from "@/lib/editor/turtleIris";
import { iterateCodeLines, parseDeclarations } from "@/lib/ontology/turtleUtils";

const LIVE = "https://live.example/";
const subjects = (source: string) =>
  [...iterateSubjectLines(source)].flatMap(({ subject }) => (subject ? [[subject.iri, subject.position]] : []));
const lookup = (line: string, at: string, header = `@prefix ex: <${LIVE}> .`) =>
  findIriAtColumn(line, line.indexOf(at) + 2, readEditorNamespaces(header));

describe("readEditorNamespaces", () => {
  it("ignores a commented-out or quoted declaration and keeps hyphenated and dotted prefixes", () => {
    const namespaces = readEditorNamespaces([
      `@prefix ex: <${LIVE}> .`,
      "# @prefix ex: <https://stale.example/> .",
      "# @base <https://stale.example/> .",
      "@prefix my-ont: <https://mine.example/> .",
      "@prefix v1.2: <https://versioned.example/> .",
      'ex:A ex:example """',
      "@prefix ex: <https://quoted.example/> .",
      '""" .',
    ].join("\n"));
    expect(namespaces.prefixes).toMatchObject({
      ex: LIVE, "my-ont": "https://mine.example/", "v1.2": "https://versioned.example/", owl: "http://www.w3.org/2002/07/owl#",
    });
    expect(namespaces.base).toBeUndefined();
    expect([...namespaces.internal]).toEqual([LIVE, "https://mine.example/", "https://versioned.example/"]);
  });

  it("treats the base and declared namespaces as internal, and declared vocabularies as external", () => {
    const namespaces = readEditorNamespaces("BASE <https://base.example/>\nPREFIX owl: <http://www.w3.org/2002/07/owl#>");
    expect(isInternalIri("https://base.example/A", namespaces)).toBe(true);
    expect(isInternalIri("http://www.w3.org/2002/07/owl#Class", namespaces)).toBe(false);
  });
});

describe("findIriAtColumn", () => {
  it.each([
    ["ex:0008150", `${LIVE}0008150`],
    ["ex:v1.2", `${LIVE}v1.2`],
    ["ex:Café", `${LIVE}Café`],
    ["ex:a%20b", `${LIVE}a%20b`],
    [String.raw`ex:a\,b`, `${LIVE}a,b`],
    ["ex:part:whole", `${LIVE}part:whole`],
  ])("resolves the whole of %s and stops before the closing dot", (name, iri) => {
    const line = `${name}.`;
    expect(lookup(line, name)).toEqual({ iri, text: name, kind: "prefixed", isInternal: true, startColumn: 1, endColumn: name.length + 1 });
  });

  it("resolves a hyphenated prefix as one name, not its last segment", () => {
    const header = "@prefix my-ont: <https://mine.example/> .\n@prefix ont: <https://other.example/> .";
    expect(lookup("my-ont:Foo a my-ont:Bar .", "my-ont:Bar", header)).toMatchObject({ iri: "https://mine.example/Bar", startColumn: 14 });
  });

  it.each(["constructor:Foo", "toString:Foo", "_:b1", "undeclared:Foo"])("returns null for %s", (name) => {
    expect(lookup(name, name)).toBeNull();
  });
});

describe("iterateSubjectLines", () => {
  it("indexes every prefixed-name spelling under its whole IRI", () => {
    expect(subjects([
      "@prefix my-ont: <https://mine.example/> .",
      "my-ont:Foo a my-ont:Class .",
      "my-ont:0001 a my-ont:Class .",
      "  my-ont:v1.2 a my-ont:Class .",
      "prefixed:Ignored a my-ont:Class .",
    ].join("\n"))).toEqual([
      ["https://mine.example/Foo", { line: 2, col: 1, len: 10 }],
      ["https://mine.example/0001", { line: 3, col: 1, len: 11 }],
      ["https://mine.example/v1.2", { line: 4, col: 3, len: 11 }],
    ]);
  });

  it("indexes a subject whose prefix begins with the word prefix", () => {
    expect(subjects("@prefix prefixes: <https://p.example/> .\nprefixes:A a prefixes:B .")).toEqual([
      ["https://p.example/A", { line: 2, col: 1, len: 10 }],
    ]);
  });

  it("does not take an object that opens its own line for a definition", () => {
    const source = [
      `@prefix ex: <${LIVE}> .`,
      "ex:Union ex:unionOf ( ex:A",
      "    ex:B",
      "  ) ; # members",
      "  ex:note 'one' .",
      "ex:Child ex:parent",
      "  ex:B .",
      "ex:A a ex:Class .",
      "ex:B a ex:Class .",
    ].join("\n");
    expect(subjects(source).map(([iri, position]) => [iri, (position as { line: number }).line])).toEqual([
      [`${LIVE}Union`, 2], [`${LIVE}Child`, 6], [`${LIVE}A`, 8], [`${LIVE}B`, 9],
    ]);
  });

  it("does not index names inside a long literal, whatever it quotes", () => {
    const source = [
      `@prefix ex: <${LIVE}> .`,
      'ex:Doc ex:note """An "escaped" \\""" example.',
      "ex:Foo a ex:Class .",
      '# not a comment""", \'\'\'',
      "ex:Bar a ex:Class .",
      "''' .",
      "ex:Foo a ex:Class .",
    ].join("\n");
    expect(subjects(source)).toEqual([
      [`${LIVE}Doc`, { line: 2, col: 1, len: 6 }],
      [`${LIVE}Foo`, { line: 7, col: 1, len: 6 }],
    ]);
  });

  it("recovers on the next line from an unfinished string, and after one entry from a missing dot", () => {
    const source = [`@prefix ex: <${LIVE}> .`, 'ex:A ex:note "unfinished', "ex:B a ex:Class .", "ex:C a ex:Class ."].join("\n");
    expect(subjects(source).map(([iri]) => iri)).toEqual([`${LIVE}A`, `${LIVE}C`]);
  });
});

describe("iterateCodeLines", () => {
  it("marks literal interiors and statement openings", () => {
    const flags = [...iterateCodeLines('@prefix ex: <x#> .\n\n# note\nex:A ex:p """a\nb""" ;\nex:q 1.5 . # end\nex:B a ex:C .')]
      .map(({ inLiteral, startsStatement }) => `${inLiteral ? "L" : "-"}${startsStatement ? "S" : "-"}`);
    expect(flags).toEqual(["--", "--", "--", "-S", "L-", "--", "-S"]);
  });

  it("keeps parseDeclarations from reading a Turtle example inside a literal", () => {
    expect(parseDeclarations('@prefix ex: <https://live.example/> .\nex:A ex:p """\n@prefix ex: <https://quoted.example/> .\n@base <https://quoted.example/> .\n""" .'))
      .toEqual({ prefixes: { ex: LIVE }, base: undefined });
  });
});

describe("lint index worker", () => {
  let processMessage: Awaited<ReturnType<typeof loadIndexWorker>>;
  beforeAll(async () => { processMessage = await loadIndexWorker(); });

  it("places issues and labels for hyphenated prefixes, and ignores a commented-out declaration", () => {
    const content = [
      "@prefix my-ont: <https://mine.example/> .",
      "# @prefix my-ont: <https://stale.example/> .",
      "# @base <https://stale.example/> .",
      "my-ont:0001 a my-ont:Class ; # numbered",
      '  rdfs:label "One"@en .',
    ].join("\n");
    const result = processMessage({
      type: "index", content,
      issues: [{ id: "one", subject_iri: "https://mine.example/0001", rule_id: "r", message: "m", issue_type: "error" }],
    });
    expect(result.positions).toEqual([["one", { line: 4, col: 1, len: 11 }]]);
    expect(result.iriLabels).toEqual([["https://mine.example/0001", "One"]]);
  });
});
