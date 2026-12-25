import { describe, expect, it } from "vitest";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";

const NS = "http://example.org/ont#";
const COMMENT = "http://www.w3.org/2000/01/rdf-schema#comment";
const HEADER = `@prefix ex: <${NS}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

`;
const commentsOf = (source: string) => parseBlockTriples(source, `${NS}X`)!
  .filter(({ predicate }) => predicate === COMMENT).map(({ object }) => object.value);

/** Every ECHAR of the Turtle grammar (production 159s) and the character it stands for. */
const ESCAPES: [string, string][] = [
  ["\\t", "\t"], ["\\b", "\b"], ["\\n", "\n"], ["\\r", "\r"], ["\\f", "\f"], ['\\"', '"'], ["\\'", "'"], ["\\\\", "\\"],
];

describe("string escapes", () => {
  it.each(ESCAPES)("reads %s as the character it stands for", (written, character) => {
    for (const quote of ['"', "'", '"""', "'''"]) {
      const source = `${HEADER}ex:X a owl:Class ; rdfs:comment ${quote}one${written}two${quote} .\n`;
      expect(commentsOf(source), quote).toEqual([`one${character}two`]);
    }
  });

  it.each(ESCAPES)("keeps %s through a save that edits another field", (written, character) => {
    const block = (type: string) =>
      `${HEADER}ex:X a ${type} ; rdfs:label "X"@en ; rdfs:comment "one${written}two"@en .\n`;

    const property = block("owl:ObjectProperty");
    const savedProperty = updatePropertyInTurtle(property, `${NS}X`, {
      ...extractPropertyDetail(property, `${NS}X`)!, labels: [{ value: "Y", lang: "en" }],
    });
    expect(commentsOf(savedProperty)).toEqual([`one${character}two`]);

    const individual = block("owl:NamedIndividual");
    const savedIndividual = updateIndividualInTurtle(individual, `${NS}X`, {
      ...extractIndividualDetail(individual, `${NS}X`)!, labels: [{ value: "Y", lang: "en" }],
    });
    expect(commentsOf(savedIndividual)).toEqual([`one${character}two`]);
  });
});
