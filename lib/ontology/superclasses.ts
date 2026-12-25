/**
 * Whether `ancestor` is `iri` itself or sits above it, following every parent.
 * Looks up each class once, so a loop already in the ontology ends the walk.
 */
export async function isSameOrDescendant(
  iri: string,
  ancestor: string,
  parentsOf: (iri: string) => Promise<string[]>,
): Promise<boolean> {
  const seen = new Set([iri]);
  let level = [iri];
  while (level.length > 0) {
    if (seen.has(ancestor)) return true;
    const parents = (await Promise.all(level.map(parentsOf))).flat();
    level = [...new Set(parents)].filter((parent) => !seen.has(parent));
    for (const parent of level) seen.add(parent);
  }
  return false;
}
