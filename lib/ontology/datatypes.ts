/** Which text fits a datatype. A form warns about a misfit, but saves the text as the author typed it. */

const XSD = "http://www.w3.org/2001/XMLSchema#";

interface DatatypeRule {
  /** A value that fits, to show the author. */
  example: string;
  fits: (text: string) => boolean;
}

const matches = (pattern: RegExp) => (text: string) => pattern.test(text);

function whole(example: string, min?: bigint, max?: bigint): DatatypeRule {
  return {
    example,
    fits: (text) => /^[+-]?\d+$/.test(text)
      && (min === undefined || BigInt(text.replace("+", "")) >= min)
      && (max === undefined || BigInt(text.replace("+", "")) <= max),
  };
}

const signed = (example: string, bits: bigint) => whole(example, -(2n ** (bits - 1n)), 2n ** (bits - 1n) - 1n);
const unsigned = (example: string, bits: bigint) => whole(example, 0n, 2n ** bits - 1n);

const YEAR = "(-?(?:[1-9]\\d{3,}|0\\d{3}))";
const ZONE = "(?:Z|[+-](?:(?:0\\d|1[0-3]):[0-5]\\d|14:00))";
const CLOCK = "(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?|24:00:00(?:\\.0+)?)";

/** Checks a pattern whose groups are year, month, and day, and that the month has that day. */
function dated(pattern: string): (text: string) => boolean {
  const whole = new RegExp(`^${pattern}$`);
  return (text) => {
    const parts = whole.exec(text);
    if (!parts) return false;
    const [, year, month, day] = parts.map(Number);
    const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const days = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
    return day >= 1 && day <= (days ?? 0);
  };
}

const RULES: Record<string, DatatypeRule> = {
  boolean: { example: "true", fits: matches(/^(?:true|false|1|0)$/) },
  decimal: { example: "3.5", fits: matches(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/) },
  double: { example: "3.5", fits: matches(/^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[+-]?INF|NaN)$/) },
  integer: whole("42"),
  nonNegativeInteger: whole("42", 0n),
  positiveInteger: whole("42", 1n),
  nonPositiveInteger: whole("-42", undefined, 0n),
  negativeInteger: whole("-42", undefined, -1n),
  long: signed("42", 64n),
  int: signed("42", 32n),
  short: signed("42", 16n),
  byte: signed("42", 8n),
  unsignedLong: unsigned("42", 64n),
  unsignedInt: unsigned("42", 32n),
  unsignedShort: unsigned("42", 16n),
  unsignedByte: unsigned("42", 8n),
  date: { example: "2026-12-31", fits: dated(`${YEAR}-(\\d\\d)-(\\d\\d)${ZONE}?`) },
  dateTime: { example: "2026-12-31T09:30:00", fits: dated(`${YEAR}-(\\d\\d)-(\\d\\d)T${CLOCK}${ZONE}?`) },
  dateTimeStamp: { example: "2026-12-31T09:30:00Z", fits: dated(`${YEAR}-(\\d\\d)-(\\d\\d)T${CLOCK}${ZONE}`) },
  time: { example: "09:30:00", fits: matches(new RegExp(`^${CLOCK}${ZONE}?$`)) },
  gYear: { example: "2026", fits: matches(new RegExp(`^${YEAR}${ZONE}?$`)) },
  gYearMonth: { example: "2026-12", fits: matches(new RegExp(`^${YEAR}-(?:0[1-9]|1[0-2])${ZONE}?$`)) },
  duration: {
    example: "P1Y2M",
    fits: matches(/^-?P(?=.)(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?=.)(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?)?$/),
  },
};
RULES.float = RULES.double;

function ruleFor(datatype: string): DatatypeRule | undefined {
  const name = datatype.startsWith(XSD) ? datatype.slice(XSD.length) : "";
  return Object.hasOwn(RULES, name) ? RULES[name] : undefined;
}

/** The one datatype among a data property's ranges that this module can check, if it is the only range. */
export function checkedRange(rangeIris: string[]): string | undefined {
  return rangeIris.length === 1 && ruleFor(rangeIris[0]) ? rangeIris[0] : undefined;
}

/** What is wrong with `text` as a value of `datatype`, in words for its author. Null if it fits or no rule is known. */
export function datatypeProblem(text: string, datatype: string | undefined): string | null {
  const rule = datatype && text.trim() ? ruleFor(datatype) : undefined;
  if (!rule || rule.fits(text)) return null;
  const name = datatype!.slice(XSD.length);
  return rule.fits(text.trim())
    ? `This does not fit the datatype ${name} because of the spaces around it.`
    : `This does not fit the datatype ${name}. A value that fits looks like ${rule.example}.`;
}
