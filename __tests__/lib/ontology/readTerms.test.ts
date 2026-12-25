import { describe, expect, it } from "vitest";
import { extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { iterateStatements } from "@/lib/ontology/turtleUtils";

const HEADER = `@base <http://example.org/dir/> .
@prefix ex: <http://example.org/ont#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
`;
const NS = "http://example.org/ont#";
const NEXT = '\nex:next a owl:Class ;\n    rdfs:label "Next"@en .\n';

const read = (source: string) =>
  parseBlockTriples(source, `${NS}p`)!.map(({ predicate, object }) => [predicate.replace(/^.*#/, ""), object]);

/** Rename the property, changing nothing else, and return the whole source. */
function rename(source: string) {
  return updatePropertyInTurtle(source, `${NS}p`, { ...extractPropertyDetail(source, `${NS}p`)!, labels: [{ value: "New", lang: "en" }] });
}

describe("a save rewrites only its own entity", () => {
  it.each([
    ["a long literal that ends in an escaped quote", 'rdfs:comment """say \\"hi\\""""@en'],
    ["a local name with an escaped quote", "rdfs:seeAlso ex:O\\'Hara"],
    ["a local name with one escaped bracket", "rdfs:seeAlso ex:Act_\\(1998"],
  ])("after %s", (_name, body) => {
    const source = `${HEADER}ex:p a owl:ObjectProperty ;\n    ${body} .\n${NEXT}`;
    expect([...iterateStatements(source)].map(({ startLine }) => startLine)).toEqual([5, 8]);
    expect(rename(source).endsWith(` .\n${NEXT}`)).toBe(true);
  });
});

describe("terms read whole", () => {
  const iri = (value: string) => ({ type: "iri", value });

  it.each([
    ["a bracket in a quoted string", '[ rdfs:label "a ] b" ; owl:unionOf ( ex:A ex:B ) ]'],
    ["an opening bracket in a quoted string", '[ rdfs:label "a [ b" ; owl:unionOf ( ex:A ex:B ) ]'],
    ["a bracket in a comment", "[ # one ]\n owl:unionOf ( ex:A ex:B ) ]"],
    ["a parenthesis in a quoted string", '( "a)" "b" )'],
    ["a bracket in an escaped name", "[ owl:unionOf ( ex:A\\) ex:B ) ]"],
  ])("a class expression with %s", (_name, object) => {
    const source = `${HEADER}ex:p a owl:ObjectProperty ; rdfs:domain ${object} ; rdfs:seeAlso ex:q .${NEXT}`;
    expect(read(source).slice(1)).toEqual([["domain", iri(object)], ["seeAlso", iri(`${NS}q`)]]);
    const saved = rename(source);
    expect(saved).toContain(`rdfs:domain ${object}`);
    expect(saved).toContain("rdfs:seeAlso ex:q");
  });

  it.each([
    ["mailto under @base", "<mailto:editor@example.org>", "mailto:editor@example.org"],
    ["doi under @base", "<doi:10.1000/182>", "doi:10.1000/182"],
    ["relative under @base", "<guide>", "http://example.org/dir/guide"],
    ["escaped punctuation", "ex:a\\,b", `${NS}a,b`],
    ["escaped brackets", "ex:Act_\\(1998\\)", `${NS}Act_(1998)`],
    ["percent encoding", "ex:%41b", `${NS}%41b`],
    ["a numeric escape", "<http://example.org/caf\\u00E9>", "http://example.org/café"],
    ["a prefix no one declared", "constructor:x", "constructor:x"],
  ])("an IRI: %s", (_name, object, value) => {
    const source = `${HEADER}ex:p a owl:ObjectProperty ; rdfs:seeAlso ${object}, ex:q .`;
    expect(read(source).slice(1)).toEqual([["seeAlso", iri(value)], ["seeAlso", iri(`${NS}q`)]]);
    expect(extractPropertyDetail(rename(source), `${NS}p`)!.seeAlsoIris).toEqual([value, `${NS}q`]);
  });

  it.each(['"2020-01-01"^^xsd:date.', '"2020-01-01"^^ xsd:date .', '"2020-01-01" ^^<http://www.w3.org/2001/XMLSchema#date>.'])("a datatype in %s", (end) => {
    expect(read(`${HEADER}ex:p ex:created ${end}`)).toEqual([
      ["created", { type: "literal", value: "2020-01-01", datatype: "http://www.w3.org/2001/XMLSchema#date" }],
    ]);
  });
});

it.each([
  ["ex:Act_\\(1998\\)", `${NS}Act_(1998)`],
  ["ex:O\\'Hara", `${NS}O'Hara`],
  ["ex:caf%C3%A9", `${NS}caf%C3%A9`],
])("finds and saves a class whose name is written %s", (subject, iri) => {
  const saved = updateClassInTurtle(`${HEADER}${subject} a owl:Class ;\n    rdfs:label "Old"@en .\n${NEXT}`, iri, {
    labels: [{ value: "New", lang: "en" }], comments: [], parent_iris: [],
  });
  expect(saved).toBe(`${HEADER}${subject} a owl:Class ;\n    rdfs:label "New"@en .\n${NEXT}`);
});
