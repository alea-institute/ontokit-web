import { describe, expect, it } from "vitest";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";

const HEADER = `@prefix ex: <http://example.org/ont#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

`;
const NS = "http://example.org/ont#";
const count = (text: string, part: string) => text.split(part).length - 1;

/** Save the form exactly as it opened, or with `edit` applied. */
function saveProperty(body: string, edit = {}) {
  const source = HEADER + body;
  return updatePropertyInTurtle(source, `${NS}p`, { ...extractPropertyDetail(source, `${NS}p`)!, ...edit });
}
function saveIndividual(body: string, edit = {}) {
  const source = HEADER + body;
  return updateIndividualInTurtle(source, `${NS}i`, { ...extractIndividualDetail(source, `${NS}i`)!, ...edit });
}
function saveClass(body: string, edit = {}) {
  return updateClassInTurtle(HEADER + body, `${NS}C`, {
    labels: [{ value: "C", lang: "en" }], comments: [], parent_iris: [], deprecated: false, equivalent_iris: [], disjoint_iris: [], ...edit,
  });
}

describe("a property save keeps what the form does not hold", () => {
  it.each([
    ["a union domain", "a owl:ObjectProperty ; rdfs:domain [ a owl:Class ; owl:unionOf ( ex:A ex:B ) ]", "rdfs:domain [ a owl:Class ; owl:unionOf ( ex:A ex:B ) ]"],
    ["an enumerated range", 'a owl:DatatypeProperty ; rdfs:range [ a rdfs:Datatype ; owl:oneOf ( "a" "b" ) ]', 'owl:oneOf ( "a" "b" )'],
    ["a class expression beside a named domain", "a owl:ObjectProperty ; rdfs:domain ex:D, [ owl:unionOf ( ex:A ex:B ) ]", "[ owl:unionOf ( ex:A ex:B ) ]"],
    ["an inverse expression", "a owl:ObjectProperty ; rdfs:subPropertyOf [ owl:inverseOf ex:q ]", "[ owl:inverseOf ex:q ]"],
    ["a labelled blank node", "a owl:ObjectProperty ; rdfs:domain _:union", "rdfs:domain _:union"],
    ["an extra type", "a owl:ObjectProperty, ex:Curated", "ex:Curated"],
    ["rdf:Property", "a rdf:Property, owl:ObjectProperty", "rdf:Property"],
    ["a second property type", "a owl:DatatypeProperty, owl:AnnotationProperty", "owl:AnnotationProperty"],
    ["a second inverse", "a owl:ObjectProperty ; owl:inverseOf ex:q, ex:r", "owl:inverseOf ex:q, ex:r"],
    ["a literal seeAlso", 'a owl:ObjectProperty ; rdfs:seeAlso "https://example.org/manual"^^xsd:anyURI', '"https://example.org/manual"^^xsd:anyURI'],
    ["a typed comment", 'a owl:ObjectProperty ; rdfs:comment "<b>x</b>"^^rdf:HTML', '"<b>x</b>"^^rdf:HTML'],
    ["an IRI definition", "a owl:ObjectProperty ; skos:definition ex:Definition", "ex:Definition"],
  ])("%s", (_name, body, expected) => {
    const saved = saveProperty(`ex:p rdfs:label "p"@en ; ${body} .\n`);
    expect(count(saved, expected)).toBe(1);
    // A second save finds the same block, so nothing piles up.
    expect(count(updatePropertyInTurtle(saved, `${NS}p`, extractPropertyDetail(saved, `${NS}p`)!), expected)).toBe(1);
  });

  it("reads deprecated in its typed spelling", () => {
    const body = 'ex:p a owl:ObjectProperty ; owl:deprecated "true"^^xsd:boolean .';
    expect(extractPropertyDetail(HEADER + body, `${NS}p`)!.deprecated).toBe(true);
    expect(count(saveProperty(body), "owl:deprecated")).toBe(1);
  });

  it("still removes and replaces what the form does hold", () => {
    const saved = saveProperty(
      `ex:p a owl:ObjectProperty, owl:FunctionalProperty, ex:Curated ; rdfs:domain ex:D, [ owl:unionOf ( ex:A ex:B ) ] ;
        owl:inverseOf ex:q ; rdfs:seeAlso ex:Manual, "text" .`,
      { propertyType: "data", characteristics: [], domainIris: [`${NS}E`, "[ owl:unionOf ( ex:A ex:B ) ]"], inverseOf: null, seeAlsoIris: [] },
    );
    const triples = parseBlockTriples(saved, `${NS}p`)!.map(({ predicate, object }) => `${predicate.replace(/^.*#/, "")} ${object.value}`);
    expect(triples.sort()).toEqual([
      `domain ${NS}E`, "domain [ owl:unionOf ( ex:A ex:B ) ]", "seeAlso text",
      `type ${NS}Curated`, "type http://www.w3.org/2002/07/owl#DatatypeProperty",
    ].sort());
  });

  it("removes a class expression the author took off the form", () => {
    const body = "ex:p a owl:ObjectProperty ; rdfs:domain ex:D, [ owl:unionOf ( ex:A\n ex:B ) ] ; owl:inverseOf [ owl:inverseOf ex:q ] .";
    const saved = saveProperty(body, { domainIris: [`${NS}D`], inverseOf: null });
    expect(saved).toContain("rdfs:domain ex:D");
    expect(saved).not.toContain("unionOf");
    expect(saved).not.toContain("inverseOf");
  });

  it("does not let a comment between carried objects swallow the next one", () => {
    const saved = saveProperty(`ex:p a owl:ObjectProperty ; rdfs:label "p"@en ; rdfs:range ex:R,
      [ owl:unionOf ( ex:A ex:B ) ] # see <https://example.org/a>
      , [ owl:unionOf ( ex:C ex:D ) ] # last
      , ex:S .`);
    const ranges = parseBlockTriples(saved, `${NS}p`)!.filter(({ predicate }) => predicate.endsWith("#range")).map(({ object }) => object.value);
    expect(ranges.sort()).toEqual(["[ owl:unionOf ( ex:A ex:B ) ]", "[ owl:unionOf ( ex:C ex:D ) ]", `${NS}R`, `${NS}S`].sort());
  });
});

