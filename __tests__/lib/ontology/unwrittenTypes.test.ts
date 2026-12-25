import { describe, expect, it } from "vitest";
import { extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { saveForm, type FormKind } from "../../helpers/entityForms";
import { graphDiff } from "../../helpers/turtleGraph";

const NS = "http://example.org/ont#";
const IRI = `${NS}X`;
const LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const HEADER = `@prefix ex: <${NS}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

`;
const CASES: [FormKind, string, string][] = [
  ["class", "an RDFS class", "a rdfs:Class ; "],
  ["class", "a class known only by its parent", "rdfs:subClassOf ex:Parent ; "],
  ["property", "a bare RDF property", "a rdf:Property ; "],
  ["property", "a property typed only as functional", "a owl:FunctionalProperty ; "],
  ["property", "an extension of a property defined elsewhere", "rdfs:domain ex:Person ; "],
  ["individual", "a member of a class that is not declared a named individual", "a ex:Person ; "],
  ["individual", "a SKOS concept", "a skos:Concept ; skos:broader ex:Y ; "],
  ["individual", "a resource with no type", "ex:p ex:Y ; "],
];

describe("a save adds no type the author did not write", () => {
  it.each(CASES)("%s form: %s", (kind, _name, types) => {
    const source = `${HEADER}ex:X ${types}rdfs:label "X"@en .\n`;
    expect(saveForm(kind, source, IRI)).toBe(source);
    const saved = saveForm(kind, source, IRI, ({ labels }) => { labels[0].value = "Y"; });
    expect(graphDiff(source, saved)).toEqual({ lost: [`<${IRI}> <${LABEL}> "X"@en`], gained: [`<${IRI}> <${LABEL}> "Y"@en`] });
  });
});

describe("the kind of a property", () => {
  const detailOf = (types: string) => extractPropertyDetail(`${HEADER}ex:X ${types} rdfs:label "X"@en .\n`, IRI)!;

  it.each([
    ["a owl:ObjectProperty ;", "object", false],
    ["a owl:DatatypeProperty, owl:FunctionalProperty ;", "data", false],
    ["a owl:AnnotationProperty ;", "annotation", false],
    ["a rdf:Property ;", "object", true],
    ["a owl:FunctionalProperty ;", "object", true],
    ["", "object", true],
  ])("read from `%s`", (types, propertyType, kindAssumed) => {
    expect(detailOf(types)).toMatchObject({ propertyType, kindAssumed });
  });

  it("is written once the author picks one", () => {
    const source = `${HEADER}ex:X a rdf:Property ; rdfs:label "X"@en .\n`;
    const saved = updatePropertyInTurtle(source, IRI, { ...extractPropertyDetail(source, IRI)!, propertyType: "data" });
    expect(graphDiff(source, saved)).toEqual({
      lost: [], gained: [`<${IRI}> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://www.w3.org/2002/07/owl#DatatypeProperty>`],
    });
  });
});
