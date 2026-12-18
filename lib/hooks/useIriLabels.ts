import { useState, useEffect, useRef } from "react";
import { projectOntologyApi } from "@/lib/api/client";
import { getPreferredLabel, getLocalName } from "@/lib/utils";

/**
 * IRIs whose namespace belongs to a well-known external vocabulary will never
 * resolve via the project's class/property/individual endpoints — and the
 * project's own searchEntities endpoint won't find them either. Skipping the
 * probe for these saves a round-trip and eliminates noisy 404s in the console
 * while still letting getLocalName provide a sensible default label.
 *
 * Prefixes are listed without scheme; the matcher normalizes both http:// and
 * https:// forms so vocabularies served over either scheme are treated as the
 * same external namespace.
 */
const EXTERNAL_VOCABULARY_AUTHORITIES_AND_PATHS: readonly string[] = [
  "www.w3.org/1999/02/22-rdf-syntax-ns#",
  "www.w3.org/2000/01/rdf-schema#",
  "www.w3.org/2001/XMLSchema#",
  "www.w3.org/2002/07/owl#",
  "www.w3.org/2004/02/skos/core#",
  "purl.org/dc/elements/1.1/",
  "purl.org/dc/terms/",
  "xmlns.com/foaf/0.1/",
  "www.w3.org/ns/prov#",
];

const EMPTY_LABELS: Record<string, string> = {};

function isExternalVocabularyIri(iri: string): boolean {
  let rest: string;
  if (iri.startsWith("http://")) rest = iri.slice("http://".length);
  else if (iri.startsWith("https://")) rest = iri.slice("https://".length);
  else return false;
  for (const suffix of EXTERNAL_VOCABULARY_AUTHORITIES_AND_PATHS) {
    if (rest.startsWith(suffix)) return true;
  }
  return false;
}

/**
 * Async-resolve rdfs:labels for a set of IRIs.
 *
 * Returns a stable `Record<string, string>` that maps IRI → human-readable label.
 * Incrementally resolves new IRIs as they appear, caching previous results.
 * Cache is scoped to projectId+branch to avoid stale labels across contexts.
 */
export function useIriLabels(
  iris: string[],
  opts: {
    projectId: string;
    accessToken?: string;
    branch?: string;
    labelHints?: Record<string, string>;
  },
): Record<string, string> {
  const { projectId, accessToken, branch, labelHints } = opts;
  // Labels are tagged with the project and branch they were resolved for, so
  // a switch reads as an empty cache in the same render that switches.
  const contextKey = `${projectId}|${branch ?? ""}`;
  const [resolved, setResolved] = useState<{ key: string; map: Record<string, string> }>(
    () => ({ key: contextKey, map: {} }),
  );
  const labels = resolved.key === contextKey ? resolved.map : EMPTY_LABELS;
  const pendingRef = useRef(new Set<string>());

  useEffect(() => {
    // Deduplicate and filter already-resolved IRIs
    const unique = [...new Set(iris.filter(Boolean))];
    const unresolved = unique.filter(
      (iri) => !labels[iri] && !pendingRef.current.has(iri) && !(labelHints && labelHints[iri]),
    );
    if (unresolved.length === 0) return;

    // Mark as pending so we don't double-resolve
    const pending = pendingRef.current;
    for (const iri of unresolved) pending.add(iri);

    let cancelled = false;
    let finished = false;

    const resolve = async () => {
      const newLabels: Record<string, string> = {};

      // Batch in groups of 10 to avoid spiking concurrent requests
      for (let i = 0; i < unresolved.length; i += 10) {
        const batch = unresolved.slice(i, i + 10);
        await Promise.all(
          batch.map(async (iri) => {
            // External-vocabulary IRIs (skos, rdfs, owl, dcterms, …) live
            // outside the project ontology, so neither the class endpoint nor
            // the project search can resolve them. Skip the probe entirely
            // and let the caller fall back on getLocalName.
            if (isExternalVocabularyIri(iri)) return;

            // 1. Search by local name. searchEntities returns labels for any
            //    entity type (class / property / individual) the project knows
            //    about, so a single call resolves most internal IRIs without
            //    the 404 noise that the class endpoint produces for properties
            //    and individuals.
            try {
              const localName = getLocalName(iri);
              const result = await projectOntologyApi.searchEntities(
                projectId, localName, accessToken, branch,
              );
              const match = result.results.find(
                (r: { iri: string; label?: string }) => r.iri === iri,
              );
              if (match?.label) { newLabels[iri] = match.label; return; }
            } catch {
              // Search failed — fall through to class probe
            }

            // 2. Fallback: try the class endpoint directly. This catches IRIs
            //    that exist as classes but whose local name doesn't surface in
            //    a search (e.g. opaque IDs that getLocalName trims to noise).
            try {
              const detail = await projectOntologyApi.getClassDetail(
                projectId, iri, accessToken, branch,
              );
              const label = getPreferredLabel(detail.labels);
              if (label) { newLabels[iri] = label; return; }
            } catch {
              // Not a class either — leave unresolved; caller falls back to getLocalName.
            }
          }),
        );
      }

      finished = true;
      if (cancelled) return;
      if (Object.keys(newLabels).length > 0) {
        setResolved((prev) => ({
          key: contextKey,
          map: prev.key === contextKey ? { ...prev.map, ...newLabels } : newLabels,
        }));
      }
      for (const iri of unresolved) pending.delete(iri);
    };

    resolve();
    return () => {
      cancelled = true;
      // Release the IRIs this run will now discard, so the run that replaces
      // it requests them again instead of waiting on a result nobody keeps.
      if (!finished) for (const iri of unresolved) pending.delete(iri);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iris.join(","), projectId, accessToken, branch]);

  return labelHints ? { ...labelHints, ...labels } : labels;
}
