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

// CommonMark's absolute-URI autolink: a 2–32 character scheme, a colon, and no
// spaces, controls, `<` or `>`. Backslash escapes do not work inside one.
const AUTOLINK_URI = /^[a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s\x00-\x1f<>]*$/;

/**
 * Render an IRI in angle brackets. An absolute IRI becomes its own autolink,
 * whose text Markdown never parses, so it stays unescaped: escaping it would
 * put a literal backslash into `GO_0008150` and its link. Anything else, such
 * as a relative IRI, is escaped so it cannot form a link, image or emphasis.
 */
export function markdownIri(iri: string): string {
  return AUTOLINK_URI.test(iri) ? `<${iri}>` : `<${escapeMarkdownLinks(iri)}>`;
}

/** Wrap `text` in a code span whose fence no backtick run inside it can close. */
export function markdownCode(text: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longestRun + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}
