/**
 * What a Turtle document says, read by N3.js instead of by this repository's
 * own parser, so a test cannot pass because the reader and the writer share a
 * mistake.
 */

import { Parser, type Quad, type Term } from "n3";

const quoted = (value: string) => JSON.stringify(value);

/**
 * Every triple of the document, one line each, sorted.
 *
 * A blank node is named by what it says rather than by its label, so two
 * documents that differ only in blank node labels compare equal. That is
 * exact for the trees `[ … ]` and `( … )` write.
 */
export function readGraph(source: string): string[] {
  const quads: Quad[] = new Parser({ format: "text/turtle", baseIRI: "http://document.test/file.ttl" }).parse(source);
  const bySubject = new Map<string, Quad[]>();
  for (const quad of quads) {
    if (quad.subject.termType !== "BlankNode") continue;
    bySubject.set(quad.subject.value, [...(bySubject.get(quad.subject.value) ?? []), quad]);
  }
  const names = new Map<string, string>();
  const nameOf = (term: Term, path: string[] = []): string => {
    if (term.termType === "NamedNode") return `<${term.value}>`;
    if (term.termType === "Literal") {
      return `${quoted(term.value)}${term.language ? `@${term.language.toLowerCase()}` : `^^<${term.datatype.value}>`}`;
    }
    const known = names.get(term.value);
    if (known) return known;
    if (path.includes(term.value)) return `[cycle ${path.length - path.indexOf(term.value)}]`;
    const next = [...path, term.value];
    const name = `[${(bySubject.get(term.value) ?? [])
      .map(({ predicate, object }) => `${nameOf(predicate)} ${nameOf(object, next)}`)
      .sort()
      .join(" ; ")}]`;
    if (path.length === 0) names.set(term.value, name);
    return name;
  };
  // A set: repeating a triple says nothing new.
  return [...new Set(quads.map((q) => `${nameOf(q.subject)} ${nameOf(q.predicate)} ${nameOf(q.object)}`))].sort();
}

/** The triples `after` lost and gained. Both are empty when the documents say the same thing. */
export function graphDiff(before: string, after: string): { lost: string[]; gained: string[] } {
  const was = readGraph(before);
  const is = readGraph(after);
  const [wasSet, isSet] = [new Set(was), new Set(is)];
  return { lost: was.filter((t) => !isSet.has(t)), gained: is.filter((t) => !wasSet.has(t)) };
}
