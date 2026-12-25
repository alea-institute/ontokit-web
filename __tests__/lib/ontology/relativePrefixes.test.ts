import { describe, expect, it } from "vitest";
import { readEditorNamespaces } from "@/lib/editor/turtleIris";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { removeClassFromTurtle } from "@/lib/ontology/turtleClassRemover";
import { parseDeclarations, resolveIriReference } from "@/lib/ontology/turtleUtils";

const HEAD = `@base <https://example.org/ont> .
@prefix : <#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
`;
const NS = "https://example.org/ont#";
const SOURCE = `${HEAD}
:Dog a owl:Class ;
    rdfs:label "Dog"@en ;
    rdfs:subClassOf :Animal .

:owns a owl:ObjectProperty ;
    rdfs:label "owns"@en ;
    rdfs:range :Dog .

:rex a owl:NamedIndividual, :Dog ;
    rdfs:label "Rex"@en .
`;

describe("a prefix declared relative to the base", () => {
  it("lets every form find its entity", () => {
    expect(parseBlockTriples(SOURCE, `${NS}Dog`)).toContainEqual({
      predicate: "http://www.w3.org/2000/01/rdf-schema#subClassOf", object: { type: "iri", value: `${NS}Animal` },
    });
    expect(extractPropertyDetail(SOURCE, `${NS}owns`)?.rangeIris).toEqual([`${NS}Dog`]);
    expect(extractIndividualDetail(SOURCE, `${NS}rex`)?.typeIris).toEqual([`${NS}Dog`]);
  });

  it("saves and deletes a class", () => {
    const saved = updateClassInTurtle(SOURCE, `${NS}Dog`, { labels: [{ value: "Hound", lang: "en" }], comments: [], parent_iris: [`${NS}Animal`] });
    expect(saved).toContain(':Dog a owl:Class ;\n    rdfs:label "Hound"@en ;\n    rdfs:subClassOf :Animal .');
    expect(removeClassFromTurtle(SOURCE, `${NS}Dog`)).not.toContain(":Dog a owl:Class");
  });

  it("treats its names as part of this ontology in the source view", () => {
    expect([...readEditorNamespaces(SOURCE).internal]).toEqual([NS]);
  });

  it("resolves each prefix under the base in force where it stands", () => {
    const { prefixes, base } = parseDeclarations(
      "@prefix early: <#> .\n@base <https://one.example/a/> .\n@prefix one: <b#> .\n@base <../c/> .\n@prefix two: <> .\n",
    );
    expect(prefixes).toEqual({ early: "#", one: "https://one.example/a/b#", two: "https://one.example/c/" });
    expect(base).toBe("https://one.example/c/");
  });
});

it("ignores an empty namespace that has no base", () => {
  expect(parseDeclarations("@prefix : <> .\n").prefixes).toEqual({});
});

// RFC 3986 section 5.4, its own examples.
describe("resolveIriReference", () => {
  it.each([
    ["g:h", "g:h"], ["g", "http://a/b/c/g"], ["./g", "http://a/b/c/g"], ["g/", "http://a/b/c/g/"],
    ["/g", "http://a/g"], ["//g", "http://g"], ["?y", "http://a/b/c/d;p?y"], ["g?y", "http://a/b/c/g?y"],
    ["#s", "http://a/b/c/d;p?q#s"], ["g#s", "http://a/b/c/g#s"], ["g?y#s", "http://a/b/c/g?y#s"],
    [";x", "http://a/b/c/;x"], ["g;x", "http://a/b/c/g;x"], ["", "http://a/b/c/d;p?q"], [".", "http://a/b/c/"],
    ["./", "http://a/b/c/"], ["..", "http://a/b/"], ["../", "http://a/b/"], ["../g", "http://a/b/g"],
    ["../..", "http://a/"], ["../../", "http://a/"], ["../../g", "http://a/g"], ["../../../g", "http://a/g"],
    ["/./g", "http://a/g"], ["/../g", "http://a/g"], ["g.", "http://a/b/c/g."], ["..g", "http://a/b/c/..g"],
    ["./../g", "http://a/b/g"], ["./g/.", "http://a/b/c/g/"], ["g/../h", "http://a/b/c/h"],
    ["g?y/../x", "http://a/b/c/g?y/../x"], ["g#s/../x", "http://a/b/c/g#s/../x"],
  ])("resolves %j", (reference, expected) => {
    expect(resolveIriReference(reference, "http://a/b/c/d;p?q")).toBe(expected);
  });

  it.each([
    ["é#", "https://example.org/dir/ont", "https://example.org/dir/é#"],
    ["#", "urn:example:ont", "urn:example:ont#"],
    ["names/", "https://example.org", "https://example.org/names/"],
    ["#", undefined, "#"],
  ])("resolves %j under %j", (reference, base, expected) => {
    expect(resolveIriReference(reference, base)).toBe(expected);
  });
});
