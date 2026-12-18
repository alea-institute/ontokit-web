import { describe, expect, it } from "vitest";
import { parseExistingTurtleBlock } from "@/lib/ontology/turtleUtils";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";

const HEADER = `@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
`;
const FOO = "http://example.org/Foo";
const classData = { labels: [{ value: "Foo", lang: "en" }], comments: [], parent_iris: [] };

/** The triples of `subject` in `source`, as `predicate object` strings. */
function triplesOf(source: string, subject = FOO): string[] {
  return (parseBlockTriples(source, subject) ?? [])
    .map(({ predicate, object }) => {
      const value = object.type === "literal" ? `"${object.value}"${object.lang ? `@${object.lang}` : ""}` : String(object.value);
      return `${predicate} ${value}`;
    })
    .sort();
}

describe("parseExistingTurtleBlock with comments and escapes", () => {
  it("does not treat an apostrophe in a comment as a string", () => {
    const block = `ex:Foo a owl:Class ; # it's here\n    rdfs:label "Foo"@en ;\n    ex:custom "keep" .`;
    expect(parseExistingTurtleBlock(block).predicateObjects).toEqual([
      { predicate: "a", text: "a owl:Class" },
      { predicate: "rdfs:label", text: 'rdfs:label "Foo"@en', leading: "# it's here\n    " },
      { predicate: "ex:custom", text: 'ex:custom "keep"' },
    ]);
  });

  it("does not split an entry on a semicolon or period inside a comment", () => {
    const block = `ex:Foo a owl:Class ;\n    # note; see. also\n    ex:custom "keep" .`;
    expect(parseExistingTurtleBlock(block).predicateObjects.map((entry) => entry.predicate)).toEqual([
      "a",
      "ex:custom",
    ]);
  });

  it("names the predicate after a leading comment, not the comment", () => {
    const block = `ex:Foo a owl:Class ; # see: x\n    rdfs:label "Old"@en .`;
    expect(parseExistingTurtleBlock(block).predicateObjects[1]).toMatchObject({ predicate: "rdfs:label" });
  });

  it("leaves a comment after the last token out of the entry", () => {
    const block = `ex:Foo a owl:Class ;\n    ex:custom "keep" # trailing\n    ; ex:other "x" .`;
    expect(parseExistingTurtleBlock(block).predicateObjects).toEqual([
      { predicate: "a", text: "a owl:Class" },
      { predicate: "ex:custom", text: 'ex:custom "keep"' },
      { predicate: "ex:other", text: 'ex:other "x"' },
    ]);
  });

  it("honours an escaped quote just before a closing long-string delimiter", () => {
    const block = String.raw`ex:Foo a owl:Class ;
    ex:note """He said \"hi\"""" ;
    ex:keep "k" .`;
    expect(parseExistingTurtleBlock(block).predicateObjects.map((entry) => entry.predicate)).toEqual([
      "a",
      "ex:note",
      "ex:keep",
    ]);
  });

  it("keeps a local-name escape from ending an entry", () => {
    const block = String.raw`ex:Foo a owl:Class ; ex:p ex:a\;b ; ex:q "x" .`;
    expect(parseExistingTurtleBlock(block).predicateObjects).toEqual([
      { predicate: "a", text: "a owl:Class" },
      { predicate: "ex:p", text: String.raw`ex:p ex:a\;b` },
      { predicate: "ex:q", text: 'ex:q "x"' },
    ]);
  });

  it("keeps the last entry of an unterminated block", () => {
    expect(parseExistingTurtleBlock(`ex:Foo a owl:Class ;\n    ex:keep "k"`).predicateObjects).toEqual([
      { predicate: "a", text: "a owl:Class" },
      { predicate: "ex:keep", text: 'ex:keep "k"' },
    ]);
  });

  it("ignores a comment after the terminating period", () => {
    expect(parseExistingTurtleBlock(`ex:Foo a owl:Class . # done`).predicateObjects).toEqual([
      { predicate: "a", text: "a owl:Class" },
    ]);
  });
});

describe("form saves on blocks with comments and escapes", () => {
  it("keeps the triples after an apostrophe in a comment", () => {
    const source = `${HEADER}\nex:Foo a owl:Class ; # it's here\n    rdfs:label "Foo"@en ;\n    ex:custom "keep" .\n`;
    const updated = updateClassInTurtle(source, FOO, classData);
    expect(updated).toContain('ex:custom "keep"');
    expect(triplesOf(updated)).toContain('http://example.org/custom "keep"');
  });

  it("does not bring back a label the save replaced when a comment precedes it", () => {
    const source = `${HEADER}\nex:Foo a owl:Class ; # see: x\n    rdfs:label "Old"@en .\n`;
    const updated = updateClassInTurtle(source, FOO, classData);
    expect(updated).not.toContain('"Old"');
    expect(updated).toContain('rdfs:label "Foo"@en');
  });

  it("keeps the triples after an escaped quote that ends a long string", () => {
    const source = `${HEADER}\nex:Foo a owl:Class ;\n    ex:note """He said \\"hi\\"""" ;\n    ex:keep "k" .\n`;
    const updated = updateClassInTurtle(source, FOO, classData);
    expect(updated).toContain('ex:note """He said \\"hi\\""""');
    expect(updated).toContain('ex:keep "k"');
  });

  it("carries a comment written above a predicate the form does not describe", () => {
    const source = `${HEADER}\nex:Foo a owl:Class ;\n    rdfs:label "Foo"@en ;\n    # provenance: imported\n    ex:custom "keep" .\n`;
    const updated = updateClassInTurtle(source, FOO, classData);
    expect(updated).toContain('# provenance: imported\n    ex:custom "keep" .');
    expect(triplesOf(updated)).toContain('http://example.org/custom "keep"');
  });

  it("writes valid Turtle when a carried entry is followed by a comment", () => {
    const source = `${HEADER}\nex:Foo a owl:Class ;\n    ex:custom "keep" # trailing\n    ; rdfs:label "Foo"@en .\n`;
    const updated = updateClassInTurtle(source, FOO, classData);
    expect(triplesOf(updated)).toEqual(
      expect.arrayContaining(['http://example.org/custom "keep"', 'http://www.w3.org/2000/01/rdf-schema#label "Foo"@en']),
    );
    expect(updated).not.toMatch(/# trailing.*[;.]\s*$/mu);
  });

  it("keeps a commented property's carried triples on a property save", () => {
    const source = `${HEADER}\nex:Foo a owl:ObjectProperty ; # it's a property\n    rdfs:label "Foo"@en ;\n    ex:custom "keep" .\n`;
    const updated = updatePropertyInTurtle(source, FOO, {
      propertyType: "object",
      labels: [{ value: "Foo", lang: "en" }],
      comments: [],
      definitions: [],
      domainIris: [],
      rangeIris: [],
      parentIris: [],
      inverseOf: null,
      characteristics: [],
    });
    expect(updated).toContain('ex:custom "keep"');
  });

  it("keeps a commented individual's carried triples on an individual save", () => {
    const source = `${HEADER}\nex:Foo a owl:NamedIndividual ; # it's an individual\n    rdfs:label "Foo"@en ;\n    ex:custom "keep" .\n`;
    const updated = updateIndividualInTurtle(source, FOO, {
      labels: [{ value: "Foo", lang: "en" }],
      comments: [],
      definitions: [],
      typeIris: [],
      sameAsIris: [],
      differentFromIris: [],
      objectPropertyAssertions: [],
      dataPropertyAssertions: [],
    });
    expect(updated).toContain('ex:custom "keep"');
  });
});