describe("an individual save keeps what the form does not hold", () => {
  it.each([
    ["an anonymous type", "a owl:NamedIndividual, [ a owl:Restriction ; owl:onProperty ex:p ; owl:hasValue 3 ]", "[ a owl:Restriction ; owl:onProperty ex:p ; owl:hasValue 3 ]"],
    ["a literal seeAlso", 'a owl:NamedIndividual ; rdfs:seeAlso "https://example.org/a"^^xsd:anyURI', '"https://example.org/a"^^xsd:anyURI'],
    ["a typed comment", 'a owl:NamedIndividual ; rdfs:comment "<b>x</b>"^^rdf:HTML', '"<b>x</b>"^^rdf:HTML'],
    ["a labelled blank node", "a owl:NamedIndividual ; ex:near _:place", "ex:near _:place"],
    ["an empty data value", 'a owl:NamedIndividual ; ex:code ""', 'ex:code ""'],
  ])("%s", (_name, body, expected) => {
    expect(count(saveIndividual(`ex:code a owl:DatatypeProperty .\nex:i rdfs:label "i"@en ; ${body} .\n`), expected)).toBe(1);
  });

  it("still removes an assertion the author deleted", () => {
    const saved = saveIndividual("ex:i a owl:NamedIndividual ; ex:near ex:X, _:place .", { objectPropertyAssertions: [] });
    expect(saved).toContain("ex:near _:place");
    expect(saved).not.toContain("ex:X");
  });

  it("removes an anonymous type the author took off the form", () => {
    expect(saveIndividual("ex:i a owl:NamedIndividual, ex:T, [ owl:unionOf ( ex:A ex:B ) ] .", { typeIris: [`${NS}T`] })).not.toContain("unionOf");
  });
});

describe("a class save keeps what the form does not hold", () => {
  it.each([["a owl:Class, ex:Curated", "ex:Curated"], ["a rdfs:Class", "rdfs:Class"]])("types in %s", (body, expected) => {
    expect(count(saveClass(`ex:C ${body} ; rdfs:label "C"@en .`), expected)).toBe(1);
  });

  it("keeps deprecation and axioms the payload says nothing about", () => {
    const saved = saveClass('ex:C a owl:Class ; rdfs:label "C"@en ; owl:deprecated true ; owl:equivalentClass ex:D ; owl:disjointWith ex:E .', {
      deprecated: undefined, equivalent_iris: undefined, disjoint_iris: undefined,
    });
    expect(saved).toContain("owl:deprecated true");
    expect(saved).toContain("owl:equivalentClass ex:D");
    expect(saved).toContain("owl:disjointWith ex:E");
  });
});

describe("provenance axioms", () => {
  const axiom = (subject: string, target: string) => `
[] a owl:Axiom ;
    owl:annotatedSource ${subject} ;
    owl:annotatedProperty rdfs:comment ;
    owl:annotatedTarget ${target} ;
    ex:origin "From the glossary" .
`;
  const long = '"""First line\nSecond "line\\""""@en';
  const text = 'First line\nSecond "line"';

  it("stay when the save keeps the literal, however each side spells it", () => {
    const comments = [{ value: text, lang: "en" }];
    expect(saveClass(`ex:C a owl:Class ; rdfs:label "C"@en ; rdfs:comment ${long} .\n${axiom("ex:C", long)}`, { comments })).toContain("From the glossary");
    expect(saveIndividual(`ex:i a owl:NamedIndividual ; rdfs:label "i"@en ; rdfs:comment ${long} .\n${axiom("ex:i", long)}`)).toContain("From the glossary");
  });

  it("stay for a typed literal the form does not hold", () => {
    const html = '"<b>x</b>"^^rdf:HTML';
    expect(saveIndividual(`ex:i a owl:NamedIndividual ; rdfs:comment ${html} .\n${axiom("ex:i", html)}`)).toContain("From the glossary");
  });

  it("go when the save deletes the literal", () => {
    expect(saveClass(`ex:C a owl:Class ; rdfs:label "C"@en ; rdfs:comment ${long} .\n${axiom("ex:C", long)}`)).not.toContain("From the glossary");
  });
});
