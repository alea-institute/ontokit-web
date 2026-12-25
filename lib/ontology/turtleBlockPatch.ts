/**
 * Write a form save into Turtle source by touching only what changed.
 *
 * The updaters describe an entity as a freshly generated block. Pasting that
 * block over the old one also threw away what no form knows about: comments,
 * layout, line ends, the spelling of a term, and any statement sharing a line
 * with the entity. Here the generated block serves as a description only. Its
 * triples are compared with the ones in the source, and the edit covers the
 * objects that were added, replaced, or removed.
 */

import { tokenizeTurtle } from "@/lib/ontology/turtleBlockParser";
import { parseStatement, type Entry, type ParsedStatement, type PlacedObject } from "@/lib/ontology/turtleStatement";
import { RDF_TYPE_IRI, type ParsedDeclarations } from "@/lib/ontology/turtleUtils";

/** An object of the statement, with what is to become of it. */
interface PatchedObject extends PlacedObject {
  /** Turtle to write in its place. */
  replacement?: string;
  removed?: boolean;
}

interface Edit { start: number; end: number; text: string }

/** Apply edits to `text`. Deletions may overlap; an insertion lands before a deletion that starts with it. */
function applyEdits(text: string, edits: Edit[]): string {
  let result = "";
  let position = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    if (edit.start > position) result += text.slice(position, edit.start);
    result += edit.text;
    position = Math.max(position, edit.end);
  }
  return result + text.slice(position);
}

type PatchedEntry = Omit<Entry, "objects"> & { objects: PatchedObject[] };

/** An object the source has yet to state. */
interface Wanted { entry: Entry; key: string; text: string }

const survives = ({ removed }: PatchedObject) => !removed;

/**
 * Make the statements about an entity say, together, what `generated` says.
 *
 * `generated` is one complete block for the same subject. Triples both have
 * keep their bytes, and so does everything between them. Statements that
 * already say the same return `source` itself. A statement left with nothing
 * to say goes.
 *
 * @throws Error if `generated` is not well formed
 */
export function patchStatements(
  source: string,
  statements: ParsedStatement[],
  generated: string,
  declarations: ParsedDeclarations,
): string {
  const patched = statements.map(({ statement, terminated, entries }) => ({
    statement,
    terminated,
    entries: entries.map((entry): PatchedEntry => ({ ...entry, objects: entry.objects as PatchedObject[] })),
    added: [] as Wanted[],
  }));
  const wanted = parseStatement(generated, declarations).entries.flatMap((entry) =>
    entry.objects.map(({ token, key }): Wanted => ({ entry, key, text: token.text })));

  const tripleKey = (predicateIri: string, key: string) => `${predicateIri} ${key}`;
  const wantedKeys = new Set(wanted.map(({ entry, key }) => tripleKey(entry.predicateIri, key)));
  const present = new Set<string>();
  const removed = new Map<string, PatchedObject[]>();
  for (const { predicateIri, objects } of patched.flatMap(({ entries }) => entries)) {
    for (const object of objects) {
      const triple = tripleKey(predicateIri, object.key);
      if (wantedKeys.has(triple)) {
        present.add(triple);
      } else {
        object.removed = true;
        removed.set(predicateIri, [...(removed.get(predicateIri) ?? []), object]);
      }
    }
  }

  // A new value takes the place of one it displaced under the same predicate.
  const added: Wanted[] = [];
  for (const want of wanted) {
    const triple = tripleKey(want.entry.predicateIri, want.key);
    if (present.has(triple)) continue;
    present.add(triple);
    const displaced = removed.get(want.entry.predicateIri)?.shift();
    if (displaced) {
      displaced.removed = false;
      displaced.replacement = want.text;
    } else {
      added.push(want);
    }
  }

  // Any other new value joins the statement that last speaks of its predicate, or the first one left.
  const alive = patched.filter(({ entries }) => entries.some(({ objects }) => objects.some(survives)));
  for (const want of added) {
    const home = alive.filter(({ entries }) => entries.some(({ predicateIri, objects }) =>
      predicateIri === want.entry.predicateIri && objects.some(survives))).at(-1);
    (home ?? alive[0] ?? patched[0]).added.push(want);
  }

  let result = source;
  // From the end, so that earlier offsets still hold.
  for (const part of [...patched].sort((a, b) => b.statement.start - a.statement.start)) {
    const { start, end } = part.statement;
    if (part.added.length === 0 && !part.entries.some(({ objects }) => objects.some((o) => o.removed || o.replacement))) continue;
    if (part.added.length === 0 && !alive.includes(part)) result = withoutStatement(result, start, end);
    else result = result.slice(0, start) + renderPatch(source, part) + result.slice(end + 1);
  }
  return result;
}

