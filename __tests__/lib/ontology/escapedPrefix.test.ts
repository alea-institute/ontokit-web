import { describe, expect, it } from "vitest";
import { Parser } from "n3";
import { extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { matchPrefixDeclaration, parseDeclarations } from "@/lib/ontology/turtleUtils";

const iri = "http://example.test/été#Âge";
const source = String.raw`@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix ex: <http://example.test/\u00E9t\U000000E9#> .
ex:Âge a owl:DatatypeProperty ;
  rdfs:label "Old"@fr .
`;

describe("a prefix whose address holds escaped characters", () => {
  it("reads the characters", () => {
    expect(new Parser().parse(source)[0].subject.value).toBe(iri);
    expect(parseDeclarations(source).prefixes.ex).toBe("http://example.test/été#");
    expect(matchPrefixDeclaration(source.split("\n")[2])?.namespace).toBe("http://example.test/été#");
  });

  it("saves an entity named with it and leaves the declaration alone", () => {
    const detail = extractPropertyDetail(source, iri)!;
    detail.labels[0].value = "New";
    expect(updatePropertyInTurtle(source, iri, detail)).toBe(source.replace("Old", "New"));
  });
});
