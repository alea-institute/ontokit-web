/**
 * Entity detail extractors — transform ParsedTriple[] into typed detail objects
 * for PropertyDetailPanel and IndividualDetailPanel.
 */

import { parseBlockTriples, type ParsedTriple } from "@/lib/ontology/turtleBlockParser";
import type { LocalizedString, AnnotationUpdate, AnnotationValue } from "@/lib/api/client";
import {
  LABEL_IRI,
  COMMENT_IRI,
  DEFINITION_IRI,
  SEE_ALSO_IRI,
  IS_DEFINED_BY_IRI,
} from "@/lib/ontology/annotationProperties";
import { isNamedIri, isPlainText, isTrue } from "@/lib/ontology/carriedTriples";
import { isIriValue } from "@/lib/ontology/turtleUtils";

// ── Well-known IRIs ───────────────────────────────────────────────────

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

// OWL property types
const OWL_OBJECT_PROPERTY = "http://www.w3.org/2002/07/owl#ObjectProperty";
const OWL_DATATYPE_PROPERTY = "http://www.w3.org/2002/07/owl#DatatypeProperty";
const OWL_ANNOTATION_PROPERTY = "http://www.w3.org/2002/07/owl#AnnotationProperty";

// OWL property characteristics
const OWL_FUNCTIONAL = "http://www.w3.org/2002/07/owl#FunctionalProperty";
const OWL_INVERSE_FUNCTIONAL = "http://www.w3.org/2002/07/owl#InverseFunctionalProperty";
const OWL_TRANSITIVE = "http://www.w3.org/2002/07/owl#TransitiveProperty";
const OWL_SYMMETRIC = "http://www.w3.org/2002/07/owl#SymmetricProperty";
const OWL_ASYMMETRIC = "http://www.w3.org/2002/07/owl#AsymmetricProperty";
const OWL_REFLEXIVE = "http://www.w3.org/2002/07/owl#ReflexiveProperty";
const OWL_IRREFLEXIVE = "http://www.w3.org/2002/07/owl#IrreflexiveProperty";

// OWL/RDFS predicates for properties
const RDFS_DOMAIN = "http://www.w3.org/2000/01/rdf-schema#domain";
const RDFS_RANGE = "http://www.w3.org/2000/01/rdf-schema#range";
const RDFS_SUB_PROPERTY_OF = "http://www.w3.org/2000/01/rdf-schema#subPropertyOf";
const OWL_INVERSE_OF = "http://www.w3.org/2002/07/owl#inverseOf";
const OWL_EQUIVALENT_PROPERTY = "http://www.w3.org/2002/07/owl#equivalentProperty";
const OWL_PROPERTY_DISJOINT_WITH = "http://www.w3.org/2002/07/owl#propertyDisjointWith";
const OWL_DEPRECATED = "http://www.w3.org/2002/07/owl#deprecated";

// OWL individual predicates
const OWL_NAMED_INDIVIDUAL = "http://www.w3.org/2002/07/owl#NamedIndividual";
const OWL_SAME_AS = "http://www.w3.org/2002/07/owl#sameAs";
const XSD_BOOLEAN = "http://www.w3.org/2001/XMLSchema#boolean";
const OWL_DIFFERENT_FROM = "http://www.w3.org/2002/07/owl#differentFrom";

export const PROPERTY_CHARACTERISTIC_TYPES = [
  { iri: OWL_FUNCTIONAL, label: "Functional" },
  { iri: OWL_INVERSE_FUNCTIONAL, label: "Inverse Functional" },
  { iri: OWL_TRANSITIVE, label: "Transitive" },
  { iri: OWL_SYMMETRIC, label: "Symmetric" },
  { iri: OWL_ASYMMETRIC, label: "Asymmetric" },
  { iri: OWL_REFLEXIVE, label: "Reflexive" },
  { iri: OWL_IRREFLEXIVE, label: "Irreflexive" },
] as const;

const CHARACTERISTIC_IRIS = new Set<string>(PROPERTY_CHARACTERISTIC_TYPES.map((c) => c.iri));

// IRIs that belong to specific sections (not general annotations)
const PROPERTY_METADATA_IRIS = new Set([
  RDF_TYPE, LABEL_IRI, COMMENT_IRI, DEFINITION_IRI,
  RDFS_DOMAIN, RDFS_RANGE, RDFS_SUB_PROPERTY_OF,
  OWL_INVERSE_OF, OWL_EQUIVALENT_PROPERTY, OWL_PROPERTY_DISJOINT_WITH,
  OWL_DEPRECATED, SEE_ALSO_IRI, IS_DEFINED_BY_IRI,
]);

const INDIVIDUAL_METADATA_IRIS = new Set([
  RDF_TYPE, LABEL_IRI, COMMENT_IRI, DEFINITION_IRI,
  OWL_SAME_AS, OWL_DIFFERENT_FROM, OWL_DEPRECATED,
  SEE_ALSO_IRI, IS_DEFINED_BY_IRI,
]);

// ── Types ─────────────────────────────────────────────────────────────

export type PropertyType = "object" | "data" | "annotation";

