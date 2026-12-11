import { useEffect, useState } from "react";
import { ALL_ROUTES, fetchRouteCapabilities, type RouteCapabilities } from "@/lib/api/routeCapabilities";

const TTL_MS = 10 * 60 * 1000;
let cached: { at: number; value: RouteCapabilities } | undefined;
let inflight: Promise<RouteCapabilities> | undefined;

function load(): Promise<RouteCapabilities> {
  inflight ??= fetchRouteCapabilities().then((value) => {
    cached = { at: Date.now(), value };
    inflight = undefined;
    return value;
  });
  return inflight;
}

/** Test hook: forget what the API said. */
export function resetRouteCapabilitiesCache() {
  cached = undefined;
  inflight = undefined;
}

/**
 * Which optional routes the API offers. Every route counts as present until the
 * API says otherwise. Uses a module cache, not React Query, so pages need no provider.
 */
export function useRouteCapabilities(): RouteCapabilities {
  const [value, setValue] = useState<RouteCapabilities>(cached?.value ?? ALL_ROUTES);
  useEffect(() => {
    let live = true;
    if (cached && Date.now() - cached.at < TTL_MS) {
      setValue(cached.value);
    } else {
      void load().then((next) => live && setValue(next));
    }
    return () => { live = false; };
  }, []);
  return value;
}
