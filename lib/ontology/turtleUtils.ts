/**
 * Shared Turtle source manipulation utilities.
 *
 * Used by turtleClassUpdater, turtlePropertyUpdater, turtleIndividualUpdater,
 * and turtleBlockParser to parse and generate Turtle source text.
 */

// ── Vocabulary IRIs shared by the updaters and the remover ─────────────

export const RDF_TYPE_IRI = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
export const OWL_CLASS_IRI = "http://www.w3.org/2002/07/owl#Class";
export const OWL_NAMED_INDIVIDUAL_IRI = "http://www.w3.org/2002/07/owl#NamedIndividual";
export const OWL_DEPRECATED_IRI = "http://www.w3.org/2002/07/owl#deprecated";
export const OWL_SAME_AS_IRI = "http://www.w3.org/2002/07/owl#sameAs";
export const OWL_DIFFERENT_FROM_IRI = "http://www.w3.org/2002/07/owl#differentFrom";
export const OWL_AXIOM_IRI = "http://www.w3.org/2002/07/owl#Axiom";
export const OWL_ANNOTATED_SOURCE_IRI = "http://www.w3.org/2002/07/owl#annotatedSource";
export const OWL_ANNOTATED_PROPERTY_IRI = "http://www.w3.org/2002/07/owl#annotatedProperty";
export const OWL_ANNOTATED_TARGET_IRI = "http://www.w3.org/2002/07/owl#annotatedTarget";

// ── Types ─────────────────────────────────────────────────────────────

export interface PrefixMap {
  [alias: string]: string;
}

export interface ParsedDeclarations {
  prefixes: PrefixMap;
  base?: string;
  /** A prefix or the base that changes meaning after a statement has used the first one. */
  redeclared?: string;
  /** With `redeclared`: what was in force from each offset on, in source order. */
  scopes?: DeclarationScope[];
}

interface DeclarationScope { from: number; prefixes: PrefixMap; base?: string }

export interface BlockRange {
  startLine: number;
  endLine: number;
}

export interface ExistingTurtleBlock {
  subject: string;
  predicateObjects: Array<{
    predicate: string;
    /** The entry from its predicate to its last object; comments before it are excluded. */
    text: string;
    /**
     * The `#` comment lines written before the predicate, with the whitespace
     * after them, so a carried entry keeps them. Absent when there are none.
     */
    leading?: string;
  }>;
}

/** Offset of the first character after leading whitespace and `#` comment lines. */
function leadingCommentsEnd(text: string): number {
  let index = 0;
  for (;;) {
    while (index < text.length && /\s/u.test(text[index])) index++;
    if (text[index] !== "#") return index;
    const newline = text.indexOf("\n", index);
    if (newline < 0) return text.length;
    index = newline + 1;
  }
}

