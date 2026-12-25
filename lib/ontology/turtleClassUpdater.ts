/**
 * Turtle source manipulation utility for class updates.
 *
 * Instead of calling a non-existent REST endpoint, this utility modifies the
 * Turtle source text directly so it can be saved via the source save endpoint.
 */

import type { LocalizedString, AnnotationUpdate } from "@/lib/api/client";
import {
  parseDeclarations,
  parseExistingTurtleBlock,
  reverseMap,
  toTurtle,
  findBlock,
  literal,
  isIriValue,
  annotationObject,
  RDF_TYPE_IRI,
  OWL_CLASS_IRI,
  OWL_DEPRECATED_IRI,
} from "@/lib/ontology/turtleUtils";
import { carriedEntries, isNamedIri, isPlainText, pruneOrphanedAxioms } from "@/lib/ontology/carriedTriples";
import { parseBlockText, type ParsedObject, type ParsedTriple } from "@/lib/ontology/turtleBlockParser";

const XSD_BOOLEAN_IRI = "http://www.w3.org/2001/XMLSchema#boolean";
const RDFS_LABEL_IRI = "http://www.w3.org/2000/01/rdf-schema#label";
const RDFS_COMMENT_IRI = "http://www.w3.org/2000/01/rdf-schema#comment";
const RDFS_SUBCLASS_IRI = "http://www.w3.org/2000/01/rdf-schema#subClassOf";
const OWL_EQUIVALENT_CLASS_IRI = "http://www.w3.org/2002/07/owl#equivalentClass";
const OWL_DISJOINT_WITH_IRI = "http://www.w3.org/2002/07/owl#disjointWith";

/** What the class detail endpoint reports for a value that has no language. */
const API_DEFAULT_LANG = "en";

/**
 * The Turtle objects for the values a class form sends under one predicate.
 *
 * The class detail endpoint reports only a value and a language, so a typed
 * literal, an IRI and an untagged literal all come back looking like English
 * text. A value the block already holds keeps the term it has there. When one
 * typed or IRI value was replaced by one new value, the new one keeps its kind.
 */
function objectsFor(values: LocalizedString[], existing: ParsedObject[], rev: Map<string, string>): string[] {
  const unclaimed = existing.filter((object) => object.type !== "iri" || isNamedIri(object));
  const claim = (matches: (object: ParsedObject) => boolean) => {
    const index = unclaimed.findIndex(matches);
    return index < 0 ? undefined : unclaimed.splice(index, 1)[0];
  };
  const langOf = (object: ParsedObject) => (object.type === "literal" ? object.lang ?? "" : "");
  const mayLackLang = ({ lang }: LocalizedString) => !lang || lang === API_DEFAULT_LANG;

  const kept = values.map((v) =>
    v.lang ? claim((o) => o.value === v.value && langOf(o).toLowerCase() === v.lang.toLowerCase()) : undefined);
  values.forEach((v, i) => {
    if (!kept[i] && mayLackLang(v)) kept[i] = claim((o) => String(o.value) === v.value && !langOf(o));
  });

  const added = values.flatMap((v, i) => (kept[i] ? [] : [i]));
  const gone = unclaimed[0];
  if (added.length === 1 && unclaimed.length === 1 && mayLackLang(values[added[0]]) && !isPlainText(gone)
    && (gone.type !== "iri" || isIriValue(values[added[0]].value))) {
    kept[added[0]] = gone;
  }

  return values.map(({ value, lang }, i) => {
    const term = kept[i];
    if (!term) return annotationObject({ value, lang }, rev);
    if (term.type === "iri") return toTurtle(value, rev);
    if (isPlainText(term)) return literal(value, langOf(term));
    return annotationObject({ value, lang: "", datatype: term.type === "boolean" ? XSD_BOOLEAN_IRI : term.datatype }, rev);
  });
}

/**
 * Which existing triples the form speaks for, and so may change or remove.
 * An absent optional field says nothing about its triples, so they stay.
 */
function heldByForm(data: TurtleClassUpdateData) {
  const annotated = new Set(data.annotations?.map(({ property_iri }) => property_iri));

  return (predicate: string, object: ParsedObject): boolean => {
    // The writer skips a blank value, so it has to be carried.
    if (object.type === "literal" && !object.value.trim()) return false;
    switch (predicate) {
      case RDF_TYPE_IRI:
        return object.value === OWL_CLASS_IRI;
      case OWL_DEPRECATED_IRI:
        return data.deprecated !== undefined;
      case RDFS_LABEL_IRI:
      case RDFS_COMMENT_IRI:
        return true;
      case RDFS_SUBCLASS_IRI:
        return isNamedIri(object);
      case OWL_EQUIVALENT_CLASS_IRI:
        return data.equivalent_iris !== undefined && isNamedIri(object);
      case OWL_DISJOINT_WITH_IRI:
        return data.disjoint_iris !== undefined && isNamedIri(object);
    }
    return annotated.has(predicate) && (object.type !== "iri" || isNamedIri(object));
  };
}

