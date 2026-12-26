import type { QueryKey } from "@tanstack/react-query";

/**
 * `placeholderData` for a query whose key holds the access token. A refreshed
 * token is a new key with an empty cache, so without this the page falls back
 * to its loading state. The last answer stays until the new one arrives, but
 * only when the token is all that changed.
 *
 * A different account also arrives as a new token. Key the component by
 * account id, so its queries start over for that account.
 */
export function keepThroughTokenRefresh(queryKey: QueryKey, accessToken?: string) {
  return <T>(previous: T | undefined, previousQuery?: { queryKey: QueryKey }): T | undefined => {
    const before = previousQuery?.queryKey;
    if (!accessToken || before?.length !== queryKey.length) return undefined;
    const sameQuery = queryKey.every((part, i) => (part === accessToken ? !!before[i] : part === before[i]));
    return sameQuery ? previous : undefined;
  };
}
