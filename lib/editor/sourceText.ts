/**
 * The source as the editor holds it, and back.
 *
 * Monaco gives every line of a document the same ending and drops a byte order
 * mark. In a file that mixes endings, one keystroke would otherwise change
 * lines the author never touched, inside long literals as well.
 */

const BOM = "\uFEFF";
const LINE_END = /\r\n|\r|\n/g;

/** The line end most lines use, which Monaco gives the whole document. */
export function dominantLineEnd(text: string): string {
  const ends = text.match(LINE_END) ?? [];
  return ends.filter((end) => end !== "\n").length > ends.length / 2 ? "\r\n" : "\n";
}

// The last pair converted, so that typing in a large file does not scan it twice.
let last = { source: "", held: "" };

function isUniform(source: string): boolean {
  return !source.startsWith(BOM) && (!source.includes("\r") || !/\r(?!\n)|(?:^|[^\r])\n/.test(source));
}

/** What Monaco holds after it loads `source`. */
export function toEditorText(source: string): string {
  if (source !== last.source) {
    const held = isUniform(source) ? source : source.replace(BOM, "").replace(LINE_END, dominantLineEnd(source));
    last = { source, held };
  }
  return last.held;
}

function splitLines(text: string): { lines: string[]; ends: string[] } {
  return { lines: text.split(LINE_END), ends: text.match(LINE_END) ?? [] };
}

/**
 * `edited`, as Monaco returns it, with the line ends of `source` put back on
 * every line that the edit left alone.
 */
export function fromEditorText(source: string, edited: string): string {
  const text = toEditorText(source) === source ? edited : restoreLineEnds(source, edited);
  last = { source: text, held: edited };
  return text;
}

function restoreLineEnds(source: string, edited: string): string {
  const before = splitLines(source.replace(BOM, ""));
  const after = splitLines(edited);
  const shorter = Math.min(before.lines.length, after.lines.length);
  let start = 0;
  while (start < shorter && before.lines[start] === after.lines[start]) start++;

  // Lines ahead of the edit keep their ending by counting from the top, and
  // the rest by counting from the bottom. New lines take the dominant ending.
  const fallback = dominantLineEnd(source);
  const shift = before.ends.length - after.ends.length;
  const text = after.lines.map((line, i) => {
    if (i === after.ends.length) return line;
    const from = i < start ? i : i + shift;
    const isNew = i >= start && from < start;
    return line + (isNew ? fallback : before.ends[from] ?? fallback);
  }).join("");
  return source.startsWith(BOM) ? BOM + text : text;
}
