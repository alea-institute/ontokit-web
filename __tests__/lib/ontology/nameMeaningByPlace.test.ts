import { describe, expect, it } from "vitest";
import { Parser } from "n3";
import { extractIndividualDetail, extractPropertyDetail } from "@/lib/ontology/entityDetailExtractors";
import { iterateSubjectLines } from "@/lib/editor/turtleIris";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";

const HEAD = `@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
`;
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";

/** Two ontologies pasted together. `declare` gives the names their meaning, `name` writes one. */
const pasted = (declare: (ns: string) => string, name: (local: string) => string, type: string) => HEAD
  + ["one", "two"].map((n) => `${declare(`http://${n}.test/`)}
${name("p")} a owl:DatatypeProperty .
${name("A")} a owl:${type} ;
  rdfs:label "${n}"@en ;
  rdfs:seeAlso ${name("B")} ;
  ${name("p")} "value ${n}" .
`).join("\n");

const layouts = [
  ["a prefix", (ns: string) => `@prefix ex: <${ns}> .`, (local: string) => `ex:${local}`],
  ["the empty prefix, the SPARQL way", (ns: string) => `PREFIX : <${ns}>`, (local: string) => `:${local}`],
  ["the base", (ns: string) => `@base <${ns}> .`, (local: string) => `<${local}>`],
  ["a prefix that follows the base", (ns: string) => `@base <${ns}> .\n@prefix ex: <> .`, (local: string) => `ex:${local}`],
] as const;

describe("a name that changes meaning partway through the file", () => {
  it.each(layouts)("shows each entity only its own values when %s changes", (_what, declare, name) => {
    for (const eol of ["\n", "\r\n"]) {
      const properties = pasted(declare, name, "ObjectProperty").replaceAll("\n", eol);
      const individuals = pasted(declare, name, "NamedIndividual").replaceAll("\n", eol);
      for (const n of ["one", "two"]) {
        const iri = `http://${n}.test/A`;
        const truth = new Parser().parse(properties).filter((quad) => quad.subject.value === iri);
        expect(parseBlockTriples(properties, iri)!.map(({ predicate, object }) => [predicate, object.value]))
          .toEqual(truth.map((quad) => [quad.predicate.value, quad.object.value]));

        const property = extractPropertyDetail(properties, iri)!;
        expect(property.labels).toEqual([{ value: n, lang: "en" }]);
        expect(property.seeAlsoIris).toEqual([`http://${n}.test/B`]);
        const lines = [...iterateSubjectLines(properties)].filter(({ subject }) => subject?.iri === iri);
        expect(lines.map(({ index }) => index)).toEqual([properties.split("\n").findIndex((_, i, all) => all[i + 1]?.includes(`"${n}"@en`))]);
        const individual = extractIndividualDetail(individuals, iri)!;
        expect(individual.labels).toEqual([{ value: n, lang: "en" }]);
        expect(individual.dataPropertyAssertions).toMatchObject([{ propertyIri: `http://${n}.test/p`, value: `value ${n}` }]);
      }
    }
  });

  it("still reads a file that declares a prefix after its first use", () => {
    const source = `ex:A <${RDFS}label> "one" .\n@prefix ex: <http://one.test/> .\n`;
    expect(parseBlockTriples(source, "http://one.test/A")).toHaveLength(1);
  });
});
