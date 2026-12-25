/**
 * What a form save must leave in place.
 *
 * A save regenerates an entity's block from the form. Whatever the form does
 * not hold (a class expression, an extra type, a typed comment) has to be
 * carried over from the existing block, or the save deletes it unseen.
 */

import { parseBlockText, parseObjectTerm, resolveTerm, type ParsedObject } from "@/lib/ontology/turtleBlockParser";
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
  RDF_TYPE_IRI,
  type ExistingTurtleBlock,
  type ParsedDeclarations,
} from "@/lib/ontology/turtleUtils";

const XSD_BOOLEAN = "http://www.w3.org/2001/XMLSchema#boolean";
const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";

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

/** Whether a comment closes the text, and so would swallow whatever is appended to that line. */
function endsInComment(text: string): boolean {
  const lastLine = text.slice(text.lastIndexOf("\n") + 1);
  return lastLine.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|<[^<>\s]*>/g, "").includes("#");
}

function joinObjects(items: string[]): string {
  return items.map((item) => (endsInComment(item) ? `${item}\n       ` : item)).join(", ");
}

/**
 * The predicate-object entries of an existing block that the regenerated one
 * must repeat: every object for which `isHeld` is false. An entry with
 * nothing held is repeated verbatim, comments included.
 */
export function carriedEntries(
  existing: ExistingTurtleBlock,
  declarations: ParsedDeclarations,
  isHeld: (predicateIri: string, object: ParsedObject) => boolean,
): string[] {
  const { prefixes, base } = declarations;
  const carried: string[] = [];
  for (const { predicate, text, leading = "" } of existing.predicateObjects) {
    const predicateIri = predicate === "a" ? RDF_TYPE_IRI : resolveTerm(predicate, prefixes, base);
    const items = splitObjectList(text.slice(predicate.length));
    const unheld = items.filter((item) => !isHeld(predicateIri, parseObjectTerm(item, prefixes, base)));
    if (unheld.length === 0) continue;
    carried.push(unheld.length === items.length ? leading + text : `${leading}${predicate} ${joinObjects(unheld)}`);
  }
  return carried;
}

/** One key per RDF literal, whatever its Turtle spelling; null for anything else. */
function literalKey(object: ParsedObject): string | null {
  if (object.type === "iri") return null;
  if (object.type === "boolean") return JSON.stringify([String(object.value), "", XSD_BOOLEAN]);
  const datatype = object.lang || object.datatype === XSD_STRING ? "" : object.datatype ?? "";
  return JSON.stringify([object.value, (object.lang ?? "").toLowerCase(), datatype]);
}

function literalTriples(block: string, declarations: ParsedDeclarations): Set<string> {
  const keys = new Set<string>();
  for (const { predicate, object } of parseBlockText(block, declarations) ?? []) {
    const key = literalKey(object);
    if (key !== null) keys.add(`${predicate} ${key}`);
  }
  return keys;
}

/**
 * Drop the `owl:Axiom` provenance of literals a save deleted.
 *
 * An axiom goes only when it annotates a literal that `subjectIri` had in
 * `oldBlock` and lacks in `newBlock`. Terms compare by meaning, so an axiom
 * may quote a literal differently from the block. An axiom that shares a line
 * with other content stays rather than risk erasing that content.
 */
export function pruneOrphanedAxioms(
  source: string,
  subjectIri: string,
  { oldBlock, newBlock }: { oldBlock: string; newBlock: string },
  declarations: ParsedDeclarations,
): string {
  const kept = literalTriples(newBlock, declarations);
  const deleted = new Set([...literalTriples(oldBlock, declarations)].filter((triple) => !kept.has(triple)));
  if (deleted.size === 0) return source;

  const { prefixes, base } = declarations;
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- forms are quoted by escapeRegex before interpolation
  const mentionsAxiom = new RegExp(iriTurtleForms(OWL_AXIOM_IRI, prefixes, base).map(escapeRegex).join("|"), "u");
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
        const key = literalKey(object);
        if (key === null) return null;
        parts.targets.push(key);
      }
    }
  }
  return parts.isAxiom ? parts : null;
}