export interface ParsedPropertyDetail {
  /** What the source declares, or "object" when it declares none of the three. */
  propertyType: PropertyType;
  /** True when `propertyType` is only the fallback, as for a bare `rdf:Property`. */
  kindAssumed: boolean;
  labels: LocalizedString[];
  comments: LocalizedString[];
  definitions: LocalizedString[];
  annotations: AnnotationUpdate[];
  /**
   * Annotation predicates left out of `annotations` because a value would not
   * survive the form (see `groupAnnotations`). A form must not offer them, and
   * a save carries their existing triples verbatim.
   */
  lockedAnnotationIris: string[];
  domainIris: string[];
  rangeIris: string[];
  parentIris: string[];
  inverseOf: string | null;
  characteristics: string[]; // IRIs of characteristic types
  deprecated: boolean;
  equivalentIris: string[];
  disjointIris: string[];
  seeAlsoIris: string[];
  isDefinedByIris: string[];
}

export interface PropertyAssertion {
  propertyIri: string;
  targetIri?: string;
  value?: string;
  lang?: string;
  datatype?: string;
}

export interface ParsedIndividualDetail {
  labels: LocalizedString[];
  comments: LocalizedString[];
  definitions: LocalizedString[];
  annotations: AnnotationUpdate[];
  /**
   * Annotation predicates left out of `annotations` because a value would not
   * survive the form (see `groupAnnotations`). A form must not offer them, and
   * a save carries their existing triples verbatim.
   */
  lockedAnnotationIris: string[];
  typeIris: string[]; // rdf:type excluding owl:NamedIndividual
  sameAsIris: string[];
  differentFromIris: string[];
  deprecated: boolean;
  objectPropertyAssertions: PropertyAssertion[];
  dataPropertyAssertions: PropertyAssertion[];
  seeAlsoIris: string[];
  isDefinedByIris: string[];
}

// ── Helpers ───────────────────────────────────────────────────────────

function extractLiterals(triples: ParsedTriple[], predicateIri: string): LocalizedString[] {
  return triples
    // A typed literal such as rdf:HTML has no place in a text field; saves carry it.
    .filter((t) => t.predicate === predicateIri && isPlainText(t.object))
    .map((t) => {
      const obj = t.object as { type: "literal"; value: string; lang?: string };
      return { value: obj.value, lang: obj.lang || "" };
    });
}

function extractIris(triples: ParsedTriple[], predicateIri: string): string[] {
  return triples
    .filter((t) => t.predicate === predicateIri && t.object.type === "iri")
    .map((t) => (t.object as { type: "iri"; value: string }).value);
}

function extractFirstIri(triples: ParsedTriple[], predicateIri: string): string | null {
  const objects = triples.filter((t) => t.predicate === predicateIri && t.object.type === "iri").map((t) => t.object);
  const first = objects.find(isNamedIri) ?? objects[0];
  return first ? String(first.value) : null;
}

function isDeprecated(triples: ParsedTriple[]): boolean {
  return triples.some((t) => t.predicate === OWL_DEPRECATED && isTrue(t.object));
}

/**
 * Group remaining annotation triples into AnnotationUpdate[].
 *
 * The form models an annotation value as a string with a language tag or a
 * datatype, and writes an untagged, untyped value that looks like an IRI back
 * as an IRI. An IRI object therefore becomes a bare value, and a predicate
 * with any value the form would write back differently or drop (a plain
 * literal that looks like an IRI, an IRI of another scheme, a blank literal)
 * is left out, so a save carries its triples verbatim instead of rewriting them.
 *
 * `iriObjects: "assertions"` is for individuals, whose IRI objects are
 * object property assertions and are written from those instead.
 */
function groupAnnotations(
  triples: ParsedTriple[],
  excludeIris: Set<string>,
  iriObjects: "values" | "assertions" = "values",
): { annotations: AnnotationUpdate[]; locked: string[] } {
  const groups = new Map<string, AnnotationValue[]>();
  const unrepresentable = new Set<string>();

  for (const t of triples) {
    if (excludeIris.has(t.predicate)) continue;
    const obj = t.object;
    let value: AnnotationValue | null = null;
    if (obj.type === "iri") {
      if (iriObjects === "assertions") continue;
      value = isIriValue(obj.value) ? { value: obj.value, lang: "" } : null;
    } else if (obj.type === "boolean") {
      value = { value: String(obj.value), lang: "", datatype: XSD_BOOLEAN };
    } else if (obj.value.trim() && obj.datatype) {
      value = { value: obj.value, lang: "", datatype: obj.datatype };
    } else if (obj.value.trim() && (obj.lang || !isIriValue(obj.value))) {
      value = { value: obj.value, lang: obj.lang || "" };
    }
    if (!value) {
      unrepresentable.add(t.predicate);
      continue;
    }
    if (!groups.has(t.predicate)) groups.set(t.predicate, []);
    groups.get(t.predicate)!.push(value);
  }

  const annotations = Array.from(groups.entries())
    .filter(([property_iri]) => !unrepresentable.has(property_iri))
    .map(([property_iri, values]) => ({
      property_iri,
      values,
    }));
  return { annotations, locked: Array.from(unrepresentable) };
}

