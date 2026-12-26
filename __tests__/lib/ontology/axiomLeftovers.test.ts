import { describe, expect, it } from "vitest";
import { Parser } from "n3";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";

const EX = "http://example.test/";
const axiom = (source: string, property: string, target: string, note: string) => `[] a owl:Axiom ;
  owl:annotatedSource ${source} ;
  owl:annotatedProperty ${property} ;
  owl:annotatedTarget ${target} ;
  rdfs:comment "${note}" .

`;
const SOURCE = `@prefix ex: <${EX}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

ex:Dog a owl:Class ; rdfs:label "Dog"@en ; rdfs:subClassOf ex:Animal, ex:Pet .

ex:owns a owl:ObjectProperty ; rdfs:label "owns"@en, "hat"@de ;
  rdfs:domain ex:Person ; rdfs:range ex:Thing ; rdfs:seeAlso ex:Law .

ex:rex a owl:NamedIndividual, ex:Dog ; rdfs:label "Rex"@en ; ex:owns ex:Bone, ex:Ball .

` + axiom("ex:Dog", "rdfs:subClassOf", `<${EX}Pet>`, "Dog Pet")
  + axiom("ex:Dog", "rdfs:subClassOf", "ex:Animal", "Dog Animal")
  + axiom("ex:owns", "rdfs:range", "ex:Thing", "owns range")
  + axiom("ex:owns", "rdfs:label", '"hat"@DE', "owns label")
  + axiom("ex:owns", "rdfs:domain", "ex:Person", "owns domain")
  + axiom("ex:has", "rdfs:range", "ex:Thing", "has range")
  + axiom("ex:rex", "ex:owns", "ex:Bone", "rex Bone")
  + axiom("ex:rex", "ex:owns", "ex:Ball", "rex Ball");

/** The notes of the axioms that remain, from a real parser. */
const notes = (turtle: string) => new Parser().parse(turtle)
  .filter((quad) => quad.subject.termType === "BlankNode" && quad.predicate.value.endsWith("#comment"))
  .map((quad) => quad.object.value);
const without = (...gone: string[]) => notes(SOURCE).filter((note) => !gone.includes(note));

describe.each([["LF", "\n"], ["CRLF", "\r\n"]])("axiom annotations after a save in a file with %s line ends", (_, eol) => {
  const source = SOURCE.replaceAll("\n", eol);

  it("go with a parent the author takes off a class", () => {
    const saved = updateClassInTurtle(source, `${EX}Dog`, {
      labels: [{ value: "Dog", lang: "en" }], comments: [], parent_iris: [`${EX}Animal`],
    });
    expect(notes(saved)).toEqual(without("Dog Pet"));
  });

  it("go with a value or an address the author takes off a property", () => {
    const detail = extractPropertyDetail(source, `${EX}owns`)!;
    expect(notes(updatePropertyInTurtle(source, `${EX}owns`, { ...detail, rangeIris: [] }))).toEqual(without("owns range"));
    expect(notes(updatePropertyInTurtle(source, `${EX}owns`, { ...detail, labels: [detail.labels[0]] }))).toEqual(without("owns label"));
  });

  it("go with an assertion the author takes off an individual", () => {
    const detail = extractIndividualDetail(source, `${EX}rex`)!;
    const saved = updateIndividualInTurtle(source, `${EX}rex`, {
      ...detail, objectPropertyAssertions: detail.objectPropertyAssertions.filter(({ targetIri }) => targetIri !== `${EX}Bone`),
    });
    expect(notes(saved)).toEqual(without("rex Bone"));
  });

  it("stay with an unnamed value, since another one may read the same", () => {
    const unnamed = '[ rdfs:label "a bone" ]';
    const file = (source + axiom("ex:rex", "ex:owns", unnamed, "rex unnamed")).replace("ex:owns ex:Bone", `ex:owns ${unnamed}, ex:Bone`);
    const detail = extractIndividualDetail(file, `${EX}rex`)!;
    const [first, ...others] = detail.objectPropertyAssertions;
    expect(first.targetIri).toBe(unnamed);
    const saved = updateIndividualInTurtle(file, `${EX}rex`, { ...detail, objectPropertyAssertions: others, removedAssertions: [first] });
    expect(saved).toBe(file.replace(`ex:owns ${unnamed}, ex:Bone`, "ex:owns ex:Bone"));
  });

  it("stay, byte for byte, when nothing they describe was taken off", () => {
    const detail = extractPropertyDetail(source, `${EX}owns`)!;
    expect(updatePropertyInTurtle(source, `${EX}owns`, { ...detail, seeAlsoIris: [] }))
      .toBe(source.replace(` ; rdfs:seeAlso ex:Law`, ""));
    expect(updatePropertyInTurtle(source, `${EX}owns`, detail)).toBe(source);
  });
});
