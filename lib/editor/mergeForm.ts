/**
 * Three-way merge of a form's fields: `base` as loaded, `mine` as the author
 * left it, `theirs` as saved by someone else since. Where both changed the
 * same entry, the author's version stands.
 */

interface Entry {
  value?: unknown;
  lang?: unknown;
  values?: unknown;
  targets?: unknown;
  property_iri?: unknown;
  propertyIri?: unknown;
}

const isObject = (value: unknown): value is Entry => typeof value === "object" && value !== null;

/**
 * A field's meaning, without the parts that never reach a save: blank rows,
 * groups left empty by them, and display labels that resolve later.
 */
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable).filter((item) => !isBlank(item));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== "label" && key !== "property_label")
    .map(([key, item]) => [key, comparable(item)]));
}

function isBlank(item: unknown): boolean {
  if (!isObject(item)) return false;
  const { value, values, targets } = item;
  return (typeof value === "string" && !value.trim())
    || (Array.isArray(values) && values.length === 0)
    || (Array.isArray(targets) && targets.length === 0);
}

const keyOf = (value: unknown) => JSON.stringify(comparable(value));
const same = (a: unknown, b: unknown) => keyOf(a) === keyOf(b);

/** The entries of `from` that `other` lacks, counting repeats. */
function without(from: unknown[], other: unknown[]): unknown[] {
  const left = other.map(keyOf);
  return from.filter((item) => {
    const at = left.indexOf(keyOf(item));
    if (at >= 0) left.splice(at, 1);
    return at < 0 && !isBlank(comparable(item));
  });
}

/** Remove and return the first entry that `matches`. */
function take(items: unknown[], matches: (item: unknown) => boolean): unknown {
  const at = items.findIndex(matches);
  return at < 0 ? undefined : items.splice(at, 1)[0];
}

/** Whether one text could be an edit of the other: both carry the same language, under the same property. */
const rewrites = (a: unknown) => (b: unknown) => isObject(a) && isObject(b)
  && "lang" in a && "lang" in b && !("property_iri" in a) && a.lang === b.lang && a.propertyIri === b.propertyIri;

/** Annotations and relationships: one group for each property. */
const isGroup = (item: unknown) => isObject(item) && ("values" in item || "targets" in item);

function mergeGroups(base: Entry[], mine: Entry[], theirs: Entry[]): Entry[] {
  const find = (groups: Entry[], { property_iri }: Entry) => groups.find((group) => group.property_iri === property_iri);
  const entries = (group: Entry | undefined) => (group?.values ?? group?.targets ?? []) as unknown[];
  const merged = mine.map((group) => ({
    ...group,
    [group.values ? "values" : "targets"]: mergeList(entries(find(base, group)), entries(group), entries(find(theirs, group))),
  }));
  for (const group of theirs) {
    if (find(mine, group)) continue;
    const added = without(entries(group), entries(find(base, group)));
    if (added.length > 0) merged.push({ ...group, [group.values ? "values" : "targets"]: added });
  }
  return merged;
}

function mergeList(base: unknown[], mine: unknown[], theirs: unknown[]): unknown[] {
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  if ([...mine, ...theirs].some(isGroup)) return mergeGroups(base as Entry[], mine as Entry[], theirs as Entry[]);

  const added = without(theirs, base);
  const removed = without(base, theirs);
  // The author rewrote or dropped these too. The author's version is already in `mine`.
  const alsoChanged = without(removed, mine);
  const conflicts = [...alsoChanged];
  // Both sides made the same addition, or the same rewrite.
  for (const item of without(mine, base)) {
    if (take(added, (other) => same(item, other)) !== undefined) take(conflicts, rewrites(item));
  }
  // Pair each text they removed with the one they put in its place, first to first.
  const rewritten = new Map<unknown, unknown>();
  removed.forEach((item, index) => {
    if (alsoChanged.includes(item)) {
      if (!conflicts.includes(item)) return;
      // With too few new texts to go around, they belong to the texts the author still
      // shows. Counting one as a conflict here would drop it without a word.
      const waiting = removed.slice(index + 1).filter((other) => !alsoChanged.includes(other) && rewrites(item)(other));
      if (added.filter(rewrites(item)).length <= waiting.length) return;
    }
    rewritten.set(item, take(added, rewrites(item)));
  });

  const merged = mine.flatMap((item) => {
    const gone = take(removed, (other) => same(item, other));
    if (gone === undefined) return [item];
    const next = rewritten.get(gone);
    return next === undefined ? [] : [next];
  });
  // New entries go above the blank row that ends an editable list.
  const end = merged.length > 0 && isBlank(merged[merged.length - 1]) ? merged.length - 1 : merged.length;
  merged.splice(end, 0, ...added);
  return merged;
}

/**
 * What `mine` and `theirs` both build on. Once the author has saved, that is the
 * `saved` form: compared with the older `loaded` one, the author's own save looks like
 * someone else's change, and a text extended since then would be kept twice. An answer
 * that does not hold the save yet still builds on `loaded`.
 */
export function commonBase(loaded: object, saved: object | null | undefined, theirs: object): object {
  return saved && Object.keys(mergeForm(loaded, loaded, theirs)).length > 0 ? saved : loaded;
}

/** The fields of `mine` that must change to take in `theirs`, with their merged values. */
export function mergeForm<F extends object>(base: F, mine: F, theirs: F): Partial<F> {
  const changes: Partial<F> = {};
  for (const key of Object.keys(theirs) as (keyof F)[]) {
    const [before, own, next] = [base[key], mine[key], theirs[key]];
    if (same(before, next)) continue;
    let merged: unknown = own;
    if (same(before, own)) merged = next;
    else if (Array.isArray(before) && Array.isArray(own) && Array.isArray(next)) merged = mergeList(before, own, next);
    else if (isObject(next) && isObject(own)) merged = { ...next, ...own };
    if (!same(merged, own)) changes[key] = merged as F[keyof F];
  }
  return changes;
}
