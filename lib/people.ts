/**
 * Reader privacy. For readers who are not project members, the API returns
 * `null` for people's names, IDs, and emails. These helpers keep every surface
 * on one rule: show a person when the API names one, otherwise omit the
 * byline. Nothing here invents a placeholder name.
 */

interface NamedPerson {
  name?: string | null;
}

/** The text to show for a person, or null when the API withheld who it was. */
export function personName(
  person: NamedPerson | null | undefined,
  fallbackId?: string | null,
): string | null {
  return person?.name?.trim() || fallbackId?.trim() || null;
}

/** True when a list of people came back empty even though the counts say otherwise. */
export function peopleWithheld(listed: number, counted: number | undefined): boolean {
  return listed === 0 && (counted ?? 0) > 0;
}

/** Comment authorship: false when either side is unknown, so a withheld author never matches. */
export function isSamePerson(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a === b;
}

/**
 * Who merged a pull request, in words that follow "merged", or null when nobody is named.
 * The server writes "github" or "github:<login>" for a merge made on GitHub, and a user ID
 * for one made here. An ID with no name says nothing to a reader, so it is left out.
 */
export function mergedByText(
  mergedBy: string | null | undefined,
  user: NamedPerson | null | undefined,
): string | null {
  const github = /^github(?::(.*))?$/.exec(mergedBy?.trim() ?? "");
  if (github) {
    const login = github[1]?.trim();
    return login ? `by ${login} on GitHub` : "on GitHub";
  }
  const name = personName(user);
  return name ? `by ${name}` : null;
}

export const WITHHELD_NOTE = "Sign in as a project member to see who.";
