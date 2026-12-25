import type { AnnotationUpdate } from "@/lib/api/client";

/**
 * The annotation groups a save should send: blank rows dropped, and empty
 * groups too, unless the entity had values when it was loaded. That empty
 * group is a deletion; a save leaves predicates it is not told about alone.
 */
export function annotationsToSave(
  edited: AnnotationUpdate[],
  loaded: Pick<AnnotationUpdate, "property_iri">[] | null | undefined,
): AnnotationUpdate[] {
  const hadValues = new Set(loaded?.map(({ property_iri }) => property_iri));
  return edited
    .map((group) => ({ ...group, values: group.values.filter(({ value }) => value.trim()) }))
    .filter(({ property_iri, values }) => values.length > 0 || hadValues.has(property_iri));
}