// ── Public API ────────────────────────────────────────────────────────

/**
 * Extract property detail from Turtle source.
 * Returns null if the property block cannot be found.
 */
export function extractPropertyDetail(
  source: string,
  propertyIri: string,
): ParsedPropertyDetail | null {
  const triples = parseBlockTriples(source, propertyIri);
  if (!triples) return null;

  // Determine property type from rdf:type triples
  const typeIris = extractIris(triples, RDF_TYPE);
  let propertyType: PropertyType = "object";
  if (typeIris.includes(OWL_DATATYPE_PROPERTY)) {
    propertyType = "data";
  } else if (typeIris.includes(OWL_ANNOTATION_PROPERTY)) {
    propertyType = "annotation";
  }

  // Extract characteristics from rdf:type
  const characteristics = typeIris.filter((iri) => CHARACTERISTIC_IRIS.has(iri));
  const grouped = groupAnnotations(triples, PROPERTY_METADATA_IRIS);

  return {
    propertyType,
    kindAssumed: propertyType === "object" && !typeIris.includes(OWL_OBJECT_PROPERTY),
    labels: extractLiterals(triples, LABEL_IRI),
    comments: extractLiterals(triples, COMMENT_IRI),
    definitions: extractLiterals(triples, DEFINITION_IRI),
    annotations: grouped.annotations,
    lockedAnnotationIris: grouped.locked,
    domainIris: extractIris(triples, RDFS_DOMAIN),
    rangeIris: extractIris(triples, RDFS_RANGE),
    parentIris: extractIris(triples, RDFS_SUB_PROPERTY_OF),
    inverseOf: extractFirstIri(triples, OWL_INVERSE_OF),
    characteristics,
    deprecated: isDeprecated(triples),
    equivalentIris: extractIris(triples, OWL_EQUIVALENT_PROPERTY),
    disjointIris: extractIris(triples, OWL_PROPERTY_DISJOINT_WITH),
    seeAlsoIris: extractIris(triples, SEE_ALSO_IRI),
    isDefinedByIris: extractIris(triples, IS_DEFINED_BY_IRI),
  };
}

/**
 * Extract individual detail from Turtle source.
 * Returns null if the individual block cannot be found.
 */
export function extractIndividualDetail(
  source: string,
  individualIri: string,
): ParsedIndividualDetail | null {
  const triples = parseBlockTriples(source, individualIri);
  if (!triples) return null;

  // Types: rdf:type excluding owl:NamedIndividual
  const allTypeIris = extractIris(triples, RDF_TYPE);
  const typeIris = allTypeIris.filter((iri) => iri !== OWL_NAMED_INDIVIDUAL);

  const objectPropertyAssertions: PropertyAssertion[] = [];
  const dataPropertyAssertions: PropertyAssertion[] = [];
  const dataPropertyIris = new Set<string>();
  const checkedPredicates = new Set<string>();

  for (const t of triples) {
    if (INDIVIDUAL_METADATA_IRIS.has(t.predicate)) continue;
    if (t.object.type === "iri") {
      objectPropertyAssertions.push({ propertyIri: t.predicate, targetIri: t.object.value });
      continue;
    }

    // A declaration provides an unambiguous classification. Keep the existing
    // annotation fallback for undeclared predicates (including imported terms).
    if (!checkedPredicates.has(t.predicate)) {
      checkedPredicates.add(t.predicate);
      const declaration = parseBlockTriples(source, t.predicate) ?? [];
      const types = extractIris(declaration, RDF_TYPE);
      if (types.includes(OWL_DATATYPE_PROPERTY) && !types.includes(OWL_ANNOTATION_PROPERTY)) {
        dataPropertyIris.add(t.predicate);
      }
    }
    if (!dataPropertyIris.has(t.predicate)) continue;
    dataPropertyAssertions.push(t.object.type === "boolean" ? {
      propertyIri: t.predicate,
      value: String(t.object.value),
      datatype: XSD_BOOLEAN,
    } : {
      propertyIri: t.predicate,
      value: t.object.value,
      lang: t.object.lang,
      datatype: t.object.datatype,
    });
  }

  const grouped = groupAnnotations(
    triples,
    new Set([...INDIVIDUAL_METADATA_IRIS, ...dataPropertyIris]),
    "assertions",
  );

  return {
    labels: extractLiterals(triples, LABEL_IRI),
    comments: extractLiterals(triples, COMMENT_IRI),
    definitions: extractLiterals(triples, DEFINITION_IRI),
    annotations: grouped.annotations,
    lockedAnnotationIris: grouped.locked,
    typeIris,
    sameAsIris: extractIris(triples, OWL_SAME_AS),
    differentFromIris: extractIris(triples, OWL_DIFFERENT_FROM),
    deprecated: isDeprecated(triples),
    objectPropertyAssertions,
    dataPropertyAssertions,
    seeAlsoIris: extractIris(triples, SEE_ALSO_IRI),
    isDefinedByIris: extractIris(triples, IS_DEFINED_BY_IRI),
  };
}
