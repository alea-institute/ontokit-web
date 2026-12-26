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

/**
 * Which of `candidates` are `iri` itself or sit below it, so that none can be
 * its parent. Looks up each class once, and only `iri` when it has no subclass.
 */
export async function classesNotAbove(
  iri: string,
  candidates: string[],
  lookUp: (iri: string) => Promise<{ parent_iris: string[]; child_count?: number }>,
): Promise<Set<string>> {
  const found = new Map<string, ReturnType<typeof lookUp>>();
  const once = (target: string) => {
    if (!found.has(target)) found.set(target, lookUp(target));
    return found.get(target)!;
  };
  if (candidates.length === 0 || (await once(iri)).child_count === 0) {
    return new Set(candidates.filter((candidate) => candidate === iri));
  }
  const parentsOf = async (target: string) => (await once(target)).parent_iris;
  const below = await Promise.all(candidates.map((candidate) => isSameOrDescendant(candidate, iri, parentsOf)));
  return new Set(candidates.filter((_, i) => below[i]));
}
