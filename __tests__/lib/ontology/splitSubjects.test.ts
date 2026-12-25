import { describe, expect, it } from "vitest";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { saveForm, type FormKind } from "../../helpers/entityForms";
import { graphDiff, readGraph } from "../../helpers/turtleGraph";

const NS = "http://example.org/ont#";
const IRI = `${NS}X`;
const LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const COMMENT = "http://www.w3.org/2000/01/rdf-schema#comment";
const HEADER = `@prefix ex: <${NS}> .
@prefix also: <${NS}> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

`;
const KINDS: [FormKind, string][] = [
  ["class", "owl:Class"],
  ["property", "owl:ObjectProperty"],
  ["individual", "owl:NamedIndividual"],
];
/** `ex:X`, described in four places and four spellings, as merged and hand-kept files have it. */
const documentOf = (type: string) => `${HEADER}# declared here
ex:X a ${type} ;
    rdfs:label "X"@en . # first

ex:Between a owl:Class ; rdfs:label "Between"@en .

# Polish, from the translators
<${NS}X> rdfs:label "Iks"@pl .

also:X skos:note "kept" ; rdfs:comment "Old"@en . ex:Neighbour a owl:Class .
<${NS}\\u0058> rdfs:comment "Stary"@pl ; # needs review
    ex:p [ ex:q ( 1 2 ) ] .
`;

describe.each(KINDS)("a %s described in several places", (kind, type) => {
  describe.each([["LF", "\n"], ["CRLF", "\r\n"]])("%s", (_name, eol) => {
    const source = documentOf(type).replaceAll("\n", eol);

    it("is saved unchanged when nothing was edited", () => {
      expect(saveForm(kind, source, IRI)).toBe(source);
    });

    it.each([
      ["first", "X", "en"],
      ["second", "Iks", "pl"],
    ])("has a label from its %s place edited where it stands", (_place, value, lang) => {
      const saved = saveForm(kind, source, IRI, ({ labels }) => {
        labels.find((label) => label.value === value)!.value = "Edited";
      });
      expect(graphDiff(source, saved)).toEqual({
        lost: [`<${IRI}> <${LABEL}> "${value}"@${lang}`], gained: [`<${IRI}> <${LABEL}> "Edited"@${lang}`],
      });
      expect(saved).toBe(source.replace(`"${value}"@${lang}`, `"Edited"@${lang}`));
    });

    it("loses a deleted value from a later place, and that place when it is empty", () => {
      const saved = saveForm(kind, source, IRI, (fields) => {
        fields.labels = fields.labels.filter(({ lang }) => lang !== "pl");
      });
      expect(graphDiff(source, saved)).toEqual({ lost: [`<${IRI}> <${LABEL}> "Iks"@pl`], gained: [] });
      expect(saved).toBe(source.replace(`<${NS}X> rdfs:label "Iks"@pl .${eol}${eol}`, ""));
    });

    it("loses a deleted value from a statement that shares its line", () => {
      const saved = saveForm(kind, source, IRI, (fields) => { fields.comments = []; });
      expect(graphDiff(source, saved)).toEqual({
        lost: [`<${IRI}> <${COMMENT}> "Old"@en`, `<${IRI}> <${COMMENT}> "Stary"@pl`], gained: [],
      });
      expect(saved).toContain("ex:Neighbour a owl:Class .");
    });

    it("gains a new value beside its kind", () => {
      const saved = saveForm(kind, source, IRI, ({ labels }) => { labels.push({ value: "Équis", lang: "fr" }); });
      expect(graphDiff(source, saved)).toEqual({ lost: [], gained: [`<${IRI}> <${LABEL}> "Équis"@fr`] });
      expect(saved).toContain(`"Iks"@pl ;${eol}    rdfs:label "Équis"@fr .`);
      if (eol === "\r\n") expect(saved).not.toMatch(/[^\r]\n/);
    });
  });

  it("keeps one triple stated twice, and deletes both copies", () => {
    const source = `${HEADER}ex:X a ${type} ; rdfs:label "X"@en, "Y"@en .\nex:X rdfs:label "Y"@en .\n`;
    expect(saveForm(kind, source, IRI)).toBe(source);
    const saved = saveForm(kind, source, IRI, (fields) => { fields.labels = [{ value: "X", lang: "en" }]; });
    expect(readGraph(saved)).toEqual(readGraph(`${HEADER}ex:X a ${type} ; rdfs:label "X"@en .\n`));
  });
});

it.each([["property", extractPropertyDetail], ["individual", extractIndividualDetail]] as const)(
  "shows the %s form every value, from every place",
  (_kind, extract) => {
    const detail = extract(documentOf("owl:ObjectProperty"), IRI)!;
    expect(detail.labels).toEqual([{ value: "X", lang: "en" }, { value: "Iks", lang: "pl" }]);
    expect(detail.comments).toEqual([{ value: "Old", lang: "en" }, { value: "Stary", lang: "pl" }]);
  },
);

it("refuses to save while any place is malformed, and names it", () => {
  const source = `${HEADER}ex:X a owl:Class .\nex:X rdfs:label "X"@en\nex:Next a owl:Class .\n`;
  expect(() => updateClassInTurtle(source, IRI, { labels: [{ value: "Y", lang: "en" }], comments: [], parent_iris: [] }))
    .toThrow('The Turtle source is not valid near "ex:Next a owl:Class .".');
});
