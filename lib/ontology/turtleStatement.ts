/** One Turtle statement, read with the place of every term, so an edit can touch just the term it changes. */

import {
  parseObjectToken,
  resolveTerm,
  tokenizeTurtle,
  type ParsedObject,
  type TurtleToken,
} from "@/lib/ontology/turtleBlockParser";
import { RDF_TYPE_IRI, type ParsedDeclarations, type TurtleStatement } from "@/lib/ontology/turtleUtils";

export const XSD_BOOLEAN = "http://www.w3.org/2001/XMLSchema#boolean";
export const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";

/** One key per RDF literal, whatever its Turtle spelling; null for anything else. */
export function literalKey(object: ParsedObject): string | null {
  if (object.type === "iri") return null;
  if (object.type === "boolean") return JSON.stringify([String(object.value), "", XSD_BOOLEAN]);
  const datatype = object.lang || object.datatype === XSD_STRING ? "" : object.datatype ?? "";
  return JSON.stringify([object.value, (object.lang ?? "").toLowerCase(), datatype]);
}

/** One key per RDF term, whatever its Turtle spelling. A blank node or collection counts as its own text. */
export function objectKey(object: ParsedObject): string {
  return literalKey(object) ?? `<${object.value}>`;
}

export interface PlacedObject {
  token: TurtleToken;
  object: ParsedObject;
  /** What the object says, whatever its spelling. */
  key: string;
}

export interface Entry {
  predicate: TurtleToken;
  predicateIri: string;
  objects: PlacedObject[];
  /** The commas between the objects: `commas[i]` follows `objects[i]`. */
  commas: TurtleToken[];
  /** The `;` just before the predicate, and the one just after the last object. */
  before?: TurtleToken;
  after?: TurtleToken;
}

export interface ParsedStatement {
  statement: Pick<TurtleStatement, "start" | "end" | "text">;
  entries: Entry[];
  terminated: boolean;
}

/** Read each statement about an entity. @throws Error if one is not well formed */
export function parseStatements(statements: TurtleStatement[], declarations: ParsedDeclarations): ParsedStatement[] {
  return statements.map((statement) => ({ ...parseStatement(statement.text, declarations), statement }));
}

/**
 * A complete block for `subject`, one predicate per line. The updaters write
 * one to describe what a form holds. `ex:X .` stands for nothing at all.
 */
export function blockText(subject: string, predicateObjects: string[]): string {
  return `${[subject, predicateObjects.join(" ;\n    ")].filter(Boolean).join(" ")} .`;
}

/** Whether the entity has this `rdf:type`. A save must not add one its author never wrote. */
export function hasType(entries: Entry[], typeIri: string): boolean {
  return entries.some(({ predicateIri, objects }) =>
    predicateIri === RDF_TYPE_IRI && objects.some(({ object }) => object.type === "iri" && object.value === typeIri));
}

/** Everything the statements say, as one list. */
export function entriesOf(statements: ParsedStatement[]): Entry[] {
  return statements.flatMap(({ entries }) => entries);
}

/**
 * Read one statement, keeping where each part stands.
 *
 * @throws Error if it is not well formed. Reading on would attribute the next
 *   statement's terms to this subject, and a save would then overwrite them.
 */
export function parseStatement(
  text: string,
  { prefixes, base }: ParsedDeclarations,
): Pick<ParsedStatement, "entries" | "terminated"> {
  const [subject, ...tokens] = tokenizeTurtle(text);
  const entries: Entry[] = [];
  let entry: Entry | null = null;
  let semicolon: TurtleToken | undefined;
  let expectObject = false;

  const fail = (token: TurtleToken | undefined): never => {
    const where = text.slice((token ?? subject).start, (token ?? subject).start + 40).split("\n")[0].trim();
    throw new Error(
      `The Turtle source is not valid near "${where}". A "." or ";" may be missing before it. ` +
        "Correct it in the source editor, then save again. Nothing was changed.",
    );
  };

  for (const token of tokens) {
    if (token.text === ".") {
      if (expectObject || token !== tokens[tokens.length - 1]) fail(token);
      return { entries, terminated: true };
    }
    if (token.text === ";") {
      if (expectObject) fail(token);
      if (entry && !entry.after) entry.after = token;
      entry = null;
      semicolon = token;
    } else if (token.text === ",") {
      if (!entry || expectObject) fail(token);
      entry!.commas.push(token);
      expectObject = true;
    } else if (expectObject) {
      const object = parseObjectToken(token.text, prefixes, base);
      entry!.objects.push({ token, object, key: objectKey(object) });
      expectObject = false;
    } else {
      // A term where a separator belongs starts the next statement: a `.` is missing.
      if (entry || (entries.length > 0 && !semicolon)) fail(token);
      entry = {
        predicate: token,
        predicateIri: token.text === "a" ? RDF_TYPE_IRI : resolveTerm(token.text, prefixes, base),
        objects: [],
        commas: [],
        before: semicolon,
      };
      entries.push(entry);
      semicolon = undefined;
      expectObject = true;
    }
  }
  if (expectObject) fail(tokens[tokens.length - 1]);
  return { entries, terminated: false };
}