export function parseExistingTurtleBlock(block: string): ExistingTurtleBlock {
  const subjectMatch = block.match(/^\s*(<[^>]+>|[^\s:<>]*:[^\s]+)/u);
  if (!subjectMatch) {
    throw new Error("Could not parse the subject from its Turtle block");
  }

  const body = block.slice(subjectMatch[0].length);
  // Each entry runs from `start` to the end of its last token (`codeEnd`). A
  // comment after that token stays out of the entry: carried verbatim, it
  // would swallow the `;` or `.` the regenerated block appends.
  const parts: string[] = [];
  let start = 0;
  let codeEnd = 0;
  let depth = 0;
  let quote = "";
  let longString = false;
  let inIri = false;
  const push = () => {
    const part = body.slice(start, Math.max(start, codeEnd)).replace(/^\s+/u, "");
    if (part.slice(leadingCommentsEnd(part)).trim()) parts.push(part);
  };

  for (let index = 0; index < body.length; index++) {
    const char = body[index];

    if (quote) {
      if (char === "\\") {
        index++;
      } else if (longString) {
        if (body.startsWith(quote.repeat(3), index)) {
          quote = "";
          longString = false;
          index += 2;
        }
      } else if (char === quote) {
        quote = "";
      }
      codeEnd = index + 1;
      continue;
    }

    if (inIri) {
      if (char === ">") inIri = false;
      codeEnd = index + 1;
      continue;
    }

    if (char === "#") {
      const newline = body.indexOf("\n", index);
      index = newline < 0 ? body.length : newline;
      continue;
    }
    if (/\s/u.test(char)) continue;

    if (char === "\\") {
      // A local-name escape such as `ex:a\;b`.
      index++;
      codeEnd = index + 1;
      continue;
    }
    if (body.startsWith('"""', index) || body.startsWith("'''", index)) {
      quote = char;
      longString = true;
      index += 2;
      codeEnd = index + 1;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      codeEnd = index + 1;
      continue;
    }
    if (char === "<") {
      inIri = true;
      codeEnd = index + 1;
      continue;
    }
    if (char === "[" || char === "(") depth++;
    if (char === "]" || char === ")") depth--;

    const next = body[index + 1];
    if (depth === 0 && (char === ";" || (char === "." && (next === undefined || /[\s#]/u.test(next))))) {
      push();
      start = codeEnd = index + 1;
      continue;
    }
    codeEnd = index + 1;
  }
  // An unterminated block keeps its last entry.
  push();

  return {
    subject: subjectMatch[1],
    predicateObjects: parts.map((part) => {
      const split = leadingCommentsEnd(part);
      const text = part.slice(split);
      return {
        predicate: text.match(/^\S+/u)?.[0] ?? "",
        text,
        ...(split > 0 ? { leading: part.slice(0, split) } : {}),
      };
    }),
  };
}

// ── Prefix / base helpers ─────────────────────────────────────────────

const GAP = "(?:\\s|#[^\\n]*\\n)";
/** `@prefix`, `@base`, and their SPARQL spellings, laid out over any number of lines. */
const DIRECTIVE = `(?:@?prefix${GAP}+([^\\s:<>]*):${GAP}*|@?base${GAP}+)<([^>]*)>(?:${GAP}*\\.)?`;
const DIRECTIVE_AT = new RegExp(DIRECTIVE, "iy");

interface Directive {
  /** The prefix it declares, or undefined for a base. */
  prefix?: string;
  iri: string;
  /** Offset just past the directive. */
  end: number;
}

/** An IRI may spell a character as `\u00E9` or `\U000000E9` (Turtle UCHAR). */
export function decodeIriEscapes(iri: string): string {
  return iri.replace(/\\u([0-9A-Fa-f]{4})|\\U(00(?:0[0-9A-Fa-f]|10)[0-9A-Fa-f]{4})/g, (_, short, long) =>
    String.fromCodePoint(Number.parseInt(short ?? long, 16)));
}

function directiveAt(source: string, offset: number): Directive | null {
  DIRECTIVE_AT.lastIndex = offset;
  const match = DIRECTIVE_AT.exec(source);
  return match && { prefix: match[1], iri: decodeIriEscapes(match[2]), end: DIRECTIVE_AT.lastIndex };
}

/**
 * The prefix name and namespace a `@prefix` or SPARQL `PREFIX` directive that
 * opens this line declares, or null. A commented-out declaration or one
 * quoted in a literal never matches.
 * Prefix names may hold `-` and `.` (Turtle PN_PREFIX), as in `my-ont:`.
 */
export function matchPrefixDeclaration(line: string): { prefix: string; namespace: string } | null {
  const directive = directiveAt(line, line.search(/\S|$/));
  return directive?.prefix === undefined ? null : { prefix: directive.prefix, namespace: directive.iri };
}

/** The IRI an `@base` or SPARQL `BASE` directive opening this line declares, or null. */
export function matchBaseDeclaration(line: string): string | null {
  const directive = directiveAt(line, line.search(/\S|$/));
  return directive && directive.prefix === undefined ? directive.iri || null : null;
}

/** `/a/b/../c` as `/a/c`, the way RFC 3986 section 5.2.4 removes dot segments. */
function removeDotSegments(path: string): string {
  const kept: string[] = [];
  const segments = path.split("/");
  segments.forEach((segment, i) => {
    const isLast = i === segments.length - 1;
    if (segment === "..") {
      if (kept.length > 1) kept.pop();
    } else if (segment !== ".") {
      kept.push(segment);
      return;
    }
    if (isLast) kept.push("");
  });
  return kept.join("/");
}

/**
 * The IRI a reference stands for under `base` (RFC 3986 section 5.2). `URL` is
 * no use here: it percent-encodes the letters an IRI may hold.
 */
export function resolveIriReference(reference: string, base: string | undefined): string {
  if (ABSOLUTE_IRI.test(reference)) return reference;
  const parts = base?.match(/^([^:/?#]+:)(\/\/[^/?#]*)?([^?#]*)(\?[^#]*)?/);
  if (!parts) return reference;
  const [, scheme, authority = "", path, query = ""] = parts;
  if (reference.startsWith("//")) return scheme + reference;
  const [, ownPath, rest] = reference.match(/^([^?#]*)([^]*)$/)!;
  if (!ownPath) return scheme + authority + path + (rest.startsWith("?") ? "" : query) + rest;
  const merged = ownPath.startsWith("/") ? ownPath
    : (authority && !path ? "/" : path.slice(0, path.lastIndexOf("/") + 1)) + ownPath;
  return scheme + authority + removeDotSegments(merged) + rest;
}

const DIRECTIVE_KEYWORD = /@(?:prefix|base)\b|(?:prefix|base)\s+[^\s:<>]*:?\s*[<#]/gi;
/** A directive, or a token whose text could look like one: a literal, an IRI, or a comment. */
const DIRECTIVE_OR_OPAQUE = new RegExp([
  '"""(?:[^"\\\\]+|\\\\[^]|"(?!""))*(?:"""|$)(?:@[\\w-]+)?',
  "'''(?:[^'\\\\]+|\\\\[^]|'(?!''))*(?:'''|$)(?:@[\\w-]+)?",
  '"(?:[^"\\\\\\n]|\\\\.)*"?(?:@[\\w-]+)?',
  "'(?:[^'\\\\\\n]|\\\\.)*'?(?:@[\\w-]+)?",
  "#[^\\n]*",
  `(?<![\\w:.%\\\\-])${DIRECTIVE}`,
  "<[^<>\\s]*>",
].join("|"), "gi");

export interface CodeLine {
  /** Zero-based line number. */
  index: number;
  text: string;
  /** The line opens inside a `"""` or `'''` literal that began on an earlier line. */
  inLiteral: boolean;
  /** The line's first token begins a statement: a subject, not a directive. */
  startsStatement: boolean;
}

const DIRECTIVE_LINE = /^\s*(?:@|(?:prefix|base)\s)/i;
/**
 * Tokens whose content must not be read as punctuation, or the start of one that never closes.
 * The comment branch has no `$`: `.` stops before the `\r` of a CRLF line, where `$` never matches.
 */
const OPAQUE_TOKEN = /"""|'''|"(?:[^"\\]|\\.)*(?:"|$)|'(?:[^'\\]|\\.)*(?:'|$)|<[^<>\s]*>|\\.|#.*/g;

/** Offset just past the `quote.repeat(3)` closing a long literal, or -1 if this line leaves it open. */
function longLiteralEnd(text: string, from: number, quote: string): number {
  for (let index = from; index < text.length; index++) {
    if (text[index] === "\\") index++;
    else if (text.startsWith(quote, index)) return index + quote.length;
  }
  return -1;
}

/**
 * Iterate the lines of Turtle source, telling code apart from literal text and
 * statement openings apart from continuations.
 *
 * Only a long literal carries state across lines, so an unfinished statement
 * or short string disturbs its own lines and no later ones.
 */
export function* iterateCodeLines(source: string): Generator<CodeLine> {
  let openQuote = "";
  let atStatementStart = true;

  for (const [index, text] of source.split("\n").entries()) {
    const inLiteral = openQuote !== "";
    const isDirective = !inLiteral && DIRECTIVE_LINE.test(text);
    let position = 0;
    /** Last character of code on this line, with every opaque token standing in as `"`. */
    let last = "";

    if (inLiteral) {
      position = longLiteralEnd(text, 0, openQuote);
      last = '"';
      if (position >= 0) openQuote = "";
    }
    while (position >= 0) {
      OPAQUE_TOKEN.lastIndex = position;
      const token = OPAQUE_TOKEN.exec(text);
      const code = text.slice(position, token ? token.index : undefined).trimEnd();
      if (code.trim()) last = code[code.length - 1];
      if (!token) break;
      if (token[0].startsWith("#")) break;
      last = '"';
      position = OPAQUE_TOKEN.lastIndex;
      if (token[0] === '"""' || token[0] === "'''") {
        position = longLiteralEnd(text, position, token[0]);
        if (position < 0) openQuote = token[0];
      }
    }

    yield { index, text, inLiteral, startsStatement: !inLiteral && !isDirective && last !== "" && atStatementStart };
    if (isDirective) atStatementStart = true;
    else if (last) atStatementStart = last === ".";
  }
}

export function parseDeclarations(source: string): ParsedDeclarations {
  const prefixes: PrefixMap = {};
  let base: string | undefined;
  let redeclared: string | undefined;
  let lastEnd = 0;
  let hasStatement = false;
  let scopes: DeclarationScope[] | undefined;

  // Directives sit at the top of nearly every file. Stop after the last text
  // that looks like one, so a hover in a large ontology stays cheap.
  let end = 0;
  for (const match of source.matchAll(DIRECTIVE_KEYWORD)) end = match.index + match[0].length;
  end = source.indexOf(">", end);

  // Reading tokens, not whole statements, keeps later directives readable
  // while the author has an earlier statement unfinished.
  for (const { 0: token, index } of source.slice(0, end + 1).matchAll(DIRECTIVE_OR_OPAQUE)) {
    const directive = /^[@pb]/i.test(token) ? directiveAt(source, index) : null;
    if (!directive) continue;
    hasStatement ||= /^(?:\s|#[^\n]*(?:\n|$))*[^\s#]/.test(source.slice(lastEnd, index));
    lastEnd = directive.end;
    const iri = resolveIriReference(directive.iri, base);
    // `<>` without a base names nothing, and an empty namespace would match every IRI.
    if (!iri) continue;
    const earlier = directive.prefix === undefined ? base : prefixes[directive.prefix];
    if (hasStatement && earlier && earlier !== iri) {
      redeclared ??= directive.prefix === undefined ? "base address" : `prefix "${directive.prefix}:"`;
      scopes ??= [{ from: 0, prefixes: { ...prefixes }, base }];
    }
    if (directive.prefix === undefined) base = iri;
    else prefixes[directive.prefix] = iri;
    scopes?.push({ from: directive.end, prefixes: { ...prefixes }, base });
  }

  return { prefixes, base, redeclared, scopes };
}

/** The declarations in force at `offset`: the last ones, unless a name changes meaning partway through. */
export function declarationsAt(declarations: ParsedDeclarations, offset: number): ParsedDeclarations {
  const scope = declarations.scopes?.filter(({ from }) => from <= offset).at(-1);
  // A prefix used above its only declaration keeps that one meaning, as in any other file.
  return scope ? { prefixes: { ...declarations.prefixes, ...scope.prefixes }, base: scope.base } : declarations;
}

/**
 * The declarations an edit may rely on. Every name is read with the last
 * declaration, so a name with two meanings would change the wrong entity.
 * @throws Error if a prefix or the base changes meaning partway through
 */
export function parseSteadyDeclarations(source: string): ParsedDeclarations {
  const declarations = parseDeclarations(source);
  if (declarations.redeclared) {
    throw new Error(
      `This file declares the ${declarations.redeclared} twice, with different meanings. ` +
        "Give each meaning its own name in the source editor, then save again. Nothing was changed.",
    );
  }
  return declarations;
}

export function reverseMap(prefixes: PrefixMap): Map<string, string> {
  const rev = new Map<string, string>();
  for (const [alias, ns] of Object.entries(prefixes)) {
    const existing = rev.get(ns);
    if (!existing || alias.length < existing.length) {
      rev.set(ns, alias);
    }
  }
  return rev;
}

/** Characters no Turtle IRI reference may hold (IRIREF, production 18). */
const UNSAFE_IRI_CHARACTER = /[\u0000-\u0020<>"{}|^`\\]/u;

/** Reject characters that can escape or corrupt a Turtle IRI reference. */
export function assertSafeTurtleIri(iri: string): void {
  if (!iri || UNSAFE_IRI_CHARACTER.test(iri)) {
    throw new Error("Invalid IRI: unsafe characters are not allowed");
  }
}

/** Convert a full IRI to shortest Turtle form using available prefixes */
export function toTurtle(iri: string, rev: Map<string, string>): string {
  assertSafeTurtleIri(iri);
  for (const [ns, alias] of rev) {
    if (iri.startsWith(ns)) {
      const local = iri.slice(ns.length);
      if (local && /^[A-Za-z_][\w-]*$/.test(local)) {
        return alias === "" ? `:${local}` : `${alias}:${local}`;
      }
    }
  }
  return `<${iri}>`;
}

// Turtle PN_CHARS_BASE / PN_CHARS, used for existing unescaped local names.
export const PN_CHARS_BASE = "A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";
export const PN_CHARS = `${PN_CHARS_BASE}_0-9\\-\\u00B7\\u0300-\\u036F\\u203F-\\u2040`;
const PERCENT = "%[0-9A-Fa-f]{2}";
const UNESCAPED_LOCAL_NAME = new RegExp(`^(?:[${PN_CHARS_BASE}_:0-9]|${PERCENT})(?:(?:[${PN_CHARS}.:]|${PERCENT})*(?:[${PN_CHARS}:]|${PERCENT}))?$`, "u");
const ESCAPABLE_LOCAL_NAME = new RegExp(`^(?:[${PN_CHARS}.:~!$&'()*+,;=/?#@]|${PERCENT})+$`, "u");

/** An absolute IRI of any scheme, such as `mailto:` or `doi:`, which `@base` leaves alone. */
export const ABSOLUTE_IRI = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Get all possible Turtle representations of an IRI.
 *
 * Covers:
 * - Full IRI:     <https://example.org/Foo>
 * - Prefixed:     ex:Foo  or  :Foo
 * - Relative IRI: <Foo>       (when @base matches)
 */
export function iriTurtleForms(
  iri: string,
  prefixes: PrefixMap,
  base?: string,
): string[] {
  const forms = [`<${iri}>`];

  // Prefixed forms
  for (const [alias, ns] of Object.entries(prefixes)) {
    if (iri.startsWith(ns)) {
      const local = iri.slice(ns.length);
      if (UNESCAPED_LOCAL_NAME.test(local)) {
        forms.push(`${alias}:${local}`);
      } else if (ESCAPABLE_LOCAL_NAME.test(local)) {
        // Only what Turtle requires, as serializers write it: `ex:Act_\(1998\)`.
        const escaped = local.replace(/[~!$&'()*+,;=/?#@]/g, "\\$&").replace(/^[-.]|\.$/g, "\\$&");
        forms.push(`${alias}:${escaped}`);
      }
    }
  }

  // Relative IRI form (from @base)
  if (base && iri.startsWith(base)) {
    const relative = iri.slice(base.length);
    if (relative) {
      forms.push(`<${relative}>`);
    }
  }

  return forms;
}

// ── Block finder ──────────────────────────────────────────────────────

/**
 * Scan from line `start` forward to find the terminating '.' at bracket
 * depth 0, respecting string literals and comments. Returns the end line.
 */
export function scanToBlockEnd(lines: string[], start: number): number {
  let depth = 0;
  let inStr = false;
  let longStr = false;
  let strCh = "";
  let inIri = false;

  for (let j = start; j < lines.length; j++) {
    const line = lines[j];

    for (let k = 0; k < line.length; k++) {
      const c = line[k];

      if (longStr) {
        if (line.slice(k, k + 3) === strCh.repeat(3)) {
          longStr = false;
          k += 2;
        }
        continue;
      }

      if (inStr) {
        if (c === "\\") {
          k++;
          continue;
        }
        if (c === strCh) inStr = false;
        continue;
      }

      if (inIri) {
        if (c === ">") inIri = false;
        continue;
      }
      if (c === "<") {
        inIri = true;
        continue;
      }

      if (c === "#") break;

      if (
        line.slice(k, k + 3) === '"""' ||
        line.slice(k, k + 3) === "'''"
      ) {
        strCh = c;
        longStr = true;
        k += 2;
        continue;
      }

      if (c === '"' || c === "'") {
        strCh = c;
        inStr = true;
        continue;
      }

      if (c === "[" || c === "(") depth++;
      if (c === "]" || c === ")") depth--;

      if (c === "." && depth === 0) {
        const next = k + 1 < line.length ? line[k + 1] : "";
        if (!next || /[\s#]/.test(next)) {
          return j;
        }
      }
    }
  }

  return lines.length - 1;
}

/**
 * Index of the `.` that terminates the statement starting at character
 * `from`, at bracket depth 0 and outside strings, IRIs and comments, or -1
 * when the statement is unterminated. Character-precise counterpart of
 * {@link scanToBlockEnd}.
 */
export function scanStatementEnd(source: string, from: number): number {
  let depth = 0;
  let quote = "";
  let longString = false;
  let inIri = false;

  for (let k = from; k < source.length; k++) {
    const c = source[k];

    if (quote) {
      if (c === "\\") {
        k++;
      } else if (longString) {
        if (source.startsWith(quote.repeat(3), k)) {
          quote = "";
          longString = false;
          k += 2;
        }
      } else if (c === quote) {
        quote = "";
      }
      continue;
    }

    if (inIri) {
      if (c === ">") inIri = false;
      continue;
    }
    if (c === "<") {
      inIri = true;
      continue;
    }

    if (c === "#") {
      const newline = source.indexOf("\n", k);
      if (newline < 0) return -1;
      k = newline;
      continue;
    }

    if (source.startsWith('"""', k) || source.startsWith("'''", k)) {
      quote = c;
      longString = true;
      k += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }

    if (c === "\\") k++; // punctuation in a local name, such as `ex:O\'Hara`
    else if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === "." && depth === 0) {
      const next = source[k + 1];
      if (next === undefined || /[\s#]/.test(next)) return k;
    }
  }

  return -1;
}

/** One top-level Turtle statement (directives and comments excluded). */
export interface TurtleStatement {
  /** Offset of the statement's first character (its subject). */
  start: number;
  /** Offset of its terminating `.`, or the last character if unterminated. */
  end: number;
  /** `source.slice(start, end + 1)`. */
  text: string;
  startLine: number;
  endLine: number;
  terminated: boolean;
  /** Only whitespace precedes the statement on its first line. */
  startsLine: boolean;
  /** Only whitespace or a comment follows the statement on its last line. */
  endsLine: boolean;
}

/**
 * Iterate the top-level statements of Turtle source in order.
 *
 * `@prefix`/`@base` and SPARQL `PREFIX`/`BASE` directives and comments are
 * skipped line-wise, as the line-oriented scanners always did. Statements
 * are found at character precision, so a statement that begins after
 * another one on the same line is reported too (with `startsLine: false`).
 */
export function* iterateStatements(source: string): Generator<TurtleStatement> {
  let line = 0;
  let counted = 0;
  const lineAt = (offset: number) => {
    for (; counted < offset; counted++) if (source[counted] === "\n") line++;
    return line;
  };
  const skipLine = (offset: number) => {
    const newline = source.indexOf("\n", offset);
    return newline < 0 ? source.length : newline + 1;
  };

  let pos = 0;
  while (pos < source.length) {
    const c = source[pos];
    if (/\s/.test(c)) {
      pos++;
      continue;
    }

    const lineStart = source.lastIndexOf("\n", pos - 1) + 1;
    const startsLine = source.slice(lineStart, pos).trim() === "";
    if (c === "#") {
      pos = skipLine(pos);
      continue;
    }
    if (c === "@" || /^(PREFIX|BASE)\s/i.test(source.slice(pos, pos + 7))) {
      // Another statement may share the directive's last line.
      pos = directiveAt(source, pos)?.end ?? skipLine(pos);
      continue;
    }

    const terminator = scanStatementEnd(source, pos);
    const terminated = terminator >= 0;
    const end = terminated ? terminator : source.length - 1;
    const startLine = lineAt(pos);
    const endLine = lineAt(end);
    const restOfLine = source.slice(end + 1, skipLine(end + 1)).trim();
    yield {
      start: pos,
      end,
      text: source.slice(pos, end + 1),
      startLine,
      endLine,
      terminated,
      startsLine,
      endsLine: restOfLine === "" || restOfLine.startsWith("#"),
    };
    pos = end + 1;
  }
}

/**
 * Whether a statement (or trimmed line) has one of `forms` as its subject:
 * the form must be the whole first token. `<…>` ends itself; a prefixed name
 * ends at whitespace or at a character no name can hold.
 */
export function isSubjectOfStatement(trimmed: string, forms: string[]): boolean {
  return forms.some((form) => {
    if (!trimmed.startsWith(form)) return false;
    const after = trimmed[form.length];
    return !after || form.endsWith(">") || /[\s<"'[(#]/.test(after);
  });
}

/**
 * Split an object list at depth-0 commas, respecting strings (with
 * escapes), long strings, IRIs, comments and nested `[...]` / `(...)`.
 * Returns the trimmed, non-empty items.
 */
export function splitObjectList(objects: string): string[] {
  const items: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  let longString = false;
  let inIri = false;

  for (let k = 0; k < objects.length; k++) {
    const c = objects[k];
    if (quote) {
      if (c === "\\") {
        k++;
      } else if (longString) {
        if (objects.startsWith(quote.repeat(3), k)) {
          quote = "";
          longString = false;
          k += 2;
        }
      } else if (c === quote) {
        quote = "";
      }
      continue;
    }
    if (inIri) {
      if (c === ">") inIri = false;
      continue;
    }
    if (c === "<") {
      inIri = true;
      continue;
    }
    if (c === "#") {
      const newline = objects.indexOf("\n", k);
      k = newline < 0 ? objects.length : newline;
      continue;
    }
    if (objects.startsWith('"""', k) || objects.startsWith("'''", k)) {
      quote = c;
      longString = true;
      k += 2;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === "\\") k++;
    else if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === "," && depth === 0) {
      const item = objects.slice(start, k).trim();
      if (item) items.push(item);
      start = k + 1;
    }
  }
  const last = objects.slice(start).trim();
  if (last) items.push(last);
  return items;
}

/**
 * Whether an object term is a blank node (`[ ... ]`, `_:label`) or collection
 * (`( ... )`), which a form payload cannot express.
 */
export function isStructuralObjectText(term: string): boolean {
  const trimmed = term.trim();
  return trimmed.startsWith("[") || trimmed.startsWith("(") || trimmed.startsWith("_:");
}

/**
 * Find the subject block for an entity IRI in Turtle source.
 *
 * Only consider the first token of each statement. Matching an object or a
 * local name without its namespace could replace an unrelated entity. A
 * statement that begins mid-line is never returned, because callers replace
 * whole lines.
 */
export function findBlock(
  lines: string[],
  iri: string,
  prefixes: PrefixMap,
  base?: string,
): BlockRange | null {
  const forms = iriTurtleForms(iri, prefixes, base);

  for (const statement of iterateStatements(lines.join("\n"))) {
    if (statement.startsLine && isSubjectOfStatement(statement.text, forms)) {
      return { startLine: statement.startLine, endLine: statement.endLine };
    }
  }
  return null;
}

/** Whether a new entity can take this IRI: absolute, and holding no character Turtle forbids there. */
export function isUsableIri(iri: string): boolean {
  return ABSOLUTE_IRI.test(iri) && !/[\u0000-\u0020<>"{}|^`\\]/u.test(iri);
}

/** Whether the source already has a statement about `iri`, wherever on its line that begins. */
export function describesEntity(source: string, iri: string): boolean {
  const { prefixes, base } = parseDeclarations(source);
  const forms = iriTurtleForms(iri, prefixes, base);
  for (const { text } of iterateStatements(source)) {
    if (isSubjectOfStatement(text, forms)) return true;
  }
  return false;
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ── Serialization helpers ─────────────────────────────────────────────

export function esc(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
}

export function literal(value: string, lang: string): string {
  // Deliberately conservative BCP 47 subset, matching the project settings
  // validator: primary language plus optional 1-8 character subtags. The
  // one-letter openings are `x-` for private use and `i-` for the old IANA
  // registrations (RFC 5646 section 2.1), and both need a subtag.
  if (lang && !/^(?:[A-Za-z]{2,8}|[xi](?=-))(?:-[A-Za-z0-9]{1,8})*$/i.test(lang)) {
    throw new TypeError("Invalid BCP 47 language tag");
  }
  const escaped = esc(value);
  return lang ? `"${escaped}"@${lang}` : `"${escaped}"`;
}

/**
 * Whether text is a web address or URN, and so stands for the thing it names.
 * A sentence that opens with an address, "https://example.org (archived)", is text.
 */
export function isIriValue(value: string): boolean {
  return /^(?:https?:\/\/|urn:)/.test(value) && !UNSAFE_IRI_CHARACTER.test(value);
}

/** Lexical forms Turtle reads back as the same typed literal when written bare. */
const BARE_LITERALS: Record<string, RegExp> = {
  "http://www.w3.org/2001/XMLSchema#boolean": /^(?:true|false)$/,
  "http://www.w3.org/2001/XMLSchema#integer": /^[+-]?[0-9]+$/,
  "http://www.w3.org/2001/XMLSchema#decimal": /^[+-]?[0-9]*\.[0-9]+$/,
};

/**
 * The Turtle object for an annotation value held by a form: a tagged literal,
 * a typed literal, an IRI for an untagged value that looks like one, or a
 * plain literal. A literal has a language or a datatype, never both.
 */
export function annotationObject(
  { value, lang, datatype }: { value: string; lang: string; datatype?: string },
  rev: Map<string, string>,
): string {
  if (!lang && datatype && BARE_LITERALS[datatype]?.test(value)) return value;
  if (!lang && datatype) return `"${esc(value)}"^^${toTurtle(datatype, rev)}`;
  if (!lang && isIriValue(value)) return toTurtle(value, rev);
  return literal(value, lang);
}
