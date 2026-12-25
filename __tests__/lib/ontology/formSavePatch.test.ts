import { describe, expect, it } from "vitest";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { saveForm, type FormKind } from "../../helpers/entityForms";
import { graphDiff, readGraph } from "../../helpers/turtleGraph";

const NS = "http://example.org/ont#";
const LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const COMMENT = "http://www.w3.org/2000/01/rdf-schema#comment";
const HEADER = `# Synthetic ontology: not real data.
@prefix ex: <${NS}> .
@prefix my-ont.v2: <http://example.org/v2/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

`;
const KINDS: [FormKind, string][] = [
  ["class", "owl:Class"],
  ["property", "owl:ObjectProperty"],
  ["individual", "owl:NamedIndividual"],
];

/** Blocks for `ex:X`. `TYPE` stands for the type its form writes. */
const BLOCKS: [string, string][] = [
  ["comments everywhere", `# about X
ex:X a TYPE ; # reviewed
    # counsel asked for this label
    rdfs:label "X"@en , # United States
        "Iks"@pl ; # Poland
    ex:p 1 # last value
    . # end of X`],
  ["another statement on its last line", 'ex:X a TYPE ; rdfs:label "X"@en . ex:Y a owl:Class ; rdfs:label "Y"@en .'],
  ["another statement on its first line", 'ex:Y a owl:Class .  ex:X a TYPE ;\n  rdfs:label "X"@en .'],
  ["no spaces", 'ex:X a TYPE;rdfs:label"X"@en;ex:q[ex:r(1 2 3)],"b";ex:flag true.'],
  ["no space after the subject", `<${NS}X>a TYPE;rdfs:label "X"@en.`],
  ["empty and trailing semicolons", 'ex:X a TYPE ;; rdfs:label "X"@en ;\n    ;\n.'],
  ["class expressions and lists", `ex:X a TYPE ; rdfs:label "X"@en ;
    rdfs:subClassOf [ a owl:Restriction ; owl:onProperty ex:p ; # which
        owl:someValuesFrom [ owl:unionOf ( ex:A [ owl:complementOf ex:B ] ) ] ] , ex:Parent ;
    owl:equivalentClass _:other ; ex:order ( "a, b" 'c; d' "e. f" ) .
_:other a owl:Class ; owl:oneOf ( ex:one ) .`],
  ["long literals that hold Turtle", `ex:X a TYPE ; rdfs:label "X"@en ;
    skos:note """ex:Fake a owl:Class . # not a comment
  "quoted" ; rdfs:label "no" .\\"""" , '''it's ''two'' \\\\''' .`],
  ["every number form", 'ex:X a TYPE ; rdfs:label "X"@en ; ex:p 1, 1.0, 1e0, -.5, +3, 007, 1.5E-3, "1"^^xsd:integer .'],
  ["values that look alike", 'ex:X a TYPE ; rdfs:label "X"@en ; ex:p "true", true, "http://example.org/a", <http://example.org/a>, <mailto:a@example.org> .'],
  ["non-Latin names and text", 'ex:X a TYPE ; rdfs:label "概念"@zh-Hant, "مفهوم"@ar, "X"@en ; ex:属性 ex:値 ; ex:note "\\u00e9\\U0001F600", "e\u0301" .'],
  ["escaped names and dotted prefixes", 'ex:X a TYPE ; rdfs:label "X"@en ; my-ont.v2:a.b my-ont.v2:Act_\\(1998\\), ex:50%25 .'],
  ["false and typed flags", 'ex:X a TYPE ; rdfs:label "X"@en ; owl:deprecated false .'],
  ["a flag in another spelling", 'ex:X a TYPE ; rdfs:label "X"@en ; owl:deprecated "1"^^xsd:boolean .'],
  ["blank text", 'ex:X a TYPE ; rdfs:label "X"@en, ""@fr ; rdfs:comment " " ; ex:p "" .'],
  ["repeated triples", 'ex:X a TYPE, TYPE ; rdfs:label "X"@en, "X"@en ; rdfs:label "X"@EN .'],
  ["the full type predicate", 'ex:X rdf:type TYPE ; rdfs:label "X"@en .'],
  ["a type written last", 'ex:X rdfs:label "X"@en ;\n\ta TYPE .'],
  ["a space around ^^", 'ex:X a TYPE ; rdfs:label "X"@en ; ex:p "5" ^^ xsd:integer .'],
];

const documentOf = (block: string, type: string) =>
  `${HEADER}ex:Before a owl:Class .\n\n${block.replaceAll("TYPE", type)}\n\n# after\nex:After a owl:Class ; rdfs:label "After"@en .\n`;

