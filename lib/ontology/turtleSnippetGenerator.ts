/**
 * Generate valid Turtle snippets for new ontology entities.
 *
 * The snippet is appended to the Monaco editor buffer so it participates in
 * the existing undo stack and commit flow.
 */

import type { EntityType } from "./iriGeneration";
import { dominantLineEnd } from "@/lib/editor/sourceText";
import { DEFINITION_IRI } from "./annotationProperties";
import {
  assertSafeTurtleIri,
  iriTurtleForms,
  literal,
  OWL_CLASS_IRI,
  parseDeclarations,
  type PrefixMap,
} from "./turtleUtils";

// ── Types ────────────────────────────────────────────────────────────

/**
 * PROV-O provenance for an AI-generated entity (q9 decision: PROV-O).
 *
 * Persisted on the new entity as:
 * `prov:wasGeneratedBy [ a prov:Activity ;
 *    prov:wasAssociatedWith [ a prov:SoftwareAgent ; rdfs:label <model> ] ;
 *    prov:used [ a prov:Plan ; rdfs:label <promptTemplate> ] ]`
 *
 * Only entities actually minted from an accepted LLM suggestion should carry
 * this. Value-level accepts on EXISTING entities (annotations/parents/edges)
 * are deliberately NOT stamped: statement-level provenance is not expressible
 * in plain Turtle without reification, and `prov:wasGeneratedBy` on a
 * pre-existing entity would assert something false.
 */
export interface SnippetProvenance {
  /** Model id that generated the suggestion, when reported */
  model?: string;
  /** Prompt-template dispatch key (e.g., "children-v1") — persisted as a prov:Plan */
  promptTemplate?: string;
  /**
   * Emit `@prefix prov: <http://www.w3.org/ns/prov#> .` ahead of the entity
   * block. Turtle allows re-declaration, so `true` is always safe; callers
   * that can see the document source may pass `false` when the prefix is
   * already declared, to keep the source tidy. Default: true.
   */
  declarePrefix?: boolean;
}

export interface TurtleSnippetOptions {
  /** Full IRI of the new entity */
  iri: string;
  /** Human-readable label */
  label: string;
  /** Definition in the same language as the label */
  definition?: string | null;
  /** The kind of OWL entity to create */
  entityType: EntityType;
  /** If provided, adds a parent relationship (subClassOf / subPropertyOf / type) */
  parentIri?: string;
  /** Prefix alias for the ontology namespace (e.g., "ex") — enables prefixed names */
  ontologyPrefix?: string;
  /** The ontology namespace (e.g., "http://example.org/ont#") */
  ontologyNamespace?: string;
  /**
   * The Turtle text the snippet joins. Its own prefixes then write every name.
   * The snippet takes its line ends.
   * If it never declares `owl:` or `rdfs:`, the snippet does.
   */
  source?: string;
  /** If provided, persists PROV-O provenance triples on the new entity */
  provenance?: SnippetProvenance;
}

// ── Mappings ─────────────────────────────────────────────────────────

const OWL_NAMESPACE = "http://www.w3.org/2002/07/owl#";
const RDFS_NAMESPACE = "http://www.w3.org/2000/01/rdf-schema#";
const RDFS_LABEL_IRI = `${RDFS_NAMESPACE}label`;

/** Used when the caller does not say which text the snippet joins. */
const CONVENTIONAL_PREFIXES: PrefixMap = { owl: OWL_NAMESPACE, rdfs: RDFS_NAMESPACE };

const OWL_TYPE: Record<EntityType, string> = {
  class: OWL_CLASS_IRI,
  objectProperty: `${OWL_NAMESPACE}ObjectProperty`,
  dataProperty: `${OWL_NAMESPACE}DatatypeProperty`,
  annotationProperty: `${OWL_NAMESPACE}AnnotationProperty`,
  individual: `${OWL_NAMESPACE}NamedIndividual`,
};

const PARENT_PREDICATE: Record<EntityType, string> = {
  class: `${RDFS_NAMESPACE}subClassOf`,
  objectProperty: `${RDFS_NAMESPACE}subPropertyOf`,
  dataProperty: `${RDFS_NAMESPACE}subPropertyOf`,
  annotationProperty: `${RDFS_NAMESPACE}subPropertyOf`,
  individual: "a", // `rdf:type` would need an rdf: prefix the document may not declare
};

/** W3C PROV-O namespace (inline constant — no runtime dependency). */
export const PROV_NAMESPACE = "http://www.w3.org/ns/prov#";

const PROV_PREFIX_DIRECTIVE = `@prefix prov: <${PROV_NAMESPACE}> .`;

const PROV_PREFIX_DECLARATION_RE = /^[ \t]*(?:@prefix|PREFIX)[ \t]+prov:[ \t]*<([^>]*)>/gim;

/**
 * True only when the document's GOVERNING `prov:` declaration binds the W3C
 * PROV-O namespace. IRI-aware on purpose: a `prov:` prefix bound to anything
 * else (e.g. an ecclesiastical-province vocabulary) must NOT suppress our own
 * declaration, or the emitted triples would silently resolve under the wrong
 * namespace. Turtle scopes a prefix from its declaration onward, and our
 * snippets are appended at the END of the document — so the LAST declaration
 * in source order is the one that governs the appended block.
 */