// ── Types ─────────────────────────────────────────────────────────────

export interface TurtleClassUpdateData {
  labels: LocalizedString[];
  comments: LocalizedString[];
  parent_iris: string[];
  annotations?: AnnotationUpdate[];
  deprecated?: boolean;
  equivalent_iris?: string[];
  disjoint_iris?: string[];
}

// ── Block generator ───────────────────────────────────────────────────

/**
 * Generate a complete Turtle block for a class.
 */
function genBlock(
  iri: string,
  data: TurtleClassUpdateData,
  rev: Map<string, string>,
  subject: string,
  existing: ParsedTriple[],
  carriedPredicateObjects: string[],
): string {
  const po: string[] = [];
  const addValues = (predicate: string, values: LocalizedString[]) => {
    const objects = existing.filter((t) => t.predicate === predicate).map((t) => t.object);
    for (const object of objectsFor(values.filter((v) => v.value.trim()), objects, rev)) {
      po.push(`${toTurtle(predicate, rev)} ${object}`);
    }
  };

  po.push(`a ${toTurtle(OWL_CLASS_IRI, rev)}`);

  if (data.deprecated) {
    po.push(`${toTurtle(OWL_DEPRECATED_IRI, rev)} true`);
  }

  addValues(RDFS_LABEL_IRI, data.labels);
  addValues(RDFS_COMMENT_IRI, data.comments);

  for (const p of data.parent_iris) {
    po.push(`${toTurtle(RDFS_SUBCLASS_IRI, rev)} ${toTurtle(p, rev)}`);
  }

  if (data.equivalent_iris) {
    for (const e of data.equivalent_iris) {
      po.push(`${toTurtle(OWL_EQUIVALENT_CLASS_IRI, rev)} ${toTurtle(e, rev)}`);
    }
  }

  if (data.disjoint_iris) {
    for (const d of data.disjoint_iris) {
      po.push(`${toTurtle(OWL_DISJOINT_WITH_IRI, rev)} ${toTurtle(d, rev)}`);
    }
  }

  for (const annotation of data.annotations ?? []) addValues(annotation.property_iri, annotation.values);

  po.push(...carriedPredicateObjects);

  if (po.length <= 1) {
    return `${subject} ${po[0]} .`;
  }

  const lines = [`${subject} ${po[0]} ;`];
  for (let i = 1; i < po.length; i++) {
    lines.push(`    ${po[i]}${i === po.length - 1 ? " ." : " ;"}`);
  }
  return lines.join("\n");
}

// ── Public API ────────────────────────────────────────────────────────

/**
 * Update a class definition in Turtle source text.
 *
 * Finds the class block by IRI (handling full IRIs, prefixed names, and
 * relative IRIs via @base), generates a replacement block with all
 * provided properties, and returns the modified source.
 *
 * @throws Error if the class block cannot be found in the source
 */
export function updateClassInTurtle(
  source: string,
  classIri: string,
  data: TurtleClassUpdateData,
): string {
  const declarations = parseDeclarations(source);
  const { prefixes, base } = declarations;
  const rev = reverseMap(prefixes);
  const lines = source.split("\n");

  const block = findBlock(lines, classIri, prefixes, base);
  if (!block) {
    throw new Error(
      `Could not find class "${classIri}" in ontology source. ` +
        `The class may have been added via the form and not yet committed to the source file.`,
    );
  }

  const oldBlock = lines.slice(block.startLine, block.endLine + 1).join("\n");
  const existing = parseExistingTurtleBlock(oldBlock);
  const carriedPredicateObjects = carriedEntries(existing, declarations, heldByForm(data));
  const newBlock = genBlock(
    classIri,
    data,
    rev,
    existing.subject,
    parseBlockText(oldBlock, declarations) ?? [],
    carriedPredicateObjects,
  );
  const before = lines.slice(0, block.startLine);
  const after = lines.slice(block.endLine + 1);

  return pruneOrphanedAxioms(
    [...before, newBlock, ...after].join("\n"),
    classIri,
    { oldBlock, newBlock },
    declarations,
  );
}
