import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { fetchRouteCapabilities, routeCapabilitiesFromPaths } from "@/lib/api/routeCapabilities";
import { resetRouteCapabilitiesCache, useRouteCapabilities } from "@/lib/hooks/useRouteCapabilities";

const OLD = ["/api/v1/projects/{project_id}", "/api/v1/projects/{project_id}/classes"];
const NEW = [...OLD, "/api/v1/projects/{project_id}/compare", "/api/v1/projects/{project_id}/analytics/changes"];

function respond(paths: string[] | null, ok = true) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
    ok,
    json: async () => ({ paths: Object.fromEntries((paths ?? []).map((p) => [p, {}])) }),
  }));
}

describe("route capabilities", () => {
  beforeEach(() => resetRouteCapabilitiesCache());
  afterEach(() => vi.unstubAllGlobals());

  it("reads Compare and Changes from the path list", () => {
    expect(routeCapabilitiesFromPaths(OLD)).toEqual({ compare: false, changes: false });
    expect(routeCapabilitiesFromPaths(NEW)).toEqual({ compare: true, changes: true });
    expect(routeCapabilitiesFromPaths([...OLD, "/api/v1/projects/{project_id}/compare"])).toEqual({ compare: true, changes: false });
  });

  it("fails open when the document cannot be read", async () => {
    respond(null, false);
    expect(await fetchRouteCapabilities()).toEqual({ compare: true, changes: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await fetchRouteCapabilities()).toEqual({ compare: true, changes: true });
    respond([]);
    expect(await fetchRouteCapabilities()).toEqual({ compare: true, changes: true });
  });

  it("hides the routes an old API lacks and keeps the rest", async () => {
    respond(OLD);
    const { result } = renderHook(() => useRouteCapabilities());
    expect(result.current).toEqual({ compare: true, changes: true });
    await waitFor(() => expect(result.current).toEqual({ compare: false, changes: false }));
  });

  it("keeps both routes on a new API", async () => {
    respond(NEW);
    const { result } = renderHook(() => useRouteCapabilities());
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(result.current).toEqual({ compare: true, changes: true });
  });
});
