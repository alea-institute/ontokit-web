// @ts-expect-error -- Monaco ships no types for its internal modules.
import { createTextBuffer } from "monaco-editor/editor/common/model/textModel.js";
// @ts-expect-error -- As above.
import { Range } from "monaco-editor/editor/common/core/range.js";
import { describe, expect, it } from "vitest";
import { fromEditorText, toEditorText } from "@/lib/editor/sourceText";

const BOM = "\uFEFF";
/** Load text into Monaco's own buffer and read it back, as the editor does. */
function monaco(text: string): string {
  const { textBuffer } = createTextBuffer(text, 1 /* LF by default */);
  const lines = textBuffer.getLineCount();
  return textBuffer.getValueInRange(new Range(1, 1, lines, textBuffer.getLineLength(lines) + 1), 0);
}

const SOURCES: [string, string][] = [
  ["mostly LF", 'a\nb\r\nc\n"""long\r\nliteral"""\nend .\n'],
  ["mostly CRLF", "a\r\nb\nc\r\nd\r\ne\r\n"],
  ["lone CR", "a\rb\rc\r"],
  ["a byte order mark", `${BOM}a\nb\nc\n`],
  ["a byte order mark and mixed ends", `${BOM}a\nb\r\nc\n`],
  ["LF only", "a\nb\nc\n"],
  ["CRLF only", "a\r\nb\r\nc\r\n"],
  ["no line end", "a"],
  ["nothing", ""],
];

describe("source text in the editor", () => {
  it.each(SOURCES)("matches what Monaco holds for %s", (_, source) => {
    expect(toEditorText(source)).toBe(monaco(source));
  });

  it.each(SOURCES)("comes back unchanged for %s", (_, source) => {
    expect(fromEditorText(source, toEditorText(source))).toBe(source);
  });

  const MIXED = "one\ntwo\r\nthree\nfour\r\nfive";
  it.each([
    ["typing in a line", "one\ntwo!\nthree\nfour\nfive", "one\ntwo!\r\nthree\nfour\r\nfive"],
    ["adding a line", "one\ntwo\nnew\nthree\nfour\nfive", "one\ntwo\r\nnew\nthree\nfour\r\nfive"],
    ["adding a line at the top", "new\none\ntwo\nthree\nfour\nfive", "new\none\ntwo\r\nthree\nfour\r\nfive"],
    ["adding a line at the end", "one\ntwo\nthree\nfour\nfive\nsix", "one\ntwo\r\nthree\nfour\r\nfive\nsix"],
    ["splitting a line", "one\ntwo\nthree\nfo\nur\nfive", "one\ntwo\r\nthree\nfo\nur\r\nfive"],
    ["deleting a line", "one\ntwo\nfour\nfive", "one\ntwo\r\nfour\r\nfive"],
    ["joining two lines", "one\ntwothree\nfour\nfive", "one\ntwothree\nfour\r\nfive"],
    ["deleting everything", "", ""],
  ])("changes only the edited lines when %s", (_, edited, expected) => {
    expect(fromEditorText(MIXED, edited)).toBe(expected);
  });

  it("gives a uniform file back as the editor returns it", () => {
    expect(fromEditorText("a\r\nb", "a\r\nnew\r\nb")).toBe("a\r\nnew\r\nb");
  });
});
