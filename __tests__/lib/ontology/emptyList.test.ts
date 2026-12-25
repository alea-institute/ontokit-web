import { expect, it } from "vitest";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";

const NIL = "http://www.w3.org/1999/02/22-rdf-syntax-ns#nil";
const source = (list: string, label: string) => `@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

ex:A a owl:Class ;
    rdfs:label "${label}"@en ;
    ex:steps ${list} .
`;

it.each(["()", "( )", "(\n  )"])("keeps an empty list written as %j when a class is saved", (list) => {
  // The API reports `()` as the IRI it stands for.
  const saved = updateClassInTurtle(source(list, "A"), "http://example.org/A", {
    labels: [{ value: "B", lang: "en" }], comments: [], parent_iris: [],
    annotations: [{ property_iri: "http://example.org/steps", values: [{ value: NIL, lang: "en" }] }],
  });
  expect(parseBlockTriples(saved, "http://example.org/A")!.filter((t) => t.predicate === "http://example.org/steps"))
    .toEqual([{ predicate: "http://example.org/steps", object: { type: "iri", value: NIL } }]);
});

it("reads a list with members as before", () => {
  expect(parseBlockTriples(source("( ex:x )", "A"), "http://example.org/A")).toContainEqual({
    predicate: "http://example.org/steps", object: { type: "iri", value: "( ex:x )" },
  });
});
