import { describe, expect, it } from "vitest";
import { matchBaseDeclaration, matchPrefixDeclaration, parseDeclarations } from "@/lib/ontology/turtleUtils";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { removeClassFromTurtle } from "@/lib/ontology/turtleClassRemover";

const FOO = "http://example.org/Foo";
const classData = { labels: [{ value: "Foo", lang: "en" }], comments: [], parent_iris: [] };

describe("parseDeclarations reads only live directives", () => {
  it("ignores a commented-out @prefix that redefines a live one", () => {
    const { prefixes } = parseDeclarations(
      "@prefix ex: <http://example.org/> .\n# @prefix ex: <http://old.example.org/> .\n",
    );
    expect(prefixes.ex).toBe("http://example.org/");
  });

  it("ignores a commented-out @base and SPARQL PREFIX", () => {
    const { prefixes, base } = parseDeclarations(
      "@base <http://example.org/> .\n# @base <http://old.example.org/> .\n#PREFIX ex: <http://old.example.org/>\n",
    );
    expect(base).toBe("http://example.org/");
    expect(prefixes.ex).toBeUndefined();
  });

  it("ignores a declaration quoted inside a literal", () => {
    const { prefixes, base } = parseDeclarations(
      '@prefix ex: <http://example.org/> .\nex:Foo ex:note "see @prefix ex: <http://other.example/> and the database <http://db.example/>" .\n',
    );
    expect(prefixes.ex).toBe("http://example.org/");
    expect(base).toBeUndefined();
  });

  it("still reads indented and SPARQL-style directives", () => {
    const { prefixes, base } = parseDeclarations("  PREFIX ex: <http://example.org/>\n\tBASE <http://example.org/base/>\n");
    expect(prefixes.ex).toBe("http://example.org/");
    expect(base).toBe("http://example.org/base/");
  });

  it.each(["my-ont", "ont.v2", "ex_1"])("reads the prefix name %s", (name) => {
    expect(parseDeclarations(`@prefix ${name}: <http://example.org/> .\n`).prefixes[name]).toBe("http://example.org/");
  });
});

describe("line directive matchers", () => {
  it.each([
    ["@prefix ex: <http://example.org/> .", { prefix: "ex", namespace: "http://example.org/" }],
    ["PREFIX my-ont: <http://example.org/>", { prefix: "my-ont", namespace: "http://example.org/" }],
    ["@prefix : <http://example.org/> .", { prefix: "", namespace: "http://example.org/" }],
    ["# @prefix ex: <http://old.example.org/> .", null],
    ['ex:Foo ex:note "@prefix ex: <http://other.example/>" .', null],
  ])("matchPrefixDeclaration(%j)", (line, expected) => {
    expect(matchPrefixDeclaration(line)).toEqual(expected);
  });

  it.each([
    ["@base <http://example.org/> .", "http://example.org/"],
    ["BASE <http://example.org/>", "http://example.org/"],
    ["# @base <http://old.example.org/> .", null],
    ['ex:Foo ex:note "the database <http://db.example/>" .', null],
  ])("matchBaseDeclaration(%j)", (line, expected) => {
    expect(matchBaseDeclaration(line)).toBe(expected);
  });
});

describe("form saves under the corrected declarations", () => {
  it("removes a class when a commented-out @prefix names an old namespace", () => {
    const source = `@prefix ex: <http://example.org/> .
# @prefix ex: <http://old.example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .

ex:Foo a owl:Class .
ex:Bar a owl:Class .
`;
    const result = removeClassFromTurtle(source, FOO);
    expect(result).not.toContain("ex:Foo");
    expect(result).toContain("ex:Bar a owl:Class .");
  });

  it("updates a class written under a hyphenated prefix", () => {
    const source = `@prefix my-ont: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

my-ont:Foo a owl:Class ;
    rdfs:label "Old"@en .
`;
    const result = updateClassInTurtle(source, FOO, classData);
    expect(result).toContain('my-ont:Foo a owl:Class ;\n    rdfs:label "Foo"@en .');
    expect(result).not.toContain('"Old"');
  });
});
