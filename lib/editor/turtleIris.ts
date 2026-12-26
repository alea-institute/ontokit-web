/**
 * Read-only IRI lookup for the source editor: which IRI a token names, and
 * which line defines each subject.
 *
 * Hover, Ctrl+Click, the link provider, the lint worker and the "View in
 * Source" index all resolve names here, through the same declaration reader
 * the form saves use, so they agree on what a prefix means.
 */

import { commonPrefixes } from "@/lib/editor/languages/turtle";
import {
  ABSOLUTE_IRI,
  iterateCodeLines,
  declarationsAt,
  parseDeclarations,
  PN_CHARS,
  PN_CHARS_BASE,
  type CodeLine,
  type ParsedDeclarations,
  type PrefixMap,
} from "@/lib/ontology/turtleUtils";

export interface IriPosition {
  line: number;
  col: number;
  len: number;
}

// ── Prefixed names ────────────────────────────────────────────────────

// Turtle PLX: `%41` stays as written, while `\,` stands for a plain `,`.
const PLX = "%[0-9A-Fa-f]{2}|\\\\[_~.\\-!$&'()*+,;=/?#@%]";
/**
 * `prefix:local`, with an optional prefix. Dots may sit inside either part but
 * not end it, so the `.` closing a statement stays out of the name.
 */
const PREFIXED_NAME = `((?:[${PN_CHARS}](?:\\.*[${PN_CHARS}])*)?):((?:[${PN_CHARS_BASE}_:0-9]|${PLX})(?:\\.*(?:[${PN_CHARS}:]|${PLX}))*)`;
const PREFIXED_NAMES = new RegExp(PREFIXED_NAME, "gu");
const LEADING_PREFIXED_NAME = new RegExp(`^${PREFIXED_NAME}(?=[\\s<"'\\[(#]|$)`, "u");

function unescapeLocalName(local: string): string {
  return local.replace(/\\(.)/gu, "$1");
}

/** The namespace `prefix` stands for; own keys only, so `constructor:x` resolves to nothing. */
function namespaceOf(prefix: string, prefixes: PrefixMap): string | undefined {
  return Object.hasOwn(prefixes, prefix) ? prefixes[prefix] : undefined;
}

function resolveIriRef(reference: string, base: string | undefined): string | null {
  if (ABSOLUTE_IRI.test(reference)) return reference;
  return base ? base + reference : null;
}

// ── Token under the cursor ────────────────────────────────────────────

export interface EditorNamespaces extends ParsedDeclarations {
  /** Namespaces the document declares that are not well-known vocabularies. */
  internal: Set<string>;
}

/** The document's declarations, with the common vocabularies as a fallback. */
export function readEditorNamespaces(source: string): EditorNamespaces {
  const { prefixes: declared, base } = parseDeclarations(source);
  const external = new Set(commonPrefixes.map(({ namespace }) => namespace));
  const prefixes = Object.fromEntries(commonPrefixes.map(({ prefix, namespace }) => [prefix, namespace]));
  return {
    prefixes: { ...prefixes, ...declared },
    base,
    internal: new Set(Object.values(declared).filter((namespace) => !external.has(namespace))),
  };
}

/** Whether a full IRI falls under the document's base or one of its own namespaces. */
export function isInternalIri(iri: string, { base, internal }: EditorNamespaces): boolean {
  return (!!base && iri.startsWith(base)) || [...internal].some((namespace) => iri.startsWith(namespace));
}

export interface IriToken {
  /** The full IRI the token stands for. */
  iri: string;
  /** The token as written, without the angle brackets of an IRI reference. */
  text: string;
  kind: "absolute" | "relative" | "prefixed";
  /** Whether the IRI belongs to this ontology rather than an outside vocabulary. */
  isInternal: boolean;
  /** One-based columns; `endColumn` is just past the token. */
  startColumn: number;
  endColumn: number;
}

/** The resolvable IRI reference or prefixed name at a one-based column, or null. */
export function findIriAtColumn(line: string, column: number, namespaces: EditorNamespaces): IriToken | null {
  const spanOf = (match: RegExpExecArray) => {
    const startColumn = match.index + 1;
    const endColumn = startColumn + match[0].length;
    return column >= startColumn && column <= endColumn ? { startColumn, endColumn } : null;
  };

  for (const match of line.matchAll(/<([^>\s]+)>/g)) {
    const span = spanOf(match);
    if (!span) continue;
    const text = match[1];
    const iri = resolveIriRef(text, namespaces.base);
    if (iri === null) continue;
    const kind = ABSOLUTE_IRI.test(text) ? "absolute" : "relative";
    return { iri, text, kind, isInternal: isInternalIri(iri, namespaces), ...span };
  }

  for (const match of line.matchAll(PREFIXED_NAMES)) {
    const span = spanOf(match);
    const namespace = span && namespaceOf(match[1], namespaces.prefixes);
    if (!span || !namespace) continue;
    return {
      iri: namespace + unescapeLocalName(match[2]),
      text: match[0],
      kind: "prefixed",
      isInternal: namespaces.internal.has(namespace),
      ...span,
    };
  }

  return null;
}

// ── Subject index ─────────────────────────────────────────────────────

/** The IRI and spelling of the subject that opens `trimmed`, or null. */
function readSubject(trimmed: string, { prefixes, base }: ParsedDeclarations): { iri: string; text: string } | null {
  const reference = trimmed.match(/^<([^>\s]+)>/);
  if (reference) {
    // A relative IRI without a base is indexed as written.
    return { iri: resolveIriRef(reference[1], base) ?? reference[1], text: reference[0] };
  }
  const name = trimmed.match(LEADING_PREFIXED_NAME);
  const namespace = name && namespaceOf(name[1], prefixes);
  return namespace ? { iri: namespace + unescapeLocalName(name[2]), text: name[0] } : null;
}

export interface SubjectLine extends CodeLine {
  /** The subject this line opens. Null when it opens an unresolvable one. */
  subject?: { iri: string; position: IriPosition } | null;
}

/**
 * Every line of Turtle source, with the subject it opens if a statement
 * begins there. Lines, rather than whole statements, keep the index useful
 * while the author is mid-edit: a missing `.` costs one entry, not the rest.
 */
export function* iterateSubjectLines(source: string): Generator<SubjectLine> {
  const declarations = parseDeclarations(source);
  let nextLine = 0;
  for (const line of iterateCodeLines(source)) {
    const start = nextLine;
    nextLine += line.text.length + 1;
    if (!line.startsStatement) {
      yield line;
      continue;
    }
    const subject = readSubject(line.text.trim(), declarationsAt(declarations, start));
    yield {
      ...line,
      subject: subject && {
        iri: subject.iri,
        position: { line: line.index + 1, col: line.text.indexOf(subject.text) + 1, len: subject.text.length },
      },
    };
  }
}
