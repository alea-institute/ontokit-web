import { expect, test, type Page } from "@playwright/test";
import { projectPath, screenshot, stubApp } from "./fixtures/layout";

const iri = "http://example.org/onto#Court";
const branch = { name: "main", is_current: true, is_default: true, commit_hash: "c".repeat(40), commit_message: "Start", commit_date: "2026-10-20T12:00:00Z", commits_ahead: 0, commits_behind: 0, can_delete: false, has_open_pr: false, has_delete_permission: false };
const source = `@prefix : <http://example.org/onto#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
:Court a owl:Class ; rdfs:label "Court"@en ; rdfs:comment ${Array.from({ length: 14 }, (_, i) => `"Comment ${i}"@en`).join(", ")} .
`;
const reads = {
  [`${projectPath}/branches`]: { items: [branch], current_branch: "main", default_branch: "main", has_github_remote: false },
  [`${projectPath}/ontology/tree`]: { nodes: [{ iri, label: "Court", child_count: 0, deprecated: false }], total_classes: 1 },
  [`${projectPath}/revisions/file`]: { project_id: "p1", version: "main", filename: "ontology.ttl", content: source },
  [`${projectPath}/ontology/classes/${encodeURIComponent(iri)}`]: {
    iri, labels: [{ value: "Court", lang: "en" }], comments: Array.from({ length: 14 }, (_, i) => ({ value: `Comment ${i}`, lang: "en" })),
    deprecated: false, parent_iris: [], parent_labels: {}, equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true, annotations: [],
  },
};
const spare = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

test.skip(({ isMobile }) => isMobile, "On phones the page itself scrolls.");

for (const [name, path] of [["editor", "/projects/p1/editor"], ["viewer", "/projects/p1"]]) {
  test(`the ${name} fills the window without scrolling past it, however its header wraps`, async ({ page, baseURL }) => {
    await stubApp(page, baseURL, reads);
    await page.goto(path);
    await page.getByRole("treeitem", { name: "Court" }).click();
    await expect(page.getByText("Comment 13").or(page.getByLabel(/^Comment \(en\), row 14/)).first()).toBeAttached();
    for (const width of [1440, 1100, 800]) {
      await page.setViewportSize({ width, height: 900 });
      await screenshot(page, `height-${name}-${width}`);
      await expect.poll(() => spare(page), { message: `at ${width} px` }).toBeLessThanOrEqual(0);
    }
  });
}
