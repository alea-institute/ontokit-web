/**
 * Helpers for putting ontology text into Monaco hover Markdown.
 *
 * Labels and IRIs come from the ontology source, which any contributor can
 * write. Unescaped, a label such as `[sign in](https://example.test)` would
 * render as a link or image inside the editor's own hover.
 */

/** Escape every CommonMark punctuation character so `text` renders literally. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_{}[\]()#+\-.!|<>~&]/g, "\\$&");
}

/**
 * Escape only what can turn `text` into a link, image, emphasis or code span,
 * leaving `<`, `>` and URL punctuation alone so an IRI written as `<…>` still
 * renders as its own autolink.
 */
export function escapeMarkdownLinks(text: string): string {
  return text.replace(/[\\`*_[\]!]/g, "\\$&");
}

/** Wrap `text` in a code span whose fence no backtick run inside it can close. */
export function markdownCode(text: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longestRun + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}