export function isProvPrefixBoundToProvO(source: string): boolean {
  let lastIri: string | null = null;
  for (const match of source.matchAll(PROV_PREFIX_DECLARATION_RE)) {
    lastIri = match[1];
  }
  return lastIri === PROV_NAMESPACE;
}

// ── Helpers ──────────────────────────────────────────────────────────

/**
 * Escape a Turtle string literal: backslashes first, then quotes and the
 * control characters (\n, \r, \t) that would otherwise break the literal out
 * of its quotes. `model` / `promptTemplate` arrive from a network payload, so
 * raw newlines are a real possibility — not just user keystrokes.
 */
function escapeTurtleString(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t")
    .replace(/"/g, '\\"');
}

/**
 * Convert a full IRI to a prefixed name if one of `prefixes` allows it and
 * Turtle can write the IRI that way.  Falls back to `<full-IRI>` syntax.
 */
function toPrefixedOrFull(
  iri: string,
  prefixes: PrefixMap,
): string {
  assertSafeTurtleIri(iri);
  // A prefixed form exists only when the rest of the IRI is a legal local
  // name. In `ex:lib#Book` the `#` would comment out the rest of the line.
  const [full, prefixed] = iriTurtleForms(iri, prefixes);
  return prefixed ?? full;
}

/**
 * Build the PROV-O predicate block for an AI-generated entity.
 * Returned WITHOUT leading indentation on the first line (the caller
 * indents predicate lines uniformly).
 */
function provenanceBlock(model: string, rdfsLabel: string, promptTemplate?: string): string {
  const inner: string[] = [
    "        a prov:Activity ;",
    "        prov:wasAssociatedWith [",
    "            a prov:SoftwareAgent ;",
    `            ${rdfsLabel} "${escapeTurtleString(model)}"`,
    "        ]",
  ];
  if (promptTemplate) {
    const plan = escapeTurtleString(promptTemplate);
    inner[inner.length - 1] += " ;";
    inner.push(
      "        prov:used [",
      "            a prov:Plan ;",
      `            ${rdfsLabel} "${plan}"`,
      "        ]",
    );
  }
  return ["prov:wasGeneratedBy [", ...inner, "    ]"].join("\n");
}

// ── Generator ────────────────────────────────────────────────────────

/**
 * Produce a complete Turtle snippet for a new entity.
 *
 * Example output:
 * ```
 * ex:Foo a owl:Class ;
 *     rdfs:label "Foo"@en ;
 *     rdfs:subClassOf ex:Bar .
 * ```
 */
export function generateTurtleSnippet(options: TurtleSnippetOptions): string {
  const {
    iri,
    label,
    definition,
    entityType,
    parentIri,
    ontologyPrefix,
    ontologyNamespace,
    source,
    provenance,
  } = options;

  const declared: PrefixMap = source !== undefined ? parseDeclarations(source).prefixes : {
    ...CONVENTIONAL_PREFIXES,
    ...(ontologyPrefix && ontologyNamespace ? { [ontologyPrefix]: ontologyNamespace } : {}),
  };
  const missing = Object.entries(CONVENTIONAL_PREFIXES)
    .filter(([alias, namespace]) => !(alias in declared) && !Object.values(declared).includes(namespace));
  const prefixes = { ...declared, ...Object.fromEntries(missing) };
  const name = (target: string) => toPrefixedOrFull(target, prefixes);
  const subject = name(iri);
  const owlType = name(OWL_TYPE[entityType]);
  const language = "en";

  // Predicate list (joined with ";", terminated with ".")
  const predicates: string[] = [`${name(RDFS_LABEL_IRI)} ${literal(label, language)}`];
  // The appended snippet must work with any binding (or absence) of skos:.
  if (definition?.trim()) {
    predicates.push(`<${DEFINITION_IRI}> ${literal(definition, language)}`);
  }

  if (parentIri) {
    const predicate = PARENT_PREDICATE[entityType];
    predicates.push(`${predicate === "a" ? predicate : name(predicate)} ${name(parentIri)}`);
  }

  if (provenance?.model) {
    predicates.push(provenanceBlock(provenance.model, name(RDFS_LABEL_IRI), provenance.promptTemplate));
  }

  const lines = missing.map(([alias, namespace]) => `@prefix ${alias}: <${namespace}> .`);

  if (provenance?.model && provenance.declarePrefix !== false) {
    lines.push(PROV_PREFIX_DIRECTIVE);
  }

  lines.push(`${subject} a ${owlType} ;`);
  predicates.forEach((p, i) => {
    const terminator = i === predicates.length - 1 ? " ." : " ;";
    lines.push(`    ${p}${terminator}`);
  });

  // Leading blank line for separation, trailing newline
  const snippet = "\n" + lines.join("\n") + "\n";
  // No value holds a bare line end: each is written as an escape.
  return snippet.replace(/\n/g, dominantLineEnd(source ?? ""));
}
