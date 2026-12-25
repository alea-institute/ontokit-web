import { describe, expect, it } from "vitest";
import type { AnnotationUpdate } from "@/lib/api/client";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";

const NS = "http://example.org/ont#";
const IRI = `${NS}X`;
const NOTE = `${NS}note`;
const CITATION = "https://example.org/canon-law (accessed 2024), page 3";
const document = (type: string, extra = "") => `@prefix ex: <${NS}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

ex:X a ${type} ; rdfs:label "X"@en${extra} .
`;
const notesOf = (source: string) => parseBlockTriples(source, IRI)!
  .filter(({ predicate }) => predicate === NOTE).map(({ object }) => object);

type Save = (source: string, annotations?: AnnotationUpdate[]) => string;
const FORMS: [string, string, Save][] = [
  ["class", "owl:Class", (source, annotations) => updateClassInTurtle(source, IRI, {
    labels: [{ value: "X", lang: "en" }], comments: [], parent_iris: [], annotations,
  })],
  ["property", "owl:ObjectProperty", (source, annotations) => {
    const detail = extractPropertyDetail(source, IRI)!;
    return updatePropertyInTurtle(source, IRI, { ...detail, annotations: annotations ?? detail.annotations });
  }],
  ["individual", "owl:NamedIndividual", (source, annotations) => {
    const detail = extractIndividualDetail(source, IRI)!;
    return updateIndividualInTurtle(source, IRI, { ...detail, annotations: annotations ?? detail.annotations });
  }],
];

describe.each(FORMS)("text that opens with a web address on a %s", (_kind, type, save) => {
  it("saves as text when it has no language", () => {
    const saved = save(document(type), [{ property_iri: NOTE, values: [{ value: CITATION, lang: "" }] }]);
    expect(notesOf(saved)).toEqual([{ type: "literal", value: CITATION }]);
  });

  it("still saves a bare address as a link", () => {
    const saved = save(document(type), [{ property_iri: NOTE, values: [{ value: "https://example.org/canon-law", lang: "" }] }]);
    expect(notesOf(saved)).toEqual([{ type: "iri", value: "https://example.org/canon-law" }]);
  });
});

it.each([["property", extractPropertyDetail], ["individual", extractIndividualDetail]] as const)(
  "shows such text on the %s form, which can now write it back",
  (_kind, extract) => {
    const detail = extract(document("owl:ObjectProperty", ` ; ex:note "${CITATION}"`), IRI)!;
    expect(detail.annotations).toEqual([{ property_iri: NOTE, values: [{ value: CITATION, lang: "" }] }]);
    expect(detail.lockedAnnotationIris).toEqual([]);
  },
);
