import { describe, expect, it } from "vitest";
import { extractIndividualDetail } from "@/lib/ontology/entityDetailExtractors";
import { findRemovedAssertions, updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";

import { readGraph } from "../../helpers/turtleGraph";

const NS = "https://example.org/";
const SOURCE = `@prefix ex: <${NS}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

ex:note a owl:DatatypeProperty .
ex:part a owl:ObjectProperty .

ex:Case a owl:NamedIndividual, ex:Matter ;
    rdfs:label "Case"@en ;
    ex:note "kept", "", "  "@fr ;
    ex:part [ ex:name "blank node" ], ( ex:One ex:Two ), ex:Three .
`;
const IRI = `${NS}Case`;
const form = () => extractIndividualDetail(SOURCE, IRI)!;

/** Save the form as the panel does, with the rows the author took off it. */
function save(data: ReturnType<typeof form>, source = SOURCE) {
  const shown = extractIndividualDetail(source, IRI)!;
  return updateIndividualInTurtle(source, IRI, {
    ...data,
    removedAssertions: [
      ...findRemovedAssertions(shown.objectPropertyAssertions, data.objectPropertyAssertions),
      ...findRemovedAssertions(shown.dataPropertyAssertions, data.dataPropertyAssertions),
    ],
  });
}

describe("removing an assertion the writer cannot spell", () => {
  it("leaves the file alone while every row is listed", () => {
    expect(save(form())).toBe(SOURCE);
  });

  it.each([
    ["a blank node", '[ ex:name "blank node" ], ', 0],
    ["a list", "( ex:One ex:Two ), ", 1],
  ])("removes %s and nothing else", (_, written, index) => {
    const data = form();
    data.objectPropertyAssertions = data.objectPropertyAssertions.filter((_row, i) => i !== index);
    const saved = save(data);
    expect(readGraph(saved)).toEqual(readGraph(SOURCE.replace(written, "")));
  });

  it.each([
    ["an empty value", ', ""', ""],
    ["a value of spaces", ', "  "@fr', "  "],
  ])("removes %s and nothing else", (_, written, value) => {
    const data = form();
    data.dataPropertyAssertions = data.dataPropertyAssertions.filter((row) => row.value !== value);
    const saved = save(data);
    expect(readGraph(saved)).toEqual(readGraph(SOURCE.replace(written, "")));
  });

  it("removes every one of them at once", () => {
    const saved = save({ ...form(), objectPropertyAssertions: [], dataPropertyAssertions: [] });
    const detail = extractIndividualDetail(saved, IRI)!;
    expect(detail.objectPropertyAssertions).toEqual([]);
    expect(detail.dataPropertyAssertions).toEqual([]);
    expect(detail.labels).toEqual([{ value: "Case", lang: "en" }]);
  });

  it("keeps a blank node that a draft quotes in an older spelling", () => {
    const reformatted = SOURCE.replace('[ ex:name "blank node" ]', '[ ex:name   "blank node" ]');
    expect(save(form(), reformatted)).toBe(reformatted);
  });

  it("keeps what a caller leaves out without saying so", () => {
    const saved = updateIndividualInTurtle(SOURCE, IRI, { ...form(), objectPropertyAssertions: [] });
    expect(saved).toContain('[ ex:name "blank node" ]');
    expect(saved).toContain("( ex:One ex:Two )");
  });
});
