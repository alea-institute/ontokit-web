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

/** Where a class sits, as far as the parent picker needs to know. */
export interface ClassPlace { parent_iris: string[]; child_count?: number }

/**
 * Asks about each class once, however many walks need it, and sends at most
 * `atOnce` requests at a time. A failed answer is not kept, so a later walk asks again.
 */
export function shareLookups<T>(ask: (iri: string) => Promise<T>, atOnce = 6) {
  const answers = new Map<string, Promise<T>>();
  let waiting: { send: () => Promise<void>; drop: () => void }[] = [];
  let running = 0;

  const sendNext = () => {
    while (running < atOnce && waiting.length > 0) {
      running++;
      void waiting.shift()!.send().finally(() => { running--; sendNext(); });
    }
  };

  return {
    lookUp(iri: string): Promise<T> {
      const known = answers.get(iri);
      if (known) return known;
      const answer = new Promise<T>((resolve, reject) => {
        waiting.push({
          send: () => ask(iri).then(resolve, (error) => { answers.delete(iri); reject(error); }),
          drop: () => { answers.delete(iri); reject(new Error("No longer needed")); },
        });
      });
      answers.set(iri, answer);
      sendNext();
      return answer;
    },
    /** Forget the requests not yet sent, once nobody waits for them. */
    dropWaiting() {
      const dropped = waiting;
      waiting = [];
      for (const { drop } of dropped) drop();
    },
  };
}

type ChildrenOf = (iri: string) => Promise<{ iri: string; child_count: number }[]>;

/**
 * Every subclass of `iri`, at any depth. Null when that takes more than `atMost`
 * requests, or when a list does not match the count of its class.
 */
async function subclassesOf(iri: string, child_count: number, childrenOf: ChildrenOf, atMost = 6): Promise<Set<string> | null> {
  const found = new Set<string>();
  let level = [{ iri, child_count }];
  let sent = 0;
  while (level.length > 0) {
    sent += level.length;
    if (sent > atMost) return null;
    const lists = await Promise.all(level.map((parent) => childrenOf(parent.iri)));
    if (lists.some((list, i) => list.length !== level[i].child_count)) return null;
    const next = lists.flat().filter((child) => !found.has(child.iri) && found.add(child.iri));
    level = next.filter((child) => child.child_count > 0);
  }
  return found;
}

/**
 * Sorts out which `candidates` cannot be a parent of `iri`: those that are `iri`
 * or sit `below` it, and those whose place is `unknown` because a lookup failed.
 * Looks down from `iri` when it has few subclasses, and else up from each candidate.
 */
export async function findBelow(
  iri: string,
  candidates: string[],
  lookUp: (iri: string) => Promise<ClassPlace>,
  childrenOf?: ChildrenOf,
): Promise<{ below: Set<string>; unknown: Set<string> }> {
  const below = new Set<string>();
  const unknown = new Set<string>();
  if (candidates.length === 0) return { below, unknown };

  // Without an answer about `iri`, the walks from each candidate still settle the matter.
  const own = await lookUp(iri).catch(() => null);
  const subclasses = own?.child_count === undefined ? null
    : own.child_count === 0 ? new Set<string>()
    : childrenOf ? await subclassesOf(iri, own.child_count, childrenOf).catch(() => null) : null;
  if (subclasses) return { below: new Set(candidates.filter((candidate) => candidate === iri || subclasses.has(candidate))), unknown };

  const parentsOf = async (target: string) => (await lookUp(target)).parent_iris;
  await Promise.all(candidates.map(async (candidate) => {
    try {
      if (await isSameOrDescendant(candidate, iri, parentsOf)) below.add(candidate);
    } catch {
      unknown.add(candidate);
    }
  }));
  return { below, unknown };
}