/** Drop a statement: with its lines if it has them to itself, else only its own characters. */
function withoutStatement(source: string, start: number, end: number): string {
  const lineStart = source.lastIndexOf("\n", start - 1) + 1;
  const newline = source.indexOf("\n", end);
  const lineEnd = newline < 0 ? source.length : newline + 1;
  if (source.slice(lineStart, start).trim() === "" && source.slice(end + 1, lineEnd).trim() === "") {
    const separator = /^[^\S\n]*\n/.exec(source.slice(lineEnd, lineEnd + 80))?.[0] ?? "";
    return source.slice(0, lineStart) + source.slice(lineEnd + separator.length);
  }
  const space = /^[^\S\r\n]*/.exec(source.slice(end + 1, end + 80))![0].length;
  return source.slice(0, start) + source.slice(end + 1 + space);
}

/** The text of one statement with its edits applied. */
function renderPatch(
  source: string,
  { statement: { text }, terminated, entries, added }: {
    statement: ParsedStatement["statement"]; terminated: boolean; entries: PatchedEntry[]; added: Wanted[];
  },
): string {
  const eol = /\r\n/.test(text) || /^[^\n]*\r\n/.test(source) ? "\r\n" : "\n";
  const edits: Edit[] = [];
  const cut = (start: number, end: number) => edits.push({ start, end, text: "" });

  // Between two tokens stand only whitespace and comments. Whitespace after a
  // comment holds the line break that ends it, so it has to stay.
  const tokens = tokenizeTurtle(text);
  const tokenEnds = tokens.map(({ end }) => end);
  const spaceBefore = (start: number) => {
    let previousEnd = 0;
    for (const end of tokenEnds) {
      if (end > start) break;
      previousEnd = end;
    }
    return text.slice(previousEnd, start).includes("#") ? start : previousEnd;
  };
  const spaceAfter = (end: number) => {
    let index = end;
    while (index < text.length && /\s/.test(text[index])) index++;
    return index;
  };

  const surviving = entries.filter(({ objects }) => objects.some(survives));
  const firstSurvivor = surviving[0]?.predicate.start ?? Infinity;
  const lastSurvivor = surviving.at(-1)?.predicate.start ?? -1;
  for (const entry of entries) {
    const { objects, commas, predicate, before, after } = entry;
    const first = objects.findIndex(survives);
    if (first >= 0) {
      objects.forEach((object, index) => {
        if (object.replacement !== undefined) {
          edits.push({ start: object.token.start, end: object.token.end, text: object.replacement });
        } else if (object.removed && index < first) {
          cut(object.token.start, spaceAfter(commas[index].end));
        } else if (object.removed) {
          cut(spaceBefore(commas[index - 1].start), commas[index - 1].end);
          cut(spaceBefore(object.token.start), object.token.end);
        }
      });
      continue;
    }

    const end = objects[objects.length - 1].token.end;
    const start = spaceBefore(predicate.start);
    // Whether a comment stands between this entry and what precedes it.
    const commented = start === predicate.start;
    if (before && !commented && predicate.start > lastSurvivor) {
      // Trailing entries go with the `;` before them, so the last one kept meets the `.`.
      cut(spaceBefore(before.start), end);
    } else if (!after) {
      cut(predicate.start, end);
    } else if (commented || predicate.start < firstSurvivor) {
      cut(predicate.start, spaceAfter(after.end));
    } else {
      cut(start, after.end);
    }
  }

  // Turtle lets a `;` repeat, but none may come before the first predicate.
  for (const token of tokens) {
    if (token.text === ";" && token.start < firstSurvivor) cut(token.start, spaceAfter(token.end));
  }

  const indent = [...entries].reverse()
    .map(({ predicate }) => /\n([^\S\n]*)$/.exec(text.slice(0, predicate.start))?.[1])
    .find((space) => space) ?? "    ";
  const entryText = ({ entry, text: object }: Wanted) =>
    `${entry.predicate.text} ${object}`;
  const separator = ` ;${eol}${indent}`;

  if (surviving.length === 0) {
    // Nothing of the old statement is left to attach to.
    const last = entries[entries.length - 1];
    const span: Edit = {
      start: entries[0]?.predicate.start ?? tokenEnds[0],
      end: last ? last.objects[last.objects.length - 1].token.end : tokenEnds[0],
      text: (entries.length ? "" : " ") + added.map(entryText).join(separator),
    };
    edits.splice(0, edits.length, span);
  } else {
    const endOf = (among: typeof entries) =>
      among.flatMap(({ objects }) => objects).filter(survives).at(-1)!.token.end;
    const end = endOf(surviving);
    for (const want of added) {
      const { predicateIri } = want.entry;
      const siblings = surviving.filter((entry) => entry.predicateIri === predicateIri);
      const at = siblings.length ? endOf(siblings) : end;
      edits.push({
        start: at,
        end: at,
        // Types share one list, as serializers write them.
        text: siblings.length && predicateIri === RDF_TYPE_IRI ? `, ${want.text}` : separator + entryText(want),
      });
    }
  }

  if (!terminated) edits.push({ start: tokenEnds.at(-1)!, end: tokenEnds.at(-1)!, text: " ." });
  return applyEdits(text, edits);
}
