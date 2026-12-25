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
import { parseStatement, type PlacedObject } from "@/lib/ontology/turtleStatement";
import { RDF_TYPE_IRI, type ParsedDeclarations, type TurtleStatement } from "@/lib/ontology/turtleUtils";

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

/**
 * Make `statement` say what `generated` says.
 *
 * `generated` is a complete block for the same subject. Triples both have keep
 * their bytes, and so does everything between them. A statement that already
 * says the same returns `source` itself.
 *
 * @throws Error if the statement is not well formed, since its extent, and so
 *   what a save would overwrite, cannot be trusted
 */
export function patchStatement(
  source: string,
  statement: TurtleStatement,
  generated: string,
  declarations: ParsedDeclarations,
): string {
  const { text } = statement;
  const parsed = parseStatement(text, declarations);
  const entries = parsed.entries.map((entry) => ({ ...entry, objects: entry.objects as PatchedObject[] }));
  const wanted = parseStatement(generated, declarations).entries.flatMap((entry) =>
    entry.objects.map(({ token, key }) => ({ entry, key, text: token.text })));

  const tripleKey = (predicateIri: string, key: string) => `${predicateIri} ${key}`;
  const wantedKeys = new Set(wanted.map(({ entry, key }) => tripleKey(entry.predicateIri, key)));
  const present = new Set<string>();
  const removed = new Map<string, PatchedObject[]>();
  for (const { predicateIri, objects } of entries) {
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
  const added: typeof wanted = [];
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

  const changed = added.length > 0 || entries.some(({ objects }) => objects.some((o) => o.removed || o.replacement));
  if (!changed) return source;

  const eol = /\r\n/.test(text) || /^[^\n]*\r\n/.test(source) ? "\r\n" : "\n";
  const survives = ({ removed: gone }: PatchedObject) => !gone;
  const edits: Edit[] = [];
  const cut = (start: number, end: number) => edits.push({ start, end, text: "" });

  // Between two tokens stand only whitespace and comments. Whitespace after a
  // comment holds the line break that ends it, so it has to stay.
  const tokenEnds = tokenizeTurtle(text).map(({ end }) => end);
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

  const indent = [...entries].reverse()
    .map(({ predicate }) => /\n([^\S\n]*)$/.exec(text.slice(0, predicate.start))?.[1])
    .find((space) => space) ?? "    ";
  const entryText = ({ entry, text: object }: (typeof wanted)[number]) =>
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

  if (!parsed.terminated) edits.push({ start: tokenEnds.at(-1)!, end: tokenEnds.at(-1)!, text: " ." });
  return source.slice(0, statement.start) + applyEdits(text, edits) + source.slice(statement.end + 1);
}
