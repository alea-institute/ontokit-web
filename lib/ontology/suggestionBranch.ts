/**
 * Suggestion branch names are opaque. New branches look like
 * `suggest/member/<session_id>`; legacy branches embedded other segments
 * (some identified a person). Never parse a segment into a user, an owner,
 * or a display name. Show a neutral label with a stable short tag instead.
 */

export function isSuggestionBranch(name: string): boolean {
  return name.startsWith("suggest/");
}

function shortTag(name: string): string {
  let h = 5381;
  for (let i = 0; i < name.length; i++) h = ((h << 5) + h + name.charCodeAt(i)) >>> 0;
  return h.toString(36).slice(0, 5);
}

/** Label for a branch in menus. Suggestion branches never reveal their segments. */
export function branchDisplayName(name: string): string {
  return isSuggestionBranch(name) ? `Suggestion branch ${shortTag(name)}` : name;
}
