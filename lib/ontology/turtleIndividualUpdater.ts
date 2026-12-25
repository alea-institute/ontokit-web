/**
 * Turtle source manipulation for individual (named individual) updates.
 *
 * Generates and replaces individual blocks in Turtle source text. Like the
 * class and property updaters, predicates the payload does not describe are
 * carried into the regenerated block verbatim, so a form save never destroys
 * data the form cannot show (#361).
 */

import {
  LABEL_IRI,
  COMMENT_IRI,
  DEFINITION_IRI,
  SEE_ALSO_IRI,
  IS_DEFINED_BY_IRI,
} from "@/lib/ontology/annotationProperties";
import type { LocalizedString, AnnotationUpdate } from "@/lib/api/client";
import {
  parseDeclarations,
  reverseMap,
  toTurtle,
  findBlock,
  literal,
  isIriValue,
  esc,
  parseExistingTurtleBlock,
  isStructuralObjectText,
  RDF_TYPE_IRI,
  OWL_NAMED_INDIVIDUAL_IRI,
  OWL_DEPRECATED_IRI,
  OWL_SAME_AS_IRI,
  OWL_DIFFERENT_FROM_IRI,
} from "@/lib/ontology/turtleUtils";
import { carriedEntries, holdsIri, isNamedIri, isPlainText, isTrue, pruneOrphanedAxioms } from "@/lib/ontology/carriedTriples";
import type { ParsedObject } from "@/lib/ontology/turtleBlockParser";
import {
  extractIndividualDetail,
  type ParsedIndividualDetail,
  type PropertyAssertion,
} from "@/lib/ontology/entityDetailExtractors";

// ── Types ─────────────────────────────────────────────────────────────

export interface TurtleIndividualUpdateData {
  labels: LocalizedString[];
  comments: LocalizedString[];
  definitions: LocalizedString[];
  typeIris: string[];
  sameAsIris: string[];
  differentFromIris: string[];
  objectPropertyAssertions: PropertyAssertion[];
  dataPropertyAssertions: PropertyAssertion[];
  annotations?: AnnotationUpdate[];
  deprecated?: boolean;
  seeAlsoIris?: string[];
  isDefinedByIris?: string[];
}

// ── Block generator ───────────────────────────────────────────────────

// The block parser surfaces blank-node and collection objects as pseudo-IRIs
// ("[ ... ]", "( ... )"). They cannot be regenerated from the form payload,
// so they are never written from it; the existing text is carried instead.
const isStructuralObject = isStructuralObjectText;

function dataAssertionObject(
  value: string,
  a: PropertyAssertion,
  rev: Map<string, string>,
): string {
  if (a.lang) return literal(value, a.lang);
  if (a.datatype) return `"${esc(value)}"^^${toTurtle(a.datatype, rev)}`;
  return literal(value, "");
}

