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
    dcterms:identifier "http://legacy.example/id/8" .
`;

  it("reports the hidden predicates so the form can keep them out of its picker", () => {
    expect(extractPropertyDetail(propertySource, PROPERTY)!.lockedAnnotationIris).toEqual([DC + "identifier"]);
    expect(extractPropertyDetail(propertySource, PROPERTY)!.annotations.map((a) => a.property_iri)).toEqual([DC + "created"]);
    expect(extractIndividualDetail(individualSource, INDIVIDUAL)!.lockedAnnotationIris).toEqual([DC + "identifier"]);
  });

  it("keeps a property's hidden value and writes the new one alongside it", () => {
    const detail = extractPropertyDetail(propertySource, PROPERTY)!;
    const saved = updatePropertyInTurtle(propertySource, PROPERTY, {
      ...detail,
      annotations: [...detail.annotations, { property_iri: DC + "identifier", values: [{ value: "seven", lang: "en" }] }],
    });
    expect(objectsOf(saved, PROPERTY, DC + "identifier")).toEqual([
      { type: "literal", value: "http://legacy.example/id/7" },
      { type: "literal", value: "seven", lang: "en" },
    ]);
    expect(objectsOf(saved, PROPERTY, DC + "created")).toEqual(objectsOf(propertySource, PROPERTY, DC + "created"));
  });

  it("keeps an individual's hidden value and writes the new one alongside it", () => {
    const detail = extractIndividualDetail(individualSource, INDIVIDUAL)!;
    const saved = updateIndividualInTurtle(individualSource, INDIVIDUAL, {
      ...detail,
      annotations: [{ property_iri: DC + "identifier", values: [{ value: "eight", lang: "en" }] }],
    });
    expect(objectsOf(saved, INDIVIDUAL, DC + "identifier")).toEqual([
      { type: "literal", value: "eight", lang: "en" },
      { type: "literal", value: "http://legacy.example/id/8" },
    ]);
  });
});

describe("typed annotation values in the forms", () => {
  const XSD = "http://www.w3.org/2001/XMLSchema#";
  const body = `rdfs:label "thing"@en ;
    dcterms:created "2020-01-01"^^xsd:date ;
    dcterms:type true ;
    dcterms:format 4.5 ;
    dcterms:rights "http://rights.example/1"^^xsd:anyURI ;
    dcterms:title "Titre"@fr, "7"^^<http://example.org/ont#code> .
`;
  const cases = [
    {
      kind: "property", iri: PROPERTY, source: `${HEADER}\nex:hasPart a owl:ObjectProperty ;\n    ${body}`,
      extract: extractPropertyDetail, update: updatePropertyInTurtle as (s: string, i: string, d: never) => string,
    },
    {
      kind: "individual", iri: INDIVIDUAL, source: `${HEADER}\nex:alice a owl:NamedIndividual ;\n    ${body}`,
      extract: extractIndividualDetail, update: updateIndividualInTurtle as (s: string, i: string, d: never) => string,
    },
  ];

  it.each(cases)("shows a $kind's typed values with their datatype", ({ source, iri, extract }) => {
    const detail = extract(source, iri)!;
    expect(detail.lockedAnnotationIris).toEqual([]);
    expect(Object.fromEntries(detail.annotations.map((a) => [a.property_iri.slice(DC.length), a.values]))).toEqual({
      created: [{ value: "2020-01-01", lang: "", datatype: `${XSD}date` }],
      type: [{ value: "true", lang: "", datatype: `${XSD}boolean` }],
      format: [{ value: "4.5", lang: "", datatype: `${XSD}decimal` }],
      rights: [{ value: "http://rights.example/1", lang: "", datatype: `${XSD}anyURI` }],
      title: [{ value: "Titre", lang: "fr" }, { value: "7", lang: "", datatype: "http://example.org/ont#code" }],
    });
  });

  it.each(cases)("writes a $kind's edited value under the same datatype and leaves the rest equal", ({ source, iri, extract, update }) => {
    const detail = extract(source, iri)!;
    const annotations = detail.annotations.map((a) => a.property_iri === DC + "created"
      ? { ...a, values: a.values.map((v) => ({ ...v, value: "2021-12-31" })) } : a);
    const saved = update(source, iri, { ...detail, annotations } as never);
    expect(saved).toContain('dcterms:created "2021-12-31"^^xsd:date');
    expect(saved).toContain("dcterms:type true");
    expect(saved).toContain("dcterms:format 4.5");
    expect(saved).toContain('"http://rights.example/1"^^xsd:anyURI');
    expect(extract(saved, iri)!.annotations).toEqual(annotations);
  });

  it("keeps a value's axiom when the axiom spells the datatype in full", () => {
    const source = `${HEADER}
ex:alice a owl:NamedIndividual ;
    rdfs:label "Alice"@en ;
    dcterms:created "2020-01-01"^^xsd:date .

[] a owl:Axiom ;
    owl:annotatedSource ex:alice ;
    owl:annotatedProperty dcterms:created ;
    owl:annotatedTarget "2020-01-01"^^<${XSD}date> ;
    rdfs:comment "From the register" .
`;
    const detail = extractIndividualDetail(source, INDIVIDUAL)!;
    expect(updateIndividualInTurtle(source, INDIVIDUAL, detail)).toContain("From the register");
    const cleared = { ...detail, annotations: [{ property_iri: DC + "created", values: [{ value: "2022-02-02", lang: "", datatype: `${XSD}date` }] }] };
    expect(updateIndividualInTurtle(source, INDIVIDUAL, cleared)).not.toContain("From the register");
  });

  it("keeps a blank literal the form would drop", () => {
    const source = `${HEADER}\nex:hasPart a owl:ObjectProperty ;\n    rdfs:label "p"@en ;\n    dcterms:type ""^^xsd:string .\n`;
    const detail = extractPropertyDetail(source, PROPERTY)!;
    expect(detail.lockedAnnotationIris).toEqual([DC + "type"]);
    expect(updatePropertyInTurtle(source, PROPERTY, detail)).toContain('dcterms:type ""^^xsd:string');
  });
});
