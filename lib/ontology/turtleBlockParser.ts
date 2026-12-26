/**
 * Turtle block parser — extracts predicate-object pairs from a subject block.
 *
 * Given the full Turtle source and an entity IRI, finds the subject block and
 * parses all predicate-object pairs into structured data.
 */

import {
  ABSOLUTE_IRI,
  parseDeclarations,
  iterateStatements,
  type ParsedDeclarations,
  type PrefixMap,
  type TurtleStatement,
} from "@/lib/ontology/turtleUtils";

// ── Types ─────────────────────────────────────────────────────────────

export type ParsedObject =
  | { type: "iri"; value: string }
  | { type: "literal"; value: string; lang?: string; datatype?: string }
  | { type: "boolean"; value: boolean };

export interface ParsedTriple {
  predicate: string; // Full IRI
  object: ParsedObject;
}

// ── Well-known IRI mappings ───────────────────────────────────────────

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

// ── Internal helpers ──────────────────────────────────────────────────

/** Resolve a prefixed name or full IRI to a full IRI */
function resolveIri(token: string, prefixes: PrefixMap, base?: string): string {
  // Full IRI: <...>
  if (token.startsWith("<") && token.endsWith(">")) {
    const inner = token.slice(1, -1)
      .replace(/\\u([0-9A-Fa-f]{4})|\\U([0-9A-Fa-f]{8})/g, (_escape, short, long) =>
        String.fromCodePoint(Number.parseInt(short ?? long, 16)));
    return base && !ABSOLUTE_IRI.test(inner) ? base + inner : inner;
  }

  // Prefixed name: prefix:local or :local
  const colonIdx = token.indexOf(":");
  if (colonIdx >= 0) {
    const prefix = token.slice(0, colonIdx);
    const local = token.slice(colonIdx + 1);
    // `\,` in a local name stands for a plain `,`.
    if (Object.hasOwn(prefixes, prefix)) return prefixes[prefix] + local.replace(/\\(.)/g, "$1");
  }

  return token;
}

/** Parse a Turtle literal token into value/lang/datatype */
function parseLiteral(raw: string): ParsedObject {
  // Boolean literals
  if (raw === "true" || raw === "false") {
    return { type: "boolean", value: raw === "true" };
  }

  // Must start with a quote
  if (!raw.startsWith('"') && !raw.startsWith("'")) {
    // Bare number or unrecognized — treat as literal
    return { type: "literal", value: raw };
  }

  // Long strings (""" or ''')
  const isLong = raw.startsWith('"""') || raw.startsWith("'''");
  const quoteChar = raw[0];
  const quoteLen = isLong ? 3 : 1;
  const quoteStr = isLong ? quoteChar.repeat(3) : quoteChar;

  // Find the closing quote
  let i = quoteLen;
  let value = "";
  while (i < raw.length) {
    if (raw[i] === "\\") {
      const next = raw[i + 1];
      if (next === "u" || next === "U") {
        const length = next === "u" ? 4 : 8;
        const digits = raw.slice(i + 2, i + 2 + length);
        const codePoint = Number.parseInt(digits, 16);
        if (
          digits.length !== length || !/^[0-9a-f]+$/i.test(digits) ||
          codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)
        ) {
          throw new Error("Invalid Unicode escape in Turtle literal");
        }
        value += String.fromCodePoint(codePoint);
        i += 2 + length;
        continue;
      }
      switch (next) {
        case "n": value += "\n"; break;
        case "r": value += "\r"; break;
        case "t": value += "\t"; break;
        case "b": value += "\b"; break;
        case "f": value += "\f"; break;
        case "\\": value += "\\"; break;
        case '"': value += '"'; break;
        case "'": value += "'"; break;
        default: value += next || ""; break;
      }
      i += 2;
      continue;
    }

    if (raw.slice(i, i + quoteLen) === quoteStr) {
      i += quoteLen;
      break;
    }

    value += raw[i];
    i++;
  }

  // After closing quote: check for @lang or ^^datatype
  const suffix = raw.slice(i);
  if (suffix.startsWith("@")) {
    return { type: "literal", value, lang: suffix.slice(1) };
  }
  if (suffix.startsWith("^^")) {
    const dtToken = suffix.slice(2);
    return { type: "literal", value, datatype: dtToken };
  }

  return { type: "literal", value };
}

/** Index just past the quoted literal opening at `start`, without its suffix. */
function endOfString(text: string, start: number): number {
  const quote = text.startsWith(text[start].repeat(3), start) ? text[start].repeat(3) : text[start];
  for (let i = start + quote.length; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text.startsWith(quote, i)) return i + quote.length;
  }
  return text.length;
}