function genIndividualBlock(
  iri: string,
  data: TurtleIndividualUpdateData,
  rev: Map<string, string>,
  subject = toTurtle(iri, rev),
  carriedPredicateObjects: string[] = [],
): string {
  const po: string[] = [];

  // rdf:type — owl:NamedIndividual + user types on same line
  const typeTokens = [toTurtle(OWL_NAMED_INDIVIDUAL_IRI, rev)];
  for (const t of data.typeIris) {
    if (isStructuralObject(t)) continue;
    typeTokens.push(toTurtle(t, rev));
  }
  po.push(`a ${typeTokens.join(", ")}`);

  if (data.deprecated) {
    po.push(`${toTurtle(OWL_DEPRECATED_IRI, rev)} true`);
  }

  for (const l of data.labels) {
    if (!l.value.trim()) continue;
    po.push(`${toTurtle(LABEL_IRI, rev)} ${literal(l.value, l.lang)}`);
  }

  for (const c of data.comments) {
    if (!c.value.trim()) continue;
    po.push(`${toTurtle(COMMENT_IRI, rev)} ${literal(c.value, c.lang)}`);
  }

  for (const d of data.definitions) {
    if (!d.value.trim()) continue;
    po.push(`${toTurtle(DEFINITION_IRI, rev)} ${literal(d.value, d.lang)}`);
  }

  for (const s of data.sameAsIris.filter((iri) => !isStructuralObject(iri))) {
    po.push(`${toTurtle(OWL_SAME_AS_IRI, rev)} ${toTurtle(s, rev)}`);
  }

  for (const d of data.differentFromIris.filter((iri) => !isStructuralObject(iri))) {
    po.push(`${toTurtle(OWL_DIFFERENT_FROM_IRI, rev)} ${toTurtle(d, rev)}`);
  }

  // Object property assertions
  for (const a of data.objectPropertyAssertions) {
    if (!a.targetIri || isStructuralObject(a.targetIri)) continue;
    po.push(`${toTurtle(a.propertyIri, rev)} ${toTurtle(a.targetIri, rev)}`);
  }

  // Data property assertions
  for (const a of data.dataPropertyAssertions) {
    if (!a.value) continue;
    po.push(`${toTurtle(a.propertyIri, rev)} ${dataAssertionObject(a.value, a, rev)}`);
  }

  if (data.seeAlsoIris) {
    for (const s of data.seeAlsoIris.filter((iri) => !isStructuralObject(iri))) {
      po.push(`${toTurtle(SEE_ALSO_IRI, rev)} ${toTurtle(s, rev)}`);
    }
  }

  if (data.isDefinedByIris) {
    for (const d of data.isDefinedByIris.filter((iri) => !isStructuralObject(iri))) {
      po.push(`${toTurtle(IS_DEFINED_BY_IRI, rev)} ${toTurtle(d, rev)}`);
    }
  }

  if (data.annotations) {
    for (const ann of data.annotations) {
      const prop = toTurtle(ann.property_iri, rev);
      for (const v of ann.values) {
        if (!v.value.trim()) continue;
        if (!v.lang && isIriValue(v.value)) {
          po.push(`${prop} ${toTurtle(v.value, rev)}`);
        } else {
          po.push(`${prop} ${literal(v.value, v.lang)}`);
        }
      }
    }
  }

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

// ── Preservation ──────────────────────────────────────────────────────

/** Object lists the form holds as named IRIs, by predicate. */
const IRI_FIELDS: Record<string, keyof TurtleIndividualUpdateData> = {
  [RDF_TYPE_IRI]: "typeIris",
  [OWL_SAME_AS_IRI]: "sameAsIris",
  [OWL_DIFFERENT_FROM_IRI]: "differentFromIris",
  [SEE_ALSO_IRI]: "seeAlsoIris",
  [IS_DEFINED_BY_IRI]: "isDefinedByIris",
};

/**
 * Which existing triples the form speaks for, and so may change or remove.
 *
 * Property assertions are complete lists by construction: the extractor
 * surfaces every IRI-valued triple and every declared data-property literal,
 * and the form sends back what it shows. One missing from the payload was
 * therefore deleted by the author, not hidden from them.
 */
function heldByForm(data: TurtleIndividualUpdateData, detail: ParsedIndividualDetail | null) {
  // A predicate the form could not hold keeps its existing triples even if a
  // value for it arrives anyway; the new value is written alongside them.
  const locked = new Set(detail?.lockedAnnotationIris);
  const annotated = new Set(data.annotations?.map(({ property_iri }) => property_iri).filter((iri) => !locked.has(iri)));
  const dataProperties = new Set(detail?.dataPropertyAssertions.map(({ propertyIri }) => propertyIri));

  return (predicate: string, object: ParsedObject): boolean => {
    switch (predicate) {
      case LABEL_IRI:
      case COMMENT_IRI:
      case DEFINITION_IRI:
        return isPlainText(object);
      case OWL_DEPRECATED_IRI:
        return isTrue(object) || !!data.deprecated;
    }
    if (predicate in IRI_FIELDS) return holdsIri(data[IRI_FIELDS[predicate]] as string[] | undefined, object);
    if (object.type === "iri") return isNamedIri(object);
    // The writer skips an empty value, so it has to be carried.
    if (dataProperties.has(predicate)) return object.value !== "";
    return annotated.has(predicate);
  };
}

// ── Public API ────────────────────────────────────────────────────────

/**
 * Update an individual definition in Turtle source text.
 *
 * @throws Error if the individual block cannot be found in the source
 */
export function updateIndividualInTurtle(
  source: string,
  individualIri: string,
  data: TurtleIndividualUpdateData,
): string {
  const declarations = parseDeclarations(source);
  const { prefixes, base } = declarations;
  const rev = reverseMap(prefixes);
  const lines = source.split("\n");

  const block = findBlock(lines, individualIri, prefixes, base);
  if (!block) {
    throw new Error(
      `Could not find individual "${individualIri}" in ontology source.`,
    );
  }

  const oldBlock = lines.slice(block.startLine, block.endLine + 1).join("\n");
  const existing = parseExistingTurtleBlock(oldBlock);
  const detail = extractIndividualDetail(source, individualIri);
  const newBlock = genIndividualBlock(
    individualIri,
    data,
    rev,
    existing.subject,
    carriedEntries(existing, declarations, heldByForm(data, detail)),
  );
  const before = lines.slice(0, block.startLine);
  const after = lines.slice(block.endLine + 1);

  return pruneOrphanedAxioms(
    [...before, newBlock, ...after].join("\n"),
    individualIri,
    { oldBlock, newBlock },
    declarations,
  );
}
