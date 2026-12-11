import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";

describe("next.config production trace", () => {
  it("keeps test, docs and script trees out of the standalone image", () => {
    const excludes = nextConfig.outputFileTracingExcludes?.["*"] ?? [];
    for (const tree of ["./ui-tests/**", "./e2e/**", "./docs/**"]) expect(excludes).toContain(tree);
  });

  it("names the app/ pages the sitemap scans at run time", () => {
    expect(nextConfig.outputFileTracingIncludes?.["/api/sitemap"]).toContain("./app/**/page.tsx");
    const excludes = nextConfig.outputFileTracingExcludes?.["*"] ?? [];
    expect(excludes.some((glob) => glob.startsWith("./app") || glob === "./**")).toBe(false);
  });
});