/** Index just past the blank node or collection opening at `start`. */
function endOfNested(text: string, start: number): number {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") i = endOfString(text, i) - 1;
    else if (c === "\\") i++;
    else if (c === "<" || c === "#") {
      const end = text.indexOf(c === "<" ? ">" : "\n", i);
      if (end < 0) return text.length;
      i = end;
    } else if (c === "[" || c === "(") depth++;
    else if ((c === "]" || c === ")") && --depth === 0) return i + 1;
  }
  return text.length;
}

/** Index just past the prefixed name, keyword or bare value at `start`. */
function endOfName(text: string, start: number): number {
  const stops = /[\s;,#"'<[\](]/;
  let end = start;
  while (end < text.length && !stops.test(text[end])) {
    // A dot can occur inside a prefixed name, but its final dot belongs
    // to the statement (including when a comment starts immediately).
    if (text[end] === "." && (end + 1 === text.length || stops.test(text[end + 1]))) break;
    end += text[end] === "\\" ? 2 : 1;
  }
  return Math.min(end, text.length);
}

/** One token of Turtle: a term, or one of `;` `,` `.`. Comments are skipped. */
export interface TurtleToken {
  /** The token as written, with no space around the `^^` of a typed literal. */
  text: string;
  /** Where it stands in the tokenized text; `end` is just past it. */
  start: number;
  end: number;
}

/** Split Turtle into terms and the `;` `,` `.` between them, with a nested `[…]` or `(…)` as one term. */
export function tokenizeTurtle(text: string): TurtleToken[] {
  const tokens: TurtleToken[] = [];
  let i = 0;

  while (i < text.length) {
    const c = text[i];

    // Skip whitespace
    if (/\s/.test(c)) { i++; continue; }

    // Comment
    if (c === "#") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }

    // Read numeric tokens before punctuation so decimal points stay in the value.
    const numeric = /^[+-]?(?:(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)[eE][+-]?[0-9]+|[0-9]*\.[0-9]+|[0-9]+)(?=$|[\s;,\]().#])/.exec(text.slice(i));
    if (numeric) {
      tokens.push({ text: numeric[0], start: i, end: i + numeric[0].length });
      i += numeric[0].length;
      continue;
    }

    // Statement terminators
    if (c === ";" || c === "," || c === ".") {
      tokens.push({ text: c, start: i, end: i + 1 });
      i++;
      continue;
    }

    // Full IRI
    if (c === "<") {
      let end = i + 1;
      while (end < text.length && text[end] !== ">") end++;
      tokens.push({ text: text.slice(i, end + 1), start: i, end: end + 1 });
      i = end + 1;
      continue;
    }

    // String literals
    if (c === '"' || c === "'") {
      const close = endOfString(text, i);
      let suffix = "";
      let end = close;
      // Consume @lang or ^^datatype
      const lang = /^@[a-zA-Z0-9-]+/.exec(text.slice(close, close + 64));
      const caret = /^\s*\^\^\s*/.exec(text.slice(close, close + 64));
      if (lang) {
        suffix = lang[0];
        end += suffix.length;
      } else if (caret) {
        const start = close + caret[0].length;
        end = text[start] === "<" ? text.indexOf(">", start) + 1 || text.length : endOfName(text, start);
        suffix = `^^${text.slice(start, end)}`;
      }

      tokens.push({ text: text.slice(i, close) + suffix, start: i, end });
      i = end;
      continue;
    }

    // Blank node [] or collection ()
    if (c === "[" || c === "(") {
      const end = endOfNested(text, i);
      tokens.push({ text: text.slice(i, end), start: i, end });
      i = end;
      continue;
    }

    // Prefixed name, keyword, or bare value
    const end = endOfName(text, i);
    if (end > i) {
      tokens.push({ text: text.slice(i, end), start: i, end });
      i = end;
    } else {
      i++;
    }
  }

  return tokens;
}

function tokenizeBlock(text: string): string[] {
  return tokenizeTurtle(text).map((token) => token.text);
}

/** Read one object token as an IRI, literal or boolean. */
export function parseObjectToken(tok: string, prefixes: PrefixMap, base?: string): ParsedObject {
  if (tok === "true" || tok === "false") return { type: "boolean", value: tok === "true" };
  if (tok.startsWith('"') || tok.startsWith("'")) {
    const literal = parseLiteral(tok);
    return literal.type === "literal" && literal.datatype
      ? { ...literal, datatype: resolveIri(literal.datatype, prefixes, base) }
      : literal;
  }
  // An empty collection is no blank node: it is the IRI `rdf:nil`.
  if (/^\(\s*\)$/.test(tok)) return { type: "iri", value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#nil" };
  // Blank nodes and collections surface as their own text (see isStructuralObjectText).
  if (tok.startsWith("[") || tok.startsWith("(")) return { type: "iri", value: tok };
  if (tok.startsWith("<") || tok.includes(":")) return { type: "iri", value: resolveIri(tok, prefixes, base) };
  const numericType = /^[+-]?[0-9]+$/.test(tok) ? "integer"
    : /^[+-]?[0-9]*\.[0-9]+$/.test(tok) ? "decimal"
    : /^[+-]?(?:[0-9]+\.[0-9]*|\.[0-9]+|[0-9]+)[eE][+-]?[0-9]+$/.test(tok) ? "double" : null;
  return numericType
    ? { type: "literal", value: tok, datatype: `http://www.w3.org/2001/XMLSchema#${numericType}` }
    : { type: "literal", value: tok };
}

// ── Public API ────────────────────────────────────────────────────────

/** The full IRI a Turtle term stands for. */
export { resolveIri as resolveTerm };

/** Parse the text of a single object, ignoring comments around it. */
export function parseObjectTerm(text: string, prefixes: PrefixMap, base?: string): ParsedObject {
  return parseObjectToken(tokenizeBlock(text)[0] ?? "", prefixes, base);
}

/** The first term of a statement: `<…>`, or a prefixed name up to a character no name can hold. */
const SUBJECT = /^(?:<[^>]*>|(?:\\[^]|[^\s\\;,#"'<[\](])+)/;

interface SubjectIndex {
  source: string;
  declarations: ParsedDeclarations;
  statements: Map<string, TurtleStatement[]>;
}

// Opening and saving a form look up the entity, then each property it uses.
// A scan per lookup took seconds on a large file, so the last text's is kept.
let latest: SubjectIndex | undefined;

function subjectIndex(source: string): SubjectIndex {
  if (latest?.source === source) return latest;
  const declarations = parseDeclarations(source);
  const statements = new Map<string, TurtleStatement[]>();
  for (const statement of iterateStatements(source)) {
    const subject = SUBJECT.exec(statement.text)?.[0];
    if (!subject) continue;
    const iri = resolveIri(subject, declarations.prefixes, declarations.base);
    const known = statements.get(iri);
    if (known) known.push(statement);
    else statements.set(iri, [statement]);
  }
  latest = { source, declarations, statements };
  return latest;
}

/**
 * Every statement about `iri`, in source order. Turtle lets an entity be
 * described in several places, and all of them count.
 */
export function statementsAbout(source: string, iri: string): TurtleStatement[] {
  return subjectIndex(source).statements.get(iri) ?? [];
}

/**
 * Parse all predicate-object pairs the Turtle source states about an entity.
 *
 * Returns null if the source has no statement about it.
 */
export function parseBlockTriples(
  source: string,
  entityIri: string,
): ParsedTriple[] | null {
  const statements = statementsAbout(source, entityIri);
  const { declarations } = subjectIndex(source);
  return statements.length === 0 ? null
    : statements.flatMap(({ text }) => parseBlockText(text, declarations) ?? []);
}

/** Parse the triples of one subject block, given the document's declarations. */
export function parseBlockText(blockText: string, { prefixes, base }: ParsedDeclarations): ParsedTriple[] | null {
  // Remove the subject token(s) — find the first predicate position
  // The subject is the first token, so skip past it
  const tokens = tokenizeBlock(blockText);
  if (tokens.length === 0) return null;

  // Skip the subject token (first non-separator token)
  let startIdx = 0;
  if (tokens[startIdx] !== ";" && tokens[startIdx] !== "," && tokens[startIdx] !== ".") {
    startIdx = 1;
  }

  // Parse predicate-object pairs
  const triples: ParsedTriple[] = [];
  let currentPredicate: string | null = null;
  let expectPredicate = true;

  for (let ti = startIdx; ti < tokens.length; ti++) {
    const tok = tokens[ti];

    if (tok === ".") break;

    if (tok === ";") {
      expectPredicate = true;
      continue;
    }

    if (tok === ",") {
      // Next token is another object for the current predicate
      expectPredicate = false;
      continue;
    }

    if (expectPredicate) {
      // This token is a predicate
      if (tok === "a") {
        currentPredicate = RDF_TYPE;
      } else {
        currentPredicate = resolveIri(tok, prefixes, base);
      }
      expectPredicate = false;
    } else if (currentPredicate) {
      triples.push({ predicate: currentPredicate, object: parseObjectToken(tok, prefixes, base) });
    }
  }

  return triples;
}