describe.each(KINDS)("a %s save touches only what the author changed", (kind, type) => {
  describe.each([["LF", "\n"], ["CRLF", "\r\n"]])("%s", (_name, eol) => {
    const cases = BLOCKS.map(([name, block]) => [name, documentOf(block, type).replaceAll("\n", eol)] as const);

    it.each(cases)("saved as it was read: %s", (_case, source) => {
      expect(saveForm(kind, source, `${NS}X`)).toBe(source);
    });

    it.each(cases)("one label edited: %s", (_case, source) => {
      const saved = saveForm(kind, source, `${NS}X`, (fields) => {
        fields.labels.forEach((label) => {
          if (label.value === "X" && label.lang.toLowerCase() === "en") label.value = 'New "X"\\';
        });
      });
      expect(graphDiff(source, saved)).toEqual({
        lost: [`<${NS}X> <${LABEL}> "X"@en`],
        gained: [`<${NS}X> <${LABEL}> "New \\"X\\"\\\\"@en`],
      });
      // Undoing the edit gives the file back, but for a repeated triple.
      if (!source.includes('"X"@EN')) expect(saved.replace('"New \\"X\\"\\\\"@en', '"X"@en')).toBe(source);
      if (eol === "\r\n") expect(saved).not.toMatch(/[^\r]\n/);
    });

    it.each(cases)("a comment added, then taken off: %s", (_case, source) => {
      const added = saveForm(kind, source, `${NS}X`, (fields) => { fields.comments.push({ value: "Added", lang: "en" }); });
      expect(graphDiff(source, added)).toEqual({ lost: [], gained: [`<${NS}X> <${COMMENT}> "Added"@en`] });
      if (eol === "\r\n") expect(added).not.toMatch(/[^\r]\n/);
      const removed = saveForm(kind, added, `${NS}X`, (fields) => {
        fields.comments = fields.comments.filter(({ value }) => value !== "Added");
      });
      expect(readGraph(removed)).toEqual(readGraph(source));
      for (const comment of source.match(/# [a-zA-Z ]+/g) ?? []) expect(removed).toContain(comment);
    });
  });

  it.each([
    ["on one line", "ex:X rdfs:label \"X\"@en ;; a TYPE ."],
    ["with a comment between", "ex:X rdfs:label \"X\"@en ; # note\n    ; ;\n    a TYPE ."],
  ])("leaves valid Turtle when the value before a repeated semicolon goes: %s", (_case, block) => {
    const source = documentOf(block, type);
    const saved = saveForm(kind, source, `${NS}X`, (fields) => { fields.labels = []; });
    expect(graphDiff(source, saved)).toEqual({ lost: [`<${NS}X> <${LABEL}> "X"@en`], gained: [] });
    if (block.includes("# note")) expect(saved).toContain("# note");
  });

  it("stops at a missing full stop instead of overwriting the next entity", () => {
    const source = `${HEADER}ex:X a ${type} ;\n    rdfs:label "X"@en\n\nex:Next a owl:Class ;\n    rdfs:label "Next"@en .\n`;
    expect(() => relabel(kind, source)).toThrow(
      'The Turtle source is not valid near "ex:Next a owl:Class ;". A "." or ";" may be missing before it.',
    );
  });

  it("ends a last statement that has no full stop", () => {
    expect(relabel(kind, `${HEADER}ex:X a ${type} ; rdfs:label "X"@en # note`))
      .toBe(`${HEADER}ex:X a ${type} ; rdfs:label "Y"@en . # note`);
  });

  it("holds for generated entities", () => {
    const random = seeded(20261225);
    for (let round = 0; round < 150; round++) {
      const source = documentOf(generateBlock(random), type);
      expect(saveForm(kind, source, `${NS}X`), source).toBe(source);
      const saved = saveForm(kind, source, `${NS}X`, (fields) => {
        fields.labels = fields.labels.map((label) => (label.value === "X" ? { ...label, value: "Y" } : label));
      });
      expect(graphDiff(source, saved), source).toEqual({
        lost: [`<${NS}X> <${LABEL}> "X"@en`], gained: [`<${NS}X> <${LABEL}> "Y"@en`],
      });
    }
  });
});

/** Change the only label to "Y", without asking N3.js to read a source it would refuse. */
function relabel(kind: FormKind, source: string): string {
  return kind === "class"
    ? updateClassInTurtle(source, `${NS}X`, { labels: [{ value: "Y", lang: "en" }], comments: [], parent_iris: [] })
    : saveForm(kind, source, `${NS}X`, (fields) => { fields.labels[0].value = "Y"; });
}

/** A repeatable stream of numbers in [0, 1) (mulberry32). */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `ex:X` with one "X"@en label among random entries, separators, and comments. */
function generateBlock(random: () => number): string {
  const pick = <T,>(items: T[]) => items[Math.floor(random() * items.length)];
  const gap = () => pick([" ", " ", "\n    ", "\n\t", ' # a; b. c, "d\n  ', "\n\n  # <x> 'y\n  "]);
  const objects = [
    "ex:a", "ex:a.b", `<${NS}full>`, "<http://example.org/a#b;c,d.>", "_:shared", String.raw`my-ont.v2:n\,1`, "ex:名前",
    "1", "-2.50", "3e-4", "true", "false", '"plain"', '"tag"@en-GB', String.raw`"a \"q\" ; . , # \\"`, `'single "'`,
    '"2020-01-01"^^xsd:date', '"""long\n ex:X a ex:Y .\n"" end"""', "'''it's'''@fr",
    "[]", '[ ex:q ex:r, 1 ; ex:s ( 1 [ ex:t "]" ] ) ]', '( "a)" ex:b )',
  ];
  const entries = Array.from({ length: 1 + Math.floor(random() * 6) }, () => {
    const predicate = pick(["ex:p", "ex:q", "skos:note", "skos:altLabel", "rdfs:seeAlso", "<http://example.org/p>", "owl:versionInfo"]);
    const list = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(objects));
    return `${predicate}${gap()}${list.join(`${gap()},${gap()}`)}`;
  });
  entries.splice(Math.floor(random() * entries.length), 0, `rdfs:label${gap()}"X"@en`);
  entries.splice(Math.floor(random() * entries.length), 0, "a TYPE");
  return `ex:X${gap()}${entries.join(`${gap()};${gap()}`)}${gap()}.`;
}
