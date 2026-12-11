/**
 * Which optional API routes this server offers, read from its OpenAPI document.
 * An API release without Compare or Changes does not list those paths. When the
 * document cannot be read (fetch fails, docs turned off), every route counts as
 * present: a link that leads to an explained error page beats a missing link.
 */

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export interface RouteCapabilities {
  compare: boolean;
  changes: boolean;
}

export const ALL_ROUTES: RouteCapabilities = { compare: true, changes: true };

export function routeCapabilitiesFromPaths(paths: readonly string[]): RouteCapabilities {
  const project = /^\/api\/v1\/projects\/\{[^/}]+\}\//;
  return {
    compare: paths.some((path) => project.test(path) && /\/compare(\/|$)/.test(path)),
    changes: paths.some((path) => project.test(path) && /\/analytics\/changes(\/|$)/.test(path)),
  };
}

export async function fetchRouteCapabilities(signal?: AbortSignal): Promise<RouteCapabilities> {
  try {
    const response = await fetch(`${API_BASE}/openapi.json`, { signal });
    if (!response.ok) return ALL_ROUTES;
    const doc = (await response.json()) as { paths?: Record<string, unknown> };
    const paths = Object.keys(doc.paths ?? {});
    // A document with no project routes at all is not one we can judge by.
    return paths.some((path) => path.startsWith("/api/v1/projects/")) ? routeCapabilitiesFromPaths(paths) : ALL_ROUTES;
  } catch {
    return ALL_ROUTES;
  }
}
