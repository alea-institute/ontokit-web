import { describe, expect, it } from "vitest";
import { extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { removeClassFromTurtle } from "@/lib/ontology/turtleClassRemover";
import { iterateStatements, parseDeclarations } from "@/lib/ontology/turtleUtils";

const NS = "https://example.org/";
const OWL = "@prefix owl: <http://www.w3.org/2002/07/owl#> .";
const RDFS = "@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .";
const OWNS = ':owns a owl:ObjectProperty ; rdfs:label "owns"@en ; rdfs:range :Dog .';

const LAYOUTS: [string, string][] = [
  ["every directive on one line", `@prefix : <${NS}> . ${OWL} ${RDFS}\n${OWNS}\n`],
  ["the whole file on one line", `@prefix : <${NS}> . ${OWL} ${RDFS} ${OWNS}`],
  ["a statement after a directive", `${OWL}\n${RDFS}\n@prefix : <${NS}> . ${OWNS}\n`],
  ["a directive after a statement", `${OWL}\n${RDFS}\n<urn:x> a owl:Class . @prefix : <${NS}> .\n${OWNS}\n`],
  ["the namespace on the next line", `@prefix :\n    <${NS}> .\n${OWL}\n${RDFS}\n${OWNS}\n`],
  ["the prefix on the next line", `@prefix\r\n  : <${NS}>\r\n  .\r\n${OWL}\r\n${RDFS}\r\n${OWNS}\r\n`],
  ["a comment inside a directive", `@prefix : # home, see <https://other.example/>\n  <${NS}> .\n${OWL}\n${RDFS}\n${OWNS}\n`],
  ["SPARQL directives on one line", `PREFIX : <${NS}> PREFIX owl: <http://www.w3.org/2002/07/owl#> prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> ${OWNS}\n`],
  ["a base and a prefix on one line", `@base <${NS}> . @prefix : <> . ${OWL}\n${RDFS}\n${OWNS}\n`],
];

describe("directives laid out in any legal way", () => {
  it.each(LAYOUTS)("reads and saves a property with %s", (_, source) => {
    const detail = extractPropertyDetail(source, `${NS}owns`)!;
    expect(detail.rangeIris).toEqual([`${NS}Dog`]);
    const saved = updatePropertyInTurtle(source, `${NS}owns`, { ...detail, labels: [{ value: "has", lang: "en" }] });
    expect(saved.slice(0, source.indexOf(":owns"))).toBe(source.slice(0, source.indexOf(":owns")));
    expect(extractPropertyDetail(saved, `${NS}owns`)).toEqual({ ...detail, labels: [{ value: "has", lang: "en" }] });
  });

  it("deletes a class without its neighbours on the same line", () => {
    const source = `@prefix : <${NS}> . ${OWL} :Dog a owl:Class . :Cat a owl:Class .\n`;
    const saved = removeClassFromTurtle(source, `${NS}Dog`);
    expect(saved).toContain(`@prefix : <${NS}> . ${OWL}`);
    expect(saved).toContain(":Cat a owl:Class .");
    expect(saved).not.toContain(":Dog");
  });

  it("yields every statement between directives", () => {
    const source = `@prefix : <${NS}> . :A :p :B . @base <${NS}> . <C> :p :D . BASE <urn:x> :E :p :F .`;
    expect([...iterateStatements(source)].map(({ text }) => text)).toEqual([":A :p :B .", "<C> :p :D .", ":E :p :F ."]);
  });

  it.each([
    ["a literal", `:a :p "@prefix : <urn:no:> ." .`],
    ["a long literal", `:a :p """\n@prefix : <urn:no:> .\n"quoted" PREFIX : <urn:no:>\n""" .`],
    ["an apostrophe literal", `:a :p '@base <urn:no:> .' .`],
    ["a comment", `# @prefix : <urn:no:> .`],
    ["a language tag", `:a :p "x"@base , <urn:no:> .`],
    ["a local name", `:prefix :p :base . :a ex:prefix <urn:no:> .`],
  ])("takes no directive from %s", (_, text) => {
    expect(parseDeclarations(`@prefix : <${NS}> .\n${text}\n@prefix z: <urn:z:> .\n`)).toEqual({ prefixes: { "": NS, z: "urn:z:" }, base: undefined });
  });

  it("still reads a later prefix after an unfinished statement", () => {
    expect(parseDeclarations(`@prefix : <${NS}> .\n:a :p "open\n@prefix z: <urn:z:> .\n`).prefixes).toEqual({ "": NS, z: "urn:z:" });
  });
});
