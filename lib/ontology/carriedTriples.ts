/**
 * What a form save must leave in place.
 *
 * A save describes an entity from the form. Whatever the form does not hold (a
 * class expression, an extra type, a typed comment) has to join that
 * description from the existing statement, or the save deletes it unseen.
 */

import { parseObjectTerm, resolveTerm, type ParsedObject } from "@/lib/ontology/turtleBlockParser";
import { objectKey, parseStatement, XSD_BOOLEAN, XSD_STRING, type Entry } from "@/lib/ontology/turtleStatement";
import {
  escapeRegex,
  iriTurtleForms,
  isStructuralObjectText,
  iterateStatements,
  parseExistingTurtleBlock,
  splitObjectList,
  OWL_ANNOTATED_PROPERTY_IRI,
  OWL_ANNOTATED_SOURCE_IRI,
  OWL_ANNOTATED_TARGET_IRI,
  OWL_AXIOM_IRI,
  OWL_DEPRECATED_IRI,
  RDF_TYPE_IRI,
  type ParsedDeclarations,
} from "@/lib/ontology/turtleUtils";


/** An IRI the form can show and write back, unlike a blank node or collection. */
export function isNamedIri(object: ParsedObject): boolean {
  return object.type === "iri" && !isStructuralObjectText(object.value);
}

/**
 * Whether a list of IRIs from the form settles this object: written back from
 * the list, or taken off it by the author. A blank node or collection still on
 * the list was shown but cannot be written back. An absent list settles nothing.
 */
export function holdsIri(listed: string[] | undefined, object: ParsedObject): boolean {
  if (!listed || object.type !== "iri") return false;
  return isNamedIri(object) || !listed.includes(object.value);
}

/** A literal a value-and-language field holds in full. */
export function isPlainText(object: ParsedObject): boolean {
  return object.type === "literal" && (!object.datatype || object.datatype === XSD_STRING);
}

/** `true` in any spelling. */
export function isTrue(object: ParsedObject): boolean {
  if (object.type === "boolean") return object.value;
  return object.type === "literal" && object.datatype === XSD_BOOLEAN && /^(?:true|1)$/.test(object.value.trim());
}

/**
 * The data without a `deprecated` the source already agrees with, however
 * it spells it, so a save leaves that spelling alone.
 */
export function withoutSettledFlag<T extends { deprecated?: boolean }>(data: T, entries: Entry[]): T {
  const deprecated = entries.some(({ predicateIri, objects }) =>
    predicateIri === OWL_DEPRECATED_IRI && objects.some(({ object }) => isTrue(object)));
  return data.deprecated === deprecated ? { ...data, deprecated: undefined } : data;
}

/**
 * The predicate-object pairs of an entity that the form does not speak for:
 * every object for which `isHeld` is false. A save has to leave them in place.
 */
export function carriedEntries(
  entries: Entry[],
  isHeld: (predicateIri: string, object: ParsedObject) => boolean,
): string[] {
  return entries.flatMap(({ predicate, predicateIri, objects }) =>
    objects.filter(({ object }) => !isHeld(predicateIri, object)).map(({ token }) => `${predicate.text} ${token.text}`));
}

function tripleKeys(entries: Entry[]): string[] {
  return entries.flatMap(({ predicateIri, objects }) => objects.map(({ key }) => `${predicateIri} ${key}`));
}

/**
 * Drop the `owl:Axiom` annotations of values a save deleted.
 *
 * An axiom goes only when it annotates a value that `subjectIri` had among
 * its `existing` entries and lacks in `newBlock`. Terms compare by meaning, so an axiom
 * may quote a literal differently from the block. An axiom that shares a line
 * with other content stays rather than risk erasing that content.
 */
export function pruneOrphanedAxioms(
  source: string,
  subjectIri: string,
  { existing, newBlock }: { existing: Entry[]; newBlock: string },
  declarations: ParsedDeclarations,
): string {
  const kept = new Set(tripleKeys(parseStatement(newBlock, declarations).entries));
  const deleted = new Set(tripleKeys(existing).filter((triple) => !kept.has(triple)));
  if (deleted.size === 0) return source;

  const { prefixes, base } = declarations;
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- forms are quoted by escapeRegex before interpolation
  const mentionsAxiom = new RegExp(iriTurtleForms(OWL_AXIOM_IRI, prefixes, base).map(escapeRegex).join("|"), "u");
  if (!mentionsAxiom.test(source)) return source;

  const lines = source.split("\n");
  const remove = new Set<number>();

  for (const statement of iterateStatements(source)) {
    if (!statement.startsLine || !statement.endsLine || !mentionsAxiom.test(statement.text)) continue;
    const axiom = axiomParts(statement.text, declarations);
    if (axiom?.source !== subjectIri) continue;
    if (!axiom.property || !axiom.targets.length) continue;
    if (!axiom.targets.every((target) => deleted.has(`${axiom.property} ${target}`))) continue;

    for (let line = statement.startLine; line <= statement.endLine; line++) remove.add(line);
    const next = statement.endLine + 1;
    if (next < lines.length && lines[next].trim() === "") remove.add(next);
  }
  return remove.size === 0 ? source : lines.filter((_, index) => !remove.has(index)).join("\n");
}

/** What an `owl:Axiom` statement annotates, whether written `[] a …` or `[ a … ] .`. */
function axiomParts(statement: string, { prefixes, base }: ParsedDeclarations) {
  const body = statement.replace(/\.\s*$/, "").trim();
  const inner = /^\[\s*\]/.test(body) ? body.replace(/^\[\s*\]/, "")
    : body.startsWith("[") ? body.replace(/^\[/, "").replace(/\]\s*$/, "")
    : body.replace(/^(?:<[^>]*>|\S+)/, "");
  const parts = { isAxiom: false, source: "", property: "", targets: [] as string[] };
  // The parser expects a subject; which one is irrelevant here.
  for (const { predicate, text } of parseExistingTurtleBlock(`_:axiom ${inner}`).predicateObjects) {
    const predicateIri = predicate === "a" ? RDF_TYPE_IRI : resolveTerm(predicate, prefixes, base);
    for (const item of splitObjectList(text.slice(predicate.length))) {
      const object = parseObjectTerm(item, prefixes, base);
      if (predicateIri === RDF_TYPE_IRI && object.value === OWL_AXIOM_IRI) parts.isAxiom = true;
      if (predicateIri === OWL_ANNOTATED_SOURCE_IRI) parts.source = String(object.value);
      if (predicateIri === OWL_ANNOTATED_PROPERTY_IRI) parts.property = String(object.value);
      if (predicateIri === OWL_ANNOTATED_TARGET_IRI) {
        // Two `[…]` with the same text are two nodes, so the text cannot tell which one this is.
        if (/^[[(]/.test(item)) return null;
        parts.targets.push(objectKey(object));
      }
    }
  }
  return parts.isAxiom ? parts : null;
}
