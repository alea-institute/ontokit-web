/**
 * Turtle source manipulation for property updates.
 *
 * Generates and replaces property blocks in Turtle source text.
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
  parseSteadyDeclarations,
  reverseMap,
  toTurtle,
  literal,
  annotationObject,
  isStructuralObjectText,
  OWL_DEPRECATED_IRI,
  RDF_TYPE_IRI,
} from "@/lib/ontology/turtleUtils";
import { carriedEntries, holdsIri, isPlainText, isTrue, pruneOrphanedAxioms, withoutSettledFlag } from "@/lib/ontology/carriedTriples";
import { patchStatements } from "@/lib/ontology/turtleBlockPatch";
import { blockText, entriesOf, parseStatements } from "@/lib/ontology/turtleStatement";
import { statementsAbout, type ParsedObject } from "@/lib/ontology/turtleBlockParser";
import {
  extractPropertyDetail,
  type ParsedPropertyDetail,
  type PropertyType,
} from "@/lib/ontology/entityDetailExtractors";

// ── Types ─────────────────────────────────────────────────────────────

export interface TurtlePropertyUpdateData {
  propertyType: PropertyType;
  labels: LocalizedString[];
  comments: LocalizedString[];
  definitions: LocalizedString[];
  domainIris: string[];
  rangeIris: string[];
  parentIris: string[];
  inverseOf: string | null;
  characteristics: string[]; // Full IRIs of owl:FunctionalProperty etc.
  annotations?: AnnotationUpdate[];
  deprecated?: boolean;
  equivalentIris?: string[];
  disjointIris?: string[];
  seeAlsoIris?: string[];
  isDefinedByIris?: string[];
}

// ── OWL type mappings ─────────────────────────────────────────────────

const PROPERTY_TYPE_MAP: Record<PropertyType, string> = {
  object: "http://www.w3.org/2002/07/owl#ObjectProperty",
  data: "http://www.w3.org/2002/07/owl#DatatypeProperty",
  annotation: "http://www.w3.org/2002/07/owl#AnnotationProperty",
};

const CHARACTERISTIC_CURIE_MAP: Record<string, string> = {
  "http://www.w3.org/2002/07/owl#FunctionalProperty": "owl:FunctionalProperty",
  "http://www.w3.org/2002/07/owl#InverseFunctionalProperty": "owl:InverseFunctionalProperty",
  "http://www.w3.org/2002/07/owl#TransitiveProperty": "owl:TransitiveProperty",
  "http://www.w3.org/2002/07/owl#SymmetricProperty": "owl:SymmetricProperty",
  "http://www.w3.org/2002/07/owl#AsymmetricProperty": "owl:AsymmetricProperty",
  "http://www.w3.org/2002/07/owl#ReflexiveProperty": "owl:ReflexiveProperty",
  "http://www.w3.org/2002/07/owl#IrreflexiveProperty": "owl:IrreflexiveProperty",
};

/** Blank nodes and collections are carried from the existing block, never written from the form. */
function namedIris(iris: string[]): string[] {
  return iris.filter((iri) => !isStructuralObjectText(iri));
}

// ── Block generator ───────────────────────────────────────────────────

