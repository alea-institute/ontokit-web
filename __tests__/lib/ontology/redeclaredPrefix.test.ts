import { describe, expect, it } from "vitest";
import { Parser } from "n3";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { removeClassFromTurtle } from "@/lib/ontology/turtleClassRemover";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";

const HEAD = `@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
`;
const CLASS = { labels: [{ value: "New", lang: "en" }], comments: [], parent_iris: [], annotations: [], deprecated: false };

/** Two ontologies in one file, each with its own meaning for the same names. */
const twoOntologies = (first: string, second: string, name: string, type = "Class") =>
  [first, second].map((declaration) => `${declaration}\n${name} a owl:${type} ;\n  rdfs:label "Old"@en .\n`).join("\n");

const layouts = [
  ["a prefix", twoOntologies("@prefix ex: <http://one.test/> .", "@prefix ex: <http://two.test/> .", "ex:A"), 'prefix "ex:"'],
  ["the empty prefix", twoOntologies("@prefix : <http://one.test/> .", "PREFIX : <http://two.test/>", ":A"), 'prefix ":"'],
  ["the base", twoOntologies("@base <http://one.test/> .", "@base <http://two.test/> .", "<A>"), "base address"],
] as const;

describe("a file that gives one name two meanings", () => {
  it.each(layouts)("refuses to save or delete a class when %s changes midway", (_name, body, what) => {
    const source = HEAD + body;
    expect(new Set(new Parser().parse(source).map((quad) => quad.subject.value)).size).toBe(2);
    for (const change of [
      () => updateClassInTurtle(source, "http://two.test/A", CLASS),
      () => updateClassInTurtle(source, "http://one.test/A", CLASS),
      () => removeClassFromTurtle(source, "http://two.test/A"),
    ]) expect(change).toThrow(`declares the ${what} twice`);
  });

  it("refuses to save a property or an individual", () => {
    const [, body] = layouts[0];
    const property = HEAD + body.replaceAll("Class", "ObjectProperty");
    expect(() => updatePropertyInTurtle(property, "http://two.test/A", extractPropertyDetail(property, "http://two.test/A")!)).toThrow("twice");
    const individual = HEAD + body.replaceAll("Class", "NamedIndividual");
    expect(() => updateIndividualInTurtle(individual, "http://two.test/A", extractIndividualDetail(individual, "http://two.test/A")!)).toThrow("twice");
  });

  it.each([
    ["repeats a declaration", twoOntologies("@prefix ex: <http://two.test/> .", "@prefix ex: <http://two.test/> .", "ex:A")],
    ["corrects a declaration before using it", `@prefix ex: <http://one.test/> .\n# corrected\n@prefix ex: <http://two.test/> .\nex:A a owl:Class ; rdfs:label "Old"@en .\n`],
    ["quotes one in a literal", `@prefix ex: <http://two.test/> .\nex:A a owl:Class ; rdfs:label "Old"@en ; rdfs:comment """\n@prefix ex: <http://one.test/> .\n""" .\n`],
  ])("still saves a file that %s", (_name, body) => {
    const saved = updateClassInTurtle(HEAD + body, "http://two.test/A", CLASS);
    expect(new Parser().parse(saved).filter((quad) => quad.object.value === "New")).toHaveLength(1);
  });
});
