import { describe, expect, it } from "vitest";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";

const NS = "http://example.org/ont#";
const IRI = `${NS}X`;
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const document = (type: string, tag: string) => `@prefix ex: <${NS}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <${RDFS}> .

ex:X a ${type} ;
    rdfs:label "Altar"@en, "House term"@${tag} ;
    rdfs:comment "Before"@en .
`;
const COMMENTS = [{ value: "After", lang: "en" }];

/** Edit the comment through each form, on an entity whose label has a private language tag. */
const SAVES: [string, string, (source: string, tag: string) => string][] = [
  ["class", "owl:Class", (source, tag) => updateClassInTurtle(source, IRI, {
    labels: [{ value: "Altar", lang: "en" }, { value: "House term", lang: tag }], comments: COMMENTS, parent_iris: [],
  })],
  ["property", "owl:ObjectProperty", (source) =>
    updatePropertyInTurtle(source, IRI, { ...extractPropertyDetail(source, IRI)!, comments: COMMENTS })],
  ["individual", "owl:NamedIndividual", (source) =>
    updateIndividualInTurtle(source, IRI, { ...extractIndividualDetail(source, IRI)!, comments: COMMENTS })],
];

describe.each(SAVES)("saving a %s that has a private or registered language tag", (_kind, type, save) => {
  it.each(["x-canon", "i-klingon"])("saves with @%s on a value the author did not touch", (tag) => {
    const saved = parseBlockTriples(save(document(type, tag), tag), IRI)!;
    expect(saved).toContainEqual({ predicate: `${RDFS}label`, object: { type: "literal", value: "House term", lang: tag } });
    expect(saved).toContainEqual({ predicate: `${RDFS}comment`, object: { type: "literal", value: "After", lang: "en" } });
  });
});
