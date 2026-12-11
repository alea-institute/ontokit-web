import type { CompareBackend } from "@/lib/api/compare";

/**
 * Demo project ids and a lazy demo backend. The fixture backend and its data are about
 * 66 KB of source that only demo projects use, so the editor loads them on first call
 * instead of shipping them in its initial bundle.
 */

export const COMPARE_DEMO_PROJECT_ID = "compare-demo";
export const COMPARE_DEMO_LARGE_PROJECT_ID = "compare-demo-large";
/** The demo ontology plus a draft-added class with children, for the "children left without a parent" flow. */
export const COMPARE_DEMO_ORPHANS_PROJECT_ID = "compare-demo-orphans";

export function isCompareDemoProject(projectId: string) {
  return process.env.NODE_ENV !== "production"
    && (projectId === COMPARE_DEMO_PROJECT_ID || projectId === COMPARE_DEMO_LARGE_PROJECT_ID || projectId === COMPARE_DEMO_ORPHANS_PROJECT_ID);
}

const METHODS = [
  "compare", "tree", "locate", "next", "previewDecisions", "setDecisions", "setDecisionsByFilter",
  "revise", "listDecisions", "createPullRequest", "requestRevision", "listRefs",
] as const;

/** A demo backend that imports the fixture code on its first call. */
export function lazyDemoBackend(projectId: string): CompareBackend {
  const load = () => import("./fixtureBackend").then((module) => module.demoBackend(projectId));
  const backend: Record<string, unknown> = {};
  for (const method of METHODS) {
    backend[method] = async (...args: unknown[]) => {
      const real = (await load()) as unknown as Record<string, (...rest: unknown[]) => unknown>;
      return real[method](...args);
    };
  }
  return backend as unknown as CompareBackend;
}