function genPropertyBlock(
  iri: string,
  data: TurtlePropertyUpdateData,
  rev: Map<string, string>,
  writesKind: boolean,
  carriedPredicateObjects: string[],
): string {
  const subject = toTurtle(iri, rev);
  const po: string[] = [];

  // rdf:type — the property kind, if there is one to write, and the characteristics on one line
  const typeTokens = writesKind ? [toTurtle(PROPERTY_TYPE_MAP[data.propertyType], rev)] : [];
  for (const ch of data.characteristics) {
    const curie = CHARACTERISTIC_CURIE_MAP[ch];
    if (curie) typeTokens.push(toTurtle(ch, rev));
  }
  if (typeTokens.length) po.push(`a ${typeTokens.join(", ")}`);

  if (data.deprecated) {
    po.push(`${toTurtle("http://www.w3.org/2002/07/owl#deprecated", rev)} true`);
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

  for (const d of namedIris(data.domainIris)) {
    po.push(`${toTurtle("http://www.w3.org/2000/01/rdf-schema#domain", rev)} ${toTurtle(d, rev)}`);
  }

  for (const r of namedIris(data.rangeIris)) {
    po.push(`${toTurtle("http://www.w3.org/2000/01/rdf-schema#range", rev)} ${toTurtle(r, rev)}`);
  }

  for (const p of namedIris(data.parentIris)) {
    po.push(`${toTurtle("http://www.w3.org/2000/01/rdf-schema#subPropertyOf", rev)} ${toTurtle(p, rev)}`);
  }

  if (data.inverseOf && !isStructuralObjectText(data.inverseOf)) {
    po.push(`${toTurtle("http://www.w3.org/2002/07/owl#inverseOf", rev)} ${toTurtle(data.inverseOf, rev)}`);
  }

  if (data.equivalentIris) {
    for (const e of namedIris(data.equivalentIris)) {
      po.push(`${toTurtle("http://www.w3.org/2002/07/owl#equivalentProperty", rev)} ${toTurtle(e, rev)}`);
    }
  }

  if (data.disjointIris) {
    for (const d of namedIris(data.disjointIris)) {
      po.push(`${toTurtle("http://www.w3.org/2002/07/owl#propertyDisjointWith", rev)} ${toTurtle(d, rev)}`);
    }
  }

  if (data.seeAlsoIris) {
    for (const s of namedIris(data.seeAlsoIris)) {
      po.push(`${toTurtle(SEE_ALSO_IRI, rev)} ${toTurtle(s, rev)}`);
    }
  }

  if (data.isDefinedByIris) {
    for (const d of namedIris(data.isDefinedByIris)) {
      po.push(`${toTurtle(IS_DEFINED_BY_IRI, rev)} ${toTurtle(d, rev)}`);
    }
  }

  if (data.annotations) {
    for (const ann of data.annotations) {
      const prop = toTurtle(ann.property_iri, rev);
      for (const v of ann.values) {
        if (!v.value.trim()) continue;
        po.push(`${prop} ${annotationObject(v, rev)}`);
      }
    }
  }

  po.push(...carriedPredicateObjects);

  return blockText(subject, po);
}

const OWL_INVERSE_OF_IRI = "http://www.w3.org/2002/07/owl#inverseOf";

/** Object lists the form holds as named IRIs, by predicate. */
const IRI_FIELDS: Record<string, keyof TurtlePropertyUpdateData> = {
  "http://www.w3.org/2000/01/rdf-schema#domain": "domainIris",
  "http://www.w3.org/2000/01/rdf-schema#range": "rangeIris",
  "http://www.w3.org/2000/01/rdf-schema#subPropertyOf": "parentIris",
  "http://www.w3.org/2002/07/owl#equivalentProperty": "equivalentIris",
  "http://www.w3.org/2002/07/owl#propertyDisjointWith": "disjointIris",
  [SEE_ALSO_IRI]: "seeAlsoIris",
  [IS_DEFINED_BY_IRI]: "isDefinedByIris",
};

/**
 * Which existing triples the form speaks for, and so may change or remove.
 * Everything else about the property is carried through the save.
 */
function heldByForm(data: TurtlePropertyUpdateData, detail: ParsedPropertyDetail | null) {
  // A predicate the form could not hold keeps its existing triples even if a
  // value for it arrives anyway (the annotation picker, a suggestion).
  const locked = new Set(detail?.lockedAnnotationIris);
  const annotated = new Set(data.annotations?.map(({ property_iri }) => property_iri).filter((iri) => !locked.has(iri)));
  const primaryTypes = Object.values(PROPERTY_TYPE_MAP);

  return (predicate: string, object: ParsedObject): boolean => {
    // The writer skips a blank value, so it has to be carried.
    if (object.type === "literal" && !object.value.trim()) return false;
    switch (predicate) {
      case RDF_TYPE_IRI: {
        const type = String(object.value);
        if (type in CHARACTERISTIC_CURIE_MAP) return true;
        // Two property types at once: the form shows one, so keep the other
        // until the author picks a different type.
        return primaryTypes.includes(type)
          && (data.propertyType !== detail?.propertyType || type === PROPERTY_TYPE_MAP[data.propertyType]);
      }
      case LABEL_IRI:
      case COMMENT_IRI:
      case DEFINITION_IRI:
        return isPlainText(object);
      case OWL_DEPRECATED_IRI:
        return data.deprecated !== undefined && (isTrue(object) || data.deprecated);
      case OWL_INVERSE_OF_IRI:
        return object.value === detail?.inverseOf && holdsIri(data.inverseOf ? [data.inverseOf] : [], object);
    }
    if (predicate in IRI_FIELDS) return holdsIri(data[IRI_FIELDS[predicate]] as string[] | undefined, object);
    return annotated.has(predicate);
  };
}

// ── Public API ────────────────────────────────────────────────────────

/**
 * Update a property definition in Turtle source text.
 *
 * @throws Error if the property block cannot be found in the source
 */
export function updatePropertyInTurtle(
  source: string,
  propertyIri: string,
  data: TurtlePropertyUpdateData,
): string {
  const declarations = parseSteadyDeclarations(source);
  const statements = statementsAbout(source, propertyIri);
  if (statements.length === 0) {
    throw new Error(
      `Could not find property "${propertyIri}" in ontology source.`,
    );
  }

  const parsed = parseStatements(statements, declarations);
  const existing = entriesOf(parsed);
  const settled = withoutSettledFlag(data, existing);
  const detail = extractPropertyDetail(source, propertyIri);
  const newBlock = genPropertyBlock(
    propertyIri,
    settled,
    reverseMap(declarations.prefixes),
    // An `rdf:Property` states no kind. Unless the author picked one, neither does the save.
    !detail?.kindAssumed || data.propertyType !== detail.propertyType,
    carriedEntries(existing, heldByForm(settled, detail)),
  );
  return pruneOrphanedAxioms(
    patchStatements(source, parsed, newBlock, declarations),
    propertyIri,
    { existing, newBlock },
    declarations,
  );
}
