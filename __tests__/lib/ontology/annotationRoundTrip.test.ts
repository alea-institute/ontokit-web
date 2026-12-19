import { describe, expect, it } from "vitest";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";

const HEADER = `@prefix ex: <http://example.org/ont#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
`;
const DC = "http://purl.org/dc/terms/";
const PROPERTY = "http://example.org/ont#hasPart";
const INDIVIDUAL = "http://example.org/ont#alice";

function objectsOf(source: string, subject: string, predicate: string) {
  return (parseBlockTriples(source, subject) ?? [])
    .filter((triple) => triple.predicate === predicate)
    .map((triple) => triple.object)
    // Object order carries no meaning in RDF.
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

describe("an unedited property save keeps its annotations", () => {
  const source = `${HEADER}
ex:hasPart a owl:ObjectProperty ;
    rdfs:label "has part"@en ;
    dcterms:source "Wikipedia"@en, <http://en.wikipedia.org/wiki/Part> ;
    dcterms:created "2020-01-01"^^xsd:date ;
    dcterms:identifier "http://legacy.example/id/7" ;
    dcterms:subject <http://example.org/topics/parts> ;
    dcterms:description "A part relation"@en .
`;
  const saved = updatePropertyInTurtle(source, PROPERTY, extractPropertyDetail(source, PROPERTY)!);

  it.each(["source", "created", "identifier", "subject", "description"])("keeps dcterms:%s unchanged", (name) => {
    expect(objectsOf(saved, PROPERTY, DC + name)).toEqual(objectsOf(source, PROPERTY, DC + name));
  });

  it("offers IRI-valued annotations to the form as untagged values", () => {
    const annotations = extractPropertyDetail(source, PROPERTY)!.annotations;
    expect(annotations).toContainEqual({
      property_iri: DC + "source",
      values: [{ value: "Wikipedia", lang: "en" }, { value: "http://en.wikipedia.org/wiki/Part", lang: "" }],
    });
    expect(annotations).toContainEqual({
      property_iri: DC + "subject",
      values: [{ value: "http://example.org/topics/parts", lang: "" }],
    });
  });

  it("leaves annotations the form cannot write back faithfully out of the form", () => {
    const iris = extractPropertyDetail(source, PROPERTY)!.annotations.map((annotation) => annotation.property_iri);
    expect(iris).not.toContain(DC + "created");
    expect(iris).not.toContain(DC + "identifier");
    expect(iris).toContain(DC + "description");
  });

  it("still applies an edit to an annotation the form holds", () => {
    const detail = extractPropertyDetail(source, PROPERTY)!;
    const edited = updatePropertyInTurtle(source, PROPERTY, {
      ...detail,
      annotations: detail.annotations.map((annotation) =>
        annotation.property_iri === DC + "description"
          ? { ...annotation, values: [{ value: "A whole-part relation", lang: "en" }] }
          : annotation,
      ),
    });
    expect(objectsOf(edited, PROPERTY, DC + "description")).toEqual([
      { type: "literal", value: "A whole-part relation", lang: "en" },
    ]);
    expect(objectsOf(edited, PROPERTY, DC + "created")).toEqual(objectsOf(source, PROPERTY, DC + "created"));
  });
});

describe("an unedited individual save keeps its annotations", () => {
  const source = `${HEADER}
ex:alice a owl:NamedIndividual ;
    rdfs:label "Alice"@en ;
    dcterms:created "2020-01-01"^^xsd:date ;
    dcterms:source "Registry"@en, <http://example.org/registry> .
`;
  const saved = updateIndividualInTurtle(source, INDIVIDUAL, extractIndividualDetail(source, INDIVIDUAL)!);

  it.each(["created", "source"])("keeps dcterms:%s unchanged", (name) => {
    expect(objectsOf(saved, INDIVIDUAL, DC + name)).toEqual(objectsOf(source, INDIVIDUAL, DC + name));
  });

  it("does not repeat an object property assertion as an annotation value", () => {
    const detail = extractIndividualDetail(source, INDIVIDUAL)!;
    expect(detail.objectPropertyAssertions).toContainEqual({ propertyIri: DC + "source", targetIri: "http://example.org/registry" });
    expect(detail.annotations).toContainEqual({ property_iri: DC + "source", values: [{ value: "Registry", lang: "en" }] });
  });
});

describe("a value added to a predicate the form hides", () => {
  const propertySource = `${HEADER}
ex:hasPart a owl:ObjectProperty ;
    rdfs:label "has part"@en ;
    dcterms:created "2020-01-01"^^xsd:date ;
    dcterms:identifier "http://legacy.example/id/7" .
`;
  const individualSource = `${HEADER}
ex:alice a owl:NamedIndividual ;
    rdfs:label "Alice"@en ;
    dcterms:created "2021-05-04"^^xsd:date .
`;

  it("reports the hidden predicates so the form can keep them out of its picker", () => {
    expect(extractPropertyDetail(propertySource, PROPERTY)!.lockedAnnotationIris.sort()).toEqual(
      [DC + "created", DC + "identifier"],
    );
    expect(extractIndividualDetail(individualSource, INDIVIDUAL)!.lockedAnnotationIris).toEqual([DC + "created"]);
    expect(extractPropertyDetail(propertySource, PROPERTY)!.annotations).toEqual([]);
  });

  it("keeps a property's typed value and writes the new one alongside it", () => {
    const detail = extractPropertyDetail(propertySource, PROPERTY)!;
    const saved = updatePropertyInTurtle(propertySource, PROPERTY, {
      ...detail,
      annotations: [{ property_iri: DC + "created", values: [{ value: "early 2020", lang: "en" }] }],
    });
    expect(objectsOf(saved, PROPERTY, DC + "created")).toEqual(
      [
        { type: "literal", value: "2020-01-01", datatype: "http://www.w3.org/2001/XMLSchema#date" },
        { type: "literal", value: "early 2020", lang: "en" },
      ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    );
    expect(objectsOf(saved, PROPERTY, DC + "identifier")).toEqual(objectsOf(propertySource, PROPERTY, DC + "identifier"));
  });

  it("keeps an individual's typed value and writes the new one alongside it", () => {
    const detail = extractIndividualDetail(individualSource, INDIVIDUAL)!;
    const saved = updateIndividualInTurtle(individualSource, INDIVIDUAL, {
      ...detail,
      annotations: [{ property_iri: DC + "created", values: [{ value: "spring 2021", lang: "en" }] }],
    });
    expect(objectsOf(saved, INDIVIDUAL, DC + "created")).toEqual(
      [
        { type: "literal", value: "2021-05-04", datatype: "http://www.w3.org/2001/XMLSchema#date" },
        { type: "literal", value: "spring 2021", lang: "en" },
      ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    );
  });
});
