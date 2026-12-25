import { describe, expect, it } from "vitest";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { splitObjectList } from "@/lib/ontology/turtleUtils";

const HEADER = `@prefix ex: <http://example.org/ont#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

`;
const NOTE = "http://example.org/ont#note";

/** Save a class whose `ex:note` reads `objects`, sending `values` as the class detail endpoint reports them. */
function save(objects: string, values: [string, string][]) {
  const result = updateClassInTurtle(`${HEADER}ex:C a owl:Class ; rdfs:label "C"@en ; ex:note ${objects} .`, "http://example.org/ont#C", {
    labels: [{ value: "C", lang: "en" }], comments: [], parent_iris: [],
    annotations: [{ property_iri: NOTE, values: values.map(([value, lang]) => ({ value, lang })) }],
  });
  return [...result.matchAll(/ex:note (.*?)(?: \.| ;(?= |$)|$)/gm)].flatMap((match) => splitObjectList(match[1]));
}

describe("class annotation values keep their kind of term", () => {
  // The endpoint gives no datatype, and may report "en" where the source has no language.
  describe.each(["", "en"])("reported with language %j", (lang) => {
    it.each([
      ["a date", '"2020-01-01"^^xsd:date', "2020-01-01"],
      ["an integer", "42", "42"],
      ["a decimal", "4.20", "4.20"],
      ["a double", "1.5e3", "1.5e3"],
      ["a boolean", "true", "true"],
      ["an IRI", "<https://example.org/licence>", "https://example.org/licence"],
      ["a mailto IRI", "<mailto:editor@example.org>", "mailto:editor@example.org"],
      ["untagged text", '"Plain"', "Plain"],
      ["text that looks like an IRI", '"https://example.org/a"', "https://example.org/a"],
    ])("%s", (_name, object, value) => {
      const [saved, ...rest] = save(object, [[value, lang]]);
      expect(rest).toEqual([]);
      // A second save reads what the first wrote and leaves it alone.
      expect(save(saved, [[value, lang]])).toEqual([saved]);
      if (object === "1.5e3") expect(saved).toMatch(/1\.5e3/);
      else expect(saved).toBe(object);
    });

    it("an edited date stays a date", () => {
      expect(save('"2020-01-01"^^xsd:date', [["2021-12-31", lang]])).toEqual(['"2021-12-31"^^xsd:date']);
    });

    it("an edited IRI stays an IRI unless it stops looking like one", () => {
      expect(save("<https://example.org/a>", [["https://example.org/b", lang]])).toEqual(["<https://example.org/b>"]);
      expect(save("<https://example.org/a>", [["see the manual", lang]])[0]).toMatch(/^"see the manual"/);
    });
  });

  it("tells the same text apart by language", () => {
    expect(save('"Chat"@en, "Chat", "Chat"@fr', [["Chat", "en"], ["Chat", "en"], ["Chat", "fr"]]).sort())
      .toEqual(['"Chat"', '"Chat"@en', '"Chat"@fr']);
  });

  it("takes a language the author picked", () => {
    expect(save('"Chat"', [["Chat", "fr"]])).toEqual(['"Chat"@fr']);
  });

  it("does not guess when several values changed", () => {
    expect(save('"2020-01-01"^^xsd:date, "2021-01-01"^^xsd:date', [["a", "en"], ["b", "en"]])).toEqual(['"a"@en', '"b"@en']);
  });

  it("removes values the author took out", () => {
    expect(save('"2020-01-01"^^xsd:date, "text"@en', [["text", "en"]])).toEqual(['"text"@en']);
  });

  it("carries a blank value, which the form cannot send", () => {
    expect(save('"", "text"@en', [["text", "en"]]).sort()).toEqual(['""', '"text"@en']);
  });

  it("covers comments too", () => {
    const source = `${HEADER}ex:C a owl:Class ; rdfs:label "C"@en ; rdfs:comment "<b>x</b>"^^rdf:HTML, "plain" .`;
    const result = updateClassInTurtle(source, "http://example.org/ont#C", {
      labels: [{ value: "New", lang: "en" }], comments: [{ value: "<b>x</b>", lang: "en" }, { value: "plain", lang: "en" }], parent_iris: [],
    });
    expect(result).toContain('rdfs:comment "<b>x</b>"^^rdf:HTML, "plain" .');
  });
});
